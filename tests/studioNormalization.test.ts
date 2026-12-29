import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createAppServer } from '../server/app.js';
import { resolveBuiltInCanonicalStudio } from '../server/scraper/studioLogos.js';

describe('Studio canonicalization and alias learning', () => {
  const dirs: string[] = [];

  afterEach(() => {
    for (const d of dirs) {
      fs.rmSync(d, { recursive: true, force: true });
    }
    dirs.length = 0;
  });

  it('normalizes major Japanese and English studio variants safely without false positives', () => {
    expect(resolveBuiltInCanonicalStudio('エスワン ナンバーワンスタイル')).toBe('S1 NO.1 STYLE');
    expect(resolveBuiltInCanonicalStudio('S1 Number 1 Style')).toBe('S1 NO.1 STYLE');
    expect(resolveBuiltInCanonicalStudio('S1 NO.1 STYLE')).toBe('S1 NO.1 STYLE');
    expect(resolveBuiltInCanonicalStudio('ムーディーズ')).toBe('MOODYZ');
    expect(resolveBuiltInCanonicalStudio('アイデアポケット')).toBe('IDEA POCKET');
    expect(resolveBuiltInCanonicalStudio('ソフト・オン・デマンド')).toBe('SOD Create');
    expect(resolveBuiltInCanonicalStudio('エムズビデオグループ')).toBe("M's Video Group");
    expect(resolveBuiltInCanonicalStudio('美')).toBe('美');

    // Short aliases must never false-match unrelated studio names
    expect(resolveBuiltInCanonicalStudio('美少女企画')).toBeNull();
    expect(resolveBuiltInCanonicalStudio('Episode Studio')).toBeNull();
    expect(resolveBuiltInCanonicalStudio('Bibi Works')).toBeNull();
    expect(resolveBuiltInCanonicalStudio('Midas Entertainment')).toBeNull();
  });

  it('previews and applies one-click studio normalization and deduplication via API', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jav-shelf-studio-norm-'));
    dirs.push(tmp);
    const dataDir = path.join(tmp, 'data');
    const mediaDir = path.join(tmp, 'media');
    fs.mkdirSync(mediaDir, { recursive: true });

    const srv = createAppServer({ defaultDataDir: dataDir });
    try {
      const drive = srv.repo.createDrive({ name: 'Test', rootPath: mediaDir });
      const m1 = srv.repo.createMovie({ code: 'SNOS-001', title: 'S1 JP', driveId: drive.id });
      const m2 = srv.repo.createMovie({ code: 'SNOS-002', title: 'S1 EN', driveId: drive.id });
      const m3 = srv.repo.createMovie({ code: 'MIDA-001', title: 'Moodyz JP', driveId: drive.id });
      const m4 = srv.repo.createMovie({ code: 'INDIE-001', title: 'Indie', driveId: drive.id });

      srv.repo.updateMovieMetadata(m1, { studio: 'エスワン ナンバーワンスタイル' });
      srv.repo.updateMovieMetadata(m2, { studio: 'S1 Number 1 Style' });
      srv.repo.updateMovieMetadata(m3, { studio: 'ムーディーズ' });
      srv.repo.updateMovieMetadata(m4, { studio: '美少女企画' });

      const previewRes = await srv.app.inject({
        method: 'GET',
        url: '/api/taxonomy/studios/normalize-preview',
      });
      expect(previewRes.statusCode).toBe(200);
      const preview = previewRes.json() as {
        groups: { targetName: string; isDuplicateMerge: boolean; affectedMovies: number }[];
        duplicateGroupsCount: number;
        totalGroupsCount: number;
        totalAffectedMovies: number;
      };

      expect(preview.duplicateGroupsCount).toBe(1);
      expect(preview.totalGroupsCount).toBe(2);
      expect(preview.totalAffectedMovies).toBe(3);
      expect(preview.groups[0].targetName).toBe('S1 NO.1 STYLE');
      expect(preview.groups[0].isDuplicateMerge).toBe(true);
      expect(preview.groups[1].targetName).toBe('MOODYZ');
      expect(preview.groups[1].isDuplicateMerge).toBe(false);

      const applyRes = await srv.app.inject({
        method: 'POST',
        url: '/api/taxonomy/studios/normalize',
        payload: {},
      });
      expect(applyRes.statusCode).toBe(200);
      expect(applyRes.json()).toEqual({ ok: true, normalizedGroups: 2, updatedMovies: 3 });

      expect(srv.repo.getMovie(m1)?.studio).toBe('S1 NO.1 STYLE');
      expect(srv.repo.getMovie(m2)?.studio).toBe('S1 NO.1 STYLE');
      expect(srv.repo.getMovie(m3)?.studio).toBe('MOODYZ');
      expect(srv.repo.getMovie(m4)?.studio).toBe('美少女企画');

      // Subsequent preview should be empty
      const afterRes = await srv.app.inject({
        method: 'GET',
        url: '/api/taxonomy/studios/normalize-preview',
      });
      expect(afterRes.json().totalGroupsCount).toBe(0);
    } finally {
      await srv.stop();
    }
  });

  it('remembers custom studio aliases after manual merge and auto-normalizes future imports', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jav-shelf-studio-alias-'));
    dirs.push(tmp);
    const dataDir = path.join(tmp, 'data');
    const mediaDir = path.join(tmp, 'media');
    fs.mkdirSync(mediaDir, { recursive: true });

    const srv = createAppServer({ defaultDataDir: dataDir });
    try {
      const drive = srv.repo.createDrive({ name: 'Test', rootPath: mediaDir });
      const m1 = srv.repo.createMovie({ code: 'ABC-001', title: 'Movie 1', driveId: drive.id });
      const m2 = srv.repo.createMovie({ code: 'ABC-002', title: 'Movie 2', driveId: drive.id });
      const m3 = srv.repo.createMovie({ code: 'ABC-003', title: 'Movie 3', driveId: drive.id });

      srv.repo.updateMovieMetadata(m1, { studio: '小众工坊JP' });
      srv.repo.updateMovieMetadata(m2, { studio: 'Indie Studio' });

      // Manual merge should save custom alias 小众工坊JP -> Indie Studio
      const mergeRes = await srv.app.inject({
        method: 'POST',
        url: '/api/taxonomy/merge',
        payload: {
          kind: 'studio',
          sources: ['小众工坊JP', 'Indie Studio'],
          targetName: 'Indie Studio',
        },
      });
      expect(mergeRes.statusCode).toBe(200);
      expect(srv.repo.getMovie(m1)?.studio).toBe('Indie Studio');
      expect(srv.repo.normalizeStudioName('小众工坊JP')).toBe('Indie Studio');

      // Importing metadata via userscript with old alias or Japanese S1 name auto-normalizes
      const importRes = await srv.app.inject({
        method: 'POST',
        url: '/api/integration/import-metadata',
        payload: {
          movieId: m3,
          source: 'javdb-userscript',
          metadata: {
            code: 'ABC-003',
            title: 'Movie 3 Clipped',
            studio: '小众工坊JP',
          },
        },
      });
      expect(importRes.statusCode).toBe(200);
      expect(srv.repo.getMovie(m3)?.studio).toBe('Indie Studio');

      // Custom alias is listed in preview and can be deleted
      const previewBeforeDel = (
        await srv.app.inject({ method: 'GET', url: '/api/taxonomy/studios/normalize-preview' })
      ).json() as { customAliases: { aliasKey: string; canonicalName: string }[] };
      expect(previewBeforeDel.customAliases).toHaveLength(1);
      expect(previewBeforeDel.customAliases[0].canonicalName).toBe('Indie Studio');

      const delRes = await srv.app.inject({
        method: 'DELETE',
        url: `/api/taxonomy/studios/aliases/${encodeURIComponent(previewBeforeDel.customAliases[0].aliasKey)}`,
      });
      expect(delRes.statusCode).toBe(200);
      expect(srv.repo.normalizeStudioName('小众工坊JP')).toBe('小众工坊JP');
    } finally {
      await srv.stop();
    }
  });

  it('returns studio detail stats with ordered actors and supports studio+actor movie filtering', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jav-shelf-studio-detail-'));
    dirs.push(tmp);
    const dataDir = path.join(tmp, 'data');
    const mediaDir = path.join(tmp, 'media');
    fs.mkdirSync(mediaDir, { recursive: true });

    const srv = createAppServer({ defaultDataDir: dataDir });
    try {
      const drive = srv.repo.createDrive({ name: 'Test', rootPath: mediaDir });
      const m1 = srv.repo.createMovie({ code: 'SNOS-101', title: 'S1 A1', driveId: drive.id, totalSizeBytes: 2_000_000_000 });
      const m2 = srv.repo.createMovie({ code: 'SNOS-102', title: 'S1 A1+A2', driveId: drive.id, totalSizeBytes: 3_000_000_000 });
      const m3 = srv.repo.createMovie({ code: 'MIDA-201', title: 'Moodyz A1', driveId: drive.id, totalSizeBytes: 4_000_000_000 });

      srv.repo.updateMovieMetadata(m1, {
        studio: 'S1 NO.1 STYLE',
        actors: ['石川澪'],
        communityRating: 4.6,
        communityRatingCount: 100,
      });
      srv.repo.updateMovieMetadata(m2, {
        studio: 'S1 NO.1 STYLE',
        actors: ['石川澪', '河北彩花'],
        communityRating: 4.8,
        communityRatingCount: 200,
      });
      srv.repo.updateMovieMetadata(m3, {
        studio: 'MOODYZ',
        actors: ['石川澪'],
      });

      const detailRes = await srv.app.inject({
        method: 'GET',
        url: `/api/studios/detail?name=${encodeURIComponent('S1 NO.1 STYLE')}`,
      });
      expect(detailRes.statusCode).toBe(200);
      const detail = detailRes.json() as {
        studio: { name: string };
        stats: { totalMovies: number; totalActors: number; avgCommunityRating: number | null };
        actors: { id: string; name: string; movieCount: number }[];
      };

      expect(detail.studio.name).toBe('S1 NO.1 STYLE');
      expect(detail.stats.totalMovies).toBe(2);
      expect(detail.stats.totalActors).toBe(2);
      expect(detail.stats.avgCommunityRating).toBe(4.7);
      expect(detail.actors.map((a) => [a.name, a.movieCount])).toEqual([
        ['石川澪', 2],
        ['河北彩花', 1],
      ]);

      // Filtering by studio + actor returns ONLY that actor's movies under that studio (not Moodyz!)
      const actorB = detail.actors.find((a) => a.name === '河北彩花')!;
      const filteredRes = await srv.app.inject({
        method: 'GET',
        url: `/api/movies?studio=${encodeURIComponent('S1 NO.1 STYLE')}&actorId=${encodeURIComponent(actorB.id)}`,
      });
      expect(filteredRes.statusCode).toBe(200);
      const filtered = filteredRes.json() as { items: { code: string }[]; total: number };
      expect(filtered.total).toBe(1);
      expect(filtered.items.map((m) => m.code)).toEqual(['SNOS-102']);
    } finally {
      await srv.stop();
    }
  });

  it('returns series cover stacks in taxonomy overview and supports pinning and resetting custom series covers', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jav-shelf-series-covers-'));
    dirs.push(tmp);
    const dataDir = path.join(tmp, 'data');
    const mediaDir = path.join(tmp, 'media');
    fs.mkdirSync(mediaDir, { recursive: true });

    const srv = createAppServer({ defaultDataDir: dataDir });
    try {
      const drive = srv.repo.createDrive({ name: 'Test', rootPath: mediaDir });
      const m1 = srv.repo.createMovie({ code: 'SER-001', title: 'Series 1', driveId: drive.id });
      const m2 = srv.repo.createMovie({ code: 'SER-002', title: 'Series 2', driveId: drive.id });

      srv.repo.updateMovieMetadata(m1, {
        series: '新人NO.1STYLE',
        fanartPath: 'fanart/ser-1.jpg',
        communityRating: 4.2,
      });
      srv.repo.updateMovieMetadata(m2, {
        series: '新人NO.1STYLE',
        fanartPath: 'fanart/ser-2.jpg',
        communityRating: 4.85,
      });

      const tax1 = (await srv.app.inject({ method: 'GET', url: '/api/taxonomy' })).json() as {
        series: { name: string; count: number; covers: string[]; hasCustomCover: boolean }[];
      };
      expect(tax1.series).toHaveLength(1);
      expect(tax1.series[0].covers).toEqual(['fanart/ser-2.jpg', 'fanart/ser-1.jpg']);
      expect(tax1.series[0].hasCustomCover).toBe(false);

      // Pin m1 cover as custom representative cover
      const pinRes = await srv.app.inject({
        method: 'PUT',
        url: '/api/taxonomy/series/cover',
        payload: { seriesName: '新人NO.1STYLE', coverPath: 'fanart/ser-1.jpg' },
      });
      expect(pinRes.statusCode).toBe(200);

      const tax2 = (await srv.app.inject({ method: 'GET', url: '/api/taxonomy' })).json() as {
        series: { name: string; covers: string[]; hasCustomCover: boolean }[];
      };
      expect(tax2.series[0].covers[0]).toBe('fanart/ser-1.jpg');
      expect(tax2.series[0].hasCustomCover).toBe(true);

      // Reset to automatic
      const resetRes = await srv.app.inject({
        method: 'PUT',
        url: '/api/taxonomy/series/cover',
        payload: { seriesName: '新人NO.1STYLE', coverPath: null },
      });
      expect(resetRes.statusCode).toBe(200);
      const tax3 = (await srv.app.inject({ method: 'GET', url: '/api/taxonomy' })).json() as {
        series: { name: string; covers: string[]; hasCustomCover: boolean }[];
      };
      expect(tax3.series[0].covers[0]).toBe('fanart/ser-2.jpg');
      expect(tax3.series[0].hasCustomCover).toBe(false);
    } finally {
      await srv.stop();
    }
  });
});
