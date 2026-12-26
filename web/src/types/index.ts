export interface DriveRecord {
  id: string;
  name: string;
  rootPath: string;
  volumeLabel: string | null;
  volumeSerial: string | null;
  relativeSubpath: string | null;
  autoWatch: boolean;
  preferLocalNfo: boolean;
  isOnline: boolean;
  lastScannedAt: string | null;
  createdAt: string;
  movieCount?: number;
  totalSizeBytes?: number;
}

export interface MovieFileRecord {
  id: string;
  movieId: string;
  driveId: string;
  relativePath: string;
  fileName: string;
  extension: string;
  partNumber: number;
  partLabel: string | null;
  sizeBytes: number;
  mtimeMs: number;
  width: number | null;
  height: number | null;
  durationSec: number | null;
  videoCodec: string | null;
  audioCodec: string | null;
}

export interface TagRecord {
  id: string;
  name: string;
  kind: 'scraped' | 'custom';
  color: string | null;
  movieCount?: number;
}

export interface ActorRecord {
  id: string;
  name: string;
  aliases: string[];
  avatarPath: string | null;
  movieCount: number;
  samplePoster: string | null;
}

export interface MovieSummary {
  id: string;
  code: string;
  rawCode: string | null;
  title: string;
  originalTitle: string | null;
  plot: string | null;
  studio: string | null;
  label: string | null;
  series: string | null;
  director: string | null;
  releaseDate: string | null;
  year: number | null;
  durationSec: number | null;
  rating: number;
  isWatched: boolean;
  isFavorite: boolean;
  playCount: number;
  lastPlayedAt: string | null;
  hasSubtitle: boolean;
  isUncensored: boolean;
  is4k: boolean;
  resolution: string | null;
  totalSizeBytes: number;
  posterPath: string | null;
  fanartPath: string | null;
  extrafanart: string[];
  scrapeStatus: string;
  scrapeSource: string | null;
  scrapeError: string | null;
  driveId: string;
  driveName: string;
  driveOnline: boolean;
  driveRootPath: string;
  notes: string;
  addedAt: string;
  updatedAt: string;
  actors: { id: string; name: string; avatarPath: string | null }[];
  tags: TagRecord[];
  files: MovieFileRecord[];
}

export interface AppSettings {
  playerMode: 'potplayer' | 'mpv' | 'vlc' | 'system' | 'browser';
  potplayerPath: string;
  customPlayerPath: string;
  customPlayerArgs: string;
  proxyEnabled: boolean;
  proxyUrl: string;
  scraperOrder: string[];
  scraperDelayMs: number;
  customScraperUrl: string;
  lanEnabled: boolean;
  lanPort: number;
  ffmpegPath: string;
  ffprobePath: string;
  autoScrapeOnScan: boolean;
  autoThumbnailFallback: boolean;
}

export interface LibraryStats {
  totalMovies: number;
  onlineMovies: number;
  watchedMovies: number;
  favoriteMovies: number;
  pendingScrape: number;
  failedScrape: number;
  totalActors: number;
  totalTags: number;
  totalSizeBytes: number;
  drivesCount: number;
  onlineDrivesCount: number;
}

export interface ScanProgress {
  running: boolean;
  driveId: string | null;
  driveName: string | null;
  scannedFiles: number;
  addedMovies: number;
  updatedFiles: number;
  removedFiles: number;
  lastFinishedAt: string | null;
  error: string | null;
}

export interface ScrapeQueueStatus {
  running: boolean;
  currentMovieId: string | null;
  currentCode: string | null;
  queuedCount: number;
  completedCount: number;
  failedCount: number;
  recentLogs: {
    timestamp: string;
    code: string;
    status: 'ok' | 'failed' | 'fallback';
    message: string;
  }[];
}

export interface LanInfo {
  enabled: boolean;
  port: number;
  primaryUrl: string;
  addresses: { interfaceName: string; ip: string; url: string }[];
  qrDataUrl: string;
}

export interface StorageInfo {
  dataDir: string;
  defaultDataDir: string;
  portableDir: string | null;
  portableSuggestedDir: string | null;
  isCustom: boolean;
  dbSizeBytes: number;
  mediaSizeBytes: number;
  totalSizeBytes: number;
}

declare global {
  interface Window {
    javShelfDesktop?: {
      isElectron: boolean;
      pickFolder: () => Promise<string | null>;
      pickExecutable: () => Promise<string | null>;
      relaunchApp: () => Promise<void>;
    };
  }
}
