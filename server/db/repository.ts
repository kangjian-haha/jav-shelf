import crypto from 'node:crypto';
import fs from 'node:fs';
import type { DatabaseSync } from 'node:sqlite';
import type { MediaTools } from '../../shared/plugins';
import { DEFAULT_SETTINGS, type AppSettings } from './database.js';
import { movieCodeKey, parseVideoFilename } from '../scanner/codeParser.js';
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
  isFavorite: boolean;
  favoritedAt: string | null;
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
  profileUpdatedAt?: string | null;
}

function compactMovieCode(val: string | null | undefined): string {
  return (val ?? '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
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
  communityRating: number | null;
  communityRatingCount: number | null;
  isWatched: boolean;
  isFavorite: boolean;
  playCount: number;
  lastPlayedAt: string | null;
  hasSubtitle: boolean;
  isUncensored: boolean;
  isLeaked: boolean;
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

const preferredDriveSql = `SELECT f.drive_id FROM movie_files f JOIN drives d ON d.id = f.drive_id
  WHERE f.movie_id = movies.id ORDER BY d.is_online DESC, f.part_number, f.file_name, f.id LIMIT 1`;

export class LibraryRepository {
  // Electron supplies the validated pair. A standalone server uses its own settings.
  desktopTools?: MediaTools | null;
  private readonly mediaActivity = new Set<{ tool: string; label: string }>();

  get runtimeUsers() {
    const tools = this.desktopTools;
    if (!tools) return [];
    const active = [...this.mediaActivity].filter(({ tool }) => tool === tools.ffmpegPath || tool === tools.ffprobePath);
    return [...new Set(active.map(item => item.label))];
  }

  trackMediaTool(tool: string, label: string) {
    const activity = { tool, label };
    this.mediaActivity.add(activity);
    return () => { this.mediaActivity.delete(activity); };
  }

  constructor(private readonly db: DatabaseSync) {
    this.mergeExistingCopies();
  }

  checkpoint(): void {
    try {
      this.db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
    } catch {
      // ignore if checkpoint unsupported
    }
  }

  /**
   * Produces a clean, standalone SQLite database snapshot at targetDbPath via VACUUM INTO,
   * removing any stale target DB and WAL/SHM sidecar files first so WAL replay cannot corrupt it.
   */
  exportSnapshotTo(targetDbPath: string): void {
    for (const stale of [targetDbPath, `${targetDbPath}-wal`, `${targetDbPath}-shm`]) {
      if (fs.existsSync(stale)) {
        fs.unlinkSync(stale);
      }
    }
    this.db.prepare('VACUUM INTO ?').run(targetDbPath);
  }

  // ---------- Settings ----------

  getSettings(): AppSettings {
    const rows = this.db.prepare('SELECT key, value FROM settings').all() as {
      key: string;
      value: string;
    }[];
    const defaults = DEFAULT_SETTINGS as unknown as Record<string, unknown>;
    const merged: Record<string, unknown> = { ...DEFAULT_SETTINGS };
    for (const row of rows) {
      if (!(row.key in DEFAULT_SETTINGS)) continue;
      let parsed: unknown;
      try {
        parsed = JSON.parse(row.value);
      } catch {
        parsed = row.value;
      }
      const expected = defaults[row.key];
      if (Array.isArray(expected)) {
        if (Array.isArray(parsed) && parsed.every((item) => typeof item === 'string')) {
          merged[row.key] = parsed;
        }
      } else if (typeof parsed === typeof expected) {
        merged[row.key] = parsed;
      }
    }
    return merged as unknown as AppSettings;
  }

  getMediaSettings(): AppSettings {
    const settings = this.getSettings();
    if (this.desktopTools !== undefined) {
      settings.ffmpegPath = this.desktopTools?.ffmpegPath ?? '';
      settings.ffprobePath = this.desktopTools?.ffprobePath ?? '';
    }
    return settings;
  }

  getCustomMediaPaths(): MediaTools | null {
    const { ffmpegPath, ffprobePath } = this.getSettings();
    const ffmpeg = ffmpegPath === DEFAULT_SETTINGS.ffmpegPath ? '' : ffmpegPath;
    const ffprobe = ffprobePath === DEFAULT_SETTINGS.ffprobePath ? '' : ffprobePath;
    return ffmpeg || ffprobe ? { ffmpegPath: ffmpeg, ffprobePath: ffprobe } : null;
  }

  saveCustomMediaPaths(paths: MediaTools | null) {
    const { ffmpegPath, ffprobePath } = paths ?? DEFAULT_SETTINGS;
    this.db.prepare(`INSERT OR REPLACE INTO settings (key, value) VALUES ('ffmpegPath', ?), ('ffprobePath', ?)`)
      .run(JSON.stringify(ffmpegPath), JSON.stringify(ffprobePath));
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
          COUNT(DISTINCT f.movie_id) AS movie_count,
          COALESCE(SUM(f.size_bytes), 0) AS total_size_bytes
         FROM drives d
         LEFT JOIN movie_files f ON f.drive_id = d.id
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
          COUNT(DISTINCT f.movie_id) AS movie_count,
          COALESCE(SUM(f.size_bytes), 0) AS total_size_bytes
         FROM drives d
         LEFT JOIN movie_files f ON f.drive_id = d.id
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
    if (patch.isOnline !== undefined) {
      this.db.prepare(`
        UPDATE movies SET drive_id = (${preferredDriveSql})
        WHERE id IN (SELECT movie_id FROM movie_files WHERE drive_id = ?)
          AND drive_id IN (SELECT id FROM drives WHERE is_online = 0)
      `).run(id);
    }
    return this.getDrive(id);
  }

  deleteDrive(id: string): boolean {
    // Move shared movies off this drive before its foreign key cascades.
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const shared = this.db.prepare(`
        SELECT DISTINCT f.movie_id FROM movie_files f WHERE f.drive_id = ?
          AND EXISTS (SELECT 1 FROM movie_files other WHERE other.movie_id = f.movie_id AND other.drive_id <> ?)
      `).all(id, id) as { movie_id: string }[];
      this.db.prepare('DELETE FROM movie_files WHERE drive_id = ?').run(id);
      for (const row of shared) this.recomputeMovieAggregates(row.movie_id);
      const res = this.db.prepare('DELETE FROM drives WHERE id = ?').run(id);
      this.db.exec('COMMIT');
      return Number(res.changes) > 0;
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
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

  private mergeExistingCopies(): void {
    const rows = this.db.prepare(`
      SELECT id, code FROM movies
      ORDER BY manual_locked DESC, poster_path IS NOT NULL DESC, title <> code DESC, added_at, id
    `).all() as { id: string; code: string }[];
    const primary = new Map<string, string>();
    const copies: [string, string][] = [];
    const renamed: [string, string][] = [];
    for (const row of rows) {
      const key = movieCodeKey(row.code);
      if (!key) continue;
      const id = primary.get(key);
      if (id) copies.push([id, row.id]);
      else {
        primary.set(key, row.id);
        if (row.code !== key) renamed.push([key, row.id]);
      }
    }
    if (!copies.length && !renamed.length) return;

    this.db.exec('BEGIN IMMEDIATE');
    try {
      const normalize = this.db.prepare('UPDATE movies SET code = ?, code_compact = ? WHERE id = ?');
      for (const [key, id] of renamed) normalize.run(key, compactMovieCode(key), id);
      const merge = this.db.prepare(`
        UPDATE movies AS m SET
          has_subtitle = MAX(m.has_subtitle, src.has_subtitle),
          is_uncensored = MAX(m.is_uncensored, src.is_uncensored),
          is_leaked = MAX(m.is_leaked, src.is_leaked),
          is_4k = MAX(m.is_4k, src.is_4k), is_ltx = MAX(m.is_ltx, src.is_ltx),
          is_favorite = MAX(m.is_favorite, src.is_favorite), is_watched = MAX(m.is_watched, src.is_watched),
          rating = MAX(m.rating, src.rating), play_count = m.play_count + src.play_count,
          last_played_at = COALESCE(MAX(m.last_played_at, src.last_played_at), m.last_played_at, src.last_played_at),
          original_title = COALESCE(m.original_title, src.original_title), plot = COALESCE(m.plot, src.plot),
          title_zh = COALESCE(m.title_zh, src.title_zh), plot_zh = COALESCE(m.plot_zh, src.plot_zh),
          studio = COALESCE(m.studio, src.studio), label = COALESCE(m.label, src.label),
          series = COALESCE(m.series, src.series), director = COALESCE(m.director, src.director),
          release_date = COALESCE(m.release_date, src.release_date), year = COALESCE(m.year, src.year),
          community_rating = COALESCE(m.community_rating, src.community_rating),
          community_rating_count = COALESCE(m.community_rating_count, src.community_rating_count),
          scrape_url = COALESCE(m.scrape_url, src.scrape_url),
          extrafanart_json = CASE WHEN m.extrafanart_json = '[]' THEN src.extrafanart_json ELSE m.extrafanart_json END,
          duration_sec = COALESCE(m.duration_sec, src.duration_sec),
          poster_path = COALESCE(m.poster_path, src.poster_path), fanart_path = COALESCE(m.fanart_path, src.fanart_path),
          notes = CASE WHEN src.notes = '' OR src.notes = m.notes THEN m.notes
                       WHEN m.notes = '' THEN src.notes ELSE m.notes || char(10) || src.notes END
        FROM movies src WHERE m.id = ? AND src.id = ?
      `);
      const files = this.db.prepare('UPDATE movie_files SET movie_id = ? WHERE movie_id = ?');
      const tags = this.db.prepare('INSERT OR IGNORE INTO movie_tags SELECT ?, tag_id FROM movie_tags WHERE movie_id = ?');
      const actors = this.db.prepare('INSERT OR IGNORE INTO movie_actors SELECT ?, actor_id FROM movie_actors WHERE movie_id = ?');
      const remove = this.db.prepare('DELETE FROM movies WHERE id = ?');
      for (const [id, copy] of copies) {
        merge.run(id, copy);
        files.run(id, copy);
        tags.run(id, copy);
        actors.run(id, copy);
        remove.run(copy);
        this.recomputeMovieAggregates(id);
      }
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  findMovieForScan(driveId: string, code: string, recognized: boolean): string | undefined {
    const row = recognized
      ? this.db.prepare('SELECT id FROM movies WHERE code = ?').get(code)
      : this.db.prepare('SELECT id FROM movies WHERE drive_id = ? AND code = ? COLLATE NOCASE').get(driveId, code);
    return row?.id as string | undefined;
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

    const lookupKeysJson = JSON.stringify(Array.from(wantedKeyToPrimary.keys()));
    const rows = this.db
      .prepare(
        `SELECT m.id, m.code, m.raw_code, m.title, m.total_size_bytes, m.resolution,
                m.is_4k, m.has_subtitle, m.is_ltx, m.is_uncensored, m.is_favorite,
                m.is_watched, m.play_count, m.rating,
                d.name AS drive_name, d.is_online AS drive_online
         FROM movies m
         JOIN drives d ON d.id = m.drive_id
         WHERE m.code_compact IN (SELECT value FROM json_each(?))
            OR m.raw_code_compact IN (SELECT value FROM json_each(?))
         ORDER BY d.is_online DESC, m.is_4k DESC, m.has_subtitle DESC, m.total_size_bytes DESC`,
      )
      .all(lookupKeysJson, lookupKeysJson) as SqlRow[];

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
    const rawCode = input.rawCode ?? input.code;
    this.db
      .prepare(
        `INSERT INTO movies (
          id, code, raw_code, code_compact, raw_code_compact, title, drive_id, has_subtitle, is_uncensored, is_4k, is_ltx,
          resolution, duration_sec, total_size_bytes, scrape_status, added_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.code,
        rawCode,
        compactMovieCode(input.code),
        compactMovieCode(rawCode),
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
          MAX(COALESCE(MAX(duration_sec) FILTER (WHERE part = 0), 0),
              COALESCE(SUM(duration_sec) FILTER (WHERE part > 0), 0)) AS total_duration,
          MAX(height) AS max_height,
          MAX(width) AS max_width
         FROM (
           SELECT CASE WHEN part_label IS NULL THEN 0 ELSE part_number END AS part,
                  SUM(size_bytes) AS size_bytes, MAX(duration_sec) AS duration_sec,
                  MAX(height) AS height, MAX(width) AS width
           FROM movie_files WHERE movie_id = ? GROUP BY part
         )`,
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
         SET drive_id = COALESCE((${preferredDriveSql}), drive_id),
             total_size_bytes = ?,
             duration_sec = CASE WHEN ? > 0 THEN ? ELSE duration_sec END,
             resolution = COALESCE(?, resolution),
             is_4k = CASE WHEN ? = 1 THEN 1 ELSE is_4k END,
             updated_at = ?
         WHERE id = ?`,
      )
      .run(totalSize, totalDuration, totalDuration, resolution, is4k, new Date().toISOString(), movieId);
  }

  getScanIndex(driveId: string): Map<string, number> {
    const index = new Map<string, number>();
    const rows = this.db.prepare('SELECT relative_path, mtime_ms FROM movie_files WHERE drive_id = ?');
    for (const row of rows.iterate(driveId)) index.set(String(row.relative_path), Number(row.mtime_ms));
    return index;
  }

  pruneMissingDriveFiles(driveId: string, missingPaths: string[]): number {
    if (!missingPaths.length) return 0;
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const removed = this.db.prepare(`
        DELETE FROM movie_files WHERE drive_id = ? AND relative_path IN (SELECT value FROM json_each(?))
        RETURNING movie_id
      `).all(driveId, JSON.stringify(missingPaths));
      const removeEmpty = this.db.prepare(`
        DELETE FROM movies WHERE id = ? AND NOT EXISTS (SELECT 1 FROM movie_files WHERE movie_id = movies.id)
      `);
      for (const id of new Set(removed.map((row) => String(row.movie_id)))) {
        if (!removeEmpty.run(id).changes) this.recomputeMovieAggregates(id);
      }
      this.db.exec('COMMIT');
      return removed.length;
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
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
      isLeaked?: boolean;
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

    if (patch.code !== undefined) {
      const normalized = movieCodeKey(patch.code) ?? patch.code;
      add('code', normalized);
      add('code_compact', compactMovieCode(normalized));
    }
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
    if (patch.isLeaked !== undefined) add('is_leaked', patch.isLeaked ? 1 : 0);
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

  private syncActorAliasIndex(actorId: string, name: string, aliases: string[]): void {
    this.db.prepare('DELETE FROM actor_alias_index WHERE actor_id = ?').run(actorId);
    const ins = this.db.prepare('INSERT OR IGNORE INTO actor_alias_index (norm_key, actor_id) VALUES (?, ?)');
    const primary = normalizeActorLookupKey(name);
    if (primary) ins.run(primary, actorId);
    for (const a of aliases) {
      const ak = normalizeActorLookupKey(a);
      if (ak) ins.run(ak, actorId);
    }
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

    const indexed = excludeActorId
      ? (this.db
          .prepare('SELECT actor_id FROM actor_alias_index WHERE norm_key = ? AND actor_id != ? LIMIT 1')
          .get(targetKey, excludeActorId) as { actor_id: string } | undefined)
      : (this.db
          .prepare('SELECT actor_id FROM actor_alias_index WHERE norm_key = ? LIMIT 1')
          .get(targetKey) as { actor_id: string } | undefined);
    return indexed?.actor_id ?? null;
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
        this.syncActorAliasIndex(actorId, name, []);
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

  getActorPage(search: string | undefined, gender: 'all' | ActorGender, page: number, pageSize: number, favoriteOnly = false) {
    const term = search?.trim();
    const counts = this.db.prepare(`
      SELECT a.gender, a.is_favorite, COUNT(*) AS total, COUNT(NULLIF(a.avatar_path, '')) AS avatars
      FROM actors a
      WHERE EXISTS (SELECT 1 FROM movie_actors ma WHERE ma.actor_id = a.id)
        ${term ? 'AND (a.name LIKE ? OR a.aliases_json LIKE ?)' : ''}
      GROUP BY a.gender, a.is_favorite
    `).all(...(term ? [`%${term}%`, `%${term}%`] : []));
    const genderCounts = { all: 0, female: 0, male: 0, unknown: 0 };
    let totalWithAvatarCount = 0;
    let withAvatarCount = 0;
    let favoriteCount = 0;
    for (const row of counts) {
      const key = normalizeActorGender(row.gender);
      const matchesGender = gender === 'all' || gender === key;
      if (matchesGender && row.is_favorite) favoriteCount += Number(row.total);
      if (favoriteOnly && !row.is_favorite) continue;
      genderCounts[key] += Number(row.total);
      genderCounts.all += Number(row.total);
      totalWithAvatarCount += Number(row.avatars);
      if (matchesGender) withAvatarCount += Number(row.avatars);
    }
    const items = this.listActors(search, gender, pageSize, (page - 1) * pageSize, favoriteOnly);
    return { items, genderCounts, favoriteCount, withAvatarCount, totalWithAvatarCount };
  }

  listActors(search?: string, gender?: 'all' | ActorGender, limit = -1, offset = 0, favoriteOnly = false): ActorRecord[] {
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
    if (favoriteOnly) conditions.push('a.is_favorite = 1');
    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const rows = this.db
      .prepare(
        `SELECT a.id, a.name, a.gender, a.aliases_json, a.avatar_path, a.is_favorite, a.favorited_at,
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
         ORDER BY ${favoriteOnly ? 'a.favorited_at DESC,' : ''} movie_count DESC, a.name ASC LIMIT ? OFFSET ?`,
      )
      .all(...params, limit, offset) as SqlRow[];

    return rows.map((r) => this.mapActor(r));
  }

  private mapActor(r: SqlRow): ActorRecord {
    return {
      id: String(r.id),
      name: String(r.name),
      gender: normalizeActorGender(r.gender),
      isFavorite: Boolean(r.is_favorite),
      favoritedAt: r.favorited_at ? String(r.favorited_at) : null,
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
        `SELECT a.id, a.name, a.gender, a.aliases_json, a.avatar_path, a.is_favorite, a.favorited_at,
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

    if (patch.isFavorite !== undefined && patch.isFavorite !== existing.isFavorite) {
      add('is_favorite', patch.isFavorite ? 1 : 0);
      add('favorited_at', patch.isFavorite ? new Date().toISOString() : null);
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
    const updated = this.getActor(actorId);
    if (updated && (patch.name !== undefined || patch.aliases !== undefined)) {
      this.syncActorAliasIndex(updated.id, updated.name, updated.aliases);
    }
    return updated;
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
    const favoritedAt = [target, ...sources].map((actor) => actor.favoritedAt).filter(Boolean).sort().at(-1);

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
               is_favorite = ?,
               favorited_at = ?,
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
          firstNonEmpty('isFavorite') ? 1 : 0,
          favoritedAt ?? null,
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

      this.syncActorAliasIndex(targetActorId, target.name, mergedAliases);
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
        m.code LIKE ? OR m.title LIKE ? OR m.title_zh LIKE ? OR m.original_title LIKE ? OR m.studio LIKE ? OR m.series LIKE ?
        OR m.id IN (SELECT movie_id FROM movie_actors WHERE actor_id IN
          (SELECT id FROM actors WHERE name LIKE ? OR aliases_json LIKE ?))
        OR m.id IN (SELECT movie_id FROM movie_tags WHERE tag_id IN
          (SELECT id FROM tags WHERE name LIKE ?))
      )`);
      params.push(q, q, q, q, q, q, q, q, q);
    }

    if (opts.driveId) {
      conditions.push('EXISTS (SELECT 1 FROM movie_files f WHERE f.movie_id = m.id AND f.drive_id = ?)');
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
      .prepare(`SELECT COUNT(*) AS total FROM movies m ${opts.onlineOnly ? 'JOIN drives d ON d.id = m.drive_id' : ''} ${whereClause}`)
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

    const items = this.hydrateMovies(rows, opts.driveId);
    return { items, total, page, pageSize };
  }

  saveTranslation(movieId: string, title: string, plot: string) {
    const result = this.db.prepare('UPDATE movies SET title_zh = ?, plot_zh = ? WHERE id = ?')
      .run(title.trim() || null, plot.trim() || null, movieId);
    if (!result.changes) throw new Error('影片不存在');
  }

  getMovie(movieId: string, preferredDriveId?: string): MovieSummary | null {
    const row = this.db
      .prepare(
        `SELECT m.*, d.name AS drive_name, d.is_online AS drive_online, d.root_path AS drive_root_path
         FROM movies m
         JOIN drives d ON d.id = m.drive_id
         WHERE m.id = ?`,
      )
      .get(movieId) as SqlRow | undefined;
    return row ? this.hydrateMovies([row], preferredDriveId)[0] : null;
  }

  getMovieFileById(fileId: string): MovieFileRecord | null {
    const row = this.db
      .prepare(
        `SELECT f.*, d.name AS drive_name, d.root_path AS drive_root_path, d.is_online AS drive_online
         FROM movie_files f
         JOIN drives d ON d.id = f.drive_id
         WHERE f.id = ?`,
      )
      .get(fileId) as SqlRow | undefined;
    return row ? this.mapMovieFile(row) : null;
  }

  markMoviesQueued(ids: string[]): string[] {
    const rows = this.db.prepare(`
      UPDATE movies SET scrape_status = 'queued', scrape_error = NULL, updated_at = ?
      WHERE id IN (SELECT value FROM json_each(?)) RETURNING id
    `).all(new Date().toISOString(), JSON.stringify(ids));
    // RETURNING does not preserve the requested queue order.
    const updated = new Set(rows.map((row) => String(row.id)));
    return ids.filter((id) => updated.has(id));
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
    return row ? this.hydrateMovies([row], opts.driveId)[0] : null;
  }

  getHomeCinema() {
    // Deal one bounded round. Only show offline titles when the whole library is offline.
    const rows = this.db.prepare(`
      SELECT m.*, d.name AS drive_name, d.is_online AS drive_online, d.root_path AS drive_root_path
      FROM movies m JOIN drives d ON d.id = m.drive_id
      ORDER BY d.is_online DESC, RANDOM()
      LIMIT 12
    `).all();
    const online = rows.filter((row) => row.drive_online);
    const deck = this.hydrateMovies(online.length ? online : rows);
    const favoriteActors = this.listActors(undefined, 'all', 8, 0, true)
      .map(({ id, name, avatarPath }) => ({ id, name, avatarPath }));
    const recentlyAdded = this.queryMovies({ sortBy: 'added_desc', pageSize: 6 }).items;
    return { deck, favoriteActors, recentlyAdded };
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
    const spotlightPool = this.hydrateMovies(fallbackSpotlightRows);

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

    const continueWatching = this.hydrateMovies(resumeRows).map((movie, index) => {
      const r = resumeRows[index];
      const resumeSec = Number(r.max_resume_sec ?? 0);
      const durationSec = Number(r.ref_duration_sec ?? 0);
      const progressPct =
        durationSec > 0 ? Math.min(99, Math.max(1, Math.round((resumeSec / durationSec) * 100))) : 0;
      return {
        movie,
        resumeSec,
        durationSec,
        progressPct,
      };
    });

    // 3. Recently added
    const recentlyAdded = this.hydrateMovies(
      this.db.prepare(`${selectBase} ORDER BY m.added_at DESC LIMIT 12`).all() as SqlRow[]
    );

    // 4. Unwatched gems (prioritize online + artwork, randomized for fresh discovery)
    const unwatchedGems = this.hydrateMovies(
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
    );

    // 5. Favorites & high-rated
    const favorites = this.hydrateMovies(
      this.db
        .prepare(
          `${selectBase}
           WHERE m.is_favorite = 1 OR m.rating >= 4
           ORDER BY m.is_favorite DESC, m.rating DESC, COALESCE(m.release_date, '') DESC, m.added_at DESC
           LIMIT 12`,
        )
        .all() as SqlRow[]
    );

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
      const actorMovies = this.hydrateMovies(
        this.db
          .prepare(
            `${selectBase}
             WHERE EXISTS (SELECT 1 FROM movie_actors ma WHERE ma.movie_id = m.id AND ma.actor_id = ?)
             ORDER BY m.is_watched ASC, COALESCE(m.release_date, '') DESC, m.added_at DESC
             LIMIT 10`,
          )
          .all(topActorCandidate.id) as SqlRow[]
      );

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
        const studioMovies = this.hydrateMovies(
          this.db
            .prepare(
              `${selectBase}
               WHERE m.studio = ?
               ORDER BY m.is_watched ASC, COALESCE(m.release_date, '') DESC, m.added_at DESC
               LIMIT 10`,
            )
            .all(topStudio.name) as SqlRow[]
        );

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

  private duplicateSummary() {
    type Copy = { movieId: string; fileId: string; size: number };
    const rows = this.db.prepare(`
      SELECT m.id, m.code, f.id AS file_id, f.part_label, f.part_number, f.size_bytes
      FROM movie_files f
      JOIN movies m ON m.id = f.movie_id
      JOIN drives d ON d.id = f.drive_id
      ORDER BY d.is_online DESC, m.is_4k DESC, m.has_subtitle DESC, m.is_ltx DESC, f.size_bytes DESC
    `).iterate();
    const grouped = new Map<string, Copy[]>();
    for (const row of rows) {
      const code = movieCodeKey(String(row.code))?.replace(/-/g, '');
      if (!code) continue;
      const key = row.part_label ? `${code}:CD${row.part_number}` : code;
      const copy = { movieId: String(row.id), fileId: String(row.file_id), size: Number(row.size_bytes) };
      const list = grouped.get(key);
      if (list) list.push(copy);
      else grouped.set(key, [copy]);
    }

    const groups = [];
    let totalDuplicateMovies = 0;
    let reclaimableBytes = 0;
    for (const [normalizedCode, copies] of grouped) {
      if (copies.length < 2) continue;
      // The first copy is the recommended keeper, using the same order as the comparison page.
      const bytes = copies.reduce((sum, copy) => sum + copy.size, 0) - copies[0].size;
      totalDuplicateMovies += copies.length;
      reclaimableBytes += bytes;
      groups.push({ normalizedCode, copies, reclaimableBytes: bytes });
    }
    return { totalGroups: groups.length, totalDuplicateMovies, reclaimableBytes, groups };
  }

  getDuplicateMovieGroups(page?: number, pageSize = 24) {
    const summary = this.duplicateSummary();
    summary.groups.sort((a, b) => b.reclaimableBytes - a.reclaimableBytes || b.copies.length - a.copies.length);
    const selected = page === undefined ? summary.groups : summary.groups.slice((page - 1) * pageSize, page * pageSize);
    const ids = new Set(selected.flatMap((group) => group.copies.map((copy) => copy.movieId)));
    const byId = new Map(this.getMoviesByIds(ids).map((movie) => [movie.id, movie]));
    const groups = selected.map(({ normalizedCode, copies, reclaimableBytes }) => {
      const movies = copies.map(({ movieId, fileId }) => {
        const movie = byId.get(movieId)!;
        const file = movie.files.find((f) => f.id === fileId)!;
        const parsed = parseVideoFilename(file.fileName);
        return {
          ...movie,
          ...(movie.files.length > 1 && {
            hasSubtitle: parsed.hasSubtitle,
            isUncensored: parsed.isUncensored,
            isLtx: parsed.isLtx,
            is4k: parsed.is4k || Number(file.height) >= 2000 || Number(file.width) >= 3800,
            resolution: file.height ? `${file.height}P` : null,
          }),
          files: [file],
          driveId: file.driveId,
          driveName: file.driveName,
          driveOnline: file.driveOnline,
          driveRootPath: file.driveRootPath,
          totalSizeBytes: file.sizeBytes,
        };
      });
      return { normalizedCode, displayCode: movies[0].code, recommendedMovieId: movies[0].id, reclaimableBytes, movies };
    });
    return { ...summary, groups };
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

    const movies = this.getMoviesByIds(directMovieIds, driveId);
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

  getActorDetailStats(actorId: string): {
    totalMovies: number;
    onlineMovies: number;
    watchedMovies: number;
    favoriteMovies: number;
    totalSizeBytes: number;
    topStudios: { name: string; count: number }[];
  } {
    const agg = this.db
      .prepare(
        `SELECT COUNT(*) AS total_movies,
                SUM(CASE WHEN EXISTS (
                  SELECT 1 FROM movie_files mf JOIN drives df ON df.id = mf.drive_id
                  WHERE mf.movie_id = m.id AND df.is_online = 1
                ) OR d.is_online = 1 THEN 1 ELSE 0 END) AS online_movies,
                SUM(CASE WHEN m.is_watched = 1 THEN 1 ELSE 0 END) AS watched_movies,
                SUM(CASE WHEN m.is_favorite = 1 THEN 1 ELSE 0 END) AS favorite_movies,
                COALESCE(SUM(m.total_size_bytes), 0) AS total_size_bytes
         FROM movie_actors ma
         JOIN movies m ON m.id = ma.movie_id
         JOIN drives d ON d.id = m.drive_id
         WHERE ma.actor_id = ?`,
      )
      .get(actorId) as SqlRow | undefined;

    const studioRows = this.db
      .prepare(
        `SELECT m.studio AS name, COUNT(*) AS cnt
         FROM movie_actors ma
         JOIN movies m ON m.id = ma.movie_id
         WHERE ma.actor_id = ? AND m.studio IS NOT NULL AND m.studio != ''
         GROUP BY m.studio
         ORDER BY cnt DESC, m.studio ASC
         LIMIT 5`,
      )
      .all(actorId) as SqlRow[];

    return {
      totalMovies: Number(agg?.total_movies ?? 0),
      onlineMovies: Number(agg?.online_movies ?? 0),
      watchedMovies: Number(agg?.watched_movies ?? 0),
      favoriteMovies: Number(agg?.favorite_movies ?? 0),
      totalSizeBytes: Number(agg?.total_size_bytes ?? 0),
      topStudios: studioRows.map((r) => ({ name: String(r.name), count: Number(r.cnt) })),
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
        `SELECT series, cover FROM (
           SELECT series, COALESCE(fanart_path, poster_path) AS cover,
                  ROW_NUMBER() OVER (
                    PARTITION BY series
                    ORDER BY COALESCE(community_rating, 0) DESC, COALESCE(release_date, '') DESC, added_at DESC
                  ) AS rn
           FROM movies
           WHERE series IS NOT NULL AND series != ''
             AND (fanart_path IS NOT NULL OR poster_path IS NOT NULL)
         ) WHERE rn <= 6`,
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

    const dupInfo = this.duplicateSummary();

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

  private getMoviesByIds(ids: Set<string>, preferredDriveId?: string): MovieSummary[] {
    if (!ids.size) return [];
    const rows = this.db.prepare(`
      SELECT m.*, d.name AS drive_name, d.is_online AS drive_online, d.root_path AS drive_root_path
      FROM movies m JOIN drives d ON d.id = m.drive_id
      WHERE m.id IN (SELECT value FROM json_each(?))
    `).all(JSON.stringify([...ids]));
    return this.hydrateMovies(rows, preferredDriveId);
  }

  private hydrateMovies(rows: SqlRow[], preferredDriveId?: string): MovieSummary[] {
    if (!rows.length) return [];
    const byId = new Map<string, { actors: SqlRow[]; tags: SqlRow[]; files: SqlRow[] }>();
    for (const row of rows) byId.set(String(row.id), { actors: [], tags: [], files: [] });
    const ids = JSON.stringify([...byId.keys()]);
    const actors = this.db
      .prepare(
        `SELECT ma.movie_id, a.id, a.name, a.gender, a.avatar_path
         FROM actors a
         JOIN movie_actors ma ON ma.actor_id = a.id
         WHERE ma.movie_id IN (SELECT value FROM json_each(?))
         ORDER BY CASE a.gender WHEN 'female' THEN 0 WHEN 'unknown' THEN 1 ELSE 2 END, a.name ASC`,
      )
      .all(ids) as SqlRow[];

    const tags = this.db
      .prepare(
        `SELECT mt.movie_id, t.id, t.name, t.kind, t.color
         FROM tags t
         JOIN movie_tags mt ON mt.tag_id = t.id
         WHERE mt.movie_id IN (SELECT value FROM json_each(?))
         ORDER BY t.kind = 'custom' DESC, t.name ASC`,
      )
      .all(ids) as SqlRow[];

    const files = this.db
      .prepare(`SELECT f.*, d.name AS drive_name, d.root_path AS drive_root_path, d.is_online AS drive_online
                FROM movie_files f JOIN drives d ON d.id = f.drive_id
                WHERE f.movie_id IN (SELECT value FROM json_each(?))
                ORDER BY d.is_online DESC, f.drive_id = ? DESC, f.part_number, f.file_name`)
      .all(ids, preferredDriveId ?? '') as SqlRow[];

    for (const a of actors) byId.get(String(a.movie_id))!.actors.push(a);
    for (const t of tags) byId.get(String(t.movie_id))!.tags.push(t);
    for (const f of files) byId.get(String(f.movie_id))!.files.push(f);
    return rows.map((row) => {
      const related = byId.get(String(row.id))!;
      return this.mapMovie(row, related.actors, related.tags, related.files);
    });
  }

  private mapMovie(row: SqlRow, actors: SqlRow[], tags: SqlRow[], files: SqlRow[]): MovieSummary {
    return {
      id: String(row.id),
      code: String(row.code),
      rawCode: row.raw_code ? String(row.raw_code) : null,
      title: String(row.title),
      originalTitle: row.original_title ? String(row.original_title) : null,
      titleZh: row.title_zh ? String(row.title_zh) : null,
      plotZh: row.plot_zh ? String(row.plot_zh) : null,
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
      isLeaked: Boolean(row.is_leaked),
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
      driveId: String(files[0]?.drive_id ?? row.drive_id),
      driveName: String(files[0]?.drive_name ?? row.drive_name),
      driveOnline: Boolean(row.drive_online),
      driveRootPath: String(files[0]?.drive_root_path ?? row.drive_root_path),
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
      driveName: String(f.drive_name),
      driveOnline: Boolean(f.drive_online),
      driveRootPath: String(f.drive_root_path),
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
