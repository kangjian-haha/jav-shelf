import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createAppServer } from '../server/app.js';

describe('Drive directory relocation (migrate to another disk)', () => {
  const dirs: string[] = [];

  afterEach(() => {
    for (const d of dirs) {
      fs.rmSync(d, { recursive: true, force: true });
    }
    dirs.length = 0;
  });

  it('previews file matches and relocates drive path while preserving all metadata and streaming from new disk', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jav-shelf-relocate-'));
    dirs.push(tmp);
    const dataDir = path.join(tmp, 'data');
    const oldDir = path.join(tmp, 'old-disk');
    const newDir = path.join(tmp, 'new-disk');
    const otherDir = path.join(tmp, 'other-disk');
    fs.mkdirSync(path.join(oldDir, 'S1'), { recursive: true });
    fs.mkdirSync(path.join(newDir, 'S1'), { recursive: true });
    fs.mkdirSync(otherDir, { recursive: true });

    const videoBytes = Buffer.from('0123456789abcdef'.repeat(2048));
    fs.writeFileSync(path.join(oldDir, 'S1', 'SNOS-777.mp4'), videoBytes);
    fs.writeFileSync(path.join(newDir, 'S1', 'SNOS-777.mp4'), videoBytes);

    const srv = createAppServer({ defaultDataDir: dataDir, minVideoBytes: 1024 });
    try {
      const drive = srv.repo.createDrive({ name: '旧硬盘', rootPath: oldDir });
      srv.repo.createDrive({ name: '其他硬盘', rootPath: otherDir });

      await srv.scanner.scanDrive(drive.id);
      const { items } = srv.repo.queryMovies({ driveId: drive.id });
      expect(items).toHaveLength(1);
      const movieId = items[0].id;
      const fileId = items[0].files[0].id;

      // Populate rich user & scraped metadata that must survive migration 100%
      srv.repo.updateMovieMetadata(movieId, {
        title: '保留的完整标题',
        studio: 'S1 NO.1 STYLE',
        rating: 4.5,
        isFavorite: true,
        isWatched: true,
        notes: '重要收藏备注',
        communityRating: 4.72,
        communityRatingCount: 188,
        actors: ['石川澪'],
        scrapedTags: ['单体作品'],
      });
      srv.repo.addTagToMovie(movieId, '我的精选', 'custom');

      // Conflict check: cannot relocate onto another registered drive's path
      const conflictRes = await srv.app.inject({
        method: 'POST',
        url: `/api/drives/${drive.id}/relocate/preview`,
        payload: { newRootPath: otherDir },
      });
      expect(conflictRes.statusCode).toBe(409);

      // Preview relocation onto newDir -> 1/1 files matched!
      const previewRes = await srv.app.inject({
        method: 'POST',
        url: `/api/drives/${drive.id}/relocate/preview`,
        payload: { newRootPath: newDir },
      });
      expect(previewRes.statusCode).toBe(200);
      const preview = previewRes.json() as {
        totalFiles: number;
        matchedFiles: number;
        missingFiles: number;
        totalMovies: number;
      };
      expect(preview.totalMovies).toBe(1);
      expect(preview.totalFiles).toBe(1);
      expect(preview.matchedFiles).toBe(1);
      expect(preview.missingFiles).toBe(0);

      // Delete old folder to prove streaming comes strictly from newDir after relocation!
      fs.rmSync(oldDir, { recursive: true, force: true });

      const relocateRes = await srv.app.inject({
        method: 'POST',
        url: `/api/drives/${drive.id}/relocate`,
        payload: {
          newRootPath: newDir,
          newName: '新移动硬盘 4TB',
          scanAfter: false,
        },
      });
      expect(relocateRes.statusCode).toBe(200);
      const relocateJson = relocateRes.json() as {
        ok: boolean;
        drive: { name: string; rootPath: string; isOnline: boolean };
        matchedFiles: number;
      };
      expect(relocateJson.ok).toBe(true);
      expect(relocateJson.drive.name).toBe('新移动硬盘 4TB');
      expect(relocateJson.drive.rootPath).toBe(newDir);
      expect(relocateJson.drive.isOnline).toBe(true);
      expect(relocateJson.matchedFiles).toBe(1);

      // Verify 100% of movie metadata & custom tags survived intact
      const movieAfter = srv.repo.getMovie(movieId)!;
      expect(movieAfter.title).toBe('保留的完整标题');
      expect(movieAfter.studio).toBe('S1 NO.1 STYLE');
      expect(movieAfter.rating).toBe(4.5);
      expect(movieAfter.isFavorite).toBe(true);
      expect(movieAfter.isWatched).toBe(true);
      expect(movieAfter.notes).toBe('重要收藏备注');
      expect(movieAfter.communityRating).toBe(4.72);
      expect(movieAfter.actors.map((a) => a.name)).toEqual(['石川澪']);
      expect(movieAfter.tags.some((t) => t.name === '我的精选' && t.kind === 'custom')).toBe(true);

      // Verify streaming works immediately from newDir
      const streamRes = await srv.app.inject({
        method: 'GET',
        url: `/api/stream/${fileId}`,
        headers: { range: 'bytes=0-15' },
      });
      expect(streamRes.statusCode).toBe(206);
      expect(streamRes.rawPayload.toString('utf8')).toBe('0123456789abcdef');
    } finally {
      await srv.stop();
    }
  });
});
