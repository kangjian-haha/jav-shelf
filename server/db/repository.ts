import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { DEFAULT_SETTINGS, type AppSettings } from './database.js';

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

export interface MovieQueryOptions {
  search?: string;
  driveId?: string;
  actorId?: string;
  tagId?: string;
  studio?: string;
  year?: number;
  onlineOnly?: boolean;
  watched?: 'all' | 'watched' | 'unwatched';
  favoriteOnly?: boolean;
  subtitleOnly?: boolean;
  is4kOnly?: boolean;
  scrapeStatus?: string;
  sortBy?: 'added_desc' | 'release_desc' | 'rating_desc' | 'code_asc' | 'size_desc' | 'plays_desc';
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

  // ---------- Movies & Files ----------

  findMovieByDriveAndCode(driveId: string, code: string): { id: string; scrapeStatus: string } | null {
    const row = this.db
      .prepare('SELECT id, scrape_status FROM movies WHERE drive_id = ? AND UPPER(code) = UPPER(?) LIMIT 1')
      .get(driveId, code) as { id: string; scrape_status: string } | undefined;
    return row ? { id: row.id, scrapeStatus: row.scrape_status } : null;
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
          id, code, raw_code, title, drive_id, has_subtitle, is_uncensored, is_4k,
          resolution, duration_sec, total_size_bytes, scrape_status, added_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
      isWatched?: boolean;
      isFavorite?: boolean;
      hasSubtitle?: boolean;
      isUncensored?: boolean;
      is4k?: boolean;
      posterPath?: string | null;
      fanartPath?: string | null;
      extrafanart?: string[];
      scrapeStatus?: string;
      scrapeSource?: string | null;
      scrapeError?: string | null;
      notes?: string;
      actors?: string[];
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
    if (patch.isWatched !== undefined) add('is_watched', patch.isWatched ? 1 : 0);
    if (patch.isFavorite !== undefined) add('is_favorite', patch.isFavorite ? 1 : 0);
    if (patch.hasSubtitle !== undefined) add('has_subtitle', patch.hasSubtitle ? 1 : 0);
    if (patch.isUncensored !== undefined) add('is_uncensored', patch.isUncensored ? 1 : 0);
    if (patch.is4k !== undefined) add('is_4k', patch.is4k ? 1 : 0);
    if (patch.posterPath !== undefined) add('poster_path', patch.posterPath);
    if (patch.fanartPath !== undefined) add('fanart_path', patch.fanartPath);
    if (patch.extrafanart !== undefined) add('extrafanart_json', JSON.stringify(patch.extrafanart));
    if (patch.scrapeStatus !== undefined) add('scrape_status', patch.scrapeStatus);
    if (patch.scrapeSource !== undefined) add('scrape_source', patch.scrapeSource);
    if (patch.scrapeError !== undefined) add('scrape_error', patch.scrapeError);
    if (patch.notes !== undefined) add('notes', patch.notes);

    add('updated_at', new Date().toISOString());

    params.push(movieId);
    this.db.prepare(`UPDATE movies SET ${sets.join(', ')} WHERE id = ?`).run(...params);

    if (patch.actors !== undefined) {
      this.setMovieActors(movieId, patch.actors);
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

  setMovieActors(movieId: string, actorNames: string[]): void {
    this.db.prepare('DELETE FROM movie_actors WHERE movie_id = ?').run(movieId);
    const findActor = this.db.prepare('SELECT id FROM actors WHERE name = ?');
    const insertActor = this.db.prepare(
      'INSERT INTO actors (id, name, created_at) VALUES (?, ?, ?)',
    );
    const linkActor = this.db.prepare(
      'INSERT OR IGNORE INTO movie_actors (movie_id, actor_id) VALUES (?, ?)',
    );
    const now = new Date().toISOString();

    for (const raw of actorNames) {
      const name = raw.trim();
      if (!name) continue;
      let actor = findActor.get(name) as { id: string } | undefined;
      if (!actor) {
        const newId = crypto.randomUUID();
        insertActor.run(newId, name, now);
        actor = { id: newId };
      }
      linkActor.run(movieId, actor.id);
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

    for (const raw of tagNames) {
      const name = raw.trim();
      if (!name) continue;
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

  listActors(search?: string): ActorRecord[] {
    const params: string[] = [];
    let where = '';
    if (search?.trim()) {
      where = 'WHERE a.name LIKE ? OR a.aliases_json LIKE ?';
      const like = `%${search.trim()}%`;
      params.push(like, like);
    }

    const rows = this.db
      .prepare(
        `SELECT a.id, a.name, a.aliases_json, a.avatar_path,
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

    return rows.map((r) => ({
      id: String(r.id),
      name: String(r.name),
      aliases: safeJsonArray(r.aliases_json),
      avatarPath: r.avatar_path ? String(r.avatar_path) : null,
      movieCount: Number(r.movie_count ?? 0),
      samplePoster: r.sample_poster ? String(r.sample_poster) : null,
    }));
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

  queryMovies(opts: MovieQueryOptions = {}): { items: MovieSummary[]; total: number; page: number; pageSize: number } {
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
    if (opts.is4kOnly) {
      conditions.push('m.is_4k = 1');
    }
    if (opts.scrapeStatus) {
      conditions.push('m.scrape_status = ?');
      params.push(opts.scrapeStatus);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const orderMap: Record<NonNullable<MovieQueryOptions['sortBy']>, string> = {
      added_desc: 'm.added_at DESC',
      release_desc: 'COALESCE(m.release_date, "") DESC, m.added_at DESC',
      rating_desc: 'm.rating DESC, m.added_at DESC',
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
      ? `SELECT id FROM movies WHERE scrape_status IN ('pending', 'failed', 'queued') ORDER BY added_at DESC`
      : `SELECT id FROM movies WHERE scrape_status IN ('pending', 'queued') ORDER BY added_at DESC`;
    const rows = this.db.prepare(sql).all() as { id: string }[];
    return rows.map((r) => r.id);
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
        `SELECT a.id, a.name, a.avatar_path
         FROM actors a
         JOIN movie_actors ma ON ma.actor_id = a.id
         WHERE ma.movie_id = ?
         ORDER BY a.name ASC`,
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
      isWatched: Boolean(row.is_watched),
      isFavorite: Boolean(row.is_favorite),
      playCount: Number(row.play_count ?? 0),
      lastPlayedAt: row.last_played_at ? String(row.last_played_at) : null,
      hasSubtitle: Boolean(row.has_subtitle),
      isUncensored: Boolean(row.is_uncensored),
      is4k: Boolean(row.is_4k),
      resolution: row.resolution ? String(row.resolution) : null,
      totalSizeBytes: Number(row.total_size_bytes ?? 0),
      posterPath: row.poster_path ? String(row.poster_path) : null,
      fanartPath: row.fanart_path ? String(row.fanart_path) : null,
      extrafanart: safeJsonArray(row.extrafanart_json),
      scrapeStatus: String(row.scrape_status ?? 'pending'),
      scrapeSource: row.scrape_source ? String(row.scrape_source) : null,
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
