import type {
  ActorAvatarCandidate,
  ActorAvatarSyncStatus,
  ActorDetailResponse,
  ActorGender,
  ActorRecord,
  AnalyticsResponse,
  AppSettings,
  DriveRecord,
  DriveRelocatePreview,
  DuplicateGroupsResponse,
  FolderBrowseResponse,
  HomeFeedResponse,
  LanInfo,
  LibraryStats,
  MovieSummary,
  ScanProgress,
  ScrapedMetadataPreview,
  ScrapeQueueStatus,
  StorageInfo,
  StudioDetailResponse,
  StudioNormalizationPreview,
  SubtitleTrack,
  TagRecord,
  TaxonomyOverviewResponse,
} from '../types';

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {};
  if (init?.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  const res = await fetch(url, {
    ...init,
    headers: { ...headers, ...(init?.headers as Record<string, string> | undefined) },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `请求失败 (${res.status})`);
  }
  return data as T;
}

export function mediaUrl(relPath: string | null | undefined): string | null {
  if (!relPath) return null;
  return `/media/${relPath.replace(/^\/+/, '')}`;
}

export function previewImageUrl(url: string, source?: string): string {
  const params = new URLSearchParams({ url });
  if (source) params.set('source', source);
  return `/api/scraper/preview-image?${params.toString()}`;
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let idx = 0;
  let val = bytes;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  return `${val.toFixed(idx >= 3 ? 2 : 1)} ${units[idx]}`;
}

