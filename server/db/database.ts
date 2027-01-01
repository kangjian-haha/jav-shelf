import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { parseVideoFilename } from '../scanner/codeParser.js';

export interface AppSettings {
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
  theme: string;
  themeBg: string;
  themeAccent: string;
  userscriptExtraDomains: string;
  sidebarMenuOrder: string[];
  sidebarDriveOrder: string[];
}

export const DEFAULT_SETTINGS: AppSettings = {
  playerMode: 'potplayer',
  potplayerPath: 'C:\\Program Files\\DAUM\\PotPlayer\\PotPlayerMini64.exe',
  customPlayerPath: '',
  customPlayerArgs: '',
  proxyEnabled: false,
  proxyUrl: 'http://127.0.0.1:7890',
  scraperOrder: ['javbus', 'javdb', 'custom'],
  scraperDelayMs: 1200,
  javbusBaseUrl: 'https://www.javbus.com',
  javbusCookie: '',
  javdbBaseUrl: 'https://javdb.com',
  javdbCookie: '',
  customScraperUrl: '',
  lanEnabled: true,
  lanPort: 9821,
  ffmpegPath: 'ffmpeg',
  ffprobePath: 'ffprobe',
  autoScrapeOnScan: true,
  autoThumbnailFallback: true,
  theme: 'rose',
  themeBg: 'obsidian',
  themeAccent: 'rose',
  userscriptExtraDomains: '',
  sidebarMenuOrder: ['home', 'library', 'actors', 'studios', 'taxonomy', 'dashboard', 'scraper', 'drives', 'settings'],
  sidebarDriveOrder: [],
};

export function openDatabase(dbPath: string): DatabaseSync {
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');
  migrateSchema(db);
  return db;
}

function migrateSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS drives (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      root_path TEXT NOT NULL UNIQUE,
      volume_label TEXT,
      volume_serial TEXT,
      relative_subpath TEXT,
      auto_watch INTEGER NOT NULL DEFAULT 1,
      prefer_local_nfo INTEGER NOT NULL DEFAULT 1,
      is_online INTEGER NOT NULL DEFAULT 1,
      last_scanned_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS movies (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL,
      raw_code TEXT,
      title TEXT NOT NULL,
      original_title TEXT,
      plot TEXT,
      studio TEXT,
      label TEXT,
      series TEXT,
      director TEXT,
      release_date TEXT,
      year INTEGER,
      duration_sec INTEGER,
      rating REAL NOT NULL DEFAULT 0,
      is_watched INTEGER NOT NULL DEFAULT 0,
      is_favorite INTEGER NOT NULL DEFAULT 0,
      play_count INTEGER NOT NULL DEFAULT 0,
      last_played_at TEXT,
      has_subtitle INTEGER NOT NULL DEFAULT 0,
      is_uncensored INTEGER NOT NULL DEFAULT 0,
      is_leaked INTEGER NOT NULL DEFAULT 0,
      is_4k INTEGER NOT NULL DEFAULT 0,
      is_ltx INTEGER NOT NULL DEFAULT 0,
      resolution TEXT,
      total_size_bytes INTEGER NOT NULL DEFAULT 0,
      poster_path TEXT,
      fanart_path TEXT,
      extrafanart_json TEXT NOT NULL DEFAULT '[]',
      scrape_status TEXT NOT NULL DEFAULT 'pending',
      scrape_source TEXT,
      scrape_error TEXT,
      drive_id TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      added_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (drive_id) REFERENCES drives(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS movie_files (
      id TEXT PRIMARY KEY,
      movie_id TEXT NOT NULL,
      drive_id TEXT NOT NULL,
      relative_path TEXT NOT NULL,
      file_name TEXT NOT NULL,
      extension TEXT NOT NULL,
      part_number INTEGER NOT NULL DEFAULT 1,
      part_label TEXT,
      size_bytes INTEGER NOT NULL DEFAULT 0,
      mtime_ms INTEGER NOT NULL DEFAULT 0,
      width INTEGER,
      height INTEGER,
      duration_sec INTEGER,
      video_codec TEXT,
      audio_codec TEXT,
      FOREIGN KEY (movie_id) REFERENCES movies(id) ON DELETE CASCADE,
      FOREIGN KEY (drive_id) REFERENCES drives(id) ON DELETE CASCADE,
      UNIQUE(drive_id, relative_path)
    );

    CREATE TABLE IF NOT EXISTS actors (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      aliases_json TEXT NOT NULL DEFAULT '[]',
      avatar_path TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS movie_actors (
      movie_id TEXT NOT NULL,
      actor_id TEXT NOT NULL,
      PRIMARY KEY (movie_id, actor_id),
      FOREIGN KEY (movie_id) REFERENCES movies(id) ON DELETE CASCADE,
      FOREIGN KEY (actor_id) REFERENCES actors(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS tags (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'scraped' CHECK(kind IN ('scraped', 'custom')),
      color TEXT,
      created_at TEXT NOT NULL,
      UNIQUE(name, kind)
    );

    CREATE TABLE IF NOT EXISTS movie_tags (
      movie_id TEXT NOT NULL,
      tag_id TEXT NOT NULL,
      PRIMARY KEY (movie_id, tag_id),
      FOREIGN KEY (movie_id) REFERENCES movies(id) ON DELETE CASCADE,
      FOREIGN KEY (tag_id) REFERENCES tags(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS studio_aliases (
      alias_key TEXT PRIMARY KEY,
      alias_raw TEXT NOT NULL,
      canonical_name TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS series_covers (
      series_name TEXT PRIMARY KEY,
      cover_path TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_movies_code ON movies(code);
    CREATE INDEX IF NOT EXISTS idx_movies_drive ON movies(drive_id);
    CREATE INDEX IF NOT EXISTS idx_movies_release ON movies(release_date DESC);
    CREATE INDEX IF NOT EXISTS idx_movies_release_added ON movies(COALESCE(release_date, '') DESC, added_at DESC);
    CREATE INDEX IF NOT EXISTS idx_movies_added ON movies(added_at DESC);
    CREATE INDEX IF NOT EXISTS idx_movies_scrape_status ON movies(scrape_status);
    CREATE INDEX IF NOT EXISTS idx_movie_files_movie ON movie_files(movie_id);
    CREATE INDEX IF NOT EXISTS idx_movie_actors_actor ON movie_actors(actor_id);
    CREATE INDEX IF NOT EXISTS idx_movie_tags_tag ON movie_tags(tag_id);
  `);

  // Incremental schema migrations for existing databases
  const movieCols = db.prepare('PRAGMA table_info(movies)').all() as { name: string }[];
  if (!movieCols.some(c => c.name === 'title_zh')) db.exec('ALTER TABLE movies ADD COLUMN title_zh TEXT');
  if (!movieCols.some(c => c.name === 'plot_zh')) db.exec('ALTER TABLE movies ADD COLUMN plot_zh TEXT');
  if (!movieCols.some((c) => c.name === 'is_ltx')) {
    db.exec('ALTER TABLE movies ADD COLUMN is_ltx INTEGER NOT NULL DEFAULT 0;');
  }
  if (!movieCols.some((c) => c.name === 'is_leaked')) {
    db.exec('ALTER TABLE movies ADD COLUMN is_leaked INTEGER NOT NULL DEFAULT 0;');
  }
  if (!movieCols.some((c) => c.name === 'manual_locked')) {
    db.exec('ALTER TABLE movies ADD COLUMN manual_locked INTEGER NOT NULL DEFAULT 0;');
  }
  if (!movieCols.some((c) => c.name === 'community_rating')) {
    db.exec('ALTER TABLE movies ADD COLUMN community_rating REAL;');
  }
  if (!movieCols.some((c) => c.name === 'community_rating_count')) {
    db.exec('ALTER TABLE movies ADD COLUMN community_rating_count INTEGER;');
  }
  if (!movieCols.some((c) => c.name === 'scrape_url')) {
    db.exec('ALTER TABLE movies ADD COLUMN scrape_url TEXT;');
  }

  const fileCols = new Set(
    (db.prepare('PRAGMA table_info(movie_files)').all() as { name: string }[]).map((c) => c.name),
  );
  if (!fileCols.has('resume_sec')) {
    db.exec('ALTER TABLE movie_files ADD COLUMN resume_sec REAL NOT NULL DEFAULT 0;');
  }
  if (!fileCols.has('last_played_at')) {
    db.exec('ALTER TABLE movie_files ADD COLUMN last_played_at TEXT;');
  }

  const actorCols = new Set(
    (db.prepare('PRAGMA table_info(actors)').all() as { name: string }[]).map((c) => c.name),
  );
  const actorMigrations: [string, string][] = [
    ['gender', "TEXT NOT NULL DEFAULT 'unknown'"],
    ['is_favorite', 'INTEGER NOT NULL DEFAULT 0'],
    ['favorited_at', 'TEXT'],
    ['birthday', 'TEXT'],
    ['height_cm', 'INTEGER'],
    ['cup', 'TEXT'],
    ['measurements', 'TEXT'],
    ['birthplace', 'TEXT'],
    ['blood_type', 'TEXT'],
    ['debut_year', 'TEXT'],
    ['hobbies', 'TEXT'],
    ['bio', 'TEXT'],
    ['javbus_url', 'TEXT'],
    ['javdb_url', 'TEXT'],
    ['wiki_url', 'TEXT'],
    ['profile_updated_at', 'TEXT'],
  ];
  const addedGenderColumn = !actorCols.has('gender');
  for (const [col, type] of actorMigrations) {
    if (!actorCols.has(col)) {
      db.exec(`ALTER TABLE actors ADD COLUMN ${col} ${type};`);
    }
  }
  if (addedGenderColumn) {
    db.exec(`
      UPDATE actors
      SET gender = 'female'
      WHERE gender = 'unknown'
        AND (
          cup IS NOT NULL
          OR measurements IS NOT NULL
          OR javbus_url IS NOT NULL
          OR avatar_path IS NOT NULL
          OR EXISTS (
            SELECT 1
            FROM movie_actors ma
            JOIN movies m ON m.id = ma.movie_id
            WHERE ma.actor_id = actors.id
              AND m.scrape_source IN ('javbus', 'userscript-javbus')
          )
        );
    `);
  }

  // Backfill is_ltx for ltx / restored / restored_wm markers and migrate legacy restored uncensored flags
  const candidateFiles = db
    .prepare(
      `SELECT mf.movie_id, mf.file_name, mf.relative_path, m.is_ltx, m.is_uncensored, m.is_leaked, m.manual_locked
       FROM movie_files mf
       JOIN movies m ON m.id = mf.movie_id
       WHERE mf.file_name LIKE '%ltx%' OR mf.relative_path LIKE '%ltx%'
          OR mf.file_name LIKE '%restored%' OR mf.relative_path LIKE '%restored%'`,
    )
    .all() as {
      movie_id: string;
      file_name: string;
      relative_path: string;
      is_ltx: number;
      is_uncensored: number;
      is_leaked: number;
      manual_locked: number;
    }[];

  if (candidateFiles.length > 0) {
    const byMovie = new Map<
      string,
      { is_ltx: number; is_uncensored: number; is_leaked: number; manual_locked: number; files: { file_name: string; relative_path: string }[] }
    >();
    for (const row of candidateFiles) {
      let entry = byMovie.get(row.movie_id);
      if (!entry) {
        entry = {
          is_ltx: row.is_ltx,
          is_uncensored: row.is_uncensored,
          is_leaked: row.is_leaked,
          manual_locked: row.manual_locked,
          files: [],
        };
        byMovie.set(row.movie_id, entry);
      }
      entry.files.push({ file_name: row.file_name, relative_path: row.relative_path });
    }

    const markLtx = db.prepare('UPDATE movies SET is_ltx = 1 WHERE id = ?');
    const clearLegacyRestoredUnc = db.prepare('UPDATE movies SET is_uncensored = 0 WHERE id = ?');
    const getAllMovieFiles = db.prepare('SELECT file_name, relative_path FROM movie_files WHERE movie_id = ?');

    for (const [movieId, info] of byMovie.entries()) {
      const allFiles = getAllMovieFiles.all(movieId) as { file_name: string; relative_path: string }[];
      let anyLtx = false;
      let anyUnc = false;
      let anyRestored = false;

      for (const f of allFiles) {
        const parentDir = path.basename(path.dirname(f.relative_path));
        const parsed = parseVideoFilename(f.file_name, parentDir === '.' ? '' : parentDir);
        if (parsed.isLtx) anyLtx = true;
        if (parsed.isUncensored) anyUnc = true;
        if (/restored/i.test(`${parentDir} ${f.file_name}`)) anyRestored = true;
      }

      if (anyLtx && !info.is_ltx) {
        markLtx.run(movieId);
      }
      if (anyRestored && info.is_uncensored && !anyUnc && !info.is_leaked && !info.manual_locked) {
        clearLegacyRestoredUnc.run(movieId);
      }
    }
  }

  // Clean up scraped tags accidentally polluted with actor names (e.g. from JavBus `.genre` star links)
  const actorNameRows = db
    .prepare('SELECT name, aliases_json FROM actors')
    .all() as { name: string; aliases_json: string }[];
  if (actorNameRows.length > 0) {
    const actorNameSet = new Set<string>();
    for (const row of actorNameRows) {
      if (row.name?.trim()) actorNameSet.add(row.name.trim().toLowerCase());
      try {
        const aliases = JSON.parse(row.aliases_json || '[]') as unknown;
        if (Array.isArray(aliases)) {
          for (const a of aliases) {
            if (typeof a === 'string' && a.trim()) actorNameSet.add(a.trim().toLowerCase());
          }
        }
      } catch {
        // ignore
      }
    }
    const scrapedTagRows = db
      .prepare("SELECT id, name FROM tags WHERE kind = 'scraped'")
      .all() as { id: string; name: string }[];
    const delTag = db.prepare('DELETE FROM tags WHERE id = ?');
    for (const tag of scrapedTagRows) {
      if (actorNameSet.has(tag.name.trim().toLowerCase())) {
        delTag.run(tag.id);
      }
    }
  }
}
