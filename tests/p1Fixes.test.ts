import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createAppServer } from '../server/app.js';
import { AiService } from '../electron/aiService.js';
import { PluginStorage } from '../electron/pluginStorage.js';
import { parseSrt } from '../electron/subtitles.js';

describe('P1 stability, streaming, and SQLite index fixes', () => {
  const dirs: string[] = [];

  afterEach(() => {
    for (const d of dirs.splice(0)) {
      fs.rmSync(d, { recursive: true, force: true });
    }
  });

  it('handles HTTP suffix byte ranges (bytes=-N) and rejects malformed empty range (bytes=-)', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'shelf-range-'));
    dirs.push(tmp);
    const mediaDir = path.join(tmp, 'videos');
    fs.mkdirSync(mediaDir, { recursive: true });
    const videoFile = path.join(mediaDir, 'ABC-123.mp4');
    fs.writeFileSync(videoFile, Buffer.from('0123456789abcdefghij')); // 20 bytes

    const server = createAppServer({
      defaultDataDir: path.join(tmp, 'data'),
      bootstrapPath: path.join(tmp, 'bootstrap.json'),
      minVideoBytes: 1,
    });
    try {
      const drive = server.repo.createDrive({ name: 'D', rootPath: mediaDir });
      const movieId = server.repo.createMovie({ code: 'ABC-123', title: 'ABC-123', driveId: drive.id });
      const fileId = server.repo.upsertMovieFile({
        movieId,
        driveId: drive.id,
        relativePath: 'ABC-123.mp4',
        fileName: 'ABC-123.mp4',
        extension: '.mp4',
        partNumber: 1,
        partLabel: null,
        sizeBytes: 20,
        mtimeMs: Date.now(),
      });

      const suffixRes = await server.app.inject({
        method: 'GET',
        url: `/api/stream/${fileId}`,
        headers: { range: 'bytes=-5' },
      });
      expect(suffixRes.statusCode).toBe(206);
      expect(suffixRes.headers['content-range']).toBe('bytes 15-19/20');
      expect(suffixRes.body).toBe('fghij');

      const emptyRes = await server.app.inject({
        method: 'GET',
        url: `/api/stream/${fileId}`,
        headers: { range: 'bytes=-' },
      });
      expect(emptyRes.statusCode).toBe(416);
    } finally {
      await server.stop();
    }
  });

  it('recovers gracefully from corrupted ai-services.json and plugins.location.json and single-line SRT', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'shelf-corrupt-'));
    dirs.push(tmp);
    fs.writeFileSync(path.join(tmp, 'ai-services.json'), '{truncated', 'utf8');
    const vault = {
      isEncryptionAvailable: () => true,
      encryptString: (s: string) => Buffer.from(s),
      decryptString: (b: Buffer) => b.toString(),
    };
    const ai = new AiService(tmp, vault);
    expect(ai.info().providers.map((p) => p.provider)).toEqual(['google', 'bing']);

    const defaultDir = path.join(tmp, 'plugins');
    fs.writeFileSync(defaultDir + '.location.json', '{broken json', 'utf8');
    const storage = new PluginStorage(defaultDir);
    expect(storage.directory).toBe(defaultDir);

    expect(() => parseSrt('1')).toThrow('格式不正确');
  });

  it('validates PATCH /api/movies/:id actors array, resolves actor aliases via index, and computes SQL actor stats', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'shelf-idx-'));
    dirs.push(tmp);
    const server = createAppServer({
      defaultDataDir: path.join(tmp, 'data'),
      bootstrapPath: path.join(tmp, 'bootstrap.json'),
    });
    try {
      const drive = server.repo.createDrive({ name: 'D', rootPath: tmp });
      const m1 = server.repo.createMovie({ code: 'SSIS-001', title: 'M1', driveId: drive.id, totalSizeBytes: 1000 });
      const m2 = server.repo.createMovie({ code: 'FC2-PPV-123456', title: 'M2', driveId: drive.id, totalSizeBytes: 2000 });

      const badRes = await server.app.inject({
        method: 'PATCH',
        url: `/api/movies/${m1}`,
        payload: { actors: 'not-an-array' },
      });
      expect(badRes.statusCode).toBe(400);

      server.repo.updateMovieMetadata(m1, { actors: ['三上悠亜'], studio: 'S1', isWatched: true, isFavorite: true });
      server.repo.updateMovieMetadata(m2, { actors: ['三上悠亜'], studio: 'S1' });

      const actorId = server.repo.findActorIdByNameOrAlias('三上悠亜')!;
      expect(actorId).toBeTruthy();
      server.repo.updateActorProfile(actorId, { aliases: ['鬼頭桃菜'] });
      expect(server.repo.findActorIdByNameOrAlias('鬼頭桃菜')).toBe(actorId);

      // Indexed checkOwnedMovieCodes matches hyphenated and FC2 variants
      const owned = server.repo.checkOwnedMovieCodes(['ssis001', 'FC2-123456']);
      expect(owned['SSIS001']?.id).toBe(m1);
      expect(owned['FC2123456']?.id).toBe(m2);

      // SQL-aggregated actor detail stats
      const detailRes = await server.app.inject({ method: 'GET', url: `/api/actors/${actorId}` });
      expect(detailRes.statusCode).toBe(200);
      const detail = detailRes.json() as {
        stats: { totalMovies: number; watchedMovies: number; favoriteMovies: number; totalSizeBytes: number; topStudios: { name: string; count: number }[] };
      };
      expect(detail.stats.totalMovies).toBe(2);
      expect(detail.stats.watchedMovies).toBe(1);
      expect(detail.stats.favoriteMovies).toBe(1);
      expect(detail.stats.totalSizeBytes).toBe(3000);
      expect(detail.stats.topStudios).toEqual([{ name: 'S1', count: 2 }]);
    } finally {
      await server.stop();
    }
  });
});
