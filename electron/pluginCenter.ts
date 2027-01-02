import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs, { promises as files } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import type { ActiveRuntime, MediaTools, PluginOperation, RuntimePackage, PluginState, VideoOptions } from '../shared/plugins';

export type OperationProgressExtra = Partial<Omit<PluginOperation, 'label' | 'progress' | 'moving'>>;
import { PluginRegistry, readCatalog, type InstallConfirmation } from './pluginRegistry';
import bundled from './plugins.json';
import { VideoQueue } from './videoQueue';
import { SpeechModels } from './speechModels';
import { PluginStorage } from './pluginStorage';

const run = promisify(execFile);
const repositoryUrl = 'https://raw.githubusercontent.com/kangjian-haha/jav-shelf-plugins/main/';
type RuntimeInstallation = NonNullable<PluginState['runtime']> & { digest?: string; format?: 1 };

function readPackage(catalog: typeof bundled): RuntimePackage {
  const pkg = catalog.plugins.find((item) => item.id === 'ffmpeg' && item.platform === 'win32-x64');
  if (!pkg || !/^\d+(?:\.\d+)+-\d+$/.test(pkg.version) || !Number.isSafeInteger(pkg.size) || pkg.size <= 0 ||
      !/^[a-f0-9]{64}$/.test(pkg.sha256) ||
      !/^https:\/\/github\.com\/FFmpeg-Builds\/FFmpeg-Builds\/releases\/download\/autobuild-[\d-]+\/ffmpeg-[\w.-]+-win64-gpl-[\d.]+\.zip$/.test(pkg.url)) {
    throw new Error('插件清单缺少有效的 FFmpeg Windows x64 安装包');
  }
  return pkg;
}

const FFMPEG_BIN = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
const FFPROBE_BIN = process.platform === 'win32' ? 'ffprobe.exe' : 'ffprobe';

function toolPaths(ffmpegPath: string): MediaTools {
  return { ffmpegPath, ffprobePath: path.join(path.dirname(ffmpegPath), FFPROBE_BIN) };
}

function systemTools(): MediaTools | null {
  const dirs = (process.env.PATH ?? '').split(path.delimiter).filter(dir => path.isAbsolute(dir));
  const find = (name: string) => dirs.map(dir => path.join(dir, name)).find(file => fs.existsSync(file));
  const ffmpegPath = find(FFMPEG_BIN);
  const ffprobePath = find(FFPROBE_BIN);
  return ffmpegPath && ffprobePath ? { ffmpegPath, ffprobePath } : null;
}

function customTools(input: MediaTools): MediaTools {
  const ffmpeg = input.ffmpegPath.trim();
  const probe = input.ffprobePath.trim();
  return {
    ffmpegPath: ffmpeg || path.join(path.dirname(probe), FFMPEG_BIN),
    ffprobePath: probe || path.join(path.dirname(ffmpeg), FFPROBE_BIN),
  };
}

async function verifyTools(paths: MediaTools) {
  for (const [i, binary] of [paths.ffmpegPath, paths.ffprobePath].entries()) {
    const name = i ? FFPROBE_BIN : FFMPEG_BIN;
    if (!path.isAbsolute(binary) || path.basename(binary).toLowerCase() !== name) {
      throw new Error(`请填写 ${name} 的完整路径`);
    }
  }
  const versions = await Promise.all([paths.ffmpegPath, paths.ffprobePath].map(async (binary, i) => {
    const { stdout } = await run(binary, ['-version'], { windowsHide: true, timeout: 10000 });
    const match = stdout.match(/^(ffmpeg|ffprobe) version (\S+)/);
    if (match?.[1] !== (i ? 'ffprobe' : 'ffmpeg')) throw new Error(`无法识别程序：${binary}`);
    return match[2];
  }));
  return versions[0];
}

