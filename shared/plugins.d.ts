export interface MediaTools {
  ffmpegPath: string;
  ffprobePath: string;
}

export interface ActiveRuntime extends MediaTools {
  source: 'managed' | 'linked' | 'custom' | 'system';
  version: string;
}

export interface RuntimePackage {
  id: string;
  name: string;
  version: string;
  platform: string;
  url: string;
  size: number;
  sha256: string;
}

export interface VideoOptions {
  mode: 'h264' | 'hevc' | 'copy' | 'audio' | 'subtitle';
  container: 'mp4' | 'mkv';
  height: 0 | 2160 | 1080 | 720 | 480;
  fps: 0 | 15 | 23.976 | 24 | 25 | 29.97 | 30 | 48 | 50 | 59.94 | 60 | 120;
  quality: 18 | 23 | 28;
  hardware: 'cpu' | 'nvenc' | 'qsv' | 'amf';
}

export interface PluginIdentity {
  id: string;
  name: string;
  version: string;
  apiVersion: number;
}

export interface PluginListing extends PluginIdentity {
  description: string;
  path: string;
  size: number;
  sha256: string;
}

export type ProviderId = 'google' | 'bing' | 'deepseek' | 'compatible' | 'ollama';

export interface ServiceChoice {
  provider: ProviderId;
  model: string;
}

export interface ProviderInput extends ServiceChoice {
  url: string;
  key: string;
}

export interface ProviderInfo extends ServiceChoice {
  url: string;
  hasKey: boolean;
  models: string[];
}

export type WhisperXVariant = 'cuda' | 'cpu';
export type WhisperXMirror = 'mirror' | 'official';

export interface WhisperXModelInfo {
  id: string;
  label: string;
  repoId: string;
  kind: 'asr' | 'align';
  size: number;
  hint: string;
  installed: boolean;
  diskBytes: number;
}

export interface WhisperXInfo {
  available: boolean;
  source: 'managed' | 'custom' | 'system' | 'none';
  managed: boolean;
  variant?: WhisperXVariant;
  executablePath: string;
  customPath: string;
  viaPython: boolean;
  cacheDir: string;
  cachedBytes?: number;
  models: WhisperXModelInfo[];
  error?: string;
}

export interface AiInfo {
  providers: ProviderInfo[];
  preferred?: ProviderId;
  models: { id: string; size: number; hint: string; installed: boolean }[];
  engine: boolean;
  whisperx: WhisperXInfo;
  accelerators: Record<GpuBackend, { installed: boolean; size: number }>;
  cpu: string;
  suggestedModel: string;
  ram: number;
}

export type GpuBackend = 'cuda' | 'vulkan';
export type SpeechDevice = 'auto' | 'cpu' | GpuBackend;
export interface GpuDevice {
  index: number;
  name: string;
}
export interface SpeechHardware {
  cards: { name: string; bytes: number }[];
  cardError?: string;
  cuda?: GpuDevice;
  vulkan?: GpuDevice;
  errors: Partial<Record<GpuBackend, string>>;
}

export interface Translation {
  titleZh: string;
  plotZh: string;
}

export type SubtitleOutput = 'original' | 'chinese' | 'bilingual';
export type SpeechEngine = 'whisper.cpp' | 'whisperx';
export interface SpeechOptions {
  engine?: SpeechEngine;
  model: string;
  device: SpeechDevice;
  language: 'ja' | 'en' | 'zh' | 'auto';
  preview: boolean;
  vad: boolean;
  mirror?: WhisperXMirror;
}

export interface PluginManifest extends PluginIdentity {
  contributes?: { 'movie.file.actions': { command: 'open'; label: string }[] };
  page: {
    type: 'media.export';
    modes: VideoOptions['mode'][];
    defaultMode: VideoOptions['mode'];
  } | { type: 'ai.translate' } | { type: 'ai.subtitle' };
}

export interface InstalledPlugin extends PluginManifest {
  source: 'official' | 'local';
  enabled: boolean;
  removing?: boolean;
  update?: string;
}

