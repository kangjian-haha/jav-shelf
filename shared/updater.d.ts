export type UpdaterStatus =
  | 'idle'
  | 'checking'
  | 'available'
  | 'not-available'
  | 'downloading'
  | 'downloaded'
  | 'unsupported'
  | 'error';

export interface UpdaterProgress {
  percent: number;
  bytesPerSecond: number;
  transferred: number;
  total: number;
}

export interface UpdaterState {
  status: UpdaterStatus;
  currentVersion: string;
  availableVersion: string | null;
  releaseDate: string | null;
  releaseNotes: string | null;
  progress: UpdaterProgress | null;
  error: string | null;
  checkedAt: string | null;
  canAutoUpdate: boolean;
  releasesUrl: string;
}

export interface UpdaterBridge {
  state: () => Promise<UpdaterState>;
  check: () => Promise<UpdaterState>;
  download: () => Promise<UpdaterState>;
  install: () => Promise<void>;
  subscribe: (callback: (state: UpdaterState) => void) => () => void;
}
