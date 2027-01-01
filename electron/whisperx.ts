import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs, { promises as files } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import type { SpeechOptions, WhisperXInfo, WhisperXVariant } from '../shared/plugins';

const run = promisify(execFile);

export const WHISPERX_JA_ALIGN_MODEL = 'jonatasgrosman/wav2vec2-large-xlsr-53-japanese';
const UV_RELEASE_BASE = 'https://github.com/astral-sh/uv/releases/latest/download';
const PYTORCH_CUDA_INDEX = 'https://download.pytorch.org/whl/cu124';
const PYTORCH_CPU_INDEX = 'https://download.pytorch.org/whl/cpu';

export interface UvAssetSpec {
  archiveName: string;
  url: string;
  sha256Url: string;
  extractEntry: string;
  binaryName: string;
}

export function uvReleaseAsset(
  platform: NodeJS.Platform = process.platform,
  arch: string = process.arch,
): UvAssetSpec {
  const key = `${platform}-${arch}`;
  const table: Record<string, { archiveName: string; extractEntry: string; binaryName: string }> = {
    'win32-x64': {
      archiveName: 'uv-x86_64-pc-windows-msvc.zip',
      extractEntry: 'uv.exe',
      binaryName: 'uv.exe',
    },
    'win32-arm64': {
      archiveName: 'uv-aarch64-pc-windows-msvc.zip',
      extractEntry: 'uv.exe',
      binaryName: 'uv.exe',
    },
    'darwin-arm64': {
      archiveName: 'uv-aarch64-apple-darwin.tar.gz',
      extractEntry: 'uv-aarch64-apple-darwin/uv',
      binaryName: 'uv',
    },
    'darwin-x64': {
      archiveName: 'uv-x86_64-apple-darwin.tar.gz',
      extractEntry: 'uv-x86_64-apple-darwin/uv',
      binaryName: 'uv',
    },
    'linux-x64': {
      archiveName: 'uv-x86_64-unknown-linux-gnu.tar.gz',
      extractEntry: 'uv-x86_64-unknown-linux-gnu/uv',
      binaryName: 'uv',
    },
    'linux-arm64': {
      archiveName: 'uv-aarch64-unknown-linux-gnu.tar.gz',
      extractEntry: 'uv-aarch64-unknown-linux-gnu/uv',
      binaryName: 'uv',
    },
  };
  const item = table[key];
  if (!item) {
    throw new Error(`暂不支持在当前平台（${key}）一键安装 WhisperX 运行环境`);
  }
  return {
    ...item,
    url: `${UV_RELEASE_BASE}/${item.archiveName}`,
    sha256Url: `${UV_RELEASE_BASE}/${item.archiveName}.sha256`,
  };
}

export function isPythonExecutable(filePath: string): boolean {
  const base = (filePath.split(/[\\/]/).pop() ?? '').toLowerCase();
  return /^python(\d+(\.\d+)?)?(\.exe)?$/.test(base);
}

export function normalizeWhisperXModel(model: string): string {
  if (model === 'large-v3-turbo-q5_0') return 'large-v3-turbo';
  return model;
}

export interface WhisperXArgsInput {
  viaPython: boolean;
  audioFile: string;
  model: string;
  outputDir: string;
  cacheDir: string;
  device: 'cuda' | 'cpu';
  language: SpeechOptions['language'];
}

export function buildWhisperXArgs(input: WhisperXArgsInput): string[] {
  const model = normalizeWhisperXModel(input.model);
  const computeType = input.device === 'cuda' ? 'float16' : 'int8';
  const batchSize = input.device === 'cuda' ? '8' : '4';
  return [
    ...(input.viaPython ? ['-m', 'whisperx'] : []),
    input.audioFile,
    '--model', model,
    '--output_dir', input.outputDir,
    '--output_format', 'srt',
    '--device', input.device,
    '--compute_type', computeType,
    '--batch_size', batchSize,
    '--model_dir', input.cacheDir,
    '--print_progress', 'True',
    ...(input.language !== 'auto' ? ['--language', input.language] : []),
    ...(input.language === 'ja' ? ['--align_model', WHISPERX_JA_ALIGN_MODEL] : []),
  ];
}

export interface WhisperXProgressUpdate {
  stage?: string;
  percent?: number;
}

