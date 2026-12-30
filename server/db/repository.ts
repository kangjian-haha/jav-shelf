import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { DEFAULT_SETTINGS, type AppSettings } from './database.js';
import {
  normalizeStudioLookupKey,
  resolveBuiltInCanonicalStudio,
} from '../scraper/studioLogos.js';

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
  resumeSec: number;
  lastPlayedAt: string | null;
}

export interface TagRecord {
  id: string;
  name: string;
  kind: 'scraped' | 'custom';
  color: string | null;
  movieCount?: number;
}

export type ActorGender = 'female' | 'male' | 'unknown';

export function normalizeActorGender(raw: unknown): ActorGender {
  if (raw === 'female' || raw === 'male') return raw;
  return 'unknown';
}

export interface ActorExternalUrls {
  javbusUrl?: string;
  javdbUrl?: string;
}

export interface ActorRecord {
  id: string;
  name: string;
  gender: ActorGender;
  aliases: string[];
  avatarPath: string | null;
  movieCount: number;
  samplePoster: string | null;
  birthday: string | null;
  heightCm: number | null;
  cup: string | null;
  measurements: string | null;
  birthplace: string | null;
  bloodType: string | null;
  debutYear: string | null;
  hobbies: string | null;
  bio: string | null;
  javbusUrl: string | null;
  javdbUrl: string | null;
  wikiUrl: string | null;
  profileUpdatedAt: string | null;
}

export interface ActorProfilePatch {
  name?: string;
  gender?: ActorGender;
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
  profileUpdatedAt?: string | null;
}

export function normalizeActorLookupKey(raw: string): string {
  return raw.normalize('NFKC').replace(/\s+/g, '').toLowerCase();
}

export function dedupeActorAliases(canonicalName: string, aliases: string[]): string[] {
  const canonicalKey = normalizeActorLookupKey(canonicalName);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of aliases) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const key = normalizeActorLookupKey(trimmed);
    if (!key || key === canonicalKey || seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
    if (out.length >= 30) break;
  }
  return out;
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
  communityRating: number | null;
  communityRatingCount: number | null;
  isWatched: boolean;
  isFavorite: boolean;
  playCount: number;
  lastPlayedAt: string | null;
  hasSubtitle: boolean;
  isUncensored: boolean;
  is4k: boolean;
  isLtx: boolean;
  manualLocked: boolean;
  resolution: string | null;
  totalSizeBytes: number;
  posterPath: string | null;
  fanartPath: string | null;
  extrafanart: string[];
  scrapeStatus: string;
  scrapeSource: string | null;
  scrapeUrl: string | null;
  scrapeError: string | null;
  driveId: string;
  driveName: string;
  driveOnline: boolean;
  driveRootPath: string;
  notes: string;
  addedAt: string;
  updatedAt: string;
  actors: { id: string; name: string; gender: ActorGender; avatarPath: string | null }[];
  tags: TagRecord[];
  files: MovieFileRecord[];
}

export interface MovieQueryOptions {
  search?: string;
  driveId?: string;
  actorId?: string;
  tagId?: string;
  studio?: string;
  series?: string;
  year?: number;
  onlineOnly?: boolean;
  watched?: 'all' | 'watched' | 'unwatched';
  favoriteOnly?: boolean;
  subtitleOnly?: boolean;
  uncensoredOnly?: boolean;
  is4kOnly?: boolean;
  ltxOnly?: boolean;
  scrapeStatus?: string;
  maxDurationSec?: number;
  minDurationSec?: number;
  excludeMovieId?: string;
  sortBy?: 'added_desc' | 'release_desc' | 'rating_desc' | 'community_rating_desc' | 'code_asc' | 'size_desc' | 'plays_desc';
  page?: number;
  pageSize?: number;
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

type SqlRow = Record<string, unknown>;

export class LibraryRepository {
  constructor(private readonly db: DatabaseSync) {}

  checkpoint(): void {
    try {
      this.db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
    } catch {
      // ignore if checkpoint unsupported
    }
  }

  // ---------- Settings ----------

  getSettings(): AppSettings {
    const rows = this.db.prepare('SELECT key, value FROM settings').all() as {
      key: string;
      value: string;
    }[];
    const merged: Record<string, unknown> = { ...DEFAULT_SETTINGS };
    for (const row of rows) {
      if (row.key in DEFAULT_SETTINGS) {
        try {
          merged[row.key] = JSON.parse(row.value);
        } catch {
          merged[row.key] = row.value;
        }
      }
    }
    return merged as unknown as AppSettings;
  }

