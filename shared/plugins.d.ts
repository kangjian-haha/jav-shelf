export interface MediaTools {
  ffmpegPath: string;
  ffprobePath: string;
}

export interface PluginPackage {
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
  height: 0 | 1080 | 720 | 480;
  quality: 18 | 23 | 28;
  hardware: 'cpu' | 'nvenc' | 'qsv' | 'amf';
}

export interface VideoJob {
  id: string;
  input: string;
  output: string;
  status: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';
  progress: number | null;
  error?: string;
}

export interface PluginState {
  catalog: PluginPackage;
  localCatalog: boolean;
  updateAvailable: boolean;
  installed: {
    version: string;
    managed: boolean;
    enabled: boolean;
    ffmpegPath: string;
  } | null;
  operation: { label: string; progress: number | null } | null;
  jobs: VideoJob[];
}

export type PluginAction =
  | { type: 'install' | 'import' | 'link' | 'uninstall' | 'check' | 'cancelInstall' | 'clear' }
  | { type: 'enable'; enabled: boolean }
  | { type: 'convert'; options: VideoOptions; fileId?: string }
  | { type: 'cancel' | 'reveal'; id: string };

export interface PluginBridge {
  state(): Promise<PluginState>;
  run(action: PluginAction): Promise<boolean>;
  subscribe(listener: (state: PluginState) => void): () => void;
}
