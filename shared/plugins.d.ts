export interface MediaTools {
  ffmpegPath: string;
  ffprobePath: string;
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

export interface PluginManifest extends PluginIdentity {
  contributes?: { 'movie.file.actions': { command: 'open'; label: string }[] };
  page: {
    type: 'media.export';
    modes: VideoOptions['mode'][];
    defaultMode: VideoOptions['mode'];
  };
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
  id: string;
  input: string;
  output: string;
  status: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';
  progress: number | null;
  error?: string;
}

export interface PluginState {
  catalog: PluginListing[];
  installed: InstalledPlugin[];
  fileActions: FileAction[];
  pluginErrors: string[];
  localCatalog: boolean;
  runtimePackage: RuntimePackage;
  runtimeUpdateAvailable: boolean;
  runtimeError?: string;
  migratedRuntime: boolean;
  runtime: {
    version: string;
    managed: boolean;
    enabled: boolean;
    ffmpegPath: string;
  } | null;
  operation: { label: string; progress: number | null } | null;
  jobs: VideoJob[];
}

export type PluginAction =
  | { type: 'installRuntime' | 'importRuntime' | 'linkRuntime' | 'removeRuntime' | 'enableRuntime' }
  | { type: 'check' | 'cancelInstall' | 'clear' | 'importPlugin' }
  | { type: 'installPlugin' | 'uninstallPlugin'; pluginId: string }
  | { type: 'enablePlugin'; pluginId: string; enabled: boolean }
  | { type: 'convert'; pluginId: string; options: VideoOptions; fileId?: string; besideSource: boolean }
  | { type: 'cancel' | 'reveal'; id: string };

export interface PluginBridge {
  state(): Promise<PluginState>;
  run(action: PluginAction): Promise<boolean>;
  subscribe(listener: (state: PluginState) => void): () => void;
}