export interface FileAction {
  pluginId: string;
  label: string;
  name: string;
  source: InstalledPlugin['source'];
}

export interface VideoJob {
  pluginId: string;
  pluginName: string;
  requires?: string[];
  id: string;
  input: string;
  output: string;
  status: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';
  progress: number | null;
  stage?: string;
  device?: string;
  elapsedSec?: number;
  estimateSec?: number;
  error?: string;
}

export interface PluginStorageInfo {
  directory: string;
  defaultDirectory: string;
  pluginBytes: number;
  runtimeBytes: number;
  modelBytes: number;
  totalBytes: number;
}

export interface PluginOperation {
  label: string;
  progress: number | null;
  moving?: boolean;
  detail?: string;
  speedBps?: number | null;
  downloadedBytes?: number;
  totalBytes?: number | null;
  stalled?: boolean;
  logs?: string[];
}

export interface PluginState {
  ai?: AiInfo;
  catalog: PluginListing[];
  installed: InstalledPlugin[];
  fileActions: FileAction[];
  pluginErrors: string[];
  localCatalog: boolean;
  runtimePackage: RuntimePackage;
  activeRuntime: ActiveRuntime | null;
  customPaths: MediaTools | null;
  runtimeUpdateAvailable: boolean;
  runtimeError?: string;
  migratedRuntime: boolean;
  runtime: {
    version: string;
    managed: boolean;
    enabled: boolean;
    ffmpegPath: string;
  } | null;
  operation: PluginOperation | null;
  jobs: VideoJob[];
}

export type PluginAction =
  | { type: 'openPluginStorage' }
  | { type: 'setRuntimePaths'; paths: MediaTools | null }
  | { type: 'checkRuntime' | 'openRuntime' }
  | { type: 'installRuntime' | 'importRuntime' | 'linkRuntime' | 'removeRuntime' | 'enableRuntime' }
  | { type: 'check' | 'cancelInstall' | 'clear' | 'importPlugin' }
  | { type: 'installPlugin' | 'uninstallPlugin'; pluginId: string }
  | { type: 'enablePlugin'; pluginId: string; enabled: boolean }
  | { type: 'convert'; pluginId: string; options: VideoOptions; fileId?: string; inputPaths?: string[]; besideSource: boolean; outputDir?: string }
  | { type: 'cancel' | 'reveal'; id: string }
  | { type: 'saveProvider'; input: ProviderInput; models: string[]; preferred: boolean }
  | { type: 'deleteProvider'; provider: ProviderId }
  | { type: 'downloadModel' | 'removeModel'; model: string }
  | { type: 'setWhisperXPath'; path: string | null }
  | { type: 'pickWhisperXPath' | 'detectWhisperX' | 'removeWhisperX' | 'clearWhisperXCache' }
  | { type: 'installWhisperX'; variant: WhisperXVariant; mirror?: WhisperXMirror }
  | { type: 'downloadWhisperXModel'; model: string; mirror?: WhisperXMirror }
  | { type: 'removeWhisperXModel'; model: string }
  | { type: 'openSpeechModelDir'; engine: SpeechEngine }
  | { type: 'saveTranslation'; movieId: string; translation: Translation }
  | { type: 'subtitles'; speech?: SpeechOptions; fileId?: string; inputPaths?: string[]; output: SubtitleOutput; service?: ServiceChoice; besideSource: boolean; outputDir?: string };

export interface PluginBridge {
  state(): Promise<PluginState>;
  storageInfo(): Promise<PluginStorageInfo>;
  moveStorage(directory: string | null): Promise<{ warning?: string }>;
  listModels(input: ProviderInput): Promise<string[]>;
  gpuInfo(): Promise<SpeechHardware>;
  translate(movieId: string, service: ServiceChoice, includePlot: boolean): Promise<Translation>;
  pickFiles(kind: 'video' | 'subtitle'): Promise<string[]>;
  resolveSubtitlePath(fileId: string, fileName: string): Promise<string>;
  run(action: PluginAction): Promise<boolean>;
  subscribe(listener: (state: PluginState) => void): () => void;
}
