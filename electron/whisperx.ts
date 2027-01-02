import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs, { promises as files } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import type {
  PluginOperation,
  SpeechOptions,
  WhisperXInfo,
  WhisperXMirror,
  WhisperXModelInfo,
  WhisperXVariant,
} from '../shared/plugins';

const run = promisify(execFile);

export const WHISPERX_JA_ALIGN_MODEL = 'jonatasgrosman/wav2vec2-large-xlsr-53-japanese';
export const WHISPERX_JA_ALIGN_SAFETENSORS_REVISION = 'refs/pr/5';
export const HF_MIRROR_ENDPOINT = 'https://hf-mirror.com';

export interface WhisperXModelSpec {
  id: string;
  label: string;
  repoId: string;
  kind: 'asr' | 'align';
  size: number;
  hint: string;
  requiredFiles: string[];
}

export const WHISPERX_MODELS: WhisperXModelSpec[] = [
  {
    id: 'large-v3-turbo',
    label: 'large-v3-turbo',
    repoId: 'mobiuslabsgmbh/faster-whisper-large-v3-turbo',
    kind: 'asr',
    size: 1_620_000_000,
    hint: '推荐 · 日语识别精度与速度均衡',
    requiredFiles: ['model.bin'],
  },
  {
    id: 'large-v3',
    label: 'large-v3',
    repoId: 'Systran/faster-whisper-large-v3',
    kind: 'asr',
    size: 3_090_000_000,
    hint: '高精度 · 建议 6GB+ 显存',
    requiredFiles: ['model.bin'],
  },
  {
    id: 'medium',
    label: 'medium',
    repoId: 'Systran/faster-whisper-medium',
    kind: 'asr',
    size: 1_530_000_000,
    hint: '中等模型 · 4GB 显存友好',
    requiredFiles: ['model.bin'],
  },
  {
    id: 'small',
    label: 'small',
    repoId: 'Systran/faster-whisper-small',
    kind: 'asr',
    size: 484_000_000,
    hint: '轻量模型 · 低显存 / CPU 可试',
    requiredFiles: ['model.bin'],
  },
  {
    id: 'base',
    label: 'base',
    repoId: 'Systran/faster-whisper-base',
    kind: 'asr',
    size: 145_000_000,
    hint: '快速试跑',
    requiredFiles: ['model.bin'],
  },
  {
    id: 'tiny',
    label: 'tiny',
    repoId: 'Systran/faster-whisper-tiny',
    kind: 'asr',
    size: 75_000_000,
    hint: '入门测试',
    requiredFiles: ['model.bin'],
  },
  {
    id: 'align-ja',
    label: '日语对齐模型 (wav2vec2)',
    repoId: WHISPERX_JA_ALIGN_MODEL,
    kind: 'align',
    size: 1_260_000_000,
    hint: '日语逐词时间轴对齐必备，提前下载后可离线识别',
    // transformers (torch>=2.6) refuses torch.load on pytorch_model.bin and fetches the
    // bot-converted model.safetensors from refs/pr/N at runtime, so it must be pre-downloaded.
    requiredFiles: ['model.safetensors'],
  },
];

export function hfRepoCacheFolderName(repoId: string): string {
  return `models--${repoId.replace(/\//g, '--')}`;
}

function hasCompleteHfSnapshot(repoDir: string, requiredFiles: string[]): boolean {
  try {
    // A file only appears in snapshots/<rev>/ after its blob finished downloading, so
    // stale `*.incomplete` blobs (e.g. model.safetensors from refs/pr/N that whisperx
    // tried and abandoned) must not mark a completed repo as not installed.
    const snapshotsDir = path.join(repoDir, 'snapshots');
    if (!fs.existsSync(snapshotsDir)) return false;
    const revisions = fs.readdirSync(snapshotsDir);
    for (const rev of revisions) {
      const revDir = path.join(snapshotsDir, rev);
      if (requiredFiles.some(file => fs.existsSync(path.join(revDir, file)))) {
        return true;
      }
    }
    return false;
  } catch {
    return false;
  }
}

export function nltkDataDir(cacheDir: string): string {
  return path.join(cacheDir, 'nltk_data');
}

export function hasNltkPunktTab(cacheDir: string): boolean {
  return fs.existsSync(path.join(nltkDataDir(cacheDir), 'tokenizers', 'punkt_tab'));
}

