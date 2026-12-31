import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAppServer } from '../server/app.js';

describe('Home cinema feed and duration-filtered random APIs', () => {
  const dirs: string[] = [];

  afterEach(() => {
    for (const d of dirs) {
      fs.rmSync(d, { recursive: true, force: true });
    }
    dirs.length = 0;
  });

  it('deals distinct online movies and lists actor favorites and new arrivals by their own dates', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'shelf-cinema-'));
    dirs.push(tmp);
    const srv = createAppServer({ dataDir: tmp });
    const { repo } = srv;
    try {
      expect(repo.getHomeCinema()).toEqual({ deck: [], favoriteActors: [], recentlyAdded: [] });
      const a = repo.createDrive({ name: 'A', rootPath: path.join(tmp, 'A'), autoWatch: false });
      const b = repo.createDrive({ name: 'B', rootPath: path.join(tmp, 'B'), autoWatch: false });
      const ids: string[] = [];
      const actors: string[] = [];
      for (let i = 0; i < 14; i++) {
        vi.setSystemTime(new Date(Date.UTC(2025, 1, i + 1)));
        const code = `TEST-${101 + i}`;
        const id = repo.createMovie({ code, title: code, driveId: i < 12 ? a.id : b.id });
        ids.push(id);
        const name = `演员${i}`;
        repo.setMovieActors(id, [name], { [name]: i % 2 ? 'female' : 'male' });
        if (i < 10) {
          repo.updateActorProfile(repo.findActorIdByNameOrAlias(name)!, { isFavorite: true });
          actors.push(name);
        }
      }
      vi.useRealTimers();
      const response = await srv.app.inject('/api/home/cinema');
      expect(response.statusCode).toBe(200);
      const page = response.json<ReturnType<typeof repo.getHomeCinema>>();
      expect(page.deck).toHaveLength(12);
      expect(new Set(page.deck.map((m) => m.id)).size).toBe(12);
      expect(page.favoriteActors.map((a) => a.name)).toEqual(actors.reverse().slice(0, 8));
      expect(page.recentlyAdded.map((m) => m.id)).toEqual(ids.slice(-6).reverse());
      repo.updateDrive(a.id, { isOnline: false });
      expect(repo.getHomeCinema().deck.map((m) => m.id).sort()).toEqual(ids.slice(-2).sort());
      repo.updateDrive(b.id, { isOnline: false });
      expect(repo.getHomeCinema().deck).toHaveLength(12);
    } finally {
      vi.useRealTimers();
      await srv.stop();
    }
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