  updateSettings(patch: Partial<AppSettings>): AppSettings {
    const stmt = this.db.prepare(
      'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    );
    for (const [key, value] of Object.entries(patch)) {
      if (value !== undefined && key in DEFAULT_SETTINGS) {
        stmt.run(key, JSON.stringify(value));
      }
    }
    return this.getSettings();
  }

  // ---------- Drives ----------

  listDrives(): DriveRecord[] {
    const rows = this.db
      .prepare(
        `SELECT d.*,
          COUNT(DISTINCT m.id) AS movie_count,
          COALESCE(SUM(m.total_size_bytes), 0) AS total_size_bytes
         FROM drives d
         LEFT JOIN movies m ON m.drive_id = d.id
         GROUP BY d.id
         ORDER BY d.created_at ASC`,
      )
      .all() as SqlRow[];
    return rows.map((r) => this.mapDrive(r));
  }

  getDrive(id: string): DriveRecord | null {
    const row = this.db
      .prepare(
        `SELECT d.*,
          COUNT(DISTINCT m.id) AS movie_count,
          COALESCE(SUM(m.total_size_bytes), 0) AS total_size_bytes
         FROM drives d
         LEFT JOIN movies m ON m.drive_id = d.id
         WHERE d.id = ?
         GROUP BY d.id`,
      )
      .get(id) as SqlRow | undefined;
    return row ? this.mapDrive(row) : null;
  }

  createDrive(input: {
    name: string;
    rootPath: string;
    volumeLabel?: string | null;
    volumeSerial?: string | null;
    relativeSubpath?: string | null;
    autoWatch?: boolean;
    preferLocalNfo?: boolean;
  }): DriveRecord {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO drives (id, name, root_path, volume_label, volume_serial, relative_subpath, auto_watch, prefer_local_nfo, is_online, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
      )
      .run(
        id,
        input.name,
        input.rootPath,
        input.volumeLabel ?? null,
        input.volumeSerial ?? null,
        input.relativeSubpath ?? null,
        input.autoWatch === false ? 0 : 1,
        input.preferLocalNfo === false ? 0 : 1,
        now,
      );
    return this.getDrive(id)!;
  }

  updateDrive(
    id: string,
    patch: {
      name?: string;
      rootPath?: string;
      volumeLabel?: string | null;
      volumeSerial?: string | null;
      relativeSubpath?: string | null;
      autoWatch?: boolean;
      preferLocalNfo?: boolean;
      isOnline?: boolean;
      lastScannedAt?: string;
    },
  ): DriveRecord | null {
    const sets: string[] = [];
    const params: (string | number | null)[] = [];
    if (patch.name !== undefined) {
      sets.push('name = ?');
      params.push(patch.name);
    }
    if (patch.rootPath !== undefined) {
      sets.push('root_path = ?');
      params.push(patch.rootPath);
    }
    if (patch.volumeLabel !== undefined) {
      sets.push('volume_label = ?');
      params.push(patch.volumeLabel);
    }
    if (patch.volumeSerial !== undefined) {
      sets.push('volume_serial = ?');
      params.push(patch.volumeSerial);
    }
    if (patch.relativeSubpath !== undefined) {
      sets.push('relative_subpath = ?');
      params.push(patch.relativeSubpath);
    }
    if (patch.autoWatch !== undefined) {
      sets.push('auto_watch = ?');
      params.push(patch.autoWatch ? 1 : 0);
    }
    if (patch.preferLocalNfo !== undefined) {
      sets.push('prefer_local_nfo = ?');
      params.push(patch.preferLocalNfo ? 1 : 0);
    }
    if (patch.isOnline !== undefined) {
      sets.push('is_online = ?');
      params.push(patch.isOnline ? 1 : 0);
    }
    if (patch.lastScannedAt !== undefined) {
      sets.push('last_scanned_at = ?');
      params.push(patch.lastScannedAt);
    }
    if (sets.length === 0) return this.getDrive(id);

    params.push(id);
    this.db.prepare(`UPDATE drives SET ${sets.join(', ')} WHERE id = ?`).run(...params);
    return this.getDrive(id);
  }

  deleteDrive(id: string): boolean {
    const res = this.db.prepare('DELETE FROM drives WHERE id = ?').run(id);
    return Number(res.changes) > 0;
  }

  getDriveRelativeFilePaths(driveId: string): { relativePath: string; movieId: string }[] {
    const rows = this.db
      .prepare('SELECT relative_path, movie_id FROM movie_files WHERE drive_id = ?')
      .all(driveId) as { relative_path: string; movie_id: string }[];
    return rows.map((r) => ({
      relativePath: String(r.relative_path),
      movieId: String(r.movie_id),
    }));
  }

  findDriveByRootPath(rootPath: string, excludeDriveId?: string): DriveRecord | null {
    const normalizePath = (p: string) => {
      const trimmed = p.trim().replace(/[\\/]+$/, '');
      return process.platform === 'win32' ? trimmed.toLowerCase() : trimmed;
    };
    const target = normalizePath(rootPath);
    if (!target) return null;
    for (const d of this.listDrives()) {
      if (excludeDriveId && d.id === excludeDriveId) continue;
      if (normalizePath(d.rootPath) === target) return d;
    }
    return null;
  }

  // ---------- Movies & Files ----------

  findMovieByDriveAndCode(driveId: string, code: string): { id: string; scrapeStatus: string } | null {
    const row = this.db
      .prepare('SELECT id, scrape_status FROM movies WHERE drive_id = ? AND UPPER(code) = UPPER(?) LIMIT 1')
      .get(driveId, code) as { id: string; scrape_status: string } | undefined;
    return row ? { id: row.id, scrapeStatus: row.scrape_status } : null;
  }

  checkOwnedMovieCodes(rawCodes: string[]): Record<
    string,
    {
      id: string;
      code: string;
      title: string;
      driveName: string;
      driveOnline: boolean;
      totalSizeBytes: number;
      resolution: string | null;
      is4k: boolean;
      hasSubtitle: boolean;
      isLtx: boolean;
      isUncensored: boolean;
      isFavorite: boolean;
      isWatched: boolean;
      playCount: number;
      rating: number;
    }
  > {
    const compact = (val: string) => val.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    const expandKeys = (val: string): string[] => {
      const k = compact(val);
      if (!k) return [];
      const keys = [k];
      const fc2 = k.match(/^FC2(?:PPV)?(\d{2,8})$/);
      if (fc2) {
        keys.push(`FC2${fc2[1]}`, `FC2PPV${fc2[1]}`);
      }
      return keys;
    };

    const wantedKeyToPrimary = new Map<string, string>();
    for (const raw of rawCodes.slice(0, 300)) {
      if (typeof raw !== 'string') continue;
      const primary = compact(raw);
      if (!primary) continue;
      for (const aliasKey of expandKeys(raw)) {
        if (!wantedKeyToPrimary.has(aliasKey)) {
          wantedKeyToPrimary.set(aliasKey, primary);
        }
      }
    }

    if (wantedKeyToPrimary.size === 0) return {};

    const rows = this.db
      .prepare(
        `SELECT m.id, m.code, m.raw_code, m.title, m.total_size_bytes, m.resolution,
                m.is_4k, m.has_subtitle, m.is_ltx, m.is_uncensored, m.is_favorite,
                m.is_watched, m.play_count, m.rating,
                d.name AS drive_name, d.is_online AS drive_online
         FROM movies m
         JOIN drives d ON d.id = m.drive_id
         ORDER BY d.is_online DESC, m.is_4k DESC, m.has_subtitle DESC, m.total_size_bytes DESC`,
      )
      .all() as SqlRow[];

    const matches: Record<
      string,
      {
        id: string;
        code: string;
        title: string;
        driveName: string;
        driveOnline: boolean;
        totalSizeBytes: number;
        resolution: string | null;
        is4k: boolean;
        hasSubtitle: boolean;
        isLtx: boolean;
        isUncensored: boolean;
        isFavorite: boolean;
        isWatched: boolean;
        playCount: number;
        rating: number;
      }
    > = {};

    for (const r of rows) {
      const codeStr = String(r.code ?? '');
      const rawStr = r.raw_code ? String(r.raw_code) : '';
      const candidateKeys = [...expandKeys(codeStr), ...expandKeys(rawStr)];

      for (const ck of candidateKeys) {
        const primary = wantedKeyToPrimary.get(ck);
        if (!primary || matches[primary]) continue;
        matches[primary] = {
          id: String(r.id),
          code: codeStr,
          title: String(r.title ?? codeStr),
          driveName: String(r.drive_name ?? ''),
          driveOnline: Boolean(r.drive_online),
          totalSizeBytes: Number(r.total_size_bytes ?? 0),
          resolution: r.resolution ? String(r.resolution) : null,
          is4k: Boolean(r.is_4k),
          hasSubtitle: Boolean(r.has_subtitle),
          isLtx: Boolean(r.is_ltx),
          isUncensored: Boolean(r.is_uncensored),
          isFavorite: Boolean(r.is_favorite),
          isWatched: Boolean(r.is_watched),
          playCount: Number(r.play_count ?? 0),
          rating: Number(r.rating ?? 0),
        };
      }
    }

    return matches;
  }

  findMovieFile(driveId: string, relativePath: string): { id: string; movieId: string; mtimeMs: number } | null {
    const row = this.db
      .prepare('SELECT id, movie_id, mtime_ms FROM movie_files WHERE drive_id = ? AND relative_path = ?')
      .get(driveId, relativePath) as { id: string; movie_id: string; mtime_ms: number } | undefined;
    return row ? { id: row.id, movieId: row.movie_id, mtimeMs: Number(row.mtime_ms) } : null;
  }

  createMovie(input: {
    code: string;
    rawCode?: string | null;
    title: string;
    driveId: string;
    hasSubtitle?: boolean;
    isUncensored?: boolean;
    is4k?: boolean;
    isLtx?: boolean;
    resolution?: string | null;
    durationSec?: number | null;
    totalSizeBytes?: number;
    scrapeStatus?: string;
  }): string {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO movies (
          id, code, raw_code, title, drive_id, has_subtitle, is_uncensored, is_4k, is_ltx,
          resolution, duration_sec, total_size_bytes, scrape_status, added_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.code,
        input.rawCode ?? input.code,
        input.title,
        input.driveId,
        input.hasSubtitle ? 1 : 0,
        input.isUncensored ? 1 : 0,
        input.is4k ? 1 : 0,
        input.isLtx ? 1 : 0,
        input.resolution ?? null,
        input.durationSec ?? null,
        input.totalSizeBytes ?? 0,
        input.scrapeStatus ?? 'pending',
        now,
        now,
      );
    return id;
  }

  upsertMovieFile(input: {
    movieId: string;
    driveId: string;
    relativePath: string;
    fileName: string;
    extension: string;
    partNumber: number;
    partLabel: string | null;
    sizeBytes: number;
    mtimeMs: number;
    width?: number | null;
    height?: number | null;
    durationSec?: number | null;
    videoCodec?: string | null;
    audioCodec?: string | null;
  }): string {
    const existing = this.findMovieFile(input.driveId, input.relativePath);
    const id = existing?.id ?? crypto.randomUUID();
    this.db
      .prepare(
        `INSERT INTO movie_files (
          id, movie_id, drive_id, relative_path, file_name, extension,
          part_number, part_label, size_bytes, mtime_ms,
          width, height, duration_sec, video_codec, audio_codec
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(drive_id, relative_path) DO UPDATE SET
          movie_id = excluded.movie_id,
          part_number = excluded.part_number,
          part_label = excluded.part_label,
          size_bytes = excluded.size_bytes,
          mtime_ms = excluded.mtime_ms,
          width = COALESCE(excluded.width, movie_files.width),
          height = COALESCE(excluded.height, movie_files.height),
          duration_sec = COALESCE(excluded.duration_sec, movie_files.duration_sec),
          video_codec = COALESCE(excluded.video_codec, movie_files.video_codec),
          audio_codec = COALESCE(excluded.audio_codec, movie_files.audio_codec)`,
      )
      .run(
        id,
        input.movieId,
        input.driveId,
        input.relativePath,
        input.fileName,
        input.extension,
        input.partNumber,
        input.partLabel,
        input.sizeBytes,
        input.mtimeMs,
        input.width ?? null,
        input.height ?? null,
        input.durationSec ?? null,
        input.videoCodec ?? null,
        input.audioCodec ?? null,
      );

    this.recomputeMovieAggregates(input.movieId);
    return id;
  }

  recomputeMovieAggregates(movieId: string): void {
    const agg = this.db
      .prepare(
        `SELECT
          COALESCE(SUM(size_bytes), 0) AS total_size,
          COALESCE(SUM(duration_sec), 0) AS total_duration,
          MAX(height) AS max_height,
          MAX(width) AS max_width
         FROM movie_files WHERE movie_id = ?`,
      )
      .get(movieId) as SqlRow | undefined;

    if (!agg) return;
    const totalSize = Number(agg.total_size ?? 0);
    const totalDuration = Number(agg.total_duration ?? 0);
    const maxHeight = agg.max_height ? Number(agg.max_height) : null;
    const maxWidth = agg.max_width ? Number(agg.max_width) : null;

    let resolution: string | null = null;
    let is4k = 0;
    if (maxHeight) {
      if (maxHeight >= 2000 || (maxWidth && maxWidth >= 3800)) {
        resolution = '4K';
        is4k = 1;
      } else if (maxHeight >= 1000) {
        resolution = '1080P';
      } else if (maxHeight >= 680) {
        resolution = '720P';
      } else {
        resolution = 'SD';
      }
    }

    this.db
      .prepare(
        `UPDATE movies
         SET total_size_bytes = ?,
             duration_sec = CASE WHEN ? > 0 THEN ? ELSE duration_sec END,
             resolution = COALESCE(?, resolution),
             is_4k = CASE WHEN ? = 1 THEN 1 ELSE is_4k END,
             updated_at = ?
         WHERE id = ?`,
      )
      .run(totalSize, totalDuration, totalDuration, resolution, is4k, new Date().toISOString(), movieId);
  }

  pruneMissingDriveFiles(driveId: string, seenRelativePaths: Set<string>): number {
    const existing = this.db
      .prepare('SELECT id, movie_id, relative_path FROM movie_files WHERE drive_id = ?')
      .all(driveId) as { id: string; movie_id: string; relative_path: string }[];

    let removed = 0;
    const affectedMovies = new Set<string>();
    const delFile = this.db.prepare('DELETE FROM movie_files WHERE id = ?');

    for (const row of existing) {
      if (!seenRelativePaths.has(row.relative_path)) {
        delFile.run(row.id);
        affectedMovies.add(row.movie_id);
        removed++;
      }
    }

    // Delete movies on this drive that have zero remaining files
    for (const movieId of affectedMovies) {
      const countRow = this.db
        .prepare('SELECT COUNT(*) AS cnt FROM movie_files WHERE movie_id = ?')
        .get(movieId) as { cnt: number };
      if (Number(countRow.cnt) === 0) {
        this.db.prepare('DELETE FROM movies WHERE id = ?').run(movieId);
      } else {
        this.recomputeMovieAggregates(movieId);
      }
    }

    return removed;
  }

  updateMovieMetadata(
    movieId: string,
    patch: {
      code?: string;
      title?: string;
      originalTitle?: string | null;
      plot?: string | null;
      studio?: string | null;
      label?: string | null;
      series?: string | null;
      director?: string | null;
      releaseDate?: string | null;
      year?: number | null;
      durationSec?: number | null;
      rating?: number;
      communityRating?: number | null;
      communityRatingCount?: number | null;
      isWatched?: boolean;
      isFavorite?: boolean;
      hasSubtitle?: boolean;
      isUncensored?: boolean;
      is4k?: boolean;
      isLtx?: boolean;
      manualLocked?: boolean;
      posterPath?: string | null;
      fanartPath?: string | null;
      extrafanart?: string[];
      scrapeStatus?: string;
      scrapeSource?: string | null;
      scrapeUrl?: string | null;
      scrapeError?: string | null;
      notes?: string;
      actors?: string[];
      actorGenders?: Record<string, ActorGender>;
      actorUrls?: Record<string, ActorExternalUrls>;
      scrapedTags?: string[];
    },
  ): MovieSummary | null {
    const sets: string[] = [];
    const params: (string | number | null)[] = [];

    const add = (col: string, val: string | number | null) => {
      sets.push(`${col} = ?`);
      params.push(val);
    };

    if (patch.code !== undefined) add('code', patch.code);
    if (patch.title !== undefined) add('title', patch.title);
    if (patch.originalTitle !== undefined) add('original_title', patch.originalTitle);
    if (patch.plot !== undefined) add('plot', patch.plot);
    if (patch.studio !== undefined) add('studio', patch.studio);
    if (patch.label !== undefined) add('label', patch.label);
    if (patch.series !== undefined) add('series', patch.series);
    if (patch.director !== undefined) add('director', patch.director);
    if (patch.releaseDate !== undefined) add('release_date', patch.releaseDate);
    if (patch.year !== undefined) add('year', patch.year);
    if (patch.durationSec !== undefined) add('duration_sec', patch.durationSec);
    if (patch.rating !== undefined) add('rating', patch.rating);
    if (patch.communityRating !== undefined) add('community_rating', patch.communityRating);
    if (patch.communityRatingCount !== undefined) add('community_rating_count', patch.communityRatingCount);
    if (patch.isWatched !== undefined) add('is_watched', patch.isWatched ? 1 : 0);
    if (patch.isFavorite !== undefined) add('is_favorite', patch.isFavorite ? 1 : 0);
    if (patch.hasSubtitle !== undefined) add('has_subtitle', patch.hasSubtitle ? 1 : 0);
    if (patch.isUncensored !== undefined) add('is_uncensored', patch.isUncensored ? 1 : 0);
    if (patch.is4k !== undefined) add('is_4k', patch.is4k ? 1 : 0);
    if (patch.isLtx !== undefined) add('is_ltx', patch.isLtx ? 1 : 0);
    if (patch.manualLocked !== undefined) add('manual_locked', patch.manualLocked ? 1 : 0);
    if (patch.posterPath !== undefined) add('poster_path', patch.posterPath);
    if (patch.fanartPath !== undefined) add('fanart_path', patch.fanartPath);
    if (patch.extrafanart !== undefined) add('extrafanart_json', JSON.stringify(patch.extrafanart));
    if (patch.scrapeStatus !== undefined) add('scrape_status', patch.scrapeStatus);
    if (patch.scrapeSource !== undefined) add('scrape_source', patch.scrapeSource);
    if (patch.scrapeUrl !== undefined) add('scrape_url', patch.scrapeUrl);
    if (patch.scrapeError !== undefined) add('scrape_error', patch.scrapeError);
    if (patch.notes !== undefined) add('notes', patch.notes);

    add('updated_at', new Date().toISOString());

    params.push(movieId);
    this.db.prepare(`UPDATE movies SET ${sets.join(', ')} WHERE id = ?`).run(...params);

    if (patch.actors !== undefined) {
      this.setMovieActors(movieId, patch.actors, patch.actorGenders, patch.actorUrls);
    }

    if (patch.scrapedTags !== undefined) {
      this.replaceScrapedTags(movieId, patch.scrapedTags);
    }

    return this.getMovie(movieId);
  }

  recordPlay(movieId: string): MovieSummary | null {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `UPDATE movies
         SET play_count = play_count + 1,
             is_watched = 1,
             last_played_at = ?,
             updated_at = ?
         WHERE id = ?`,
      )
      .run(now, now, movieId);
    return this.getMovie(movieId);
  }

