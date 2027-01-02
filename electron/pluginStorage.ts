import { createHash } from 'node:crypto';
import fs, { promises as files } from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import type { PluginStorageInfo } from '../shared/plugins';

type Resource = {
  relative: string;
  size: number;
  group: 'pluginBytes' | 'runtimeBytes' | 'modelBytes';
};

function contains(parent: string, child: string) {
  const relative = path.relative(parent, child);
  return !path.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..' + path.sep);
}

// Only move files the desktop installer owns, never an entire user-selected folder.
function resourceGroup(relative: string): Resource['group'] | undefined {
  const name = relative.split(path.sep).join('/');
  if (name === 'ffmpeg.json' || /^installed\/[a-z][a-z0-9-]*\.[a-z][a-z0-9-]*\.json(\.removing)?$/.test(name)) return 'pluginBytes';
  if (/^speech\/[^/]+\.bin$/.test(name) || /^speech\/whisperx-cache\/.+/.test(name)) return 'modelBytes';
  if (/^ffmpeg-[a-f0-9]{64}\/(bin\/ff(mpeg|probe)\.exe|LICENSE\.txt)$/.test(name) ||
      /^speech\/whisper\.cpp-[^/]+\/(Release\/)?[^/]+\.(exe|dll|bin|txt)$/i.test(name)) return 'runtimeBytes';
}