export function parseWhisperXProgress(chunk: string): WhisperXProgressUpdate | null {
  let stage: string | undefined;
  let percent: number | undefined;
  if (/performing\s+alignment/i.test(chunk)) {
    stage = 'wav2vec2 对齐时间轴';
  } else if (/performing\s+transcription/i.test(chunk)) {
    stage = 'WhisperX 识别对白';
  }
  const progressMatch = /Progress:\s*([0-9]+(?:\.[0-9]+)?)%/i.exec(chunk);
  if (progressMatch) {
    const raw = Math.round(Number(progressMatch[1]));
    if (Number.isFinite(raw)) percent = Math.max(0, Math.min(99, raw));
  }
  if (stage === undefined && percent === undefined) return null;
  return { stage, percent };
}

function findOnPath(names: string[]): string | null {
  const dirs = (process.env.PATH ?? '').split(path.delimiter).filter(dir => path.isAbsolute(dir));
  for (const name of names) {
    for (const dir of dirs) {
      const candidate = path.join(dir, name);
      if (fs.existsSync(candidate)) return candidate;
    }
  }
  return null;
}

async function verifyWhisperXExecutable(executablePath: string, viaPython: boolean): Promise<void> {
  if (!path.isAbsolute(executablePath) || !fs.existsSync(executablePath)) {
    throw new Error(`找不到可执行文件：${executablePath}`);
  }
  const args = viaPython ? ['-m', 'whisperx', '--help'] : ['--help'];
  const { stdout, stderr } = await run(executablePath, args, {
    windowsHide: true,
    timeout: 20000,
    maxBuffer: 4 * 1024 * 1024,
    env: { ...process.env, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8' },
  });
  const combined = `${stdout}\n${stderr}`;
  if (!/whisperx|--align_model|--compute_type/i.test(combined)) {
    throw new Error('所选程序不是有效的 WhisperX CLI 或未安装 whisperx 模块');
  }
}

function runCommand(
  executable: string,
  args: string[],
  options: { cwd?: string; env?: NodeJS.ProcessEnv; signal: AbortSignal },
  onOutput?: (text: string) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = execFile(
      executable,
      args,
      {
        cwd: options.cwd,
        env: options.env,
        windowsHide: true,
        signal: options.signal,
        maxBuffer: 32 * 1024 * 1024,
      },
      (error, stdout, stderr) => {
        if (!error) return resolve();
        if (options.signal.aborted) return reject(options.signal.reason ?? error);
        const detail = `${stderr}\n${stdout}`.trim().slice(-600);
        reject(new Error(detail || error.message));
      },
    );
    if (onOutput) {
      child.stdout?.on('data', chunk => onOutput(String(chunk)));
      child.stderr?.on('data', chunk => onOutput(String(chunk)));
    }
  });
}

function tarBinary(): string {
  return process.platform === 'win32'
    ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe')
    : 'tar';
}

interface ManagedMeta {
  variant: WhisperXVariant;
  pythonVersion: string;
  installedAt: string;
}

export class WhisperXRuntime {
  private readonly configPath: string;
  private customPath = '';
  private cached: WhisperXInfo;

  constructor(
    userDataDir: string,
    private readonly getCacheDir: () => string,
    private readonly verifier: (executablePath: string, viaPython: boolean) => Promise<void> = verifyWhisperXExecutable,
  ) {
    this.configPath = path.join(userDataDir, 'whisperx.json');
    this.customPath = this.readCustomPath();
    this.cached = {
      available: false,
      source: 'none',
      managed: false,
      executablePath: '',
      customPath: this.customPath,
      viaPython: false,
      cacheDir: '',
    };
  }

  private getRuntimeDir(): string {
    return path.join(path.dirname(this.getCacheDir()), 'whisperx-runtime');
  }

  private getManagedVenvDir(): string {
    return path.join(this.getRuntimeDir(), 'venv');
  }

  private getManagedWhisperXPath(): string {
    const venv = this.getManagedVenvDir();
    return process.platform === 'win32'
      ? path.join(venv, 'Scripts', 'whisperx.exe')
      : path.join(venv, 'bin', 'whisperx');
  }

  private getManagedPythonPath(): string {
    const venv = this.getManagedVenvDir();
    return process.platform === 'win32'
      ? path.join(venv, 'Scripts', 'python.exe')
      : path.join(venv, 'bin', 'python');
  }

