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

export interface DriveRelocatePreview {
  driveId: string;
  oldRootPath: string;
  newRootPath: string;
  totalMovies: number;
  totalFiles: number;
  matchedFiles: number;
  missingFiles: number;
  sampleMissing: string[];
  volumeInfo: {
    driveLetter?: string;
    volumeLabel: string | null;
    volumeSerial: string | null;
    relativeSubpath: string | null;
  };
  suggestedName: string;
}

export interface MovieFileRecord {
  id: string;
  movieId: string;
  driveId: string;
  driveName: string;
  driveRootPath: string;
  driveOnline: boolean;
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
  resumeSec?: number;
  lastPlayedAt?: string | null;
}

export interface TagRecord {
  id: string;
  name: string;
  kind: 'scraped' | 'custom';
  color: string | null;
  movieCount?: number;
}

export type ActorGender = 'female' | 'male' | 'unknown';

export interface ActorRecord {
  id: string;
  name: string;
  gender: ActorGender;
  isFavorite: boolean;
  favoritedAt: string | null;
  aliases: string[];
  avatarPath: string | null;
  movieCount: number;
  samplePoster: string | null;
  birthday?: string | null;
  heightCm?: number | null;
  cup?: string | null;
  measurements?: string | null;
  birthplace?: string | null;
  bloodType?: string | null;
  debutYear?: string | null;
  hobbies?: string | null;
  bio?: string | null;
  javbusUrl?: string | null;
  javdbUrl?: string | null;
  wikiUrl?: string | null;
  profileUpdatedAt?: string | null;
}

export interface ActorDetailResponse {
  actor: ActorRecord;
  stats: {
    totalMovies: number;
    onlineMovies: number;
    watchedMovies: number;
    favoriteMovies: number;
    totalSizeBytes: number;
    topStudios: { name: string; count: number }[];
  };
  externalLinks: {
    javbusUrl: string;
    javdbUrl: string;
    wikiUrl: string | null;
  };
}

export interface ActorAvatarCandidate {
  id: string;
  url: string;
  source: 'gfriends' | 'javbus' | 'wikipedia';
  sourceLabel: string;
  sourceDetail: string;
  isAiFix?: boolean;
  referer?: string;
}

export interface ActorAvatarSyncStatus {
  running: boolean;
  stage: 'idle' | 'loading_index' | 'downloading';
  total: number;
  processed: number;
  matched: number;
  updated: number;
  skipped: number;
  failed: number;
  indexCount: number;
  lastError: string | null;
}

export interface MovieSummary {
  id: string;
  code: string;
  rawCode: string | null;
  title: string;
  originalTitle: string | null;
  titleZh: string | null;
  plotZh: string | null;
  plot: string | null;
  studio: string | null;
  label: string | null;
  series: string | null;
  director: string | null;
  releaseDate: string | null;
  year: number | null;
  durationSec: number | null;
  rating: number;
  communityRating?: number | null;
  communityRatingCount?: number | null;
  isWatched: boolean;
  isFavorite: boolean;
  playCount: number;
  lastPlayedAt: string | null;
  hasSubtitle: boolean;
  isUncensored: boolean;
  isLeaked: boolean;
  is4k: boolean;
  isLtx: boolean;
  manualLocked?: boolean;
  resolution: string | null;
  totalSizeBytes: number;
  posterPath: string | null;
  fanartPath: string | null;
  extrafanart: string[];
  scrapeStatus: string;
  scrapeSource: string | null;
  scrapeUrl?: string | null;
  scrapeError: string | null;
  driveId: string;
  driveName: string;
  driveOnline: boolean;
  driveRootPath: string;
  notes: string;
  addedAt: string;
  updatedAt: string;
  actors: { id: string; name: string; gender?: ActorGender; avatarPath: string | null }[];
  tags: TagRecord[];
  files: MovieFileRecord[];
}

export interface SubtitleTrack {
  index: number;
  fileName: string;
  ext: string;
  label: string;
  lang: string;
  url: string;
}

export interface DuplicateMovieGroup {
  normalizedCode: string;
  displayCode: string;
  recommendedMovieId: string;
  reclaimableBytes: number;
  movies: MovieSummary[];
}

export interface DuplicateGroupsResponse {
  totalGroups: number;
  totalDuplicateMovies: number;
  reclaimableBytes: number;
  groups: DuplicateMovieGroup[];
}

export interface FolderBrowseResponse {
  mode: 'drives' | 'folder';
  drives: DriveRecord[];
  drive: DriveRecord | null;
  currentPath: string;
  breadcrumbs: { name: string; path: string }[];
  folders: { name: string; path: string; movieCount: number; totalSizeBytes: number }[];
  movies: MovieSummary[];
}

export interface SeriesOverviewItem {
  name: string;
  count: number;
  totalSizeBytes: number;
  covers: string[];
  hasCustomCover: boolean;
}

export interface TaxonomyOverviewResponse {
  studios: { name: string; count: number; totalSizeBytes: number }[];
  series: SeriesOverviewItem[];
  tags: TagRecord[];
}

