import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { afterEach, describe, expect, it } from 'vitest';
import { createAppServer } from '../server/app.js';

// Tiny valid 1x1 PNG (> 64 bytes) for artwork DataURL tests
const SAMPLE_PNG_DATA_URL =
  'data:image/png;base64,' +
  'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC';

describe('browser userscript integration APIs', () => {
  const dirs: string[] = [];

  afterEach(() => {
    for (const d of dirs) {
      fs.rmSync(d, { recursive: true, force: true });
    }
    dirs.length = 0;
  });

  it('batch-checks owned codes with hyphen/casing/FC2 normalization and serves valid downloadable userscript v1.2.0', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jav-shelf-userscript-'));
    dirs.push(tmp);
    const dataDir = path.join(tmp, 'data');
    const mediaDrive = path.join(tmp, 'driveA');
    fs.mkdirSync(mediaDrive, { recursive: true });

    const srv = createAppServer({ defaultDataDir: dataDir });
    try {
      const drive = srv.repo.createDrive({ name: '移动硬盘A', rootPath: mediaDrive });
      srv.repo.createMovie({
        driveId: drive.id,
        code: 'JUR-897',
        title: 'Test Movie',
        hasSubtitle: true,
        isLtx: true,
        is4k: true,
        totalSizeBytes: 5_000_000_000,
      });
      srv.repo.createMovie({
        driveId: drive.id,
        code: 'FC2-PPV-1234567',
        title: 'FC2 Movie',
        totalSizeBytes: 2_000_000_000,
      });

      const checkRes = await srv.app.inject({
        method: 'POST',
        url: '/api/integration/check-codes',
        payload: { codes: ['jur-897', 'FC2-1234567', 'SSIS-999'] },
      });
      expect(checkRes.statusCode).toBe(200);
      const checkJson = checkRes.json() as {
        matches: Record<string, { code: string; driveName: string; isLtx: boolean; hasSubtitle: boolean; is4k: boolean }>;
      };

      expect(checkJson.matches['JUR897']).toBeDefined();
      expect(checkJson.matches['JUR897'].driveName).toBe('移动硬盘A');
      expect(checkJson.matches['JUR897'].isLtx).toBe(true);
      expect(checkJson.matches['JUR897'].hasSubtitle).toBe(true);
      expect(checkJson.matches['JUR897'].is4k).toBe(true);
      expect(checkJson.matches['FC21234567']?.code).toBe('FC2-PPV-1234567');
      expect(checkJson.matches['SSIS999']).toBeUndefined();

      srv.repo.updateSettings({
        javdbBaseUrl: 'https://javdb584.com',
        userscriptExtraDomains: 'https://www.my-mirror.xyz/v/abc, busfan.cfd',
      });

      const scriptRes = await srv.app.inject({
        method: 'GET',
        url: '/api/integration/userscript.user.js?download=1&domains=extra-db.org',
      });
      expect(scriptRes.statusCode).toBe(200);
      expect(scriptRes.headers['content-disposition']).toContain('jav-shelf-helper.user.js');
      expect(scriptRes.body).toContain('// ==UserScript==');
      expect(scriptRes.body).toContain('@version      1.2.5');
      expect(scriptRes.body).toContain('actor-female');
      expect(scriptRes.body).toContain('actorUrls');
      expect(scriptRes.body).toContain('http://127.0.0.1:9821');
      expect(scriptRes.body).toContain('// @match        *://javdb584.com/*');
      expect(scriptRes.body).toContain('// @match        *://*.javdb584.com/*');
      expect(scriptRes.body).toContain('// @match        *://my-mirror.xyz/*');
      expect(scriptRes.body).toContain('// @match        *://busfan.cfd/*');
      expect(scriptRes.body).toContain('// @match        *://extra-db.org/*');
      expect(scriptRes.body).toContain('/api/integration/check-codes');
      expect(scriptRes.body).toContain('/api/integration/import-metadata');
      expect(scriptRes.body).toContain('/api/integration/search-local');

      // Validate generated userscript parses with zero JS syntax errors
      expect(() => new vm.Script(scriptRes.body)).not.toThrow();
    } finally {
      await srv.stop();
    }
  });

  it('imports clipped metadata, cover, and preview stills while preserving custom tags and supports local search', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jav-shelf-clipper-'));
    dirs.push(tmp);
    const dataDir = path.join(tmp, 'data');
    const mediaDrive = path.join(tmp, 'driveB');
    fs.mkdirSync(mediaDrive, { recursive: true });

    const srv = createAppServer({ defaultDataDir: dataDir });
    try {
      const drive = srv.repo.createDrive({ name: '主力盘', rootPath: mediaDrive });
      const movieAId = srv.repo.createMovie({
        driveId: drive.id,
        code: 'FC2-PPV-032',
        title: 'FC2-032',
        totalSizeBytes: 1_500_000_000,
      });
      const movieBId = srv.repo.createMovie({
        driveId: drive.id,
        code: 'ABP-123',
        title: 'Old Title',
        totalSizeBytes: 2_500_000_000,
      });

      // Add a custom user tag and personal rating on movieA to verify they survive clipping
      srv.repo.addTagToMovie(movieAId, '必看收藏', 'custom');
      srv.repo.updateMovieMetadata(movieAId, { rating: 5 });

      // 1. Test local search endpoint used by manual picker
      const searchRes = await srv.app.inject({
        method: 'GET',
        url: '/api/integration/search-local?q=FC2',
      });
      expect(searchRes.statusCode).toBe(200);
      const searchJson = searchRes.json() as { total: number; items: { id: string; code: string }[] };
      expect(searchJson.total).toBe(1);
      expect(searchJson.items[0].id).toBe(movieAId);

      // 2. Import by normalized targetCode (FC2-032 -> FC2-PPV-032) with DataURL cover, stills & actorGenders
      const importRes = await srv.app.inject({
        method: 'POST',
        url: '/api/integration/import-metadata',
        payload: {
          targetCode: 'FC2-032',
          source: 'userscript-javdb',
          pageUrl: 'https://javdb.com/v/test123',
          syncAvatars: false,
          metadata: {
            code: 'FC2-032',
            title: '网页剪藏测试标题',
            originalTitle: 'オリジナルテストタイトル',
            releaseDate: '2025-03-18',
            durationSec: 3600,
            communityRating: 4.46,
            communityRatingCount: 512,
            studio: 'FC2卖家',
            director: '测试导演',
            actors: ['石川澪', 'しみけん'],
            actorGenders: {
              '石川澪': 'female',
              'しみけん': 'male',
            },
            actorUrls: {
              '石川澪': {
                javdbUrl: 'https://javdb.com/actors/ABC1',
                javbusUrl: 'https://www.javbus.com/star/xyz',
              },
              'しみけん': {
                javdbUrl: 'https://javdb.com/actors/M99',
              },
            },
            genres: ['单体作品', '高画质'],
            coverDataUrl: SAMPLE_PNG_DATA_URL,
            stillsDataUrls: [SAMPLE_PNG_DATA_URL, SAMPLE_PNG_DATA_URL],
          },
        },
      });
      expect(importRes.statusCode).toBe(200);
      const importJson = importRes.json() as {
        ok: boolean;
        savedCover: boolean;
        savedStillsCount: number;
        movie: {
          id: string;
          title: string;
          originalTitle: string | null;
          releaseDate: string;
          year: number;
          durationSec: number;
          rating: number;
          communityRating: number | null;
          communityRatingCount: number | null;
          studio: string;
          scrapeStatus: string;
          scrapeSource: string;
          scrapeUrl: string | null;
          manualLocked: boolean;
          fanartPath: string | null;
          posterPath: string | null;
          extrafanart: string[];
          actors: { id: string; name: string; gender: string }[];
          tags: { name: string; kind: string }[];
        };
      };

      expect(importJson.ok).toBe(true);
      expect(importJson.savedCover).toBe(true);
      expect(importJson.savedStillsCount).toBe(2);
      expect(importJson.movie.id).toBe(movieAId);
      expect(importJson.movie.title).toBe('网页剪藏测试标题');
      expect(importJson.movie.originalTitle).toBe('オリジナルテストタイトル');
      expect(importJson.movie.releaseDate).toBe('2025-03-18');
      expect(importJson.movie.year).toBe(2025);
      expect(importJson.movie.durationSec).toBe(3600);
      expect(importJson.movie.rating).toBe(5); // Personal rating preserved
      expect(importJson.movie.communityRating).toBe(4.46);
      expect(importJson.movie.communityRatingCount).toBe(512);
      expect(importJson.movie.studio).toBe('FC2卖家');
      expect(importJson.movie.scrapeStatus).toBe('done');
      expect(importJson.movie.scrapeSource).toBe('userscript-javdb');
      expect(importJson.movie.scrapeUrl).toBe('https://javdb.com/v/test123');
      expect(importJson.movie.manualLocked).toBe(true);
      expect(importJson.movie.fanartPath).toMatch(/^fanart\/.+\.png$/);
      expect(importJson.movie.posterPath).toBe(importJson.movie.fanartPath);
      expect(importJson.movie.extrafanart).toHaveLength(2);
      expect(importJson.movie.actors.map((a) => ({ name: a.name, gender: a.gender }))).toEqual([
        { name: '石川澪', gender: 'female' },
        { name: 'しみけん', gender: 'male' },
      ]);

      // Verify direct actor homepage externalLinks (and mirror rebasing when javdbBaseUrl changes)
      srv.repo.updateSettings({ javdbBaseUrl: 'https://javdb584.com' });
      const femaleActorId = importJson.movie.actors.find((a) => a.name === '石川澪')!.id;
      const actorDetailRes = await srv.app.inject({ method: 'GET', url: `/api/actors/${femaleActorId}` });
      expect(actorDetailRes.statusCode).toBe(200);
      const actorDetail = actorDetailRes.json() as {
        actor: { javdbUrl: string | null; javbusUrl: string | null };
        externalLinks: { javdbUrl: string; javbusUrl: string };
      };
      expect(actorDetail.actor.javdbUrl).toBe('https://javdb.com/actors/ABC1');
      expect(actorDetail.actor.javbusUrl).toBe('https://www.javbus.com/star/xyz');
      expect(actorDetail.externalLinks.javdbUrl).toBe('https://javdb584.com/actors/ABC1');
      expect(actorDetail.externalLinks.javbusUrl).toBe('https://www.javbus.com/star/xyz');

      // Verify /api/actors gender filtering (female / male / all) and PATCH gender update
      const femaleActorsRes = await srv.app.inject({ method: 'GET', url: '/api/actors?gender=female' });
      expect(femaleActorsRes.statusCode).toBe(200);
      expect((femaleActorsRes.json() as { name: string }[]).map((a) => a.name)).toEqual(['石川澪']);

      const maleActorsRes = await srv.app.inject({ method: 'GET', url: '/api/actors?gender=male' });
      expect(maleActorsRes.statusCode).toBe(200);
      expect((maleActorsRes.json() as { name: string }[]).map((a) => a.name)).toEqual(['しみけん']);

      const allActorsRes = await srv.app.inject({ method: 'GET', url: '/api/actors?gender=all' });
      expect(allActorsRes.statusCode).toBe(200);
      expect(allActorsRes.json() as unknown[]).toHaveLength(2);

      // Custom tag preserved alongside scraped tags
      expect(importJson.movie.tags.some((t) => t.name === '必看收藏' && t.kind === 'custom')).toBe(true);
      expect(importJson.movie.tags.some((t) => t.name === '单体作品' && t.kind === 'scraped')).toBe(true);

      // Verify files actually written to disk
      expect(fs.existsSync(path.join(srv.paths.mediaDir, importJson.movie.fanartPath!))).toBe(true);
      for (const stillRel of importJson.movie.extrafanart) {
        expect(fs.existsSync(path.join(srv.paths.mediaDir, stillRel))).toBe(true);
      }

      // 3. Import directly by explicit movieId with lower community rating, then verify sorting by community_rating_desc
      const bindRes = await srv.app.inject({
        method: 'POST',
        url: '/api/integration/import-metadata',
        payload: {
          movieId: movieBId,
          source: 'userscript-javbus',
          syncAvatars: false,
          metadata: {
            title: '手动指定绑定标题',
            communityRating: 3.85,
            communityRatingCount: 40,
            studio: 'Prestige',
            genres: ['4K'],
          },
        },
      });
      expect(bindRes.statusCode).toBe(200);
      const bindJson = bindRes.json() as { ok: boolean; movie: { title: string; studio: string; scrapeSource: string } };
      expect(bindJson.ok).toBe(true);
      expect(bindJson.movie.title).toBe('手动指定绑定标题');
      expect(bindJson.movie.studio).toBe('PRESTIGE');
      expect(bindJson.movie.scrapeSource).toBe('userscript-javbus');

      const sortedRes = await srv.app.inject({
        method: 'GET',
        url: '/api/movies?sortBy=community_rating_desc',
      });
      expect(sortedRes.statusCode).toBe(200);
      const sortedJson = sortedRes.json() as { items: { id: string; communityRating: number | null }[] };
      expect(sortedJson.items.map((m) => m.id)).toEqual([movieAId, movieBId]);

      // 4. Returns 404 when movie cannot be found
      const missRes = await srv.app.inject({
        method: 'POST',
        url: '/api/integration/import-metadata',
        payload: {
          targetCode: 'NONEXIST-999',
          syncAvatars: false,
          metadata: { title: 'Missing' },
        },
      });
      expect(missRes.statusCode).toBe(404);
    } finally {
      await srv.stop();
    }
  });
});