  updateFileProgress(
    movieId: string,
    fileId: string | undefined,
    positionSec: number,
    durationSec?: number,
  ): MovieSummary | null {
    const movie = this.getMovie(movieId);
    if (!movie) return null;
    const targetFile = fileId ? movie.files.find((f) => f.id === fileId) : movie.files[0];
    if (!targetFile) return movie;

    const cleanPos = Math.max(0, Number.isFinite(positionSec) ? positionSec : 0);
    const cleanDur =
      durationSec && Number.isFinite(durationSec) && durationSec > 0
        ? durationSec
        : targetFile.durationSec ?? movie.durationSec ?? 0;

    const finished = cleanDur > 30 && cleanPos / cleanDur >= 0.95;
    const savedPos = finished ? 0 : Math.floor(cleanPos);
    const now = new Date().toISOString();

    this.db
      .prepare('UPDATE movie_files SET resume_sec = ?, last_played_at = ? WHERE id = ?')
      .run(savedPos, now, targetFile.id);

    if (finished && !movie.isWatched) {
      this.db
        .prepare('UPDATE movies SET is_watched = 1, last_played_at = ?, updated_at = ? WHERE id = ?')
        .run(now, now, movieId);
    }

    return this.getMovie(movieId);
  }

  findActorIdByNameOrAlias(rawName: string, excludeActorId?: string): string | null {
    const trimmed = rawName.trim();
    const targetKey = normalizeActorLookupKey(trimmed);
    if (!targetKey) return null;

    const exact = this.db
      .prepare('SELECT id FROM actors WHERE name = ?')
      .get(trimmed) as { id: string } | undefined;
    if (exact && exact.id !== excludeActorId) {
      return exact.id;
    }

    const rows = this.db
      .prepare('SELECT id, name, aliases_json FROM actors')
      .all() as { id: string; name: string; aliases_json: string }[];

    for (const row of rows) {
      if (row.id === excludeActorId) continue;
      if (normalizeActorLookupKey(row.name) === targetKey) {
        return row.id;
      }
      const aliases = safeJsonArray(row.aliases_json);
      if (aliases.some((a) => normalizeActorLookupKey(a) === targetKey)) {
        return row.id;
      }
    }
    return null;
  }

  findActorConflicts(actorId: string, candidateNames: string[]): ActorRecord[] {
    const conflictIds = new Set<string>();
    for (const raw of candidateNames) {
      const hitId = this.findActorIdByNameOrAlias(raw, actorId);
      if (hitId) conflictIds.add(hitId);
    }
    const out: ActorRecord[] = [];
    for (const id of conflictIds) {
      const rec = this.getActor(id);
      if (rec) out.push(rec);
    }
    return out;
  }