  private getManagedMetaPath(): string {
    return path.join(this.getRuntimeDir(), 'meta.json');
  }

  private readManagedMeta(): ManagedMeta | null {
    try {
      const metaPath = this.getManagedMetaPath();
      if (!fs.existsSync(metaPath)) return null;
      const raw = JSON.parse(fs.readFileSync(metaPath, 'utf8')) as Partial<ManagedMeta>;
      if (raw.variant === 'cuda' || raw.variant === 'cpu') {
        return {
          variant: raw.variant,
          pythonVersion: typeof raw.pythonVersion === 'string' ? raw.pythonVersion : '3.11',
          installedAt: typeof raw.installedAt === 'string' ? raw.installedAt : '',
        };
      }
      return null;
    } catch {
      return null;
    }
  }

  private readCustomPath(): string {
    try {
      if (!fs.existsSync(this.configPath)) return '';
      const raw = JSON.parse(fs.readFileSync(this.configPath, 'utf8')) as { path?: unknown };
      return typeof raw.path === 'string' ? raw.path.trim() : '';
    } catch {
      return '';
    }
  }

  private writeCustomPath(next: string): void {
    const trimmed = next.trim();
    if (!trimmed) {
      if (fs.existsSync(this.configPath)) fs.unlinkSync(this.configPath);
      this.customPath = '';
      return;
    }
    fs.mkdirSync(path.dirname(this.configPath), { recursive: true });
    const tmp = `${this.configPath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ path: trimmed }), 'utf8');
    fs.renameSync(tmp, this.configPath);
    this.customPath = trimmed;
  }

  info(): WhisperXInfo {
    const managedInstalled = fs.existsSync(this.getManagedWhisperXPath());
    const meta = managedInstalled ? this.readManagedMeta() : null;
    return {
      ...this.cached,
      managed: managedInstalled,
      variant: this.cached.variant ?? meta?.variant,
      cacheDir: this.getCacheDir(),
    };
  }

  async detect(): Promise<WhisperXInfo> {
    const cacheDir = this.getCacheDir();
    const managedExe = this.getManagedWhisperXPath();
    const managedInstalled = fs.existsSync(managedExe);
    const meta = managedInstalled ? this.readManagedMeta() : null;

    if (this.customPath) {
      const viaPython = isPythonExecutable(this.customPath);
      try {
        await this.verifier(this.customPath, viaPython);
        this.cached = {
          available: true,
          source: 'custom',
          managed: managedInstalled,
          variant: meta?.variant,
          executablePath: this.customPath,
          customPath: this.customPath,
          viaPython,
          cacheDir,
        };
      } catch (err) {
        this.cached = {
          available: false,
          source: 'custom',
          managed: managedInstalled,
          variant: meta?.variant,
          executablePath: this.customPath,
          customPath: this.customPath,
          viaPython,
          cacheDir,
          error: (err as Error).message,
        };
      }
      return this.info();
    }

    if (managedInstalled) {
      try {
        await this.verifier(managedExe, false);
        this.cached = {
          available: true,
          source: 'managed',
          managed: true,
          variant: meta?.variant,
          executablePath: managedExe,
          customPath: '',
          viaPython: false,
          cacheDir,
        };
        return this.info();
      } catch (err) {
        this.cached = {
          available: false,
          source: 'managed',
          managed: true,
          variant: meta?.variant,
          executablePath: managedExe,
          customPath: '',
          viaPython: false,
          cacheDir,
          error: `托管 WhisperX 环境校验失败：${(err as Error).message}`,
        };
        return this.info();
      }
    }

    const cliNames = process.platform === 'win32' ? ['whisperx.exe', 'whisperx.cmd'] : ['whisperx'];
    const cli = findOnPath(cliNames);
    if (cli) {
      try {
        await this.verifier(cli, false);
        this.cached = {
          available: true,
          source: 'system',
          managed: false,
          executablePath: cli,
          customPath: '',
          viaPython: false,
          cacheDir,
        };
        return this.info();
      } catch {
        // Fall through to python -m whisperx
      }
    }

    const pyNames = process.platform === 'win32' ? ['python.exe', 'python3.exe'] : ['python3', 'python'];
    const py = findOnPath(pyNames);
    if (py) {
      try {
        await this.verifier(py, true);
        this.cached = {
          available: true,
          source: 'system',
          managed: false,
          executablePath: py,
          customPath: '',
          viaPython: true,
          cacheDir,
        };
        return this.info();
      } catch {
        // Not installed in system python
      }
    }

    this.cached = {
      available: false,
      source: 'none',
      managed: false,
      executablePath: '',
      customPath: '',
      viaPython: false,
      cacheDir,
    };
    return this.info();
  }

  async setCustomPath(rawPath: string | null): Promise<WhisperXInfo> {
    const cleaned = (rawPath ?? '').trim().replace(/^["']|["']$/g, '');
    if (!cleaned) {
      this.writeCustomPath('');
      return this.detect();
    }
    if (!path.isAbsolute(cleaned)) {
      throw new Error('请填写 whisperx 或 python 可执行文件的完整路径');
    }
    const viaPython = isPythonExecutable(cleaned);
    await this.verifier(cleaned, viaPython);
    this.writeCustomPath(cleaned);
    const managedInstalled = fs.existsSync(this.getManagedWhisperXPath());
    const meta = managedInstalled ? this.readManagedMeta() : null;
    this.cached = {
      available: true,
      source: 'custom',
      managed: managedInstalled,
      variant: meta?.variant,
      executablePath: cleaned,
      customPath: cleaned,
      viaPython,
      cacheDir: this.getCacheDir(),
    };
    return this.info();
  }

  async install(
    variant: WhisperXVariant,
    signal: AbortSignal,
    progress: (label: string, percent: number | null) => void,
    request: (url: string, signal: AbortSignal) => Promise<Response>,
    proxyUrl = '',
  ): Promise<WhisperXInfo> {
    if (variant === 'cuda' && process.platform === 'darwin') {
      throw new Error('macOS 不支持 NVIDIA CUDA，请选择 CPU 版本安装');
    }
    const asset = uvReleaseAsset();
    const runtimeDir = this.getRuntimeDir();
    const uvPath = path.join(runtimeDir, asset.binaryName);
    const pythonDir = path.join(runtimeDir, 'python');
    const uvCacheDir = path.join(runtimeDir, 'uv-cache');
    const venvDir = this.getManagedVenvDir();

    await files.mkdir(runtimeDir, { recursive: true });
    const stage = await files.mkdtemp(path.join(runtimeDir, '.install-'));

    try {
      // 1. Ensure managed uv binary
      if (!fs.existsSync(uvPath)) {
        progress('下载运行环境管理工具 uv', 2);
        const shaResp = await request(asset.sha256Url, AbortSignal.any([signal, AbortSignal.timeout(60000)]));
        if (!shaResp.ok) throw new Error(`读取 uv 校验信息失败（HTTP ${shaResp.status}）`);
        const shaText = (await shaResp.text()).trim();
        const expectedSha = /^([a-f0-9]{64})/i.exec(shaText)?.[1]?.toLowerCase();
        if (!expectedSha) throw new Error('uv SHA-256 校验文件内容无效');

        const archivePath = path.join(stage, asset.archiveName);
        const resp = await request(asset.url, AbortSignal.any([signal, AbortSignal.timeout(600000)]));
        if (!resp.ok || !resp.body) throw new Error(`下载 uv 失败（HTTP ${resp.status}）`);
        const contentLength = Number(resp.headers.get('content-length') || 0);
        const hash = createHash('sha256');
        const handle = await files.open(archivePath, 'wx');
        let received = 0;
        try {
          const reader = resp.body.getReader();
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            received += value.length;
            hash.update(value);
            await handle.writeFile(value);
            if (contentLength > 0) {
              const pct = 2 + Math.min(12, Math.floor((received / contentLength) * 12));
              progress('下载运行环境管理工具 uv', pct);
            }
          }
        } finally {
          await handle.close();
        }
        if (hash.digest('hex') !== expectedSha) {
          throw new Error('uv 安装包 SHA-256 校验失败');
        }
        progress('解压 uv', 15);
        const extractDir = path.join(stage, 'uv-extract');
        await files.mkdir(extractDir, { recursive: true });
        await runCommand(tarBinary(), ['-xf', archivePath, '-C', extractDir], { signal });
        const extractedBin = path.join(extractDir, asset.extractEntry);
        if (!fs.existsSync(extractedBin)) {
          throw new Error('解压 uv 后未找到可执行文件');
        }
        await files.copyFile(extractedBin, uvPath);
        if (process.platform !== 'win32') await files.chmod(uvPath, 0o755);
      }

      const uvEnv: NodeJS.ProcessEnv = {
        ...process.env,
        PYTHONUTF8: '1',
        PYTHONIOENCODING: 'utf-8',
        UV_PYTHON_INSTALL_DIR: pythonDir,
        UV_PYTHON_PREFERENCE: 'only-managed',
        UV_CACHE_DIR: uvCacheDir,
        ...(proxyUrl
          ? { HTTP_PROXY: proxyUrl, HTTPS_PROXY: proxyUrl, ALL_PROXY: proxyUrl }
          : {}),
      };

      // 2. Install isolated portable Python 3.11
      progress('下载独立 Python 3.11 运行时', 20);
      await runCommand(uvPath, ['python', 'install', '3.11'], { cwd: runtimeDir, env: uvEnv, signal });

      // 3. Create isolated venv
      progress('创建 WhisperX 隔离环境', 32);
      await runCommand(uvPath, ['venv', venvDir, '--python', '3.11', '--clear'], { cwd: runtimeDir, env: uvEnv, signal });

      // 4. Install PyTorch + WhisperX
      const venvPython = this.getManagedPythonPath();
      const torchIndex = variant === 'cuda'
        ? PYTORCH_CUDA_INDEX
        : process.platform === 'darwin'
          ? null
          : PYTORCH_CPU_INDEX;

      if (torchIndex) {
        progress(
          variant === 'cuda' ? '安装 PyTorch CUDA 加速库（体积较大，请耐心等待）' : '安装 PyTorch CPU 运行库',
          42,
        );
        await runCommand(
          uvPath,
          ['pip', 'install', '--python', venvPython, 'torch', 'torchaudio', '--index-url', torchIndex],
          { cwd: runtimeDir, env: uvEnv, signal },
        );
      }

      progress('安装 WhisperX 及对齐依赖', 72);
      const wxInstallArgs = [
        'pip', 'install', '--python', venvPython, 'whisperx',
        ...(torchIndex ? ['--extra-index-url', torchIndex, '--index-strategy', 'unsafe-best-match'] : []),
      ];
      await runCommand(uvPath, wxInstallArgs, { cwd: runtimeDir, env: uvEnv, signal });

      // 5. Verify installed executable
      progress('验证 WhisperX 运行环境', 94);
      const managedExe = this.getManagedWhisperXPath();
      await this.verifier(managedExe, false);

      const meta: ManagedMeta = {
        variant,
        pythonVersion: '3.11',
        installedAt: new Date().toISOString(),
      };
      await files.writeFile(this.getManagedMetaPath(), JSON.stringify(meta, null, 2), 'utf8');

      // Clear temporary uv package cache to save 1-2GB disk space
      progress('清理临时安装包缓存', 98);
      await files.rm(uvCacheDir, { recursive: true, force: true }).catch(() => {});

      // Switch away from any previous custom path so managed runtime takes effect immediately
      this.writeCustomPath('');
      this.cached = {
        available: true,
        source: 'managed',
        managed: true,
        variant,
        executablePath: managedExe,
        customPath: '',
        viaPython: false,
        cacheDir: this.getCacheDir(),
      };
      progress('WhisperX 安装完成', 100);
      return this.info();
    } catch (err) {
      // Remove partial venv so we never leave a broken managed installation
      await files.rm(venvDir, { recursive: true, force: true }).catch(() => {});
      await files.rm(this.getManagedMetaPath(), { force: true }).catch(() => {});
      throw err;
    } finally {
      await files.rm(stage, { recursive: true, force: true }).catch(() => {});
    }
  }

  async uninstall(): Promise<WhisperXInfo> {
    await files.rm(this.getRuntimeDir(), { recursive: true, force: true });
    return this.detect();
  }

  async resolve(): Promise<{ executablePath: string; viaPython: boolean; cacheDir: string }> {
    const current = this.cached.available ? this.info() : await this.detect();
    if (!current.available || !current.executablePath) {
      throw new Error(
        current.error
          ? `WhisperX 不可用：${current.error}`
          : '未检测到 WhisperX。请在「AI 字幕」或「管理模型」中一键安装 WhisperX 运行环境，或指定已有程序路径。',
      );
    }
    return {
      executablePath: current.executablePath,
      viaPython: current.viaPython,
      cacheDir: current.cacheDir,
    };
  }
}
