import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs, { promises as files } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import type { MediaTools, RuntimePackage, PluginState, VideoOptions } from '../shared/plugins';
import { PluginRegistry, readCatalog, type InstallConfirmation } from './pluginRegistry';
import bundled from './plugins.json';
import { VideoQueue } from './videoQueue';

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

function toolPaths(ffmpegPath: string): MediaTools {
  return { ffmpegPath, ffprobePath: path.join(path.dirname(ffmpegPath), 'ffprobe.exe') };
}

async function verifyTools(ffmpegPath: string) {
  const paths = toolPaths(ffmpegPath);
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
  private runtimePackage = readPackage(bundled);
  private runtime: RuntimeInstallation | null = null;
  private operation: PluginState['operation'] = null;
  private controller?: AbortController;
  private pending?: Promise<unknown>;
  private readonly statePath: string;
  private readonly registry: PluginRegistry;
  private migratedRuntime = false;
  private runtimeError?: string;

  constructor(
    private readonly root: string,
    private readonly notify: () => void,
    private readonly request: (url: string, signal: AbortSignal) => Promise<Response>,
    private readonly localCatalog?: string,
    private readonly runtimeUsers: () => string[] = () => [],
  ) {
    this.registry = new PluginRegistry(root);
    this.statePath = path.join(root, 'ffmpeg.json');
  }

  async initialize() {
    if (!fs.existsSync(this.statePath)) return;
    try {
      const record: RuntimeInstallation = JSON.parse(await files.readFile(this.statePath, 'utf8'));
      if (typeof record.enabled !== 'boolean' || typeof record.managed !== 'boolean' ||
          typeof record.version !== 'string' || !path.isAbsolute(record.ffmpegPath) ||
          path.basename(record.ffmpegPath).toLowerCase() !== 'ffmpeg.exe') {
        throw new Error('ffmpeg.json 中的运行库记录无效');
      }
      this.runtime = record;
      if (this.runtime.enabled) await verifyTools(this.runtime.ffmpegPath);
      if (!this.runtime.format) {
        await this.save(this.runtime);
        this.migratedRuntime = true;
      }
    } catch (err) {
      this.runtimeError = `无法加载 FFmpeg 运行库：${(err as Error).message}`;
    }
  }

  get tools() {
    return this.runtime?.enabled && !this.runtimeError ? toolPaths(this.runtime.ffmpegPath) : undefined;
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
      migratedRuntime: this.migratedRuntime, operation: this.operation, jobs: this.queue.jobs,
      localCatalog: Boolean(this.localCatalog),
      runtimeUpdateAvailable: Boolean(this.runtime?.managed && this.runtimePackage.sha256 !== this.runtime.digest &&
        this.runtimePackage.version.localeCompare(this.runtime.version, 'en', { numeric: true }) > 0),
    };
  }

  private progress(label: string, progress: number | null = null) {
    this.operation = { label, progress };
    this.notify();
  }

  private async manage<T>(label: string, work: (signal: AbortSignal) => Promise<T>) {
    if (this.operation) throw new Error('请先等待当前插件操作结束');
    this.controller = new AbortController();
    this.progress(label);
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
    this.controller?.abort(new Error('已取消安装'));
  }

  private async readRepository(relative: string, signal: AbortSignal) {
    if (this.localCatalog) return files.readFile(path.join(path.dirname(this.localCatalog), relative), { signal });
    const response = await this.request(repositoryUrl + relative, AbortSignal.any([signal, AbortSignal.timeout(20000)]));
    if (!response.ok) throw new Error(`读取 ${relative} 失败（HTTP ${response.status}）`);
    return Buffer.from(await response.arrayBuffer());
  }

  async check() {
    await this.manage('正在检查更新', async (signal) => {
      const runtime = readPackage(JSON.parse((await this.readRepository('plugins.json', signal)).toString('utf8')));
      const catalog = readCatalog(JSON.parse((await this.readRepository('catalog-v1.json', signal)).toString('utf8')));
      this.registry.catalog = catalog;
      this.runtimePackage = runtime;
    });
  }

  private requireIdle(id: string) {
    if (this.queue.jobs.some(job => job.pluginId === id && (job.status === 'queued' || job.status === 'running'))) {
      throw new Error('请先取消该插件的任务或等待处理完成');
    }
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

  private async save(next: RuntimeInstallation | null) {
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
    this.runtimeError = undefined;
    this.migratedRuntime = false;
    this.notify();
    // Never remove a user-selected program or its parent directory.
    if (old?.managed && old.digest && old.digest !== next?.digest) {
      await files.rm(this.packageDir(old.digest), { recursive: true, force: true });
    }
  }

  async linkRuntime(ffmpegPath: string) {
    this.requireRuntimeIdle();
    await this.manage('检测本机程序', async () => {
      if (path.basename(ffmpegPath).toLowerCase() !== 'ffmpeg.exe') throw new Error('请选择 ffmpeg.exe');
      const version = await verifyTools(ffmpegPath);
      await this.save({ managed: false, enabled: true, version, ffmpegPath });
    });
  }

  async enableRuntime() {
    await this.manage('正在检测运行库', async () => {
      if (!this.runtime) throw new Error('请先安装 FFmpeg');
      await verifyTools(this.runtime.ffmpegPath);
      await this.save({ ...this.runtime, enabled: true });
    });
  }

  async removeRuntime() {
    await this.manage('正在移除运行库', () => this.save(null));
  }

  async installRuntime(archive?: string) {
    this.requireRuntimeIdle();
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
          await verifyTools(ffmpegPath);
          signal.throwIfAborted();
          await this.save({
            digest: pkg.sha256, managed: true, version: pkg.version,
            ffmpegPath, enabled: this.runtime?.enabled ?? true,
          });
        } finally {
          if (this.runtime?.digest !== pkg.sha256) await files.rm(target, { recursive: true, force: true });
        }
      } finally {
        await files.rm(stage, { recursive: true, force: true });
      }
    });
  }
}