export class PluginCenter {
  readonly queue = new VideoQueue(() => this.notify());
  speech: SpeechModels;
  readonly storage: PluginStorage;
  private runtimePackage = readPackage(bundled);
  private runtime: RuntimeInstallation | null = null;
  private customPaths: MediaTools | null = null;
  private activeRuntime: ActiveRuntime | null = null;
  private operation: PluginState['operation'] = null;
  private controller?: AbortController;
  private pending?: Promise<unknown>;
  private get root() { return this.storage.directory; }
  private get statePath() { return path.join(this.root, 'ffmpeg.json'); }
  private readonly registry: PluginRegistry;
  private migratedRuntime = false;
  private runtimeError?: string;

  constructor(
    defaultRoot: string,
    private readonly notify: () => void,
    private readonly request: (url: string, signal: AbortSignal) => Promise<Response>,
    private readonly localCatalog?: string,
    private readonly runtimeUsers: () => string[] = () => [],
  ) {
    this.storage = new PluginStorage(defaultRoot);
    this.registry = new PluginRegistry(this.root);
    this.speech = new SpeechModels(path.join(this.root, 'speech'), request);
  }

  async initialize(customPaths: MediaTools | null = null) {
    this.customPaths = customPaths;
    try {
      if (fs.existsSync(this.statePath)) {
        const record: RuntimeInstallation = JSON.parse(await files.readFile(this.statePath, 'utf8'));
        if (typeof record.enabled !== 'boolean' || typeof record.managed !== 'boolean' ||
            typeof record.version !== 'string' || !path.isAbsolute(record.ffmpegPath) ||
            path.basename(record.ffmpegPath).toLowerCase() !== FFMPEG_BIN) {
          throw new Error('ffmpeg.json 中的运行库记录无效');
        }
        this.runtime = record;
      }
      this.activeRuntime = await this.detectRuntime(this.runtime, customPaths);
      if (this.runtime && !this.runtime.format) {
        await this.save(this.runtime, this.activeRuntime);
        this.migratedRuntime = true;
      }
    } catch (err) {
      this.runtimeError = `无法加载 FFmpeg 运行库：${(err as Error).message}`;
    }
  }

  private async detectRuntime(runtime: RuntimeInstallation | null, custom: MediaTools | null): Promise<ActiveRuntime | null> {
    if (custom) {
      const pair = customTools(custom);
      return { ...pair, source: 'custom', version: await verifyTools(pair) };
    }
    if (runtime) {
      if (!runtime.enabled) return null;
      const pair = toolPaths(runtime.ffmpegPath);
      const version = await verifyTools(pair);
      return { ...pair, source: runtime.managed ? 'managed' : 'linked', version: runtime.managed ? runtime.version : version };
    }
    const pair = systemTools();
    return pair && { ...pair, source: 'system', version: await verifyTools(pair) };
  }

  get tools() {
    return this.activeRuntime ?? undefined;
  }

  get busy() {
    return Boolean(this.operation) || this.queue.busy;
  }

  async stop() {
    this.cancelInstall();
    await Promise.allSettled([this.pending, this.queue.stop()]);
  }

  state(): PluginState {
    return {
      ...this.registry.state(),
      runtimePackage: this.runtimePackage, runtime: this.runtime, runtimeError: this.runtimeError,
      activeRuntime: this.activeRuntime, customPaths: this.customPaths,
      migratedRuntime: this.migratedRuntime, operation: this.operation, jobs: this.queue.jobs,
      localCatalog: Boolean(this.localCatalog),
      runtimeUpdateAvailable: Boolean(this.runtime?.managed && this.runtimePackage.sha256 !== this.runtime.digest &&
        this.runtimePackage.version.localeCompare(this.runtime.version, 'en', { numeric: true }) > 0),
    };
  }

  private progress(label: string, progress: number | null = null, extra?: OperationProgressExtra) {
    this.operation = { label, progress, moving: this.operation?.moving, ...(extra ?? {}) };
    this.notify();
  }