  setMovieActors(
    movieId: string,
    actorNames: string[],
    actorGenders?: Record<string, ActorGender>,
    actorUrls?: Record<string, ActorExternalUrls>,
  ): void {
    this.db.prepare('DELETE FROM movie_actors WHERE movie_id = ?').run(movieId);
    const insertActor = this.db.prepare(
      'INSERT INTO actors (id, name, gender, javbus_url, javdb_url, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    );
    const updateGender = this.db.prepare('UPDATE actors SET gender = ? WHERE id = ?');
    const updateJavBusUrl = this.db.prepare('UPDATE actors SET javbus_url = ? WHERE id = ?');
    const updateJavDbUrl = this.db.prepare('UPDATE actors SET javdb_url = ? WHERE id = ?');
    const linkActor = this.db.prepare(
      'INSERT OR IGNORE INTO movie_actors (movie_id, actor_id) VALUES (?, ?)',
    );
    const now = new Date().toISOString();

    const genderByNormKey = new Map<string, ActorGender>();
    if (actorGenders) {
      for (const [k, v] of Object.entries(actorGenders)) {
        const normKey = normalizeActorLookupKey(k);
        const normVal = normalizeActorGender(v);
        if (normKey && normVal !== 'unknown') {
          genderByNormKey.set(normKey, normVal);
        }
      }
    }

    const cleanHttpUrl = (val: string | undefined): string | null => {
      const trimmed = val?.trim();
      return trimmed && /^https?:\/\//i.test(trimmed) ? trimmed : null;
    };

    const urlsByNormKey = new Map<string, ActorExternalUrls>();
    if (actorUrls) {
      for (const [k, v] of Object.entries(actorUrls)) {
        if (!v || typeof v !== 'object') continue;
        const normKey = normalizeActorLookupKey(k);
        if (!normKey) continue;
        const javbusUrl = cleanHttpUrl(v.javbusUrl) ?? undefined;
        const javdbUrl = cleanHttpUrl(v.javdbUrl) ?? undefined;
        if (javbusUrl || javdbUrl) {
          const prev = urlsByNormKey.get(normKey);
          urlsByNormKey.set(normKey, {
            javbusUrl: javbusUrl ?? prev?.javbusUrl,
            javdbUrl: javdbUrl ?? prev?.javdbUrl,
          });
        }
      }
    }

    for (const raw of actorNames) {
      const name = raw.trim();
      if (!name) continue;
      const normKey = normalizeActorLookupKey(name);
      const incomingGender = normalizeActorGender(
        actorGenders?.[name] ?? actorGenders?.[raw] ?? genderByNormKey.get(normKey),
      );
      const rawUrls = actorUrls?.[name] ?? actorUrls?.[raw] ?? urlsByNormKey.get(normKey);
      const incomingJavBusUrl = cleanHttpUrl(rawUrls?.javbusUrl);
      const incomingJavDbUrl = cleanHttpUrl(rawUrls?.javdbUrl);

      let actorId = this.findActorIdByNameOrAlias(name);
      if (!actorId) {
        actorId = crypto.randomUUID();
        insertActor.run(actorId, name, incomingGender, incomingJavBusUrl, incomingJavDbUrl, now);
      } else {
        if (incomingGender !== 'unknown') {
          updateGender.run(incomingGender, actorId);
        }
        if (incomingJavBusUrl) {
          updateJavBusUrl.run(incomingJavBusUrl, actorId);
        }
        if (incomingJavDbUrl) {
          updateJavDbUrl.run(incomingJavDbUrl, actorId);
        }
      }
      linkActor.run(movieId, actorId);
    }
  }

  replaceScrapedTags(movieId: string, tagNames: string[]): void {
    // Only replace 'scraped' tags so user's custom tags are never lost!
    this.db
      .prepare(
        `DELETE FROM movie_tags
         WHERE movie_id = ?
           AND tag_id IN (SELECT id FROM tags WHERE kind = 'scraped')`,
      )
      .run(movieId);

    // Exclude actor names / aliases of this movie from scraped tags
    const actorRows = this.db
      .prepare(
        `SELECT a.name, a.aliases_json
         FROM actors a
         JOIN movie_actors ma ON ma.actor_id = a.id
         WHERE ma.movie_id = ?`,
      )
      .all(movieId) as { name: string; aliases_json: string }[];
    const actorNames = new Set<string>();
    for (const r of actorRows) {
      if (r.name) actorNames.add(r.name.trim().toLowerCase());
      try {
        const aliases = JSON.parse(r.aliases_json || '[]') as unknown;
        if (Array.isArray(aliases)) {
          for (const a of aliases) {
            if (typeof a === 'string' && a.trim()) actorNames.add(a.trim().toLowerCase());
          }
        }
      } catch {
        // ignore malformed json
      }
    }

    for (const raw of tagNames) {
      const name = raw.trim();
      if (!name || actorNames.has(name.toLowerCase())) continue;
      const tag = this.ensureTag(name, 'scraped');
      this.db
        .prepare('INSERT OR IGNORE INTO movie_tags (movie_id, tag_id) VALUES (?, ?)')
        .run(movieId, tag.id);
    }
  }

  ensureTag(name: string, kind: 'scraped' | 'custom', color?: string | null): TagRecord {
    const trimmed = name.trim();
    const existing = this.db
      .prepare('SELECT id, name, kind, color FROM tags WHERE name = ? AND kind = ?')
      .get(trimmed, kind) as SqlRow | undefined;
    if (existing) {
      return {
        id: String(existing.id),
        name: String(existing.name),
        kind: existing.kind as 'scraped' | 'custom',
        color: existing.color ? String(existing.color) : null,
      };
    }

    const id = crypto.randomUUID();
    this.db
      .prepare('INSERT INTO tags (id, name, kind, color, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(id, trimmed, kind, color ?? null, new Date().toISOString());
    return { id, name: trimmed, kind, color: color ?? null };
  }

  addTagToMovie(movieId: string, name: string, kind: 'custom' | 'scraped' = 'custom', color?: string): TagRecord {
    const tag = this.ensureTag(name, kind, color);
    this.db
      .prepare('INSERT OR IGNORE INTO movie_tags (movie_id, tag_id) VALUES (?, ?)')
      .run(movieId, tag.id);
    return tag;
  }

  removeTagFromMovie(movieId: string, tagId: string): void {
    this.db.prepare('DELETE FROM movie_tags WHERE movie_id = ? AND tag_id = ?').run(movieId, tagId);
    // Clean up orphaned custom tag if it is no longer attached to any movie
    const remaining = this.db
      .prepare('SELECT COUNT(*) AS cnt FROM movie_tags WHERE tag_id = ?')
      .get(tagId) as { cnt: number };
    if (Number(remaining?.cnt ?? 0) === 0) {
      this.db.prepare("DELETE FROM tags WHERE id = ? AND kind = 'custom'").run(tagId);
    }
  }

  batchAddCustomTag(movieIds: string[], tagName: string, color?: string): TagRecord {
    const tag = this.ensureTag(tagName, 'custom', color);
    const stmt = this.db.prepare('INSERT OR IGNORE INTO movie_tags (movie_id, tag_id) VALUES (?, ?)');
    for (const movieId of movieIds) {
      stmt.run(movieId, tag.id);
    }
    return tag;
  }

  deleteTag(tagId: string): boolean {
    const res = this.db.prepare('DELETE FROM tags WHERE id = ?').run(tagId);
    return Number(res.changes) > 0;
  }

  listTags(kind?: 'scraped' | 'custom'): TagRecord[] {
    const where = kind ? 'WHERE t.kind = ?' : '';
    const sql = `
      SELECT t.id, t.name, t.kind, t.color, COUNT(mt.movie_id) AS movie_count
      FROM tags t
      LEFT JOIN movie_tags mt ON mt.tag_id = t.id
      ${where}
      GROUP BY t.id
      HAVING movie_count > 0 OR t.kind = 'custom'
      ORDER BY t.kind = 'custom' DESC, movie_count DESC, t.name ASC
    `;
    const rows = (kind ? this.db.prepare(sql).all(kind) : this.db.prepare(sql).all()) as SqlRow[];
    return rows.map((r) => ({
      id: String(r.id),
      name: String(r.name),
      kind: r.kind as 'scraped' | 'custom',
      color: r.color ? String(r.color) : null,
      movieCount: Number(r.movie_count ?? 0),
    }));
  }

  listActors(search?: string, gender?: 'all' | ActorGender): ActorRecord[] {
    const params: string[] = [];
    const conditions: string[] = [];
    if (search?.trim()) {
      conditions.push('(a.name LIKE ? OR a.aliases_json LIKE ?)');
      const like = `%${search.trim()}%`;
      params.push(like, like);
    }
    if (gender && gender !== 'all') {
      conditions.push('a.gender = ?');
      params.push(gender);
    }
    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const rows = this.db
      .prepare(
        `SELECT a.id, a.name, a.gender, a.aliases_json, a.avatar_path,
                a.birthday, a.height_cm, a.cup, a.measurements, a.birthplace,
                a.blood_type, a.debut_year, a.hobbies, a.bio, a.javbus_url, a.javdb_url, a.wiki_url, a.profile_updated_at,
                COUNT(DISTINCT ma.movie_id) AS movie_count,
                (SELECT m.poster_path FROM movies m
                 JOIN movie_actors ma2 ON ma2.movie_id = m.id
                 WHERE ma2.actor_id = a.id AND m.poster_path IS NOT NULL
                 ORDER BY m.release_date DESC LIMIT 1) AS sample_poster
         FROM actors a
         JOIN movie_actors ma ON ma.actor_id = a.id
         ${where}
         GROUP BY a.id
         ORDER BY movie_count DESC, a.name ASC`,
      )
      .all(...params) as SqlRow[];

    return rows.map((r) => this.mapActor(r));
  }

  private mapActor(r: SqlRow): ActorRecord {
    return {
      id: String(r.id),
      name: String(r.name),
      gender: normalizeActorGender(r.gender),
      aliases: safeJsonArray(r.aliases_json),
      avatarPath: r.avatar_path ? String(r.avatar_path) : null,
      movieCount: Number(r.movie_count ?? 0),
      samplePoster: r.sample_poster ? String(r.sample_poster) : null,
      birthday: r.birthday ? String(r.birthday) : null,
      heightCm: r.height_cm != null ? Number(r.height_cm) : null,
      cup: r.cup ? String(r.cup) : null,
      measurements: r.measurements ? String(r.measurements) : null,
      birthplace: r.birthplace ? String(r.birthplace) : null,
      bloodType: r.blood_type ? String(r.blood_type) : null,
      debutYear: r.debut_year ? String(r.debut_year) : null,
      hobbies: r.hobbies ? String(r.hobbies) : null,
      bio: r.bio ? String(r.bio) : null,
      javbusUrl: r.javbus_url ? String(r.javbus_url) : null,
      javdbUrl: r.javdb_url ? String(r.javdb_url) : null,
      wikiUrl: r.wiki_url ? String(r.wiki_url) : null,
      profileUpdatedAt: r.profile_updated_at ? String(r.profile_updated_at) : null,
    };
  }

  getActor(actorId: string): ActorRecord | null {
    const row = this.db
      .prepare(
        `SELECT a.id, a.name, a.gender, a.aliases_json, a.avatar_path,
                a.birthday, a.height_cm, a.cup, a.measurements, a.birthplace,
                a.blood_type, a.debut_year, a.hobbies, a.bio, a.javbus_url, a.javdb_url, a.wiki_url, a.profile_updated_at,
                COUNT(DISTINCT ma.movie_id) AS movie_count,
                (SELECT m.poster_path FROM movies m
                 JOIN movie_actors ma2 ON ma2.movie_id = m.id
                 WHERE ma2.actor_id = a.id AND m.poster_path IS NOT NULL
                 ORDER BY m.release_date DESC LIMIT 1) AS sample_poster
         FROM actors a
         LEFT JOIN movie_actors ma ON ma.actor_id = a.id
         WHERE a.id = ?
         GROUP BY a.id`,
      )
      .get(actorId) as SqlRow | undefined;
    return row ? this.mapActor(row) : null;
  }

  updateActorProfile(actorId: string, patch: ActorProfilePatch): ActorRecord | null {
    const existing = this.getActor(actorId);
    if (!existing) return null;

    const nextName = patch.name !== undefined ? patch.name.trim() : existing.name;
    if (!nextName) {
      throw new Error('演员主名不能为空');
    }

    const sets: string[] = [];
    const params: (string | number | null)[] = [];
    const add = (col: string, val: string | number | null) => {
      sets.push(`${col} = ?`);
      params.push(val);
    };

    if (patch.name !== undefined && nextName !== existing.name) {
      add('name', nextName);
    }

    if (patch.gender !== undefined) {
      add('gender', normalizeActorGender(patch.gender));
    }

    if (patch.aliases !== undefined || (patch.name !== undefined && nextName !== existing.name)) {
      const rawAliases = patch.aliases ?? existing.aliases;
      const cleaned = dedupeActorAliases(nextName, rawAliases);
      add('aliases_json', JSON.stringify(cleaned));
    }

    if (patch.birthday !== undefined) add('birthday', patch.birthday);
    if (patch.heightCm !== undefined) add('height_cm', patch.heightCm);
    if (patch.cup !== undefined) add('cup', patch.cup);
    if (patch.measurements !== undefined) add('measurements', patch.measurements);
    if (patch.birthplace !== undefined) add('birthplace', patch.birthplace);
    if (patch.bloodType !== undefined) add('blood_type', patch.bloodType);
    if (patch.debutYear !== undefined) add('debut_year', patch.debutYear);
    if (patch.hobbies !== undefined) add('hobbies', patch.hobbies);
    if (patch.bio !== undefined) add('bio', patch.bio);
    if (patch.javbusUrl !== undefined) add('javbus_url', patch.javbusUrl);
    if (patch.javdbUrl !== undefined) add('javdb_url', patch.javdbUrl);
    if (patch.wikiUrl !== undefined) add('wiki_url', patch.wikiUrl);
    if (patch.profileUpdatedAt !== undefined) add('profile_updated_at', patch.profileUpdatedAt);

    if (sets.length > 0) {
      params.push(actorId);
      this.db.prepare(`UPDATE actors SET ${sets.join(', ')} WHERE id = ?`).run(...params);
    }
    return this.getActor(actorId);
  }

  mergeActors(
    targetActorId: string,
    sourceActorIds: string[],
  ): { target: ActorRecord; mergedCount: number; movedMoviesCount: number } {
    const target = this.getActor(targetActorId);
    if (!target) {
      throw new Error('目标保留演员不存在');
    }

    const uniqueSourceIds = Array.from(
      new Set(sourceActorIds.map((id) => id.trim()).filter((id) => id && id !== targetActorId)),
    );
    if (uniqueSourceIds.length === 0) {
      throw new Error('请至少选择一位需要合并的重复演员');
    }

    const sources: ActorRecord[] = [];
    for (const sid of uniqueSourceIds) {
      const s = this.getActor(sid);
      if (s) sources.push(s);
    }
    if (sources.length === 0) {
      throw new Error('未找到可合并的演员记录');
    }

    const mergedAliases = dedupeActorAliases(target.name, [
      ...target.aliases,
      ...sources.flatMap((s) => [s.name, ...s.aliases]),
    ]);

    const firstNonEmpty = <K extends keyof ActorRecord>(key: K): ActorRecord[K] => {
      if (target[key]) return target[key];
      for (const s of sources) {
        if (s[key]) return s[key];
      }
      return target[key];
    };

    const resolvedGender: ActorGender =
      target.gender !== 'unknown'
        ? target.gender
        : sources.find((s) => s.gender !== 'unknown')?.gender ?? 'unknown';

    let movedMoviesCount = 0;
    this.db.exec('BEGIN');
    try {
      const insertLink = this.db.prepare(
        `INSERT OR IGNORE INTO movie_actors (movie_id, actor_id)
         SELECT movie_id, ? FROM movie_actors WHERE actor_id = ?`,
      );
      const deleteActor = this.db.prepare('DELETE FROM actors WHERE id = ?');

      for (const src of sources) {
        const res = insertLink.run(targetActorId, src.id);
        movedMoviesCount += Number(res.changes ?? 0);
        deleteActor.run(src.id);
      }

      this.db
        .prepare(
          `UPDATE actors
           SET gender = ?,
               aliases_json = ?,
               avatar_path = ?,
               birthday = ?,
               height_cm = ?,
               cup = ?,
               measurements = ?,
               birthplace = ?,
               blood_type = ?,
               debut_year = ?,
               hobbies = ?,
               bio = ?,
               javbus_url = ?,
               javdb_url = ?,
               wiki_url = ?
           WHERE id = ?`,
        )
        .run(
          resolvedGender,
          JSON.stringify(mergedAliases),
          firstNonEmpty('avatarPath') ?? null,
          firstNonEmpty('birthday') ?? null,
          firstNonEmpty('heightCm') ?? null,
          firstNonEmpty('cup') ?? null,
          firstNonEmpty('measurements') ?? null,
          firstNonEmpty('birthplace') ?? null,
          firstNonEmpty('bloodType') ?? null,
          firstNonEmpty('debutYear') ?? null,
          firstNonEmpty('hobbies') ?? null,
          firstNonEmpty('bio') ?? null,
          firstNonEmpty('javbusUrl') ?? null,
          firstNonEmpty('javdbUrl') ?? null,
          firstNonEmpty('wikiUrl') ?? null,
          targetActorId,
        );

      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    const updated = this.getActor(targetActorId);
    if (!updated) {
      throw new Error('合并后读取演员信息失败');
    }
    return {
      target: updated,
      mergedCount: sources.length,
      movedMoviesCount,
    };
  }

  getActorByName(
    name: string,
  ): { id: string; name: string; gender: ActorGender; aliases: string[]; avatarPath: string | null } | null {
    const id = this.findActorIdByNameOrAlias(name);
    if (!id) return null;
    const row = this.db
      .prepare('SELECT id, name, gender, aliases_json, avatar_path FROM actors WHERE id = ?')
      .get(id) as SqlRow | undefined;
    if (!row) return null;
    return {
      id: String(row.id),
      name: String(row.name),
      gender: normalizeActorGender(row.gender),
      aliases: safeJsonArray(row.aliases_json),
      avatarPath: row.avatar_path ? String(row.avatar_path) : null,
    };
  }

  updateActorAvatar(actorId: string, avatarPath: string | null): void {
    this.db.prepare('UPDATE actors SET avatar_path = ? WHERE id = ?').run(avatarPath, actorId);
  }

  listStudios(): { name: string; count: number }[] {
    const rows = this.db
      .prepare(
        `SELECT studio AS name, COUNT(*) AS cnt
         FROM movies
         WHERE studio IS NOT NULL AND studio != ''
         GROUP BY studio
         ORDER BY cnt DESC, studio ASC`,
      )
      .all() as SqlRow[];
    return rows.map((r) => ({ name: String(r.name), count: Number(r.cnt) }));
  }

  listYears(): { year: number; count: number }[] {
    const rows = this.db
      .prepare(
        `SELECT year, COUNT(*) AS cnt
         FROM movies
         WHERE year IS NOT NULL
         GROUP BY year
         ORDER BY year DESC`,
      )
      .all() as SqlRow[];
    return rows.map((r) => ({ year: Number(r.year), count: Number(r.cnt) }));
  }

  private buildMovieWhereClause(opts: MovieQueryOptions = {}): {
    whereClause: string;
    params: (string | number)[];
  } {
    const conditions: string[] = [];
    const params: (string | number)[] = [];

    if (opts.search?.trim()) {
      const q = `%${opts.search.trim()}%`;
      conditions.push(`(
        m.code LIKE ? OR m.title LIKE ? OR m.original_title LIKE ? OR m.studio LIKE ? OR m.series LIKE ?
        OR EXISTS (SELECT 1 FROM movie_actors ma JOIN actors a ON a.id = ma.actor_id WHERE ma.movie_id = m.id AND (a.name LIKE ? OR a.aliases_json LIKE ?))
        OR EXISTS (SELECT 1 FROM movie_tags mt JOIN tags t ON t.id = mt.tag_id WHERE mt.movie_id = m.id AND t.name LIKE ?)
      )`);
      params.push(q, q, q, q, q, q, q, q);
    }

    if (opts.driveId) {
      conditions.push('m.drive_id = ?');
      params.push(opts.driveId);
    }
    if (opts.actorId) {
      conditions.push('EXISTS (SELECT 1 FROM movie_actors ma WHERE ma.movie_id = m.id AND ma.actor_id = ?)');
      params.push(opts.actorId);
    }
    if (opts.tagId) {
      conditions.push('EXISTS (SELECT 1 FROM movie_tags mt WHERE mt.movie_id = m.id AND mt.tag_id = ?)');
      params.push(opts.tagId);
    }
    if (opts.studio) {
      conditions.push('m.studio = ?');
      params.push(opts.studio);
    }
    if (opts.series) {
      conditions.push('m.series = ?');
      params.push(opts.series);
    }
    if (opts.year) {
      conditions.push('m.year = ?');
      params.push(opts.year);
    }
    if (opts.onlineOnly) {
      conditions.push('d.is_online = 1');
    }
    if (opts.watched === 'watched') {
      conditions.push('m.is_watched = 1');
    } else if (opts.watched === 'unwatched') {
      conditions.push('m.is_watched = 0');
    }
    if (opts.favoriteOnly) {
      conditions.push('m.is_favorite = 1');
    }
    if (opts.subtitleOnly) {
      conditions.push('m.has_subtitle = 1');
    }
    if (opts.uncensoredOnly) {
      conditions.push('m.is_uncensored = 1');
    }
    if (opts.is4kOnly) {
      conditions.push('m.is_4k = 1');
    }
    if (opts.ltxOnly) {
      conditions.push('m.is_ltx = 1');
    }
    if (opts.scrapeStatus) {
      conditions.push('m.scrape_status = ?');
      params.push(opts.scrapeStatus);
    }
    if (opts.maxDurationSec && opts.maxDurationSec > 0) {
      conditions.push('m.duration_sec IS NOT NULL AND m.duration_sec > 0 AND m.duration_sec <= ?');
      params.push(opts.maxDurationSec);
    }
    if (opts.minDurationSec && opts.minDurationSec > 0) {
      conditions.push('m.duration_sec IS NOT NULL AND m.duration_sec >= ?');
      params.push(opts.minDurationSec);
    }
    if (opts.excludeMovieId) {
      conditions.push('m.id != ?');
      params.push(opts.excludeMovieId);
    }

    return {
      whereClause: conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '',
      params,
    };
  }

  queryMovies(opts: MovieQueryOptions = {}): { items: MovieSummary[]; total: number; page: number; pageSize: number } {
    const { whereClause, params } = this.buildMovieWhereClause(opts);
    const orderMap: Record<NonNullable<MovieQueryOptions['sortBy']>, string> = {
      added_desc: 'm.added_at DESC',
      release_desc: "COALESCE(m.release_date, '') DESC, m.added_at DESC",
      rating_desc: 'm.rating DESC, m.added_at DESC',
      community_rating_desc: 'COALESCE(m.community_rating, 0) DESC, COALESCE(m.community_rating_count, 0) DESC, m.added_at DESC',
      code_asc: 'm.code ASC',
      size_desc: 'm.total_size_bytes DESC',
      plays_desc: 'm.play_count DESC, m.last_played_at DESC',
    };
    const orderBy = orderMap[opts.sortBy ?? 'added_desc'] ?? 'm.added_at DESC';

    const page = Math.max(1, opts.page ?? 1);
    const pageSize = Math.min(200, Math.max(1, opts.pageSize ?? 48));
    const offset = (page - 1) * pageSize;

    const countRow = this.db
      .prepare(`SELECT COUNT(*) AS total FROM movies m JOIN drives d ON d.id = m.drive_id ${whereClause}`)
      .get(...params) as { total: number };
    const total = Number(countRow.total);

    const rows = this.db
      .prepare(
        `SELECT m.*, d.name AS drive_name, d.is_online AS drive_online, d.root_path AS drive_root_path
         FROM movies m
         JOIN drives d ON d.id = m.drive_id
         ${whereClause}
         ORDER BY ${orderBy}
         LIMIT ? OFFSET ?`,
      )
      .all(...params, pageSize, offset) as SqlRow[];

    const items = rows.map((row) => this.hydrateMovie(row));
    return { items, total, page, pageSize };
  }

  getMovie(movieId: string): MovieSummary | null {
    const row = this.db
      .prepare(
        `SELECT m.*, d.name AS drive_name, d.is_online AS drive_online, d.root_path AS drive_root_path
         FROM movies m
         JOIN drives d ON d.id = m.drive_id
         WHERE m.id = ?`,
      )
      .get(movieId) as SqlRow | undefined;
    return row ? this.hydrateMovie(row) : null;
  }

  getMovieFileById(fileId: string): (MovieFileRecord & { driveRootPath: string; driveOnline: boolean }) | null {
    const row = this.db
      .prepare(
        `SELECT f.*, d.root_path AS drive_root_path, d.is_online AS drive_online
         FROM movie_files f
         JOIN drives d ON d.id = f.drive_id
         WHERE f.id = ?`,
      )
      .get(fileId) as SqlRow | undefined;
    if (!row) return null;
    return {
      ...this.mapMovieFile(row),
      driveRootPath: String(row.drive_root_path),
      driveOnline: Boolean(row.drive_online),
    };
  }

  getPendingScrapeMovieIds(includeFailed = false): string[] {
    const sql = includeFailed
      ? `SELECT id FROM movies WHERE manual_locked = 0 AND scrape_status IN ('pending', 'failed', 'queued') ORDER BY added_at DESC`
      : `SELECT id FROM movies WHERE manual_locked = 0 AND scrape_status IN ('pending', 'queued') ORDER BY added_at DESC`;
    const rows = this.db.prepare(sql).all() as { id: string }[];
    return rows.map((r) => r.id);
  }

  getRandomMovie(opts: MovieQueryOptions = {}): MovieSummary | null {
    const { whereClause, params } = this.buildMovieWhereClause(opts);
    const row = this.db
      .prepare(
        `SELECT m.*, d.name AS drive_name, d.is_online AS drive_online, d.root_path AS drive_root_path
         FROM movies m
         JOIN drives d ON d.id = m.drive_id
         ${whereClause}
         ORDER BY RANDOM()
         LIMIT 1`,
      )
      .get(...params) as SqlRow | undefined;
    return row ? this.hydrateMovie(row) : null;
  }

  getHomeFeed(): {
    spotlightPool: MovieSummary[];
    continueWatching: {
      movie: MovieSummary;
      resumeSec: number;
      durationSec: number;
      progressPct: number;
    }[];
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
  } {
    const selectBase = `
      SELECT m.*, d.name AS drive_name, d.is_online AS drive_online, d.root_path AS drive_root_path
      FROM movies m
      JOIN drives d ON d.id = m.drive_id
    `;

    // 1. Spotlight pool: prefer online movies with crisp fanart/poster, weighted toward favorites/high-rating/4K
    const spotlightRows = this.db
      .prepare(
        `${selectBase}
         WHERE (m.fanart_path IS NOT NULL AND m.fanart_path != '')
            OR (m.poster_path IS NOT NULL AND m.poster_path != '')
         ORDER BY d.is_online DESC,
                  (CASE WHEN m.fanart_path IS NOT NULL AND m.fanart_path != '' THEN 1 ELSE 0 END) DESC,
                  (m.is_favorite * 2 + (CASE WHEN m.rating >= 4 THEN 2 ELSE 0 END) + m.is_4k) DESC,
                  RANDOM()
         LIMIT 8`,
      )
      .all() as SqlRow[];
    const fallbackSpotlightRows =
      spotlightRows.length > 0
        ? spotlightRows
        : (this.db
            .prepare(`${selectBase} ORDER BY d.is_online DESC, m.added_at DESC LIMIT 6`)
            .all() as SqlRow[]);
    const spotlightPool = fallbackSpotlightRows.map((r) => this.hydrateMovie(r));

    // 2. Continue watching: movies with resume_sec > 5 on any associated file
    const resumeRows = this.db
      .prepare(
        `SELECT m.*, d.name AS drive_name, d.is_online AS drive_online, d.root_path AS drive_root_path,
                MAX(f.resume_sec) AS max_resume_sec,
                MAX(COALESCE(f.duration_sec, m.duration_sec, 0)) AS ref_duration_sec,
                MAX(COALESCE(f.last_played_at, m.last_played_at, m.updated_at)) AS sort_played_at
         FROM movies m
         JOIN drives d ON d.id = m.drive_id
         JOIN movie_files f ON f.movie_id = m.id
         WHERE f.resume_sec > 5
         GROUP BY m.id
         ORDER BY sort_played_at DESC
         LIMIT 10`,
      )
      .all() as SqlRow[];

    const continueWatching = resumeRows.map((r) => {
      const resumeSec = Number(r.max_resume_sec ?? 0);
      const durationSec = Number(r.ref_duration_sec ?? 0);
      const progressPct =
        durationSec > 0 ? Math.min(99, Math.max(1, Math.round((resumeSec / durationSec) * 100))) : 0;
      return {
        movie: this.hydrateMovie(r),
        resumeSec,
        durationSec,
        progressPct,
      };
    });

    // 3. Recently added
    const recentlyAdded = (
      this.db.prepare(`${selectBase} ORDER BY m.added_at DESC LIMIT 12`).all() as SqlRow[]
    ).map((r) => this.hydrateMovie(r));

    // 4. Unwatched gems (prioritize online + artwork, randomized for fresh discovery)
    const unwatchedGems = (
      this.db
        .prepare(
          `${selectBase}
           WHERE m.is_watched = 0
           ORDER BY d.is_online DESC,
                    (CASE WHEN m.fanart_path IS NOT NULL OR m.poster_path IS NOT NULL THEN 1 ELSE 0 END) DESC,
                    RANDOM()
           LIMIT 12`,
        )
        .all() as SqlRow[]
    ).map((r) => this.hydrateMovie(r));

    // 5. Favorites & high-rated
    const favorites = (
      this.db
        .prepare(
          `${selectBase}
           WHERE m.is_favorite = 1 OR m.rating >= 4
           ORDER BY m.is_favorite DESC, m.rating DESC, COALESCE(m.release_date, '') DESC, m.added_at DESC
           LIMIT 12`,
        )
        .all() as SqlRow[]
    ).map((r) => this.hydrateMovie(r));

    // 6. Top actors rail (watched + collected count)
    const actorRows = this.db
      .prepare(
        `SELECT a.id, a.name, a.avatar_path,
                COUNT(DISTINCT ma.movie_id) AS movie_count,
                SUM(CASE WHEN m.is_watched = 1 THEN 1 ELSE 0 END) AS watched_count,
                (SELECT m2.poster_path FROM movies m2
                 JOIN movie_actors ma2 ON ma2.movie_id = m2.id
                 WHERE ma2.actor_id = a.id AND m2.poster_path IS NOT NULL
                 ORDER BY m2.release_date DESC LIMIT 1) AS sample_poster
         FROM actors a
         JOIN movie_actors ma ON ma.actor_id = a.id
         JOIN movies m ON m.id = ma.movie_id
         GROUP BY a.id
         ORDER BY watched_count DESC, movie_count DESC, a.name ASC
         LIMIT 14`,
      )
      .all() as SqlRow[];

    const topActors = actorRows.map((r) => ({
      id: String(r.id),
      name: String(r.name),
      avatarPath: r.avatar_path ? String(r.avatar_path) : null,
      samplePoster: r.sample_poster ? String(r.sample_poster) : null,
      movieCount: Number(r.movie_count ?? 0),
      watchedCount: Number(r.watched_count ?? 0),
    }));

    // 7. Personalized "Because you watch..." shelf (top actor with >=2 movies, else top studio with >=2 movies)
    let becauseYouWatch: {
      kind: 'actor' | 'studio';
      id?: string;
      name: string;
      movies: MovieSummary[];
    } | null = null;

    const topActorCandidate = topActors.find((a) => a.movieCount >= 2);
    if (topActorCandidate) {
      const actorMovies = (
        this.db
          .prepare(
            `${selectBase}
             WHERE EXISTS (SELECT 1 FROM movie_actors ma WHERE ma.movie_id = m.id AND ma.actor_id = ?)
             ORDER BY m.is_watched ASC, COALESCE(m.release_date, '') DESC, m.added_at DESC
             LIMIT 10`,
          )
          .all(topActorCandidate.id) as SqlRow[]
      ).map((r) => this.hydrateMovie(r));

      if (actorMovies.length >= 2) {
        becauseYouWatch = {
          kind: 'actor',
          id: topActorCandidate.id,
          name: topActorCandidate.name,
          movies: actorMovies,
        };
      }
    }

    if (!becauseYouWatch) {
      const topStudio = this.db
        .prepare(
          `SELECT studio AS name, COUNT(*) AS cnt
           FROM movies
           WHERE studio IS NOT NULL AND studio != ''
           GROUP BY studio
           HAVING cnt >= 2
           ORDER BY SUM(play_count) DESC, cnt DESC
           LIMIT 1`,
        )
        .get() as { name: string; cnt: number } | undefined;

      if (topStudio?.name) {
        const studioMovies = (
          this.db
            .prepare(
              `${selectBase}
               WHERE m.studio = ?
               ORDER BY m.is_watched ASC, COALESCE(m.release_date, '') DESC, m.added_at DESC
               LIMIT 10`,
            )
            .all(topStudio.name) as SqlRow[]
        ).map((r) => this.hydrateMovie(r));

        if (studioMovies.length >= 2) {
          becauseYouWatch = {
            kind: 'studio',
            name: topStudio.name,
            movies: studioMovies,
          };
        }
      }
    }

    return {
      spotlightPool,
      continueWatching,
      recentlyAdded,
      unwatchedGems,
      favorites,
      topActors,
      becauseYouWatch,
    };
  }

  getDuplicateMovieGroups(): {
    totalGroups: number;
    totalDuplicateMovies: number;
    reclaimableBytes: number;
    groups: {
      normalizedCode: string;
      displayCode: string;
      recommendedMovieId: string;
      reclaimableBytes: number;
      movies: MovieSummary[];
    }[];
  } {
    const rows = this.db
      .prepare(
        `SELECT m.*, d.name AS drive_name, d.is_online AS drive_online, d.root_path AS drive_root_path
         FROM movies m
         JOIN drives d ON d.id = m.drive_id
         ORDER BY d.is_online DESC, m.is_4k DESC, m.has_subtitle DESC, m.is_ltx DESC, m.total_size_bytes DESC`,
      )
      .all() as SqlRow[];

    const normalizeKey = (raw: string) => {
      const compact = raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
      const fc2 = compact.match(/^FC2(?:PPV)?(\d{5,8})$/);
      return fc2 ? `FC2PPV${fc2[1]}` : compact;
    };

    const grouped = new Map<string, SqlRow[]>();
    for (const row of rows) {
      const key = normalizeKey(String(row.code ?? ''));
      if (!key) continue;
      const list = grouped.get(key);
      if (list) list.push(row);
      else grouped.set(key, [row]);
    }

    const groups: {
      normalizedCode: string;
      displayCode: string;
      recommendedMovieId: string;
      reclaimableBytes: number;
      movies: MovieSummary[];
    }[] = [];

    let totalDuplicateMovies = 0;
    let totalReclaimableBytes = 0;

    for (const [key, list] of grouped.entries()) {
      if (list.length < 2) continue;
      const movies = list.map((r) => this.hydrateMovie(r));
      const recommended = movies[0];
      const sumBytes = movies.reduce((acc, m) => acc + m.totalSizeBytes, 0);
      const reclaimable = Math.max(0, sumBytes - recommended.totalSizeBytes);
      totalDuplicateMovies += movies.length;
      totalReclaimableBytes += reclaimable;
      groups.push({
        normalizedCode: key,
        displayCode: recommended.code,
        recommendedMovieId: recommended.id,
        reclaimableBytes: reclaimable,
        movies,
      });
    }

    groups.sort((a, b) => b.reclaimableBytes - a.reclaimableBytes || b.movies.length - a.movies.length);
    return {
      totalGroups: groups.length,
      totalDuplicateMovies,
      reclaimableBytes: totalReclaimableBytes,
      groups,
    };
  }

  browseFolders(driveId?: string, subPath?: string): {
    mode: 'drives' | 'folder';
    drives: DriveRecord[];
    drive: DriveRecord | null;
    currentPath: string;
    breadcrumbs: { name: string; path: string }[];
    folders: { name: string; path: string; movieCount: number; totalSizeBytes: number }[];
    movies: MovieSummary[];
  } {
    const drives = this.listDrives();
    if (!driveId) {
      return {
        mode: 'drives',
        drives,
        drive: null,
        currentPath: '',
        breadcrumbs: [],
        folders: [],
        movies: [],
      };
    }

    const drive = this.getDrive(driveId);
    if (!drive) {
      return {
        mode: 'drives',
        drives,
        drive: null,
        currentPath: '',
        breadcrumbs: [],
        folders: [],
        movies: [],
      };
    }

    const cleanSub = (subPath ?? '')
      .replace(/\\/g, '/')
      .replace(/^\/+|\/+$/g, '');
    const prefixSegments = cleanSub ? cleanSub.split('/').filter(Boolean) : [];

    const rows = this.db
      .prepare(
        `SELECT mf.movie_id, mf.relative_path, mf.size_bytes
         FROM movie_files mf
         WHERE mf.drive_id = ?`,
      )
      .all(driveId) as { movie_id: string; relative_path: string; size_bytes: number }[];

    const childFolders = new Map<string, { movieIds: Set<string>; totalSizeBytes: number }>();
    const directMovieIds = new Set<string>();

    for (const r of rows) {
      const normRel = r.relative_path.replace(/\\/g, '/').replace(/^\/+/, '');
      const parts = normRel.split('/').filter(Boolean);
      const dirParts = parts.slice(0, -1);

      // Must start with prefixSegments
      if (dirParts.length < prefixSegments.length) continue;
      let match = true;
      for (let i = 0; i < prefixSegments.length; i++) {
        if (dirParts[i] !== prefixSegments[i]) {
          match = false;
          break;
        }
      }
      if (!match) continue;

      if (dirParts.length === prefixSegments.length) {
        directMovieIds.add(r.movie_id);
      } else {
        const nextFolder = dirParts[prefixSegments.length];
        let agg = childFolders.get(nextFolder);
        if (!agg) {
          agg = { movieIds: new Set(), totalSizeBytes: 0 };
          childFolders.set(nextFolder, agg);
        }
        agg.movieIds.add(r.movie_id);
        agg.totalSizeBytes += Number(r.size_bytes ?? 0);
      }
    }

    const folders = Array.from(childFolders.entries())
      .map(([name, info]) => ({
        name,
        path: cleanSub ? `${cleanSub}/${name}` : name,
        movieCount: info.movieIds.size,
        totalSizeBytes: info.totalSizeBytes,
      }))
      .sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));

    const movies: MovieSummary[] = [];
    for (const movieId of directMovieIds) {
      const m = this.getMovie(movieId);
      if (m) movies.push(m);
    }
    movies.sort((a, b) => (b.releaseDate || '').localeCompare(a.releaseDate || '') || a.code.localeCompare(b.code));

    const breadcrumbs: { name: string; path: string }[] = [];
    let acc = '';
    for (const seg of prefixSegments) {
      acc = acc ? `${acc}/${seg}` : seg;
      breadcrumbs.push({ name: seg, path: acc });
    }

    return {
      mode: 'folder',
      drives,
      drive,
      currentPath: cleanSub,
      breadcrumbs,
      folders,
      movies,
    };
  }

  getTaxonomyOverview(): {
    studios: { name: string; count: number; totalSizeBytes: number }[];
    series: {
      name: string;
      count: number;
      totalSizeBytes: number;
      covers: string[];
      hasCustomCover: boolean;
    }[];
    tags: TagRecord[];
  } {
    const studioRows = this.db
      .prepare(
        `SELECT studio AS name, COUNT(*) AS cnt, COALESCE(SUM(total_size_bytes), 0) AS total_size
         FROM movies
         WHERE studio IS NOT NULL AND studio != ''
         GROUP BY studio
         ORDER BY cnt DESC, studio ASC`,
      )
      .all() as SqlRow[];

    const seriesRows = this.db
      .prepare(
        `SELECT series AS name, COUNT(*) AS cnt, COALESCE(SUM(total_size_bytes), 0) AS total_size
         FROM movies
         WHERE series IS NOT NULL AND series != ''
         GROUP BY series
         ORDER BY cnt DESC, series ASC`,
      )
      .all() as SqlRow[];

    const customCoverRows = this.db
      .prepare('SELECT series_name, cover_path FROM series_covers')
      .all() as { series_name: string; cover_path: string }[];
    const customCoverMap = new Map<string, string>();
    for (const r of customCoverRows) {
      if (r.series_name && r.cover_path) {
        customCoverMap.set(String(r.series_name), String(r.cover_path));
      }
    }

    const seriesArtworkRows = this.db
      .prepare(
        `SELECT series, COALESCE(fanart_path, poster_path) AS cover
         FROM movies
         WHERE series IS NOT NULL AND series != ''
           AND (fanart_path IS NOT NULL OR poster_path IS NOT NULL)
         ORDER BY COALESCE(community_rating, 0) DESC, COALESCE(release_date, '') DESC, added_at DESC`,
      )
      .all() as { series: string; cover: string }[];

    const coversBySeries = new Map<string, string[]>();
    for (const r of seriesArtworkRows) {
      const sName = String(r.series);
      const cov = String(r.cover);
      let list = coversBySeries.get(sName);
      if (!list) {
        list = [];
        coversBySeries.set(sName, list);
      }
      if (list.length < 4 && !list.includes(cov)) {
        list.push(cov);
      }
    }

    return {
      studios: studioRows.map((r) => ({
        name: String(r.name),
        count: Number(r.cnt),
        totalSizeBytes: Number(r.total_size ?? 0),
      })),
      series: seriesRows.map((r) => {
        const name = String(r.name);
        const pinned = customCoverMap.get(name) ?? null;
        const autoCovers = coversBySeries.get(name) ?? [];
        const covers = pinned
          ? [pinned, ...autoCovers.filter((c) => c !== pinned)].slice(0, 4)
          : autoCovers;
        return {
          name,
          count: Number(r.cnt),
          totalSizeBytes: Number(r.total_size ?? 0),
          covers,
          hasCustomCover: Boolean(pinned),
        };
      }),
      tags: this.listTags(),
    };
  }

  setSeriesCover(seriesName: string, coverPath: string | null): void {
    const clean = seriesName.trim();
    if (!clean) return;
    if (!coverPath || !coverPath.trim()) {
      this.db.prepare('DELETE FROM series_covers WHERE series_name = ?').run(clean);
      return;
    }
    this.db
      .prepare(
        `INSERT INTO series_covers (series_name, cover_path, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(series_name) DO UPDATE SET
           cover_path = excluded.cover_path,
           updated_at = excluded.updated_at`,
      )
      .run(clean, coverPath.trim(), new Date().toISOString());
  }

  getStudioDetail(studioName: string): StudioDetailResponse | null {
    const cleanName = studioName.trim();
    if (!cleanName) return null;

    const statRow = this.db
      .prepare(
        `SELECT
           COUNT(*) AS total_movies,
           SUM(CASE WHEN d.is_online = 1 THEN 1 ELSE 0 END) AS online_movies,
           SUM(CASE WHEN m.is_watched = 1 THEN 1 ELSE 0 END) AS watched_movies,
           SUM(CASE WHEN m.is_favorite = 1 THEN 1 ELSE 0 END) AS favorite_movies,
           COALESCE(SUM(m.total_size_bytes), 0) AS total_size_bytes,
           AVG(CASE WHEN m.community_rating IS NOT NULL AND m.community_rating > 0 THEN m.community_rating END) AS avg_community_rating,
           MIN(NULLIF(m.release_date, '')) AS earliest_release_date,
           MAX(NULLIF(m.release_date, '')) AS latest_release_date
         FROM movies m
         JOIN drives d ON d.id = m.drive_id
         WHERE m.studio = ?`,
      )
      .get(cleanName) as SqlRow | undefined;

    const totalMovies = Number(statRow?.total_movies ?? 0);
    if (totalMovies === 0) return null;

    const sampleRow = this.db
      .prepare(
        `SELECT COALESCE(fanart_path, poster_path) AS art
         FROM movies
         WHERE studio = ? AND (fanart_path IS NOT NULL OR poster_path IS NOT NULL)
         ORDER BY COALESCE(release_date, '') DESC, added_at DESC
         LIMIT 1`,
      )
      .get(cleanName) as { art: string | null } | undefined;

    const actorRows = this.db
      .prepare(
        `SELECT
           a.id,
           a.name,
           a.avatar_path,
           COUNT(DISTINCT m.id) AS movie_count,
           (
             SELECT COALESCE(m2.poster_path, m2.fanart_path)
             FROM movies m2
             JOIN movie_actors ma2 ON ma2.movie_id = m2.id
             WHERE ma2.actor_id = a.id AND m2.studio = ?
               AND (m2.poster_path IS NOT NULL OR m2.fanart_path IS NOT NULL)
             ORDER BY COALESCE(m2.release_date, '') DESC
             LIMIT 1
           ) AS sample_poster
         FROM actors a
         JOIN movie_actors ma ON ma.actor_id = a.id
         JOIN movies m ON m.id = ma.movie_id
         WHERE m.studio = ?
         GROUP BY a.id
         ORDER BY movie_count DESC, a.name ASC`,
      )
      .all(cleanName, cleanName) as SqlRow[];

    const rawAvg = statRow?.avg_community_rating;
    const avgCommunityRating =
      rawAvg !== null && rawAvg !== undefined && Number.isFinite(Number(rawAvg))
        ? Math.round(Number(rawAvg) * 100) / 100
        : null;

    return {
      studio: {
        name: cleanName,
        sampleFanart: sampleRow?.art ?? null,
      },
      stats: {
        totalMovies,
        onlineMovies: Number(statRow?.online_movies ?? 0),
        watchedMovies: Number(statRow?.watched_movies ?? 0),
        favoriteMovies: Number(statRow?.favorite_movies ?? 0),
        totalSizeBytes: Number(statRow?.total_size_bytes ?? 0),
        totalActors: actorRows.length,
        avgCommunityRating,
        earliestReleaseDate: statRow?.earliest_release_date ? String(statRow.earliest_release_date) : null,
        latestReleaseDate: statRow?.latest_release_date ? String(statRow.latest_release_date) : null,
      },
      actors: actorRows.map((r) => ({
        id: String(r.id),
        name: String(r.name),
        avatarPath: r.avatar_path ? String(r.avatar_path) : null,
        samplePoster: r.sample_poster ? String(r.sample_poster) : null,
        movieCount: Number(r.movie_count ?? 0),
      })),
    };
  }

  private getStudioAliasMap(): Map<string, string> {
    const rows = this.db
      .prepare('SELECT alias_key, canonical_name FROM studio_aliases')
      .all() as { alias_key: string; canonical_name: string }[];
    const map = new Map<string, string>();
    for (const r of rows) {
      map.set(r.alias_key, r.canonical_name);
    }
    return map;
  }

  private resolveStudioWithReason(
    rawStudio: string,
    customAliases: Map<string, string>,
  ): { canonicalName: string; reason: 'custom_alias' | 'builtin' | 'none' } {
    const trimmed = rawStudio.trim();
    if (!trimmed) return { canonicalName: '', reason: 'none' };
    const key = normalizeStudioLookupKey(trimmed);
    if (key) {
      const customTarget = customAliases.get(key);
      if (customTarget) {
        return { canonicalName: customTarget, reason: 'custom_alias' };
      }
    }
    const builtIn = resolveBuiltInCanonicalStudio(trimmed);
    if (builtIn) {
      return { canonicalName: builtIn, reason: 'builtin' };
    }
    return { canonicalName: trimmed, reason: 'none' };
  }

  normalizeStudioName(rawStudio: string | null | undefined): string | null {
    if (typeof rawStudio !== 'string') return null;
    const trimmed = rawStudio.replace(/\s+/g, ' ').trim();
    if (!trimmed) return null;
    const key = normalizeStudioLookupKey(trimmed);
    if (key) {
      const row = this.db
        .prepare('SELECT canonical_name FROM studio_aliases WHERE alias_key = ?')
        .get(key) as { canonical_name: string } | undefined;
      if (row?.canonical_name) return row.canonical_name;
    }
    return resolveBuiltInCanonicalStudio(trimmed) ?? trimmed;
  }

  listStudioAliases(): StudioAliasRecord[] {
    const rows = this.db
      .prepare(
        `SELECT alias_key, alias_raw, canonical_name, created_at
         FROM studio_aliases
         ORDER BY canonical_name ASC, alias_raw ASC`,
      )
      .all() as SqlRow[];
    return rows.map((r) => ({
      aliasKey: String(r.alias_key),
      aliasRaw: String(r.alias_raw),
      canonicalName: String(r.canonical_name),
      createdAt: String(r.created_at),
    }));
  }

  deleteStudioAlias(aliasKey: string): boolean {
    const res = this.db.prepare('DELETE FROM studio_aliases WHERE alias_key = ?').run(aliasKey);
    return Number(res.changes ?? 0) > 0;
  }

  previewStudioNormalization(): StudioNormalizationPreview {
    const studioRows = this.db
      .prepare(
        `SELECT studio AS name, COUNT(*) AS cnt, COALESCE(SUM(total_size_bytes), 0) AS total_size
         FROM movies
         WHERE studio IS NOT NULL AND studio != ''
         GROUP BY studio
         ORDER BY cnt DESC, studio ASC`,
      )
      .all() as SqlRow[];

    const customAliasMap = this.getStudioAliasMap();
    const byTarget = new Map<
      string,
      {
        targetName: string;
        sources: StudioNormalizationGroup['sources'];
      }
    >();

    for (const r of studioRows) {
      const name = String(r.name);
      const count = Number(r.cnt);
      const totalSizeBytes = Number(r.total_size ?? 0);
      const resolved = this.resolveStudioWithReason(name, customAliasMap);
      const targetName = resolved.canonicalName || name;

      let bucket = byTarget.get(targetName);
      if (!bucket) {
        bucket = { targetName, sources: [] };
        byTarget.set(targetName, bucket);
      }

      bucket.sources.push({
        name,
        count,
        totalSizeBytes,
        reason:
          name === targetName
            ? 'already_canonical'
            : resolved.reason === 'custom_alias'
              ? 'custom_alias'
              : 'builtin',
      });
    }

    const groups: StudioNormalizationGroup[] = [];
    for (const bucket of byTarget.values()) {
      const affectedMovies = bucket.sources
        .filter((s) => s.name !== bucket.targetName)
        .reduce((sum, s) => sum + s.count, 0);
      if (affectedMovies === 0) continue;

      const totalMovies = bucket.sources.reduce((sum, s) => sum + s.count, 0);
      const isDuplicateMerge = bucket.sources.length >= 2;

      groups.push({
        targetName: bucket.targetName,
        isDuplicateMerge,
        affectedMovies,
        totalMovies,
        sources: bucket.sources.sort((a, b) => {
          if (a.name === bucket.targetName) return 1;
          if (b.name === bucket.targetName) return -1;
          return b.count - a.count;
        }),
      });
    }

    groups.sort((a, b) => {
      if (a.isDuplicateMerge !== b.isDuplicateMerge) return a.isDuplicateMerge ? -1 : 1;
      return b.affectedMovies - a.affectedMovies || a.targetName.localeCompare(b.targetName, 'en');
    });

    const duplicateGroupsCount = groups.filter((g) => g.isDuplicateMerge).length;
    const totalAffectedMovies = groups.reduce((sum, g) => sum + g.affectedMovies, 0);

    return {
      groups,
      duplicateGroupsCount,
      totalGroupsCount: groups.length,
      totalAffectedMovies,
      customAliases: this.listStudioAliases(),
    };
  }

  applyStudioNormalization(targetNames?: string[]): {
    ok: boolean;
    normalizedGroups: number;
    updatedMovies: number;
  } {
    const preview = this.previewStudioNormalization();
    const allowed =
      Array.isArray(targetNames) && targetNames.length > 0 ? new Set(targetNames) : null;
    const selected = allowed
      ? preview.groups.filter((g) => allowed.has(g.targetName))
      : preview.groups;

    if (selected.length === 0) {
      return { ok: true, normalizedGroups: 0, updatedMovies: 0 };
    }

    const now = new Date().toISOString();
    let updatedMovies = 0;

    this.db.exec('BEGIN');
    try {
      const stmt = this.db.prepare('UPDATE movies SET studio = ?, updated_at = ? WHERE studio = ?');
      for (const group of selected) {
        for (const src of group.sources) {
          if (src.name === group.targetName) continue;
          const res = stmt.run(group.targetName, now, src.name);
          updatedMovies += Number(res.changes ?? 0);
        }
      }
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    return {
      ok: true,
      normalizedGroups: selected.length,
      updatedMovies,
    };
  }

  mergeTaxonomy(input: {
    kind: 'tag' | 'studio' | 'series';
    sources: string[];
    targetName: string;
    tagKind?: 'custom' | 'scraped';
  }): { ok: boolean; updatedCount: number } {
    const targetName = input.targetName.trim();
    const sources = Array.from(new Set(input.sources.map((s) => s.trim()).filter(Boolean)));
    if (!targetName || sources.length === 0) {
      throw new Error('请指定目标名称与至少一个合并来源');
    }

    const now = new Date().toISOString();
    let updatedCount = 0;

    this.db.exec('BEGIN');
    try {
      if (input.kind === 'studio' || input.kind === 'series') {
        const col = input.kind === 'studio' ? 'studio' : 'series';
        const stmt = this.db.prepare(`UPDATE movies SET ${col} = ?, updated_at = ? WHERE ${col} = ?`);
        for (const src of sources) {
          if (src === targetName) continue;
          const res = stmt.run(targetName, now, src);
          updatedCount += Number(res.changes ?? 0);
        }

        if (input.kind === 'studio') {
          const upsertAlias = this.db.prepare(
            `INSERT INTO studio_aliases (alias_key, alias_raw, canonical_name, created_at)
             VALUES (?, ?, ?, ?)
             ON CONFLICT(alias_key) DO UPDATE SET
               alias_raw = excluded.alias_raw,
               canonical_name = excluded.canonical_name,
               created_at = excluded.created_at`,
          );
          const rechainAlias = this.db.prepare(
            'UPDATE studio_aliases SET canonical_name = ? WHERE canonical_name = ?',
          );
          const targetKey = normalizeStudioLookupKey(targetName);

          for (const src of sources) {
            if (src === targetName) continue;
            const srcKey = normalizeStudioLookupKey(src);
            if (srcKey && srcKey !== targetKey) {
              upsertAlias.run(srcKey, src, targetName, now);
            }
            rechainAlias.run(targetName, src);
          }

          // If targetName differs from a built-in rule (e.g. user chose "S1" over "S1 NO.1 STYLE"),
          // pin targetName itself so built-in normalization respects user's preference.
          if (targetKey) {
            const builtInTarget = resolveBuiltInCanonicalStudio(targetName);
            if (builtInTarget && builtInTarget !== targetName) {
              upsertAlias.run(targetKey, targetName, targetName, now);
            } else {
              this.db.prepare('DELETE FROM studio_aliases WHERE alias_key = ?').run(targetKey);
            }
          }
        }
      } else {
        // kind === 'tag': sources are tag IDs
        const targetTag = this.ensureTag(targetName, input.tagKind ?? 'custom');
        const linkStmt = this.db.prepare(
          `INSERT OR IGNORE INTO movie_tags (movie_id, tag_id)
           SELECT movie_id, ? FROM movie_tags WHERE tag_id = ?`,
        );
        const delStmt = this.db.prepare('DELETE FROM tags WHERE id = ?');
        for (const srcId of sources) {
          if (srcId === targetTag.id) continue;
          const res = linkStmt.run(targetTag.id, srcId);
          updatedCount += Number(res.changes ?? 0);
          delStmt.run(srcId);
        }
      }
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    return { ok: true, updatedCount };
  }

  getAnalytics(): {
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
  } {
    const baseStats = this.getStats();
    const extra = this.db
      .prepare(
        `SELECT
          COALESCE(SUM(duration_sec), 0) AS total_duration_sec,
          SUM(CASE WHEN is_4k = 1 THEN 1 ELSE 0 END) AS count_4k,
          SUM(CASE WHEN has_subtitle = 1 THEN 1 ELSE 0 END) AS count_sub,
          SUM(CASE WHEN is_ltx = 1 THEN 1 ELSE 0 END) AS count_ltx,
          SUM(CASE WHEN is_uncensored = 1 THEN 1 ELSE 0 END) AS count_uncensored
         FROM movies`,
      )
      .get() as SqlRow;

    const dupInfo = this.getDuplicateMovieGroups();

    const byYear = this.listYears().slice(0, 14);

    const actorRows = this.db
      .prepare(
        `SELECT a.id, a.name, a.avatar_path,
                COUNT(DISTINCT ma.movie_id) AS movie_count,
                SUM(CASE WHEN m.is_watched = 1 THEN 1 ELSE 0 END) AS watched_count,
                (SELECT m2.poster_path FROM movies m2
                 JOIN movie_actors ma2 ON ma2.movie_id = m2.id
                 WHERE ma2.actor_id = a.id AND m2.poster_path IS NOT NULL
                 ORDER BY m2.release_date DESC LIMIT 1) AS sample_poster
         FROM actors a
         JOIN movie_actors ma ON ma.actor_id = a.id
         JOIN movies m ON m.id = ma.movie_id
         GROUP BY a.id
         ORDER BY movie_count DESC, watched_count DESC, a.name ASC
         LIMIT 12`,
      )
      .all() as SqlRow[];

    const studioRows = this.db
      .prepare(
        `SELECT studio AS name, COUNT(*) AS cnt, COALESCE(SUM(total_size_bytes), 0) AS total_size
         FROM movies
         WHERE studio IS NOT NULL AND studio != ''
         GROUP BY studio
         ORDER BY cnt DESC, total_size DESC
         LIMIT 10`,
      )
      .all() as SqlRow[];

    const byDrive = this.listDrives().map((d) => ({
      id: d.id,
      name: d.name,
      isOnline: d.isOnline,
      movieCount: d.movieCount ?? 0,
      totalSizeBytes: d.totalSizeBytes ?? 0,
    }));

    return {
      summary: {
        ...baseStats,
        totalDurationSec: Number(extra.total_duration_sec ?? 0),
        count4k: Number(extra.count_4k ?? 0),
        countSub: Number(extra.count_sub ?? 0),
        countLtx: Number(extra.count_ltx ?? 0),
        countUncensored: Number(extra.count_uncensored ?? 0),
        duplicateGroupsCount: dupInfo.totalGroups,
        reclaimableBytes: dupInfo.reclaimableBytes,
      },
      byYear,
      topActors: actorRows.map((r) => ({
        id: String(r.id),
        name: String(r.name),
        avatarPath: r.avatar_path ? String(r.avatar_path) : null,
        samplePoster: r.sample_poster ? String(r.sample_poster) : null,
        movieCount: Number(r.movie_count ?? 0),
        watchedCount: Number(r.watched_count ?? 0),
      })),
      topStudios: studioRows.map((r) => ({
        name: String(r.name),
        count: Number(r.cnt ?? 0),
        totalSizeBytes: Number(r.total_size ?? 0),
      })),
      byDrive,
    };
  }

  getStats(): LibraryStats {
    const m = this.db
      .prepare(
        `SELECT
          COUNT(*) AS total_movies,
          SUM(CASE WHEN d.is_online = 1 THEN 1 ELSE 0 END) AS online_movies,
          SUM(CASE WHEN m.is_watched = 1 THEN 1 ELSE 0 END) AS watched_movies,
          SUM(CASE WHEN m.is_favorite = 1 THEN 1 ELSE 0 END) AS favorite_movies,
          SUM(CASE WHEN m.scrape_status IN ('pending', 'queued', 'scraping') THEN 1 ELSE 0 END) AS pending_scrape,
          SUM(CASE WHEN m.scrape_status = 'failed' THEN 1 ELSE 0 END) AS failed_scrape,
          COALESCE(SUM(m.total_size_bytes), 0) AS total_size_bytes
         FROM movies m
         JOIN drives d ON d.id = m.drive_id`,
      )
      .get() as SqlRow;

    const actorCount = (this.db.prepare('SELECT COUNT(DISTINCT actor_id) AS cnt FROM movie_actors').get() as SqlRow)
      .cnt;
    const tagCount = (this.db.prepare('SELECT COUNT(*) AS cnt FROM tags').get() as SqlRow).cnt;
    const drives = this.db
      .prepare('SELECT COUNT(*) AS total, SUM(CASE WHEN is_online = 1 THEN 1 ELSE 0 END) AS online FROM drives')
      .get() as SqlRow;

    return {
      totalMovies: Number(m.total_movies ?? 0),
      onlineMovies: Number(m.online_movies ?? 0),
      watchedMovies: Number(m.watched_movies ?? 0),
      favoriteMovies: Number(m.favorite_movies ?? 0),
      pendingScrape: Number(m.pending_scrape ?? 0),
      failedScrape: Number(m.failed_scrape ?? 0),
      totalActors: Number(actorCount ?? 0),
      totalTags: Number(tagCount ?? 0),
      totalSizeBytes: Number(m.total_size_bytes ?? 0),
      drivesCount: Number(drives.total ?? 0),
      onlineDrivesCount: Number(drives.online ?? 0),
    };
  }

  // ---------- Hydrators ----------

  private hydrateMovie(row: SqlRow): MovieSummary {
    const id = String(row.id);
    const actors = this.db
      .prepare(
        `SELECT a.id, a.name, a.gender, a.avatar_path
         FROM actors a
         JOIN movie_actors ma ON ma.actor_id = a.id
         WHERE ma.movie_id = ?
         ORDER BY CASE a.gender WHEN 'female' THEN 0 WHEN 'unknown' THEN 1 ELSE 2 END, a.name ASC`,
      )
      .all(id) as SqlRow[];

    const tags = this.db
      .prepare(
        `SELECT t.id, t.name, t.kind, t.color
         FROM tags t
         JOIN movie_tags mt ON mt.tag_id = t.id
         WHERE mt.movie_id = ?
         ORDER BY t.kind = 'custom' DESC, t.name ASC`,
      )
      .all(id) as SqlRow[];

    const files = this.db
      .prepare('SELECT * FROM movie_files WHERE movie_id = ? ORDER BY part_number ASC, file_name ASC')
      .all(id) as SqlRow[];

    return {
      id,
      code: String(row.code),
      rawCode: row.raw_code ? String(row.raw_code) : null,
      title: String(row.title),
      originalTitle: row.original_title ? String(row.original_title) : null,
      plot: row.plot ? String(row.plot) : null,
      studio: row.studio ? String(row.studio) : null,
      label: row.label ? String(row.label) : null,
      series: row.series ? String(row.series) : null,
      director: row.director ? String(row.director) : null,
      releaseDate: row.release_date ? String(row.release_date) : null,
      year: row.year !== null && row.year !== undefined ? Number(row.year) : null,
      durationSec: row.duration_sec !== null && row.duration_sec !== undefined ? Number(row.duration_sec) : null,
      rating: Number(row.rating ?? 0),
      communityRating:
        row.community_rating !== null && row.community_rating !== undefined
          ? Number(row.community_rating)
          : null,
      communityRatingCount:
        row.community_rating_count !== null && row.community_rating_count !== undefined
          ? Number(row.community_rating_count)
          : null,
      isWatched: Boolean(row.is_watched),
      isFavorite: Boolean(row.is_favorite),
      playCount: Number(row.play_count ?? 0),
      lastPlayedAt: row.last_played_at ? String(row.last_played_at) : null,
      hasSubtitle: Boolean(row.has_subtitle),
      isUncensored: Boolean(row.is_uncensored),
      is4k: Boolean(row.is_4k),
      isLtx: Boolean(row.is_ltx),
      manualLocked: Boolean(row.manual_locked),
      resolution: row.resolution ? String(row.resolution) : null,
      totalSizeBytes: Number(row.total_size_bytes ?? 0),
      posterPath: row.poster_path ? String(row.poster_path) : null,
      fanartPath: row.fanart_path ? String(row.fanart_path) : null,
      extrafanart: safeJsonArray(row.extrafanart_json),
      scrapeStatus: String(row.scrape_status ?? 'pending'),
      scrapeSource: row.scrape_source ? String(row.scrape_source) : null,
      scrapeUrl: row.scrape_url ? String(row.scrape_url) : null,
      scrapeError: row.scrape_error ? String(row.scrape_error) : null,
      driveId: String(row.drive_id),
      driveName: String(row.drive_name ?? ''),
      driveOnline: Boolean(row.drive_online),
      driveRootPath: String(row.drive_root_path ?? ''),
      notes: String(row.notes ?? ''),
      addedAt: String(row.added_at),
      updatedAt: String(row.updated_at),
      actors: actors.map((a) => ({
        id: String(a.id),
        name: String(a.name),
        gender: normalizeActorGender(a.gender),
        avatarPath: a.avatar_path ? String(a.avatar_path) : null,
      })),
      tags: tags.map((t) => ({
        id: String(t.id),
        name: String(t.name),
        kind: t.kind as 'scraped' | 'custom',
        color: t.color ? String(t.color) : null,
      })),
      files: files.map((f) => this.mapMovieFile(f)),
    };
  }

  private mapDrive(r: SqlRow): DriveRecord {
    return {
      id: String(r.id),
      name: String(r.name),
      rootPath: String(r.root_path),
      volumeLabel: r.volume_label ? String(r.volume_label) : null,
      volumeSerial: r.volume_serial ? String(r.volume_serial) : null,
      relativeSubpath: r.relative_subpath ? String(r.relative_subpath) : null,
      autoWatch: Boolean(r.auto_watch),
      preferLocalNfo: Boolean(r.prefer_local_nfo),
      isOnline: Boolean(r.is_online),
      lastScannedAt: r.last_scanned_at ? String(r.last_scanned_at) : null,
      createdAt: String(r.created_at),
      movieCount: r.movie_count !== undefined ? Number(r.movie_count) : undefined,
      totalSizeBytes: r.total_size_bytes !== undefined ? Number(r.total_size_bytes) : undefined,
    };
  }

  private mapMovieFile(f: SqlRow): MovieFileRecord {
    return {
      id: String(f.id),
      movieId: String(f.movie_id),
      driveId: String(f.drive_id),
      relativePath: String(f.relative_path),
      fileName: String(f.file_name),
      extension: String(f.extension),
      partNumber: Number(f.part_number ?? 1),
      partLabel: f.part_label ? String(f.part_label) : null,
      sizeBytes: Number(f.size_bytes ?? 0),
      mtimeMs: Number(f.mtime_ms ?? 0),
      width: f.width !== null && f.width !== undefined ? Number(f.width) : null,
      height: f.height !== null && f.height !== undefined ? Number(f.height) : null,
      durationSec: f.duration_sec !== null && f.duration_sec !== undefined ? Number(f.duration_sec) : null,
      videoCodec: f.video_codec ? String(f.video_codec) : null,
      audioCodec: f.audio_codec ? String(f.audio_codec) : null,
      resumeSec: Number(f.resume_sec ?? 0),
      lastPlayedAt: f.last_played_at ? String(f.last_played_at) : null,
    };
  }
}

function safeJsonArray(val: unknown): string[] {
  if (typeof val !== 'string') return [];
  try {
    const parsed = JSON.parse(val);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}
