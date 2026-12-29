import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createAppServer } from '../server/app.js';
import { openDatabase } from '../server/db/database.js';

describe('Custom tag deletion and actor-name scraped tag filtering', () => {
  const dirs: string[] = [];

  afterEach(() => {
    for (const d of dirs) {
      fs.rmSync(d, { recursive: true, force: true });
    }
    dirs.length = 0;
  });

  it('deletes custom tags cleanly from a movie and removes orphaned 0-movie custom tags', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jav-shelf-tags-'));
    dirs.push(tmp);
    const dataDir = path.join(tmp, 'data');
    const mediaDir = path.join(tmp, 'media');
    fs.mkdirSync(mediaDir, { recursive: true });

    const srv = createAppServer({ defaultDataDir: dataDir });
    try {
      const drive = srv.repo.createDrive({ name: 'Test', rootPath: mediaDir });
      const movieId = srv.repo.createMovie({ code: 'TAG-001', title: 'Tag Movie', driveId: drive.id });

      const addRes = await srv.app.inject({
        method: 'POST',
        url: `/api/movies/${movieId}/tags`,
        payload: { name: '精选收藏' },
      });
      expect(addRes.statusCode).toBe(200);
      const addedTagId = (addRes.json() as { tag: { id: string } }).tag.id;

      // Bodyless DELETE without Content-Type: application/json succeeds and cleans orphaned custom tag
      const delRes = await srv.app.inject({
        method: 'DELETE',
        url: `/api/movies/${movieId}/tags/${addedTagId}`,
      });
      expect(delRes.statusCode).toBe(200);
      const movieAfter = (delRes.json() as { movie: { tags: { id: string }[] } }).movie;
      expect(movieAfter.tags).toHaveLength(0);
      expect(srv.repo.listTags('custom')).toHaveLength(0);
    } finally {
      await srv.stop();
    }
  });

  it('excludes actor names from scraped tags and cleans existing actor-name scraped tags on startup migration', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jav-shelf-actor-tags-'));
    dirs.push(tmp);
    const dataDir = path.join(tmp, 'data');
    const mediaDir = path.join(tmp, 'media');
    fs.mkdirSync(mediaDir, { recursive: true });

    const srv = createAppServer({ defaultDataDir: dataDir });
    const dbPath = srv.paths.dbPath;
    try {
      const drive = srv.repo.createDrive({ name: 'Test', rootPath: mediaDir });
      const movieId = srv.repo.createMovie({ code: 'ACT-001', title: 'Actor Tag Test', driveId: drive.id });

      srv.repo.updateMovieMetadata(movieId, {
        actors: ['石川澪'],
        scrapedTags: ['单体作品', '石川澪', '高画质'],
      });

      const movie = srv.repo.getMovie(movieId)!;
      expect(movie.tags.map((t) => t.name)).toEqual(['单体作品', '高画质']);

      // Simulate legacy polluted scraped tag directly in DB + a custom tag with same name
      srv.repo.ensureTag('石川澪', 'scraped');
      srv.repo.addTagToMovie(movieId, '我最爱的石川澪', 'custom');
    } finally {
      await srv.stop();
    }

    // Reopening database triggers startup cleanup migration
    const db = openDatabase(dbPath);
    try {
      const scrapedNames = (
        db.prepare("SELECT name FROM tags WHERE kind = 'scraped'").all() as { name: string }[]
      ).map((r) => r.name);
      const customNames = (
        db.prepare("SELECT name FROM tags WHERE kind = 'custom'").all() as { name: string }[]
      ).map((r) => r.name);
      expect(scrapedNames).not.toContain('石川澪');
      expect(scrapedNames).toContain('单体作品');
      expect(customNames).toContain('我最爱的石川澪');
    } finally {
      db.close();
    }
  });
});