  private async manage<T>(label: string, work: (signal: AbortSignal) => Promise<T>, moving = false) {
    if (this.operation) throw new Error('请先等待当前插件操作结束');
    this.controller = new AbortController();
    this.operation = { label, progress: null, moving };
    this.notify();
    try {
      const pending = work(this.controller.signal);
      this.pending = pending;
      return await pending;
    } finally {
      this.pending = undefined;
      this.controller = undefined;
      this.operation = null;
      this.notify();
    }
  }

  cancelInstall() {
    this.controller?.abort(new Error(this.operation?.moving ? '已取消迁移，当前目录未改变' : '已取消安装'));
  }

  async moveStorage(directory: string | null) {
    this.requireRuntimeIdle();
    return this.manage('准备迁移插件与模型', async signal => {
      await this.speech.waitForDetection();
      const runtime = this.runtime;
      let relocated: RuntimeInstallation | null = runtime;
      return this.storage.move(directory, signal, percent => this.progress('复制并校验资源', percent), target => {
        this.requireRuntimeIdle();
        if (!runtime?.managed) return;
        if (!runtime.digest) throw new Error('托管 FFmpeg 缺少安装记录，请在播放与媒体中检查运行库');
        const packageName = path.basename(this.packageDir(runtime.digest));
        const ffmpegPath = path.join(target, packageName, 'bin', FFMPEG_BIN);
        if (this.activeRuntime?.source === 'managed' && (!fs.existsSync(ffmpegPath) || !fs.existsSync(toolPaths(ffmpegPath).ffprobePath))) {
          throw new Error('托管的 FFmpeg 未完整迁移，请检查原目录');
        }
        relocated = { ...runtime, ffmpegPath };
        fs.writeFileSync(path.join(target, 'ffmpeg.json'), JSON.stringify(relocated), 'utf8');
      }, target => {
        this.registry.relocate(target);
        this.speech = new SpeechModels(path.join(target, 'speech'), this.request);
        this.runtime = relocated;
        if (relocated?.managed && this.activeRuntime?.source === 'managed') {
          this.activeRuntime = { ...this.activeRuntime, ...toolPaths(relocated.ffmpegPath) };
        }
        this.progress('正在清理旧副本');
      });
    }, true);
  }

  private async readRepository(relative: string, signal: AbortSignal) {
    if (this.localCatalog) return files.readFile(path.join(path.dirname(this.localCatalog), relative), { signal });
    const response = await this.request(repositoryUrl + relative, AbortSignal.any([signal, AbortSignal.timeout(20000)]));
    if (!response.ok) throw new Error(`读取 ${relative} 失败（HTTP ${response.status}）`);
    return Buffer.from(await response.arrayBuffer());
  }

  async check() {
    await this.manage('正在检查插件更新', async signal => {
      this.registry.catalog = readCatalog(JSON.parse((await this.readRepository('catalog-v1.json', signal)).toString('utf8')));
    });
  }

  async checkRuntime() {
    await this.manage('正在检查运行库更新', async signal => {
      this.runtimePackage = readPackage(JSON.parse((await this.readRepository('plugins.json', signal)).toString('utf8')));
    });
  }

  private requireIdle(id: string) {
    if (this.queue.jobs.some(job => (job.pluginId === id || job.requires?.includes(id)) && (job.status === 'queued' || job.status === 'running'))) {
      throw new Error('请先取消该插件的任务或等待处理完成');
    }
  }

  authorizeAi(type: 'ai.translate' | 'ai.subtitle') {
    return this.registry.authorizeAi(type);
  }

  async manageModel(model: string, remove: boolean) {
    this.authorizeAi('ai.subtitle');
    this.requireIdle('javshelf.subtitle');
    await this.manage(remove ? '移除语音资源' : '准备下载语音资源', signal => remove
      ? this.speech.remove(model)
      : this.speech.install(model, signal, (text, percent) => this.progress(text, percent)));
  }

  async runSubtitleOperation(
    label: string,
    work: (
      signal: AbortSignal,
      progress: (text: string, percent: number | null, extra?: OperationProgressExtra) => void,
    ) => Promise<void>,
  ) {
    this.authorizeAi('ai.subtitle');
    this.requireIdle('javshelf.subtitle');
    await this.manage(label, signal => work(signal, (text, percent, extra) => this.progress(text, percent, extra)));
  }