export function inspectWhisperXModels(cacheDir: string): WhisperXModelInfo[] {
  return WHISPERX_MODELS.map(spec => {
    const folder = hfRepoCacheFolderName(spec.repoId);
    const candidates = [path.join(cacheDir, folder), path.join(cacheDir, 'hub', folder)];
    let installed = false;
    let diskBytes = 0;
    for (const dir of candidates) {
      if (!fs.existsSync(dir)) continue;
      diskBytes += dirSizeBytes(dir);
      if (!installed && hasCompleteHfSnapshot(dir, spec.requiredFiles)) {
        installed = true;
      }
    }
    // whisperx alignment sentence-splits with nltk punkt_tab; without it the run fails at alignment.
    if (spec.kind === 'align' && !hasNltkPunktTab(cacheDir)) installed = false;
    return {
      id: spec.id,
      label: spec.label,
      repoId: spec.repoId,
      kind: spec.kind,
      size: spec.size,
      hint: spec.hint,
      installed,
      diskBytes,
    };
  });
}
const UV_RELEASE_BASE = 'https://github.com/astral-sh/uv/releases/latest/download';
export const PYTORCH_OFFICIAL_CUDA_INDEX = 'https://download.pytorch.org/whl/cu128';
export const PYTORCH_OFFICIAL_CPU_INDEX = 'https://download.pytorch.org/whl/cpu';
export const PYTORCH_MIRROR_CUDA_INDEX = 'https://mirrors.aliyun.com/pytorch-wheels/cu128/';
export const PYTORCH_MIRROR_CPU_INDEX = 'https://mirrors.aliyun.com/pytorch-wheels/cpu/';
export const PYPI_MIRROR_INDEX = 'https://pypi.tuna.tsinghua.edu.cn/simple';

const STALL_THRESHOLD_MS = 20_000;
const MAX_LOG_LINES = 30;

export type WhisperXProgressExtra = Partial<Omit<PluginOperation, 'label' | 'progress' | 'moving'>>;

export interface WhisperXIndexConfig {
  torchIndex: string | null;
  pypiIndex: string | null;
  sourceLabel: string;
}

export function resolveWhisperXIndexes(
  variant: WhisperXVariant,
  mirror: WhisperXMirror = 'mirror',
  platform: NodeJS.Platform = process.platform,
): WhisperXIndexConfig {
  if (mirror === 'mirror') {
    return {
      torchIndex:
        variant === 'cuda'
          ? PYTORCH_MIRROR_CUDA_INDEX
          : platform === 'darwin'
            ? null
            : PYTORCH_MIRROR_CPU_INDEX,
      pypiIndex: PYPI_MIRROR_INDEX,
      sourceLabel: '国内镜像（阿里云 + 清华源）',
    };
  }
  return {
    torchIndex:
      variant === 'cuda'
        ? PYTORCH_OFFICIAL_CUDA_INDEX
        : platform === 'darwin'
          ? null
          : PYTORCH_OFFICIAL_CPU_INDEX,
    pypiIndex: null,
    sourceLabel: '官方源（PyTorch / PyPI）',
  };
}

export function buildWhisperXInstallArgs(venvPython: string, indexes: WhisperXIndexConfig): string[] {
  if (!indexes.torchIndex) {
    return [
      'pip', 'install', '--python', venvPython, 'whisperx',
      ...(indexes.pypiIndex ? ['--index-url', indexes.pypiIndex] : []),
    ];
  }
  // IMPORTANT: In uv, --extra-index-url has HIGHER priority than --index-url (--default-index).
  // Putting torchIndex in --extra-index-url with unsafe-first-match ensures torch/torchaudio
  // resolve from torchIndex (+cu128/+cpu) matching whisperx's exact version constraints,
  // while non-PyTorch dependencies fall back to pypiIndex (or PyPI).
  return [
    'pip', 'install', '--python', venvPython, 'whisperx',
    '--extra-index-url', indexes.torchIndex,
    ...(indexes.pypiIndex ? ['--index-url', indexes.pypiIndex] : []),
    '--index-strategy', 'unsafe-first-match',
  ];
}

export interface ParsedUvLine {
  cleanLine: string;
  stepDetail?: string;
}

