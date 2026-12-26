import type {
  ActorRecord,
  AppSettings,
  DriveRecord,
  LanInfo,
  LibraryStats,
  MovieSummary,
  ScanProgress,
  ScrapeQueueStatus,
  StorageInfo,
  TagRecord,
} from '../types';

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    ...init,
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

  rescrapeMovie: (id: string, code?: string) =>
    request<{ ok: boolean; error?: string; movie: MovieSummary }>(`/api/movies/${id}/rescrape`, {
      method: 'POST',
      body: JSON.stringify({ code }),
    }),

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

  listActors: (search?: string) =>
    request<ActorRecord[]>(`/api/actors${search ? `?search=${encodeURIComponent(search)}` : ''}`),

  listTags: () => request<TagRecord[]>('/api/tags'),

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
