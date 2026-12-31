import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createAppServer } from '../server/app.js';

describe('v1.1.0 features end-to-end APIs', () => {
  const dirs: string[] = [];

  afterEach(() => {
    for (const d of dirs) {
      fs.rmSync(d, { recursive: true, force: true });
    }
    dirs.length = 0;
  });

  it('supports manual edit lock, custom cover upload, resume progress, external subtitle stream, duplicates, folders, taxonomy merge, analytics, and random picker', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jav-shelf-v11-'));
    dirs.push(tmp);
    const dataDir = path.join(tmp, 'data');
    const driveADir = path.join(tmp, 'driveA');
    const driveBDir = path.join(tmp, 'driveB');
    fs.mkdirSync(path.join(driveADir, '2025', 'Favorites'), { recursive: true });
    fs.mkdirSync(driveBDir, { recursive: true });

    // Create actual video + external subtitle in driveA
    const vidAbs = path.join(driveADir, '2025', 'Favorites', 'SSIS-777.mp4');
    fs.writeFileSync(vidAbs, Buffer.alloc(1024));
    fs.writeFileSync(
      path.join(driveADir, '2025', 'Favorites', 'SSIS-777.chs.srt'),
      '1\n00:00:02,000 --> 00:00:05,000\n外挂测试字幕\n',
      'utf8',
    );

    const srv = createAppServer({ defaultDataDir: dataDir });
    try {
      const dA = srv.repo.createDrive({ name: '硬盘A', rootPath: driveADir });
      const dB = srv.repo.createDrive({ name: '硬盘B', rootPath: driveBDir });

      // Two duplicate copies of SSIS-777 across Drive A (4K + sub) and Drive B (1080P)
      const m1 = srv.repo.createMovie({
        driveId: dA.id,
        code: 'SSIS-777',
        title: 'SSIS-777 High Res',
        is4k: true,
        hasSubtitle: true,
        totalSizeBytes: 8_000_000_000,
        durationSec: 7200,
      });
      srv.repo.upsertMovieFile({
        movieId: m1,
        driveId: dA.id,
        relativePath: '2025/Favorites/SSIS-777.mp4',
        fileName: 'SSIS-777.mp4',
        extension: '.mp4',
        partNumber: 1,
        partLabel: null,
        sizeBytes: 8_000_000_000,
        mtimeMs: Date.now(),
        durationSec: 7200,
      });

      const m2 = srv.repo.createMovie({
        driveId: dB.id,
        code: 'ssis777',
        title: 'SSIS-777 Smaller Copy',
        totalSizeBytes: 3_000_000_000,
        durationSec: 7200,
      });
      srv.repo.upsertMovieFile({
        movieId: m2,
        driveId: dB.id,
        relativePath: 'SSIS-777.mp4',
        fileName: 'SSIS-777.mp4',
        extension: '.mp4',
        partNumber: 1,
        partLabel: null,
        sizeBytes: 3_000_000_000,
        mtimeMs: Date.now(),
      });

      // 1. Manual edit + lock protects movie from pending scrape queue
      const editRes = await srv.app.inject({
        method: 'PATCH',
        url: `/api/movies/${m1}`,
        payload: {
          title: '手工精修标题',
          studio: 'S1 NO.1 STYLE',
          series: '经典系列',
          releaseDate: '2025-03-01',
          year: 2025,
          actors: ['石川澪'],
          isLeaked: true,
          manualLocked: true,
        },
      });
      expect(editRes.statusCode).toBe(200);
      expect(editRes.json().manualLocked).toBe(true);
      expect(editRes.json()).toMatchObject({ isLeaked: true, isUncensored: false });
      const clearBadge = await srv.app.inject({
        method: 'PATCH',
        url: `/api/movies/${m1}`,
        payload: { isLeaked: false },
      });
      expect(clearBadge.json()).toMatchObject({ isLeaked: false, isUncensored: false });
      expect(srv.repo.getPendingScrapeMovieIds(true)).not.toContain(m1);

      // 1b. Custom cover artwork upload (minimal valid PNG dataUrl > 128 bytes)
      const fakePng = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(200, 1)]);
      const artRes = await srv.app.inject({
        method: 'POST',
        url: `/api/movies/${m1}/artwork`,
        payload: {
          kind: 'both',
          dataUrl: `data:image/png;base64,${fakePng.toString('base64')}`,
        },
      });
      expect(artRes.statusCode).toBe(200);
      expect(artRes.json().movie.fanartPath).toMatch(/^fanart\//);

      // 2. Resume playback progress + external subtitle discovery & WebVTT streaming
      const movie1 = srv.repo.getMovie(m1)!;
      const file1 = movie1.files[0];

      const progRes = await srv.app.inject({
        method: 'PATCH',
        url: `/api/movies/${m1}/progress`,
        payload: { fileId: file1.id, positionSec: 420, durationSec: 7200 },
      });
      expect(progRes.statusCode).toBe(200);
      expect(progRes.json().movie.files[0].resumeSec).toBe(420);

      const subListRes = await srv.app.inject({
        method: 'GET',
        url: `/api/stream/${file1.id}/subtitles`,
      });
      expect(subListRes.statusCode).toBe(200);
      expect(subListRes.json().tracks).toHaveLength(1);

      const vttRes = await srv.app.inject({
        method: 'GET',
        url: subListRes.json().tracks[0].url,
      });
      expect(vttRes.statusCode).toBe(200);
      expect(vttRes.body).toContain('WEBVTT');
      expect(vttRes.body).toContain('外挂测试字幕');

      // 3. Duplicate movies detection
      const dupRes = await srv.app.inject({ method: 'GET', url: '/api/movies/duplicates' });
      expect(dupRes.statusCode).toBe(200);
      const dupJson = dupRes.json();
      expect(dupJson.totalGroups).toBe(1);
      expect(dupJson.reclaimableBytes).toBe(3_000_000_000);
      expect(dupJson.groups[0].recommendedMovieId).toBe(m1);

      // 4. Folder browser tree navigation
      const folderRoot = await srv.app.inject({
        method: 'GET',
        url: `/api/folders?driveId=${dA.id}`,
      });
      expect(folderRoot.statusCode).toBe(200);
      expect(folderRoot.json().folders.map((f: { name: string }) => f.name)).toEqual(['2025']);

      const folderLeaf = await srv.app.inject({
        method: 'GET',
        url: `/api/folders?driveId=${dA.id}&path=2025/Favorites`,
      });
      expect(folderLeaf.statusCode).toBe(200);
      expect(folderLeaf.json().movies).toHaveLength(1);
      expect(folderLeaf.json().movies[0].id).toBe(m1);

      // 5. Taxonomy overview & studio merge
      srv.repo.updateMovieMetadata(m2, { studio: 'S1' });
      const mergeRes = await srv.app.inject({
        method: 'POST',
        url: '/api/taxonomy/merge',
        payload: { kind: 'studio', sources: ['S1', 'S1 NO.1 STYLE'], targetName: 'S1 NO.1 STYLE' },
      });
      expect(mergeRes.statusCode).toBe(200);
      const taxRes = await srv.app.inject({ method: 'GET', url: '/api/taxonomy' });
      expect(taxRes.json().studios).toHaveLength(1);
      expect(taxRes.json().studios[0].count).toBe(2);

      // 6. Analytics dashboard & random picker
      const statsRes = await srv.app.inject({ method: 'GET', url: '/api/stats/analytics' });
      expect(statsRes.statusCode).toBe(200);
      expect(statsRes.json().summary.totalMovies).toBe(2);
      expect(statsRes.json().summary.duplicateGroupsCount).toBe(1);
      expect(statsRes.json().topActors[0].name).toBe('石川澪');

      const randRes = await srv.app.inject({ method: 'GET', url: '/api/movies/random?is4kOnly=true' });
      expect(randRes.statusCode).toBe(200);
      expect(randRes.json().movie.id).toBe(m1);
    } finally {
      await srv.stop();
    }
  });
});
