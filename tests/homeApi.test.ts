import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createAppServer } from '../server/app.js';

describe('Home cinema feed and duration-filtered random APIs', () => {
  const dirs: string[] = [];

  afterEach(() => {
    for (const d of dirs) {
      fs.rmSync(d, { recursive: true, force: true });
    }
    dirs.length = 0;
  });

  it('aggregates spotlight, continue watching, unwatched gems, top actors, personalized shelf, and short random pick', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jav-shelf-home-'));
    dirs.push(tmp);
    const dataDir = path.join(tmp, 'data');
    const mediaDrive = path.join(tmp, 'driveHome');
    fs.mkdirSync(mediaDrive, { recursive: true });

    const srv = createAppServer({ defaultDataDir: dataDir });
    try {
      const drive = srv.repo.createDrive({ name: '主力盘', rootPath: mediaDrive });

      const m1 = srv.repo.createMovie({
        driveId: drive.id,
        code: 'SSIS-001',
        title: '长片高清收藏',
        is4k: true,
        hasSubtitle: true,
        totalSizeBytes: 8_000_000_000,
      });
      srv.repo.updateMovieMetadata(m1, {
        durationSec: 9000,
        rating: 5,
        isFavorite: true,
        isWatched: true,
        studio: 'S1',
        fanartPath: 'fanart/ssis-001.jpg',
        posterPath: 'fanart/ssis-001.jpg',
        actors: ['石川澪'],
      });
      srv.repo.upsertMovieFile({
        movieId: m1,
        driveId: drive.id,
        relativePath: 'SSIS-001.mp4',
        fileName: 'SSIS-001.mp4',
        extension: '.mp4',
        partNumber: 1,
        partLabel: null,
        sizeBytes: 8_000_000_000,
        mtimeMs: Date.now(),
        durationSec: 9000,
      });
      srv.repo.updateFileProgress(m1, undefined, 1800, 9000);

      const m2 = srv.repo.createMovie({
        driveId: drive.id,
        code: 'MIDV-002',
        title: '短片未看宝藏',
        hasSubtitle: true,
        totalSizeBytes: 2_500_000_000,
      });
      srv.repo.updateMovieMetadata(m2, {
        durationSec: 4200,
        studio: 'MOODYZ',
        fanartPath: 'fanart/midv-002.jpg',
        posterPath: 'fanart/midv-002.jpg',
        actors: ['石川澪'],
      });

      const homeRes = await srv.app.inject({ method: 'GET', url: '/api/home' });
      expect(homeRes.statusCode).toBe(200);
      const home = homeRes.json() as {
        spotlightPool: { id: string }[];
        continueWatching: { movie: { id: string }; resumeSec: number; progressPct: number }[];
        recentlyAdded: { id: string }[];
        unwatchedGems: { id: string }[];
        favorites: { id: string }[];
        topActors: { name: string; movieCount: number }[];
        becauseYouWatch: { kind: string; name: string; movies: { id: string }[] } | null;
      };

      expect(home.spotlightPool.length).toBe(2);
      expect(home.continueWatching).toHaveLength(1);
      expect(home.continueWatching[0].movie.id).toBe(m1);
      expect(home.continueWatching[0].resumeSec).toBe(1800);
      expect(home.continueWatching[0].progressPct).toBe(20);
      expect(home.recentlyAdded).toHaveLength(2);
      expect(home.unwatchedGems.map((m) => m.id)).toEqual([m2]);
      expect(home.favorites.map((m) => m.id)).toEqual([m1]);
      expect(home.topActors[0]).toMatchObject({ name: '石川澪', movieCount: 2 });
      expect(home.becauseYouWatch).not.toBeNull();
      expect(home.becauseYouWatch?.kind).toBe('actor');
      expect(home.becauseYouWatch?.name).toBe('石川澪');
      expect(home.becauseYouWatch?.movies).toHaveLength(2);

      // Short duration random pick (< 90 min = 5400s) must return m2, not m1 (9000s)
      const shortRes = await srv.app.inject({
        method: 'GET',
        url: '/api/movies/random?onlineOnly=1&maxDurationSec=5400',
      });
      expect(shortRes.statusCode).toBe(200);
      const shortJson = shortRes.json() as { movie: { id: string } | null };
      expect(shortJson.movie?.id).toBe(m2);

      // Excluding m2 leaves no short movies
      const exclRes = await srv.app.inject({
        method: 'GET',
        url: `/api/movies/random?onlineOnly=1&maxDurationSec=5400&excludeId=${encodeURIComponent(m2)}`,
      });
      expect(exclRes.statusCode).toBe(200);
      expect((exclRes.json() as { movie: unknown }).movie).toBeNull();
    } finally {
      await srv.stop();
    }
  });
});