  async installPlugin(input: { id: string } | { file: string }, confirm: InstallConfirmation) {
    return this.manage('正在检查插件包', async (signal) => {
      const listing = 'id' in input ? this.registry.catalog.find(item => item.id === input.id) : undefined;
      if ('id' in input && !listing) throw new Error('插件目录中没有此插件');
      const bytes = 'file' in input ? await files.readFile(input.file) : await this.readRepository(listing!.path, signal);
      const done = await this.registry.install(bytes, (pack, source, updating) => {
        this.requireIdle(pack.id);
        return confirm(pack, source, updating);
      }, listing);
      if (done) this.migratedRuntime = false;
      return done;
    });
  }

  async enablePlugin(id: string, enabled: boolean) {
    await this.manage(enabled ? '正在启用插件' : '正在停用插件', async () => {
      this.requireIdle(id);
      this.registry.enable(id, enabled);
    });
  }

  async uninstallPlugin(id: string) {
    await this.manage('正在卸载插件', async () => {
      this.requireIdle(id);
      this.registry.uninstall(id);
      this.migratedRuntime = false;
    });
  }

  enqueue(id: string, inputs: string[], directory: string | null, options: VideoOptions, fromMovie: boolean) {
    const plugin = this.registry.authorize(id, options.mode, fromMovie);
    if (this.operation) throw new Error('请等待当前插件操作完成');
    const tools = this.tools;
    if (!tools) throw new Error('请先配置 FFmpeg 运行库');
    this.queue.enqueue(plugin, tools, inputs, directory, options);
  }

  private requireRuntimeIdle() {
    if (this.queue.busy) throw new Error('请先取消或完成运行库正在处理的任务');
    const users = this.runtimeUsers();
    if (users.length) throw new Error(`运行库正在使用中（${users.join('、')}）`);
  }

  private packageDir(digest: string) {
    if (!/^[a-f0-9]{64}$/.test(digest)) throw new Error('插件安装记录无效');
    return path.join(this.root, `ffmpeg-${digest}`);
  }

  private async save(next: RuntimeInstallation | null, active: ActiveRuntime | null) {
    const old = this.runtime;
    if (next) {
      await files.mkdir(this.root, { recursive: true });
      next = { ...next, format: 1 };
      await files.writeFile(this.statePath + '.tmp', JSON.stringify(next), 'utf8');
      this.requireRuntimeIdle();
      fs.renameSync(this.statePath + '.tmp', this.statePath);
    } else {
      this.requireRuntimeIdle();
      fs.unlinkSync(this.statePath);
    }
    this.runtime = next;
    this.activeRuntime = active;
    this.runtimeError = undefined;
    this.migratedRuntime = false;
    this.notify();
    // Never remove a user-selected program or its parent directory.
    if (old?.managed && old.digest && old.digest !== next?.digest) {
      await files.rm(this.packageDir(old.digest), { recursive: true, force: true });
    }
  }

  async setRuntimePaths(input: MediaTools | null, persist: (paths: MediaTools | null) => void) {
    this.requireRuntimeIdle();
    await this.manage('正在检测工具路径', async () => {
      if (!input) {
        persist(null);
        this.customPaths = null;
        await this.redetect();
        return;
      }
      const paths = customTools(input);
      const version = await verifyTools(paths);
      this.requireRuntimeIdle();
      persist(paths);
      this.customPaths = paths;
      this.activeRuntime = { ...paths, source: 'custom', version };
      this.runtimeError = undefined;
    });
  }

  private async redetect() {
    try {
      this.activeRuntime = await this.detectRuntime(this.runtime, this.customPaths);
      this.runtimeError = undefined;
    } catch (err) {
      this.activeRuntime = null;
      this.runtimeError = (err as Error).message;
      throw err;
    }
  }