export function formatDuration(sec: number | null | undefined): string {
  if (!sec || sec <= 0) return '--';
  const mins = Math.round(sec / 60);
  if (mins < 60) return `${mins} 分钟`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${h}h ${m}m`;
}

export function isLocalDesktopClient(): boolean {
  if (typeof window === 'undefined') return false;
  if (window.javShelfDesktop?.isElectron) return true;
  const host = window.location.hostname;
  return host === 'localhost' || host === '127.0.0.1';
}

export const api = {
  getStats: () => request<LibraryStats>('/api/stats'),

  getAnalytics: () => request<AnalyticsResponse>('/api/stats/analytics'),

  getHomeFeed: () => request<HomeFeedResponse>('/api/home'),

  getHomeCinema: () => request<{
    deck: MovieSummary[];
    favoriteActors: Pick<ActorRecord, 'id' | 'name' | 'avatarPath'>[];
    recentlyAdded: MovieSummary[];
  }>('/api/home/cinema'),

  getDuplicateMovies: (page: number, pageSize: number) =>
    request<DuplicateGroupsResponse>(`/api/movies/duplicates?page=${page}&pageSize=${pageSize}`),

  getRandomMovie: (params: Record<string, string | number | boolean | undefined>) => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== '' && v !== false) {
        qs.set(k, String(v));
      }
    }
    return request<{ movie: MovieSummary | null }>(`/api/movies/random?${qs.toString()}`);
  },

  browseFolders: (driveId?: string, subPath?: string) => {
    const qs = new URLSearchParams();
    if (driveId) qs.set('driveId', driveId);
    if (subPath) qs.set('path', subPath);
    const q = qs.toString();
    return request<FolderBrowseResponse>(`/api/folders${q ? `?${q}` : ''}`);
  },

  getTaxonomy: () => request<TaxonomyOverviewResponse>('/api/taxonomy'),

  getStudioDetail: (name: string) =>
    request<StudioDetailResponse>(`/api/studios/detail?name=${encodeURIComponent(name)}`),

  getStudioNormalizePreview: () =>
    request<StudioNormalizationPreview>('/api/taxonomy/studios/normalize-preview'),

  applyStudioNormalization: (targetNames?: string[]) =>
    request<{ ok: boolean; normalizedGroups: number; updatedMovies: number }>(
      '/api/taxonomy/studios/normalize',
      {
        method: 'POST',
        body: JSON.stringify(targetNames ? { targetNames } : {}),
      },
    ),

  deleteStudioAlias: (aliasKey: string) =>
    request<{ ok: boolean }>(
      `/api/taxonomy/studios/aliases/${encodeURIComponent(aliasKey)}`,
      { method: 'DELETE' },
    ),

  mergeTaxonomy: (body: {
    kind: 'tag' | 'studio' | 'series';
    sources: string[];
    targetName: string;
    tagKind?: 'custom' | 'scraped';
  }) =>
    request<{ ok: boolean; updatedCount: number }>('/api/taxonomy/merge', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  setSeriesCover: (body: { seriesName: string; coverPath?: string | null; dataUrl?: string | null }) =>
    request<{ ok: boolean; coverPath: string | null }>('/api/taxonomy/series/cover', {
      method: 'PUT',
      body: JSON.stringify(body),
    }),

  getFacets: () =>
    request<{
      studios: { name: string; count: number }[];
      years: { year: number; count: number }[];
      tags: TagRecord[];
      drives: DriveRecord[];
    }>('/api/facets'),

  getMovies: (params: Record<string, string | number | boolean | undefined>) => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== '' && v !== false) {
        qs.set(k, String(v));
      }
    }
    return request<{ items: MovieSummary[]; total: number; page: number; pageSize: number }>(
      `/api/movies?${qs.toString()}`,
    );
  },

  getMovie: (id: string) => request<MovieSummary>(`/api/movies/${id}`),

  updateMovie: (id: string, patch: Record<string, unknown>) =>
    request<MovieSummary>(`/api/movies/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  uploadMovieArtwork: (
    id: string,
    payload: { kind: 'poster' | 'fanart' | 'both'; dataUrl?: string; url?: string },
  ) =>
    request<{ ok: boolean; movie: MovieSummary }>(`/api/movies/${id}/artwork`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateMovieProgress: (
    id: string,
    payload: { fileId?: string; positionSec: number; durationSec?: number },
  ) =>
    request<{ ok: boolean; movie: MovieSummary }>(`/api/movies/${id}/progress`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  getFileSubtitles: (fileId: string) =>
    request<{ tracks: SubtitleTrack[] }>(`/api/stream/${encodeURIComponent(fileId)}/subtitles`),

  playMovie: (id: string, fileId?: string, markPlayedOnly = false) =>
    request<{ launched: boolean; movie: MovieSummary }>(`/api/movies/${id}/play`, {
      method: 'POST',
      body: JSON.stringify({ fileId, markPlayedOnly }),
    }),

  revealMovie: (id: string, fileId?: string) =>
    request<{ ok: boolean }>(`/api/movies/${id}/reveal`, {
      method: 'POST',
      body: JSON.stringify({ fileId }),
    }),

  rescrapeMovie: (id: string, code?: string, provider?: string) =>
    request<{ ok: boolean; error?: string; movie: MovieSummary }>(`/api/movies/${id}/rescrape`, {
      method: 'POST',
      body: JSON.stringify({ code, provider }),
    }),

  previewScrapeMovie: (id: string, code: string, provider: string) =>
    request<{ ok: boolean; error?: string; metadata?: ScrapedMetadataPreview; triedProviders: string[] }>(
      `/api/movies/${id}/scrape-preview`,
      {
        method: 'POST',
        body: JSON.stringify({ code, provider }),
      },
    ),

  applyScrapedMovie: (id: string, metadata: ScrapedMetadataPreview) =>
    request<{ ok: boolean; error?: string; movie: MovieSummary }>(`/api/movies/${id}/scrape-apply`, {
      method: 'POST',
      body: JSON.stringify({ metadata }),
    }),

  testScraperProvider: (body: {
    provider: string;
    baseUrl?: string;
    cookie?: string;
    proxyEnabled?: boolean;
    proxyUrl?: string;
  }) =>
    request<{ ok: boolean; status?: number; latencyMs: number; message: string }>('/api/scraper/test-provider', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  previewScrapeCode: (code: string, provider?: string) =>
    request<{
      ok: boolean;
      error?: string;
      metadata?: ScrapedMetadataPreview;
      triedProviders: string[];
    }>('/api/scraper/preview', {
      method: 'POST',
      body: JSON.stringify({ code, provider }),
    }),

  searchJavDb: (q: string) =>
    request<{
      ok: boolean;
      error?: string;
      items: {
        uid: string;
        title: string;
        href: string;
        coverUrl: string | null;
        releaseDate: string | null;
      }[];
    }>(`/api/scraper/javdb/search?q=${encodeURIComponent(q)}`),

  addMovieTag: (id: string, name: string) =>
    request<{ tag: TagRecord; movie: MovieSummary }>(`/api/movies/${id}/tags`, {
      method: 'POST',
      body: JSON.stringify({ name }),
    }),

  removeMovieTag: (id: string, tagId: string) =>
    request<{ ok: boolean; movie: MovieSummary }>(`/api/movies/${id}/tags/${tagId}`, {
      method: 'DELETE',
    }),

  batchAddTag: (movieIds: string[], tagName: string) =>
    request<{ tag: TagRecord; count: number }>('/api/movies/batch-tag', {
      method: 'POST',
      body: JSON.stringify({ movieIds, tagName }),
    }),

  listDrives: () => request<DriveRecord[]>('/api/drives'),

  addDrive: (body: {
    name?: string;
    rootPath: string;
    autoWatch?: boolean;
    preferLocalNfo?: boolean;
    scanImmediately?: boolean;
  }) =>
    request<DriveRecord>('/api/drives', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  updateDrive: (id: string, patch: Partial<DriveRecord>) =>
    request<DriveRecord>(`/api/drives/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  deleteDrive: (id: string) =>
    request<{ ok: boolean }>(`/api/drives/${id}`, { method: 'DELETE' }),

  previewRelocateDrive: (id: string, newRootPath: string) =>
    request<DriveRelocatePreview>(`/api/drives/${id}/relocate/preview`, {
      method: 'POST',
      body: JSON.stringify({ newRootPath }),
    }),

  relocateDrive: (id: string, body: { newRootPath: string; newName?: string; scanAfter?: boolean }) =>
    request<{
      ok: boolean;
      drive: DriveRecord;
      totalFiles: number;
      matchedFiles: number;
      missingFiles: number;
    }>(`/api/drives/${id}/relocate`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  refreshDrives: () =>
    request<{ drives: DriveRecord[] }>('/api/drives/refresh', { method: 'POST', body: '{}' }),

  scanDrive: (id: string) =>
    request<{ started: boolean; progress: ScanProgress }>(`/api/drives/${id}/scan`, {
      method: 'POST',
      body: '{}',
    }),

  scanAllDrives: () =>
    request<{ started: boolean; progress: ScanProgress }>('/api/drives/scan-all', {
      method: 'POST',
      body: '{}',
    }),

  getScanProgress: () => request<ScanProgress>('/api/scan/progress'),

  listActors: (search?: string, gender?: 'all' | ActorGender) => {
    const qs = new URLSearchParams();
    if (search?.trim()) qs.set('search', search.trim());
    if (gender && gender !== 'all') qs.set('gender', gender);
    const q = qs.toString();
    return request<ActorRecord[]>(`/api/actors${q ? `?${q}` : ''}`);
  },

  getActorPage: (search: string, gender: 'all' | ActorGender, page: number, pageSize: number, favoriteOnly: boolean) => {
    const qs = new URLSearchParams({ search, gender, page: String(page), pageSize: String(pageSize) });
    if (favoriteOnly) qs.set('favoriteOnly', 'true');
    return request<{
      items: ActorRecord[];
      genderCounts: Record<'all' | ActorGender, number>;
      favoriteCount: number;
      withAvatarCount: number;
      totalWithAvatarCount: number;
    }>(`/api/actors?${qs}`);
  },

  getActorDetail: (id: string) =>
    request<ActorDetailResponse>(`/api/actors/${id}`),

  fetchActorProfile: (id: string) =>
    request<{
      ok: boolean;
      actor: ActorRecord | null;
      sources: string[];
      externalLinks: { javbusUrl: string; javdbUrl: string; wikiUrl: string | null };
    }>(`/api/actors/${id}/fetch-profile`, {
      method: 'POST',
      body: '{}',
    }),

  getActorAvatarCandidates: (id: string, refresh = false) =>
    request<{ candidates: ActorAvatarCandidate[]; total: number }>(
      `/api/actors/${id}/avatar-candidates${refresh ? '?refresh=1' : ''}`,
    ),

  applyActorAvatar: (
    id: string,
    payload: { url?: string; source?: string; referer?: string; dataUrl?: string },
  ) =>
    request<{ ok: boolean; actor: ActorRecord }>(`/api/actors/${id}/avatar`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateActor: async (
    id: string,
    patch: {
      name?: string;
      gender?: ActorGender;
      isFavorite?: boolean;
      aliases?: string[];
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
    },
  ): Promise<
    | { ok: true; actor: ActorRecord }
    | { ok: false; conflict: true; error: string; conflictActors: ActorRecord[] }
  > => {
    const res = await fetch(`/api/actors/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (res.status === 409 && Array.isArray(data.conflictActors)) {
      return {
        ok: false,
        conflict: true,
        error: String(data.error || '存在同名或同别名演员'),
        conflictActors: data.conflictActors as ActorRecord[],
      };
    }
    if (!res.ok) {
      throw new Error(String(data.error || `请求失败 (${res.status})`));
    }
    return { ok: true, actor: data as unknown as ActorRecord };
  },

  mergeActors: (targetActorId: string, sourceActorIds: string[]) =>
    request<{ ok: boolean; target: ActorRecord; mergedCount: number; movedMoviesCount: number }>(
      `/api/actors/${targetActorId}/merge`,
      {
        method: 'POST',
        body: JSON.stringify({ sourceActorIds }),
      },
    ),

  getActorAvatarSyncStatus: () =>
    request<ActorAvatarSyncStatus>('/api/actors/avatars/status'),

  syncActorAvatars: (opts?: { force?: boolean; refreshIndex?: boolean; actorIds?: string[] }) =>
    request<{ started: boolean; status: ActorAvatarSyncStatus }>('/api/actors/avatars/sync', {
      method: 'POST',
      body: JSON.stringify(opts ?? {}),
    }),

  listTags: () => request<TagRecord[]>('/api/tags'),

  deleteTag: (id: string) =>
    request<{ ok: boolean }>(`/api/tags/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  getScraperStatus: () => request<ScrapeQueueStatus>('/api/scraper/status'),

  startScrape: (includeFailed = false) =>
    request<{ queued: number; status: ScrapeQueueStatus }>('/api/scraper/start', {
      method: 'POST',
      body: JSON.stringify({ includeFailed }),
    }),

  stopScrape: () =>
    request<{ ok: boolean; status: ScrapeQueueStatus }>('/api/scraper/stop', {
      method: 'POST',
      body: '{}',
    }),

  getLanInfo: () => request<LanInfo>('/api/lan/info'),

  getSettings: () => request<AppSettings>('/api/settings'),

  updateSettings: (patch: Partial<AppSettings>) =>
    request<AppSettings>('/api/settings', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  detectPlayers: () =>
    request<{ potplayer: string | null; vlc: string | null; mpv: string | null }>('/api/player/detect'),

  getStorageInfo: () => request<StorageInfo>('/api/storage/info'),

  openStorageDir: () =>
    request<{ ok: boolean }>('/api/storage/open', { method: 'POST', body: '{}' }),

  changeStorageDir: (body: { targetDir?: string; migrateExisting?: boolean; resetToDefault?: boolean }) =>
    request<{ ok: boolean; targetDir: string; migrated: boolean; requiresRestart: boolean }>('/api/storage/change', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
};
