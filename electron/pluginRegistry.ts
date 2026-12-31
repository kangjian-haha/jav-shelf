import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { InstalledPlugin, PluginListing, PluginManifest, VideoOptions } from '../shared/plugins';
import snapshot from './catalog-v1.json';

type RecordOnDisk = {
  manifest: PluginManifest;
  digest: string;
  source: InstalledPlugin['source'];
  enabled: boolean;
  removing?: boolean;
};

export type InstallConfirmation = (plugin: PluginManifest, source: InstalledPlugin['source'], updating: boolean) => Promise<boolean>;

function fields(value: unknown, where: string, allowed: string[]) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${where} 必须是对象`);
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) throw new Error(`${where} 不支持字段 ${key}`);
  }
}

function checkName(value: string, field: string) {
  if (typeof value !== 'string' || !value.trim() || /[\r\n\0]/.test(value)) throw new Error(`${field} 必须是单行非空文本`);
}

const identityKeys = ['id', 'name', 'version', 'apiVersion'];

function checkIdentity(item: PluginManifest | PluginListing) {
  if (typeof item.id !== 'string' || !/^[a-z][a-z0-9-]*\.[a-z][a-z0-9-]*$/.test(item.id)) {
    throw new Error('插件 id 必须为小写的 发布者.插件名');
  }
  checkName(item.name, 'name');
  if (typeof item.version !== 'string' || !/^\d+\.\d+\.\d+$/.test(item.version)) throw new Error('version 需要三段数字');
  if (!Number.isSafeInteger(item.apiVersion) || item.apiVersion < 1) throw new Error('apiVersion 必须为正整数');
}

export function readCatalog(data: { plugins: PluginListing[] }) {
  fields(data, '插件目录', ['plugins']);
  if (!Array.isArray(data.plugins)) throw new Error('目录缺少 plugins 数组');
  const ids = new Set<string>();
  for (const item of data.plugins) {
    fields(item, '目录条目', [...identityKeys, 'description', 'size', 'sha256', 'path']);
    checkName(item.description, 'description');
    checkIdentity(item);
    if (ids.has(item.id)) throw new Error(`目录中有重复插件 ${item.id}`);
    ids.add(item.id);
    if (item.path !== `packages/${item.id}/${item.version}.json` || !Number.isSafeInteger(item.size) ||
        item.size <= 0 || typeof item.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(item.sha256)) {
      throw new Error(`${item.id} 的包路径、大小或 SHA-256 无效`);
    }
  }
  return data.plugins;
}

function checkManifest(pack: PluginManifest) {
  fields(pack, '插件包', [...identityKeys, 'page', 'contributes']);
  checkIdentity(pack);
  if (pack.apiVersion === 2) {
    fields(pack.page, 'page', ['type']);
    const subtitle = pack.id === 'javshelf.subtitle' && pack.page.type === 'ai.subtitle';
    const translate = pack.id === 'javshelf.translate' && pack.page.type === 'ai.translate';
    if ((!subtitle && !translate) || subtitle !== Boolean(pack.contributes)) throw new Error('未授权的 AI 插件或入口');
  } else {
    fields(pack.page, 'page', ['type', 'modes', 'defaultMode']);
    if (pack.page.type !== 'media.export') throw new Error('不支持的 page.type');
    const { modes, defaultMode } = pack.page;
    if (!Array.isArray(modes) || !modes.length || new Set(modes).size !== modes.length ||
        modes.some(mode => !['h264', 'hevc', 'copy', 'audio', 'subtitle'].includes(mode))) {
      throw new Error('page.modes 为空、重复或包含未知处理方式');
    }
    if (!modes.includes(defaultMode)) throw new Error('page.defaultMode 必须在 modes 中');
  }
  if (pack.contributes !== undefined) {
    fields(pack.contributes, 'contributes', ['movie.file.actions']);
    const actions = pack.contributes['movie.file.actions'];
    if (!Array.isArray(actions) || actions.length !== 1) throw new Error('movie.file.actions 需要一个动作');
    fields(actions[0], '文件动作', ['command', 'label']);
    if (actions[0].command !== 'open') throw new Error('文件动作只支持 open 命令');
    checkName(actions[0].label, '文件动作 label');
  }
}

function newer(candidate: string, current: string) {
  return candidate.localeCompare(current, 'en', { numeric: true }) > 0;
}

export class PluginRegistry {
  catalog = readCatalog(snapshot);
  private readonly records = new Map<string, RecordOnDisk>();
  private directory: string;
  readonly errors: string[] = [];

  constructor(root: string) {
    this.directory = path.join(root, 'installed');
    if (!fs.existsSync(this.directory)) return;
    for (const filename of fs.readdirSync(this.directory)) {
      if (!filename.endsWith('.json')) continue;
      try {
        const record: RecordOnDisk = JSON.parse(fs.readFileSync(path.join(this.directory, filename), 'utf8'));
        checkManifest(record.manifest);
        if (filename !== record.manifest.id + '.json' || !['local', 'official'].includes(record.source) ||
            typeof record.enabled !== 'boolean' || (record.source === 'local' && record.manifest.id.startsWith('javshelf.'))) {
          throw new Error('安装记录与插件身份不符');
        }
        if (fs.existsSync(path.join(this.directory, filename + '.removing'))) {
          record.enabled = false;
          record.removing = true;
        }
        this.records.set(record.manifest.id, record);
      } catch (error) {
        this.errors.push(`无法加载 ${filename}：${(error as Error).message}`);
      }
    }
  }

  relocate(root: string) {
    this.directory = path.join(root, 'installed');
  }

  private get(id: string) {
    const record = this.records.get(id);
    if (!record) throw new Error('该插件未安装');
    return record;
  }

  state() {
    const installed: InstalledPlugin[] = Array.from(this.records.values(), ({ manifest, source, enabled, removing }) => {
      const listing = this.catalog.find(item => item.id === manifest.id);
      const update = source === 'official' && listing && [1, 2].includes(listing.apiVersion) && newer(listing.version, manifest.version)
        ? listing.version : undefined;
      return { ...manifest, enabled, source, removing, update };
    });
    const fileActions = installed.flatMap(plugin => {
      const action = plugin.contributes?.['movie.file.actions'][0];
      if (!action || !plugin.enabled || plugin.removing || ![1, 2].includes(plugin.apiVersion)) return [];
      return [{ pluginId: plugin.id, name: plugin.name, label: action.label, source: plugin.source }];
    });
    return { installed, fileActions, catalog: this.catalog, pluginErrors: this.errors };
  }

  authorize(id: string, mode: VideoOptions['mode'], fromMovie: boolean) {
    const { manifest, enabled, removing } = this.get(id);
    if (!enabled || removing || manifest.apiVersion !== 1) throw new Error('该插件当前不可用');
    if (fromMovie && !manifest.contributes) throw new Error('该插件未注册影片文件动作');
    if (manifest.page.type !== 'media.export' || !manifest.page.modes.includes(mode)) throw new Error('该插件未声明此处理方式');
    return manifest;
  }

  authorizeAi(type: 'ai.translate' | 'ai.subtitle') {
    const record = this.get(type === 'ai.translate' ? 'javshelf.translate' : 'javshelf.subtitle');
    if (record.source !== 'official' || record.manifest.apiVersion !== 2 || record.manifest.page.type !== type ||
        !record.enabled || record.removing) throw new Error('请先安装并启用对应的 AI 插件');
    return record.manifest;
  }

  private save(record: RecordOnDisk) {
    const id = record.manifest.id;
    fs.mkdirSync(this.directory, { recursive: true });
    const target = path.join(this.directory, id + '.json');
    fs.writeFileSync(target + '.tmp', JSON.stringify(record), 'utf8');
    fs.renameSync(target + '.tmp', target);
    this.records.set(id, record);
  }

  async install(bytes: Buffer, confirm: InstallConfirmation, listing?: PluginListing) {
    const digest = createHash('sha256').update(bytes).digest('hex');
    const official = listing ?? this.catalog.find(item => item.sha256 === digest);
    if (official && (bytes.length !== official.size || digest !== official.sha256)) {
      throw new Error('插件包大小或 SHA-256 与目录不符');
    }
    const manifest: PluginManifest = JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, ''));
    checkManifest(manifest);
    if (![1, 2].includes(manifest.apiVersion)) throw new Error(`不支持插件接口 v${manifest.apiVersion}`);
    if (official && (official.id !== manifest.id || official.version !== manifest.version ||
        official.apiVersion !== manifest.apiVersion || official.name !== manifest.name)) {
      throw new Error('插件身份或版本与目录不符');
    }
    if (!official && (manifest.id.startsWith('javshelf.') || this.catalog.some(item => item.id === manifest.id))) {
      throw new Error('本地包不能占用官方插件 ID');
    }
    const source = official ? 'official' : 'local';
    const previous = this.records.get(manifest.id);
    if (previous) {
      if (previous.removing) throw new Error('请先完成插件卸载');
      if (previous.source !== source) throw new Error('不能用其他来源覆盖已安装插件');
      if (!newer(manifest.version, previous.manifest.version)) throw new Error('安装包版本未高于已安装版本');
    }
    if (!await confirm(manifest, source, Boolean(previous))) return false;
    this.save({ manifest, source, digest, enabled: previous?.enabled ?? true });
    return true;
  }

  enable(id: string, enabled: boolean) {
    const record = this.get(id);
    if (record.removing || ![1, 2].includes(record.manifest.apiVersion)) throw new Error('该插件当前不可用');
    this.save({ ...record, enabled });
  }

  uninstall(id: string) {
    const record = this.get(id);
    // Windows may prevent both replacement and deletion of a locked package.
    const file = path.join(this.directory, id + '.json');
    fs.writeFileSync(file + '.removing', '');
    record.enabled = false;
    record.removing = true;
    fs.unlinkSync(file);
    this.records.delete(id);
    fs.unlinkSync(file + '.removing');
  }
}