  private requireAutomaticMode() {
    this.requireRuntimeIdle();
    if (this.customPaths) throw new Error('请先在高级设置中恢复自动选择');
  }

  async linkRuntime(ffmpegPath: string) {
    this.requireAutomaticMode();
    await this.manage('检测本机程序', async () => {
      const pair = toolPaths(ffmpegPath);
      const version = await verifyTools(pair);
      await this.save({ managed: false, enabled: true, version, ffmpegPath }, { ...pair, source: 'linked', version });
    });
  }

  async enableRuntime() {
    this.requireRuntimeIdle();
    await this.manage('正在检测运行库', async () => {
      if (this.runtime && !this.runtime.enabled && !this.customPaths) {
        const next = { ...this.runtime, enabled: true };
        await this.save(next, await this.detectRuntime(next, null));
      } else {
        await this.redetect();
      }
    });
  }

  async removeRuntime() {
    this.requireAutomaticMode();
    await this.manage('正在移除运行库', async () => {
      await this.save(null, null);
      await this.redetect();
    });
  }

  async installRuntime(archive?: string) {
    this.requireAutomaticMode();
    await this.manage('准备安装', async (signal) => {
      const pkg = this.runtimePackage;
      if (`${process.platform}-${process.arch}` !== pkg.platform) throw new Error('当前安装包仅支持 Windows x64');
      await files.mkdir(this.root, { recursive: true });
      const stage = await files.mkdtemp(path.join(this.root, '.install-'));
      const zip = path.join(stage, 'package.zip');
      try {
        if (archive) {
          this.progress('正在导入安装包');
          await files.copyFile(archive, zip);
        } else {
          this.progress('正在下载', 0);
          const response = await this.request(pkg.url, AbortSignal.any([signal, AbortSignal.timeout(600000)]));
          if (!response.ok || !response.body) throw new Error(`下载失败（HTTP ${response.status}）`);
          const file = await files.open(zip, 'wx');
          try {
            const reader = response.body.getReader();
            let received = 0;
            while (true) {
              const { done, value } = await reader.read();
              if (done) break;
              received += value.length;
              if (received > pkg.size) throw new Error('下载大小超出清单记录');
              await file.writeFile(value);
              const percent = Math.floor(received * 100 / pkg.size);
              if (this.operation?.progress !== percent) this.progress('正在下载', percent);
            }
          } finally {
            await file.close();
          }
        }
        this.progress('校验 SHA-256');
        const hash = createHash('sha256');
        for await (const chunk of fs.createReadStream(zip, { signal })) hash.update(chunk);
        if (hash.digest('hex') !== pkg.sha256) throw new Error('安装包 SHA-256 不匹配，请下载插件中心指定的 ZIP');

        this.progress('解压并检测 FFmpeg');
        const prefix = path.basename(pkg.url, '.zip');
        const target = this.packageDir(pkg.sha256);
        const ffmpegPath = path.join(target, 'bin', 'ffmpeg.exe');
        await files.mkdir(target);
        try {
          await run(path.join(process.env.SystemRoot!, 'System32', 'tar.exe'), [
            '-xf', zip, '-C', target, '--strip-components', '1',
            `${prefix}/bin/ffmpeg.exe`, `${prefix}/bin/ffprobe.exe`, `${prefix}/LICENSE.txt`,
          ], { windowsHide: true, signal, timeout: 120000 });
          const pair = toolPaths(ffmpegPath);
          await verifyTools(pair);
          signal.throwIfAborted();
          await this.save({
            digest: pkg.sha256, managed: true, version: pkg.version,
            ffmpegPath, enabled: this.runtime?.enabled ?? true,
          }, this.runtime?.enabled === false ? null : { ...pair, source: 'managed', version: pkg.version });
        } finally {
          if (this.runtime?.digest !== pkg.sha256) await files.rm(target, { recursive: true, force: true });
        }
      } finally {
        await files.rm(stage, { recursive: true, force: true });
      }
    });
  }
}