export interface StudioAliasRecord {
  aliasKey: string;
  aliasRaw: string;
  canonicalName: string;
  createdAt: string;
}

export interface StudioNormalizationGroup {
  targetName: string;
  isDuplicateMerge: boolean;
  affectedMovies: number;
  totalMovies: number;
  sources: {
    name: string;
    count: number;
    totalSizeBytes: number;
    reason: 'custom_alias' | 'builtin' | 'already_canonical';
  }[];
}

export interface StudioNormalizationPreview {
  groups: StudioNormalizationGroup[];
  duplicateGroupsCount: number;
  totalGroupsCount: number;
  totalAffectedMovies: number;
  customAliases: StudioAliasRecord[];
}

export interface StudioActorSummary {
  id: string;
  name: string;
  avatarPath: string | null;
  samplePoster: string | null;
  movieCount: number;
}

export interface StudioDetailResponse {
  studio: {
    name: string;
    sampleFanart: string | null;
  };
  stats: {
    totalMovies: number;
    onlineMovies: number;
    watchedMovies: number;
    favoriteMovies: number;
    totalSizeBytes: number;
    totalActors: number;
    avgCommunityRating: number | null;
    earliestReleaseDate: string | null;
    latestReleaseDate: string | null;
  };
  actors: StudioActorSummary[];
}

export interface AnalyticsResponse {
  summary: LibraryStats & {
    totalDurationSec: number;
    count4k: number;
    countSub: number;
    countLtx: number;
    countUncensored: number;
    duplicateGroupsCount: number;
    reclaimableBytes: number;
  };
  byYear: { year: number; count: number }[];
  topActors: {
    id: string;
    name: string;
    avatarPath: string | null;
    samplePoster: string | null;
    movieCount: number;
    watchedCount: number;
  }[];
  topStudios: { name: string; count: number; totalSizeBytes: number }[];
  byDrive: { id: string; name: string; isOnline: boolean; movieCount: number; totalSizeBytes: number }[];
}

export interface HomeContinueWatchingItem {
  movie: MovieSummary;
  resumeSec: number;
  durationSec: number;
  progressPct: number;
}

export interface HomeFeedResponse {
  spotlightPool: MovieSummary[];
  continueWatching: HomeContinueWatchingItem[];
  recentlyAdded: MovieSummary[];
  unwatchedGems: MovieSummary[];
  favorites: MovieSummary[];
  topActors: {
    id: string;
    name: string;
    avatarPath: string | null;
    samplePoster: string | null;
    movieCount: number;
    watchedCount: number;
  }[];
  becauseYouWatch: {
    kind: 'actor' | 'studio';
    id?: string;
    name: string;
    movies: MovieSummary[];
  } | null;
}

export interface AppSettings {
  desktopMedia: boolean;
  playerMode: 'potplayer' | 'mpv' | 'vlc' | 'system' | 'browser';
  potplayerPath: string;
  customPlayerPath: string;
  customPlayerArgs: string;
  proxyEnabled: boolean;
  proxyUrl: string;
  scraperOrder: string[];
  scraperDelayMs: number;
  javbusBaseUrl: string;
  javbusCookie: string;
  javdbBaseUrl: string;
  javdbCookie: string;
  customScraperUrl: string;
  lanEnabled: boolean;
  lanPort: number;
  ffmpegPath: string;
  ffprobePath: string;
  autoScrapeOnScan: boolean;
  autoThumbnailFallback: boolean;
  theme?: string;
  themeBg?: string;
  themeAccent?: string;
  userscriptExtraDomains?: string;
  sidebarMenuOrder?: string[];
  sidebarDriveOrder?: string[];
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

export interface ScrapedMetadataPreview {
  source: string;
  sourceUrl?: string | null;
  code: string;
  title: string;
  originalTitle?: string | null;
  plot?: string | null;
  studio?: string | null;
  label?: string | null;
  series?: string | null;
  director?: string | null;
  releaseDate?: string | null;
  year?: number | null;
  durationSec?: number | null;
  communityRating?: number | null;
  communityRatingCount?: number | null;
  posterUrl?: string | null;
  fanartUrl?: string | null;
  extrafanartUrls: string[];
  extrafanartFallbacks?: Record<string, string>;
  actors: string[];
  actorGenders?: Record<string, ActorGender>;
  actorUrls?: Record<string, { javbusUrl?: string; javdbUrl?: string }>;
  actorAvatars?: Record<string, string>;
  tags: string[];
  referer?: string;
}

declare global {
  interface Window {
    javShelfDesktop?: {
      isElectron: boolean;
      plugins: import('../../../shared/plugins').PluginBridge;
      updater?: import('../../../shared/updater').UpdaterBridge;
      pickFolder: () => Promise<string | null>;
      pickExecutable: () => Promise<string | null>;
      relaunchApp: () => Promise<void>;
      setTitleBarTheme?: (theme: {
        color: string;
        symbolColor: string;
        backgroundColor?: string;
      }) => Promise<void>;
      openExternal?: (url: string) => Promise<{ ok: boolean }>;
    };
  }
}