export function parseUvOutputLine(rawLine: string): ParsedUvLine | null {
  const cleanLine = rawLine
    // Strip ANSI CSI / OSC escape sequences
    .replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, '')
    .replace(/\u001b\][^\u0007]*\u0007/g, '')
    .trim();
  if (!cleanLine) return null;
  // Skip pure spinner / progress bar glyph noise
  if (/^[⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏━─=\-\s|>]+$/.test(cleanLine)) return null;

  let stepDetail: string | undefined;
  let m: RegExpExecArray | null;
  if ((m = /^Downloading\s+([^\s(]+)/i.exec(cleanLine))) {
    stepDetail = `正在下载 ${m[1]}`;
  } else if ((m = /^Downloaded\s+([^\s(]+)/i.exec(cleanLine))) {
    stepDetail = `已下载 ${m[1]}`;
  } else if ((m = /^Prepared\s+(\d+)\s+packages?/i.exec(cleanLine))) {
    stepDetail = `已准备 ${m[1]} 个依赖包`;
  } else if ((m = /^Installed\s+(\d+)\s+packages?/i.exec(cleanLine))) {
    stepDetail = `已安装 ${m[1]} 个依赖包`;
  } else if ((m = /^Resolved\s+(\d+)\s+packages?/i.exec(cleanLine))) {
    stepDetail = `已解析 ${m[1]} 个依赖包`;
  } else if ((m = /^Building\s+([^\s(]+)/i.exec(cleanLine))) {
    stepDetail = `正在构建 ${m[1]}`;
  } else if ((m = /^Installed\s+Python\s+(\S+)/i.exec(cleanLine))) {
    stepDetail = `已安装独立 Python ${m[1]}`;
  } else if ((m = /^Using\s+CPython\s+(\S+)/i.exec(cleanLine))) {
    stepDetail = `使用 Python ${m[1]}`;
  } else if ((m = /^Audited\s+(\d+)\s+packages?/i.exec(cleanLine))) {
    stepDetail = `已校验 ${m[1]} 个依赖包`;
  }
  return { cleanLine, stepDetail };
}

export function dirSizeBytes(dir: string): number {
  let total = 0;
  try {
    if (!fs.existsSync(dir)) return 0;
    const stack = [dir];
    while (stack.length > 0) {
      const current = stack.pop()!;
      let entries: fs.Dirent[];
      try {
        entries = fs.readdirSync(current, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const entry of entries) {
        const full = path.join(current, entry.name);
        if (entry.isDirectory()) {
          stack.push(full);
        } else if (entry.isFile()) {
          try {
            total += fs.statSync(full).size;
          } catch {
            // File may be transient/renamed by uv while downloading
          }
        }
      }
    }
  } catch {
    return 0;
  }
  return total;
}

export async function dirSizeBytesAsync(dir: string): Promise<number> {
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
        const full = path.join(current, entry.name);
        if (entry.isDirectory()) {
          stack.push(full);
        } else if (entry.isFile()) {
          try {
            total += (await files.stat(full)).size;
          } catch {
            // File may be transient/renamed while downloading
          }
        }
      }
    }
  } catch {
    return 0;
  }
  return total;
}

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
  const isCjk = input.language === 'ja' || input.language === 'zh';
  const maxLineWidth = isCjk ? '22' : '42';
  return [
    ...(input.viaPython ? ['-m', 'whisperx'] : []),
    input.audioFile,
    '--model', model,
    '--output_dir', input.outputDir,
    '--output_format', 'srt',
    '--device', input.device,
    '--compute_type', computeType,
    '--batch_size', batchSize,
    // Default chunk_size=30 merges up to 30s of speech into one giant block (especially for Japanese).
    // 8s chunks + single-line max_line_width keep cues concise and prevent half-screen walls of text.
    '--chunk_size', '8',
    '--max_line_width', maxLineWidth,
    '--max_line_count', '1',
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
    stage = WHISPERX_ALIGN_STAGE;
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

export const WHISPERX_ALIGN_STAGE = 'wav2vec2 对齐时间轴';
const TRANSCRIBE_SPAN = 70;

/** whisperx prints `Progress: 0-100%` once per stage; fold both stages into one monotonic bar. */
export function mapWhisperXStagePercent(stage: string | undefined, percent: number): number {
  const p = Math.max(0, Math.min(100, percent));
  const mapped = stage === WHISPERX_ALIGN_STAGE
    ? TRANSCRIBE_SPAN + (p * (99 - TRANSCRIBE_SPAN)) / 100
    : (p * TRANSCRIBE_SPAN) / 100;
  return Math.max(0, Math.min(99, Math.round(mapped)));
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
  if (process.platform === 'win32' && /\.(cmd|bat)$/i.test(executablePath)) {
    throw new Error('请直接选择 whisperx.exe 或 python.exe，不支持 .cmd / .bat 脚本');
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
  private cached: Omit<WhisperXInfo, 'models'>;
  private statsCache: { cacheDir: string; cachedBytes: number; models: WhisperXModelInfo[] } | null = null;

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

  private getUvCacheDir(): string {
    return path.join(this.getRuntimeDir(), 'uv-cache');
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

  invalidateStats(): void {
    this.statsCache = null;
  }

  info(): WhisperXInfo {
    const managedInstalled = fs.existsSync(this.getManagedWhisperXPath());
    const meta = managedInstalled ? this.readManagedMeta() : null;
    const cacheDir = this.getCacheDir();
    if (!this.statsCache || this.statsCache.cacheDir !== cacheDir) {
      this.statsCache = {
        cacheDir,
        cachedBytes: dirSizeBytes(this.getUvCacheDir()),
        models: inspectWhisperXModels(cacheDir),
      };
    }
    return {
      ...this.cached,
      managed: managedInstalled,
      variant: this.cached.variant ?? meta?.variant,
      cacheDir,
      cachedBytes: this.statsCache.cachedBytes,
      models: this.statsCache.models,
    };
  }

  async detect(): Promise<WhisperXInfo> {
    this.invalidateStats();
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

    const cliNames = process.platform === 'win32' ? ['whisperx.exe'] : ['whisperx'];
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
    progress: (label: string, percent: number | null, extra?: WhisperXProgressExtra) => void,
    request: (url: string, signal: AbortSignal) => Promise<Response>,
    proxyUrl = '',
    mirror: WhisperXMirror = 'mirror',
  ): Promise<WhisperXInfo> {
    if (variant === 'cuda' && process.platform === 'darwin') {
      throw new Error('macOS 不支持 NVIDIA CUDA，请选择 CPU 版本安装');
    }
    const asset = uvReleaseAsset();
    const indexes = resolveWhisperXIndexes(variant, mirror);
    const connLabel = proxyUrl ? `代理 ${proxyUrl}` : '直连';
    const netContext = `${indexes.sourceLabel} · ${connLabel}`;

    const runtimeDir = this.getRuntimeDir();
    const uvPath = path.join(runtimeDir, asset.binaryName);
    const pythonDir = path.join(runtimeDir, 'python');
    const uvCacheDir = this.getUvCacheDir();
    const venvDir = this.getManagedVenvDir();

    const logs: string[] = [];
    let lastStepDetail = '';
    const appendLogLine = (line: string) => {
      if (logs[logs.length - 1] === line) return;
      logs.push(line);
      if (logs.length > MAX_LOG_LINES) logs.splice(0, logs.length - MAX_LOG_LINES);
    };
    const pushOutputChunk = (chunk: string) => {
      for (const raw of chunk.split(/[\r\n]+/)) {
        const parsed = parseUvOutputLine(raw);
        if (!parsed) continue;
        appendLogLine(parsed.cleanLine);
        if (parsed.stepDetail) lastStepDetail = parsed.stepDetail;
      }
    };
    const formatDetail = () => (lastStepDetail ? `${lastStepDetail} · ${netContext}` : netContext);

    const runWithDownloadMonitor = async (opts: {
      label: string;
      basePct: number;
      maxPct: number;
      estimatedBytes: number;
      watchDirs: string[];
      work: (onOutput: (chunk: string) => void) => Promise<void>;
    }) => {
      const sampleDirs = async () => {
        const sizes = await Promise.all(opts.watchDirs.map(d => dirSizeBytesAsync(d)));
        return sizes.reduce((sum, n) => sum + n, 0);
      };
      let prevBytes = await sampleDirs();
      let prevTime = Date.now();
      let lastGrowthAt = prevTime;
      let speedBps = 0;
      let currentPct = opts.basePct;
      let lastEmitAt = 0;
      let sampling = false;

      const emit = (stalled: boolean, downloadedBytes: number) => {
        progress(opts.label, currentPct, {
          detail: formatDetail(),
          speedBps,
          downloadedBytes,
          totalBytes: opts.estimatedBytes,
          stalled,
          logs: [...logs],
        });
        lastEmitAt = Date.now();
      };

      emit(false, prevBytes);

      const timer = setInterval(() => {
        if (sampling) return;
        sampling = true;
        void sampleDirs().then(curBytes => {
          const now = Date.now();
          const dtSec = Math.max(0.2, (now - prevTime) / 1000);
          const delta = Math.max(0, curBytes - prevBytes);
          speedBps = Math.round(delta / dtSec);
          if (delta > 0) {
            lastGrowthAt = now;
          }
          prevBytes = curBytes;
          prevTime = now;
          const ratio = Math.min(0.96, curBytes / opts.estimatedBytes);
          currentPct = Math.max(
            currentPct,
            Math.min(opts.maxPct - 1, opts.basePct + Math.floor(ratio * (opts.maxPct - opts.basePct))),
          );
          const stalled = speedBps === 0 && now - lastGrowthAt >= STALL_THRESHOLD_MS;
          emit(stalled, curBytes);
        }).finally(() => {
          sampling = false;
        });
      }, 1000);

      try {
        await opts.work(chunk => {
          pushOutputChunk(chunk);
          const now = Date.now();
          if (now - lastEmitAt >= 350) {
            const stalled = speedBps === 0 && now - lastGrowthAt >= STALL_THRESHOLD_MS;
            emit(stalled, prevBytes);
          }
        });
      } finally {
        clearInterval(timer);
      }
    };

    await files.mkdir(runtimeDir, { recursive: true });
    const stage = await files.mkdtemp(path.join(runtimeDir, '.install-'));

    try {
      // 1. Ensure managed uv binary
      if (!fs.existsSync(uvPath)) {
        appendLogLine(`开始下载运行环境管理工具 uv（${connLabel}）`);
        progress('下载运行环境管理工具 uv', 2, { detail: netContext, logs: [...logs] });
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
        let lastTickBytes = 0;
        let lastTickAt = Date.now();
        try {
          const reader = resp.body.getReader();
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            received += value.length;
            hash.update(value);
            await handle.writeFile(value);
            const now = Date.now();
            if (now - lastTickAt >= 400 || (contentLength > 0 && received >= contentLength)) {
              const dtSec = Math.max(0.1, (now - lastTickAt) / 1000);
              const speedBps = Math.round((received - lastTickBytes) / dtSec);
              lastTickBytes = received;
              lastTickAt = now;
              const pct = contentLength > 0
                ? 2 + Math.min(12, Math.floor((received / contentLength) * 12))
                : 8;
              progress('下载运行环境管理工具 uv', pct, {
                detail: netContext,
                speedBps,
                downloadedBytes: received,
                totalBytes: contentLength || null,
                logs: [...logs],
              });
            }
          }
        } finally {
          await handle.close();
        }
        if (hash.digest('hex') !== expectedSha) {
          throw new Error('uv 安装包 SHA-256 校验失败');
        }
        appendLogLine('uv 校验通过，正在解压');
        progress('解压 uv', 15, { detail: netContext, logs: [...logs] });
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
        UV_NATIVE_TLS: 'true',
        ...(proxyUrl
          ? { HTTP_PROXY: proxyUrl, HTTPS_PROXY: proxyUrl, ALL_PROXY: proxyUrl }
          : {}),
      };

      // 2. Install isolated portable Python 3.11
      lastStepDetail = '';
      appendLogLine(`安装独立 Python 3.11（${netContext}）`);
      await runWithDownloadMonitor({
        label: '下载独立 Python 3.11 运行时',
        basePct: 20,
        maxPct: 32,
        estimatedBytes: 45 * 1024 * 1024,
        watchDirs: [pythonDir, uvCacheDir],
        work: onOutput =>
          runCommand(uvPath, ['python', 'install', '3.11'], { cwd: runtimeDir, env: uvEnv, signal }, onOutput),
      });

      // 3. Create isolated venv
      lastStepDetail = '正在初始化虚拟环境';
      progress('创建 WhisperX 隔离环境', 34, { detail: formatDetail(), logs: [...logs] });
      await runCommand(
        uvPath,
        ['venv', venvDir, '--python', '3.11', '--clear'],
        { cwd: runtimeDir, env: uvEnv, signal },
        pushOutputChunk,
      );

      // 4. Install WhisperX + PyTorch in a single resolution pass so torch matches whisperx constraints
      const venvPython = this.getManagedPythonPath();
      const inspectInstalledTorch = async () => {
        const { stdout } = await run(
          venvPython,
          ['-c', 'import json, torch, torchaudio; print(json.dumps({"torch": torch.__version__, "torchaudio": torchaudio.__version__, "cuda": torch.version.cuda or ""}))'],
          { cwd: runtimeDir, env: uvEnv, windowsHide: true, timeout: 30000 },
        );
        return JSON.parse(stdout.trim()) as { torch: string; torchaudio: string; cuda: string };
      };

      lastStepDetail = variant === 'cuda' ? '正在解析 WhisperX 与 PyTorch CUDA 依赖' : '正在解析 WhisperX 与 PyTorch 依赖';
      if (indexes.torchIndex) appendLogLine(`PyTorch 优先索引源：${indexes.torchIndex}`);
      appendLogLine(`PyPI 默认索引源：${indexes.pypiIndex ?? 'PyPI 官方源'}`);
      const wxInstallArgs = buildWhisperXInstallArgs(venvPython, indexes);
      await runWithDownloadMonitor({
        label: variant === 'cuda' ? '下载并安装 WhisperX 与 PyTorch CUDA 加速库' : '下载并安装 WhisperX 与 PyTorch 运行库',
        basePct: 42,
        maxPct: 94,
        estimatedBytes: variant === 'cuda' ? Math.round(3.1 * 1024 ** 3) : 800 * 1024 ** 2,
        watchDirs: [uvCacheDir, venvDir],
        work: onOutput => runCommand(uvPath, wxInstallArgs, { cwd: runtimeDir, env: uvEnv, signal }, onOutput),
      });

      // 5. Verify installed executable and CUDA build integrity
      lastStepDetail = '正在校验 whisperx 与 PyTorch 运行环境';
      progress('验证 WhisperX 运行环境', 95, { detail: formatDetail(), logs: [...logs] });
      const managedExe = this.getManagedWhisperXPath();
      await this.verifier(managedExe, false);
      if (variant === 'cuda') {
        const finalTorch = await inspectInstalledTorch();
        appendLogLine(`已安装 PyTorch ${finalTorch.torch}（CUDA: ${finalTorch.cuda || '无'}）`);
        if (!finalTorch.cuda) {
          throw new Error(`PyTorch CUDA 校验失败：当前安装的 torch (${finalTorch.torch}) 不含 CUDA 支持，请切换「官方源」后重试。`);
        }
      }

      const meta: ManagedMeta = {
        variant,
        pythonVersion: '3.11',
        installedAt: new Date().toISOString(),
      };
      await files.writeFile(this.getManagedMetaPath(), JSON.stringify(meta, null, 2), 'utf8');

      // Clear temporary uv package cache to save 1-2GB disk space after full success
      lastStepDetail = '释放临时安装包缓存';
      progress('清理临时安装包缓存', 98, { detail: formatDetail(), logs: [...logs] });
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
      progress('WhisperX 安装完成', 100, { detail: netContext, logs: [...logs] });
      return this.info();
    } catch (err) {
      // Remove partial venv so we never leave a broken managed installation,
      // while intentionally keeping uv-cache so retries can resume without re-downloading.
      await files.rm(venvDir, { recursive: true, force: true }).catch(() => {});
      await files.rm(this.getManagedMetaPath(), { force: true }).catch(() => {});
      throw err;
    } finally {
      await files.rm(stage, { recursive: true, force: true }).catch(() => {});
    }
  }

  private async resolvePythonForDownload(): Promise<string> {
    const current = this.cached.available ? this.info() : await this.detect();
    if (!current.available || !current.executablePath) {
      throw new Error('请先安装或配置 WhisperX 运行环境，再下载语音模型');
    }
    if (current.source === 'managed') {
      const py = this.getManagedPythonPath();
      if (fs.existsSync(py)) return py;
    }
    if (current.viaPython) return current.executablePath;
    const dir = path.dirname(current.executablePath);
    const candidates = process.platform === 'win32'
      ? ['python.exe', 'python3.exe']
      : ['python3', 'python'];
    for (const name of candidates) {
      const candidate = path.join(dir, name);
      if (fs.existsSync(candidate)) return candidate;
    }
    throw new Error('未在 WhisperX 同目录找到 Python 可执行文件，请改用托管环境或直接指定 python.exe 路径');
  }

  async downloadModel(
    modelId: string,
    signal: AbortSignal,
    progress: (label: string, percent: number | null, extra?: WhisperXProgressExtra) => void,
    proxyUrl = '',
    mirror: WhisperXMirror = 'mirror',
  ): Promise<WhisperXInfo> {
    const spec = WHISPERX_MODELS.find(item => item.id === modelId);
    if (!spec) throw new Error(`未知的 WhisperX 模型：${modelId}`);
    const pythonExe = await this.resolvePythonForDownload();
    const cacheDir = this.getCacheDir();
    await files.mkdir(cacheDir, { recursive: true });

    const folder = hfRepoCacheFolderName(spec.repoId);
    const repoDir = path.join(cacheDir, folder);
    const sourceLabel = mirror === 'official' ? '官方源（huggingface.co）' : '国内镜像（hf-mirror.com）';
    const connLabel = proxyUrl ? `代理 ${proxyUrl}` : '直连';
    const netContext = `${sourceLabel} · ${connLabel}`;
    const label = spec.kind === 'align' ? `下载 ${spec.label}` : `下载 WhisperX ${spec.label} 模型`;

    const logs: string[] = [];
    let lastStepDetail = `正在连接 ${mirror === 'official' ? 'huggingface.co' : 'hf-mirror.com'}`;
    const appendLog = (line: string) => {
      if (logs[logs.length - 1] === line) return;
      logs.push(line);
      if (logs.length > MAX_LOG_LINES) logs.splice(0, logs.length - MAX_LOG_LINES);
    };
    const pushChunk = (chunk: string) => {
      for (const raw of chunk.split(/[\r\n]+/)) {
        const parsed = parseUvOutputLine(raw);
        if (!parsed) continue;
        appendLog(parsed.cleanLine);
        if (parsed.stepDetail) lastStepDetail = parsed.stepDetail;
      }
    };

    const env: NodeJS.ProcessEnv = {
      ...process.env,
      PYTHONUTF8: '1',
      PYTHONIOENCODING: 'utf-8',
      HF_HOME: cacheDir,
      HF_HUB_CACHE: cacheDir,
      TORCH_HOME: cacheDir,
      HF_HUB_DISABLE_TELEMETRY: '1',
      ...(mirror === 'official' ? {} : { HF_ENDPOINT: HF_MIRROR_ENDPOINT }),
      ...(proxyUrl
        ? {
            HTTP_PROXY: proxyUrl,
            HTTPS_PROXY: proxyUrl,
            ALL_PROXY: proxyUrl,
            http_proxy: proxyUrl,
            https_proxy: proxyUrl,
            all_proxy: proxyUrl,
          }
        : {}),
    };
    if (mirror === 'official') {
      delete env.HF_ENDPOINT;
    }

    const pyScript = [
      'import sys',
      'from huggingface_hub import snapshot_download',
      'repo_id, cache_dir, extra_rev = sys.argv[1], sys.argv[2], sys.argv[3]',
      'print(f"Downloading {repo_id}", flush=True)',
      'path = snapshot_download(repo_id=repo_id, cache_dir=cache_dir, ignore_patterns=["*.onnx", "flax_model*", "tf_model*", "*.msgpack", "*.h5", "*.ot"])',
      'print(f"Downloaded {repo_id} -> {path}", flush=True)',
      'if extra_rev:',
      '    print(f"Downloading {repo_id} safetensors ({extra_rev})", flush=True)',
      '    p2 = snapshot_download(repo_id=repo_id, cache_dir=cache_dir, revision=extra_rev, allow_patterns=["model.safetensors", "config.json"])',
      '    print(f"Downloaded {repo_id} ({extra_rev}) -> {p2}", flush=True)',
      'if extra_rev:',
      '    import io, os, urllib.request, zipfile',
      '    dest = os.path.join(cache_dir, "nltk_data", "tokenizers")',
      '    print("Downloading nltk punkt_tab", flush=True)',
      '    data = urllib.request.urlopen("https://raw.githubusercontent.com/nltk/nltk_data/gh-pages/packages/tokenizers/punkt_tab.zip", timeout=60).read()',
      '    zipfile.ZipFile(io.BytesIO(data)).extractall(dest)',
      '    print("Downloaded nltk punkt_tab", flush=True)',
    ].join('\n');
    const extraRevision = spec.kind === 'align' ? WHISPERX_JA_ALIGN_SAFETENSORS_REVISION : '';

    let prevBytes = await dirSizeBytesAsync(repoDir);
    let prevTime = Date.now();
    let lastGrowthAt = prevTime;
    let speedBps = 0;
    let currentPct = prevBytes > 0 ? Math.min(95, Math.max(2, Math.floor((prevBytes / spec.size) * 96))) : 2;
    let lastEmitAt = 0;
    let sampling = false;

    const emit = (stalled: boolean, downloadedBytes: number) => {
      progress(label, currentPct, {
        detail: `${lastStepDetail} · ${netContext}`,
        speedBps,
        downloadedBytes,
        totalBytes: spec.size,
        stalled,
        logs: [...logs],
      });
      lastEmitAt = Date.now();
    };

    appendLog(`准备下载 ${spec.repoId}（${netContext}）`);
    emit(false, prevBytes);

    const timer = setInterval(() => {
      if (sampling) return;
      sampling = true;
      void dirSizeBytesAsync(repoDir).then(curBytes => {
        const now = Date.now();
        const dtSec = Math.max(0.2, (now - prevTime) / 1000);
        const delta = Math.max(0, curBytes - prevBytes);
        speedBps = Math.round(delta / dtSec);
        if (delta > 0) {
          lastGrowthAt = now;
          lastStepDetail = `正在下载 ${spec.repoId}`;
        }
        prevBytes = curBytes;
        prevTime = now;
        currentPct = Math.max(currentPct, Math.min(98, 2 + Math.floor(Math.min(0.96, curBytes / spec.size) * 96)));
        const stalled = speedBps === 0 && now - lastGrowthAt >= STALL_THRESHOLD_MS;
        emit(stalled, curBytes);
      }).finally(() => {
        sampling = false;
      });
    }, 1000);

    try {
      await runCommand(
        pythonExe,
        ['-c', pyScript, spec.repoId, cacheDir, extraRevision],
        { cwd: cacheDir, env, signal },
        chunk => {
          pushChunk(chunk);
          const now = Date.now();
          if (now - lastEmitAt >= 350) {
            const stalled = speedBps === 0 && now - lastGrowthAt >= STALL_THRESHOLD_MS;
            emit(stalled, prevBytes);
          }
        },
      );
      this.invalidateStats();
      progress(`${spec.label} 下载完成`, 100, {
        detail: netContext,
        downloadedBytes: await dirSizeBytesAsync(repoDir),
        totalBytes: spec.size,
        logs: [...logs],
      });
      return this.info();
    } catch (err) {
      if (signal.aborted) throw err;
      const msg = (err as Error).message;
      const netErr = /huggingface\.co|hf-mirror\.com|SSLEOFError|SSLError|MaxRetryError|ConnectionError/i.test(msg);
      if (netErr) {
        throw new Error(`${msg}\n提示：无法连接模型仓库，请尝试切换「国内镜像（hf-mirror）」或在「网络与代理」中开启代理后重试（已下载文件会自动断点续传）。`);
      }
      throw err;
    } finally {
      clearInterval(timer);
    }
  }

  async removeModel(modelId: string): Promise<WhisperXInfo> {
    const spec = WHISPERX_MODELS.find(item => item.id === modelId);
    if (!spec) throw new Error(`未知的 WhisperX 模型：${modelId}`);
    const cacheDir = this.getCacheDir();
    const folder = hfRepoCacheFolderName(spec.repoId);
    await files.rm(path.join(cacheDir, folder), { recursive: true, force: true }).catch(() => {});
    await files.rm(path.join(cacheDir, 'hub', folder), { recursive: true, force: true }).catch(() => {});
    this.invalidateStats();
    return this.info();
  }

  async clearCache(): Promise<WhisperXInfo> {
    await files.rm(this.getUvCacheDir(), { recursive: true, force: true });
    this.invalidateStats();
    return this.info();
  }

  async uninstall(): Promise<WhisperXInfo> {
    await files.rm(this.getRuntimeDir(), { recursive: true, force: true });
    this.invalidateStats();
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