async function resources(root: string) {
  const list: Resource[] = [];
  async function visit(dir: string) {
    for (const entry of await files.readdir(path.join(root, dir), { withFileTypes: true })) {
      const relative = path.join(dir, entry.name);
      const name = relative.split(path.sep).join('/');
      const group = resourceGroup(relative);
      const folder = /^(installed|ffmpeg-[a-f0-9]{64}(\/bin)?|speech(\/whisper\.cpp-[^/]+(\/Release)?|\/whisperx-cache(\/.*)?)?)$/.test(name);
      if (!group && !folder) continue;
      if (entry.isSymbolicLink()) {
        if (/^speech\/whisperx-cache\//.test(name)) continue;
        throw new Error('资源目录含有链接，无法安全迁移：' + relative);
      }
      if (folder && entry.isDirectory()) await visit(relative);
      if (group && entry.isFile()) {
        const { size } = await files.stat(path.join(root, relative));
        list.push({ relative, size, group });
      }
    }
  }
  await visit('');
  return list;
}

async function removeCopies(root: string, copied: string[]) {
  const dirs = new Set<string>();
  for (const relative of copied) {
    await files.unlink(path.join(root, relative));
    for (let dir = path.dirname(relative); dir !== '.'; dir = path.dirname(dir)) dirs.add(dir);
  }
  for (const dir of [...dirs].sort((a, b) => b.length - a.length)) {
    const folder = path.join(root, dir);
    if (!(await files.readdir(folder)).length) await files.rmdir(folder);
  }
}

async function dirRegularBytes(dir: string): Promise<number> {
  let total = 0;
  try {
    const stack = [dir];
    while (stack.length > 0) {
      const current = stack.pop()!;
      let entries: fs.Dirent[];
      try {
        entries = await files.readdir(current, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const entry of entries) {
        if (entry.isSymbolicLink()) continue;
        const full = path.join(current, entry.name);
        if (entry.isDirectory()) {
          stack.push(full);
        } else if (entry.isFile()) {
          try {
            total += (await files.stat(full)).size;
          } catch {
            // ignore transient files
          }
        }
      }
    }
  } catch {
    return 0;
  }
  return total;
}

export class PluginStorage {
  readonly config: string;
  directory: string;

  constructor(readonly defaultDirectory: string) {
    this.config = defaultDirectory + '.location.json';
    let loaded = defaultDirectory;
    if (fs.existsSync(this.config)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(this.config, 'utf8')) as unknown;
        if (parsed && typeof parsed === 'object' && typeof (parsed as { directory?: unknown }).directory === 'string') {
          loaded = (parsed as { directory: string }).directory;
        }
      } catch {
        // Corrupted location config falls back to defaultDirectory rather than crashing startup.
        loaded = defaultDirectory;
      }
    }
    this.directory = loaded;
    if (!path.isAbsolute(this.directory)) throw new Error('插件资源目录必须为绝对路径');
  }

  async info(): Promise<PluginStorageInfo> {
    const info: PluginStorageInfo = {
      directory: this.directory, defaultDirectory: this.defaultDirectory,
      pluginBytes: 0, runtimeBytes: 0, modelBytes: 0, totalBytes: 0,
    };
    if (this.directory === this.defaultDirectory && !fs.existsSync(this.directory)) return info;
    for (const item of await resources(this.directory)) {
      info[item.group] += item.size;
      info.totalBytes += item.size;
    }
    const wxRuntimeBytes = await dirRegularBytes(path.join(this.directory, 'speech', 'whisperx-runtime'));
    info.runtimeBytes += wxRuntimeBytes;
    info.totalBytes += wxRuntimeBytes;
    return info;
  }

  async move(
    input: string | null, signal: AbortSignal,
    progress: (percent: number) => void,
    beforeSwitch: (target: string) => void,
    activate: (target: string) => void,
  ): Promise<{ warning?: string }> {
    const raw = input === null ? this.defaultDirectory : input.trim();
    if (!path.isAbsolute(raw)) throw new Error('请填写完整的插件与模型目录路径');
    const target = path.resolve(raw);
    const source = this.directory;
    if (contains(source, target) || contains(target, source) || target === path.parse(target).root) {
      throw new Error('请选择独立目录，新旧目录不能相同或互相包含');
    }
    if (source === this.defaultDirectory) await files.mkdir(source, { recursive: true });
    await files.mkdir(target, { recursive: true });
    const from = await files.realpath(source);
    const to = await files.realpath(target);
    if (contains(from, to) || contains(to, from) || (await files.lstat(target)).isSymbolicLink()) {
      throw new Error('新旧目录不能重叠或通过链接指向同一位置');
    }
    for (const entry of await files.readdir(target, { withFileTypes: true })) {
      // An uninstall may have left an empty installed/ or speech/ in the original location.
      if (entry.isDirectory() && ['installed', 'speech'].includes(entry.name) &&
          !(await files.readdir(path.join(target, entry.name))).length) continue;
      throw new Error('目标目录已有文件，请选择空目录或新建文件夹');
    }
    const items = await resources(source);
    if (!items.length) {
      const probe = await files.mkdtemp(path.join(target, '.shelf-write-'));
      await files.rmdir(probe);
    }
    const total = items.reduce((sum, item) => sum + item.size, 0);
    const disk = await files.statfs(target);
    if (total > disk.bavail * disk.bsize) throw new Error('目标磁盘剩余空间不足');
    const copied: string[] = [];
    let bytes = 0;
    let previous = -1;
    const advance = (length: number) => {
      bytes += length;
      const percent = Math.min(99, Math.floor(bytes * 100 / (2 * total)));
      if (percent !== previous) {
        previous = percent;
        progress(percent);
      }
    };
    try {
      for (const item of items) {
        signal.throwIfAborted();
        const dest = path.join(target, item.relative);
        await files.mkdir(path.dirname(dest), { recursive: true });
        const output = await files.open(dest, 'wx');
        copied.push(item.relative);
        const original = createHash('sha256');
        const check = createHash('sha256');
        const stream = fs.createReadStream(path.join(source, item.relative));
        stream.on('data', chunk => { original.update(chunk); advance(chunk.length); });
        await pipeline(stream, output.createWriteStream(), { signal });
        for await (const chunk of fs.createReadStream(dest, { signal })) {
          check.update(chunk);
          advance(chunk.length);
        }
        if (!original.digest().equals(check.digest())) throw new Error('迁移校验失败：' + item.relative);
      }
      signal.throwIfAborted();
      beforeSwitch(target);
      fs.writeFileSync(this.config + '.tmp', JSON.stringify({ directory: target }), 'utf8');
      fs.renameSync(this.config + '.tmp', this.config);
    } catch (error) {
      await removeCopies(target, copied);
      throw signal.aborted ? signal.reason : error;
    }
    this.directory = target;
    activate(target);
    try {
      await removeCopies(source, copied);
      return {};
    } catch (error) {
      return { warning: '已切换到新目录，部分旧副本未清理。请检查 ' + source + '（' + (error as Error).message + '）' };
    }
  }
}
