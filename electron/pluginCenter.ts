import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs, { promises as files } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import type { MediaTools, PluginPackage, PluginState } from '../shared/plugins';
import bundled from './plugins.json';
import { VideoQueue } from './videoQueue';

const run = promisify(execFile);
const catalogUrl = 'https://raw.githubusercontent.com/kangjian-haha/jav-shelf-plugins/main/plugins.json';
type Installation = NonNullable<PluginState['installed']> & { digest?: string };

function readPackage(catalog: typeof bundled): PluginPackage {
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
  private catalog = readPackage(bundled);
  private installed: Installation | null = null;
  private operation: PluginState['operation'] = null;
  private controller?: AbortController;
  private pending?: Promise<void>;
  private readonly statePath: string;

  constructor(
    private readonly root: string,
    private readonly notify: () => void,
    private readonly request: (url: string, signal: AbortSignal) => Promise<Response>,
    private readonly localCatalog?: string,
  ) {
    this.statePath = path.join(root, 'ffmpeg.json');
    if (fs.existsSync(this.statePath)) {
      this.installed = JSON.parse(fs.readFileSync(this.statePath, 'utf8'));
    }
  }

  get tools() {
    return this.installed?.enabled ? toolPaths(this.installed.ffmpegPath) : undefined;
  }

  get busy() {
    return Boolean(this.operation) || this.queue.busy;
  }

  async stop() {
    this.cancelInstall();
    // The original invocation reports the install error. Wait for its file cleanup on exit.
    await Promise.allSettled([this.pending, this.queue.stop()]);
  }

  state(): PluginState {
    return {
      catalog: this.catalog, installed: this.installed, operation: this.operation, jobs: this.queue.jobs,
      localCatalog: Boolean(this.localCatalog),
      updateAvailable: Boolean(this.installed?.managed && this.catalog.sha256 !== this.installed.digest &&
        this.catalog.version.localeCompare(this.installed.version, 'en', { numeric: true }) > 0),
    };
  }

  private progress(label: string, progress: number | null = null) {
    this.operation = { label, progress };
    this.notify();
  }

  private async manage(label: string, work: (signal: AbortSignal) => Promise<void>) {
    if (this.busy) throw new Error('请先等待当前操作结束，或取消正在进行的任务');
    this.controller = new AbortController();
    this.progress(label);
    try {
      this.pending = work(this.controller.signal);
      await this.pending;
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

  async check() {
    await this.manage('正在检查更新', async (signal) => {
      let data;
      if (this.localCatalog) {
        data = JSON.parse(await files.readFile(this.localCatalog, 'utf8'));
      } else {
        const response = await this.request(catalogUrl, AbortSignal.any([signal, AbortSignal.timeout(20000)]));
        if (!response.ok) throw new Error(`读取插件清单失败（HTTP ${response.status}）`);
        data = await response.json();
      }
      this.catalog = readPackage(data);
    });
  }

  private packageDir(digest: string) {
    if (!/^[a-f0-9]{64}$/.test(digest)) throw new Error('插件安装记录无效');
    return path.join(this.root, `ffmpeg-${digest}`);
  }

  private async save(next: Installation | null) {
    const old = this.installed;
    if (next) {
      await files.mkdir(this.root, { recursive: true });
      await files.writeFile(this.statePath + '.tmp', JSON.stringify(next), 'utf8');
      await files.rename(this.statePath + '.tmp', this.statePath);
    } else {
      await files.unlink(this.statePath);
    }
    this.installed = next;
    // Never remove a user-selected program or its parent directory.
    if (old?.managed && old.digest && old.digest !== next?.digest) {
      await files.rm(this.packageDir(old.digest), { recursive: true, force: true });
    }
  }

  async link(ffmpegPath: string) {
    await this.manage('检测本机程序', async () => {
      if (path.basename(ffmpegPath).toLowerCase() !== 'ffmpeg.exe') throw new Error('请选择 ffmpeg.exe');
      const version = await verifyTools(ffmpegPath);
      await this.save({ managed: false, enabled: true, version, ffmpegPath });
    });
  }

  async enable(enabled: boolean) {
    await this.manage(enabled ? '正在启用' : '正在停用', async () => {
      if (!this.installed) throw new Error('请先安装 FFmpeg');
      if (enabled) await verifyTools(this.installed.ffmpegPath);
      await this.save({ ...this.installed, enabled });
    });
  }

  async uninstall() {
    await this.manage('正在移除', () => this.save(null));
  }

  async install(archive?: string) {
    await this.manage('准备安装', async (signal) => {
      const pkg = this.catalog;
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
            ffmpegPath, enabled: this.installed?.enabled ?? true,
          });
        } finally {
          if (this.installed?.digest !== pkg.sha256) await files.rm(target, { recursive: true, force: true });
        }
      } finally {
        await files.rm(stage, { recursive: true, force: true });
      }
    });
  }
}
