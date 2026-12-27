import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { openDatabase } from '../server/db/database.js';
import { LibraryRepository } from '../server/db/repository.js';
import { initAppPaths } from '../server/utils/paths.js';
import { readImageDimensions, upgradeLowResPosters } from '../server/utils/artworkUpgrade.js';

const tmpDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tmpDirs.push(dir);
  return dir;
}

/** Build a minimal valid PNG header containing the given width and height. */
function makeMinimalPng(width: number, height: number): Buffer {
  const buf = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buf, 0);
  buf.writeUInt32BE(13, 8);
  buf.write('IHDR', 12, 'ascii');
  buf.writeUInt32BE(width, 16);
  buf.writeUInt32BE(height, 20);
  return buf;
}

/** Build a minimal valid JPEG containing a SOF0 segment with width and height. */
function makeMinimalJpeg(width: number, height: number): Buffer {
  return Buffer.from([
    0xff, 0xd8, // SOI
    0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, // dummy APP0
    0xff, 0xc0, 0x00, 0x0b, 0x08, // SOF0, len=11, precision=8
    (height >> 8) & 0xff, height & 0xff,
    (width >> 8) & 0xff, width & 0xff,
    0x03, 0x01, 0x11, 0x00,
    0xff, 0xd9, // EOI
  ]);
}

afterEach(() => {
  while (tmpDirs.length > 0) {
    const dir = tmpDirs.pop()!;
    try {
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
    } catch {
      // ignore
    }
  }
});

describe('artworkUpgrade', () => {
  it('reads PNG and JPEG dimensions accurately', () => {
    const dir = makeTempDir('jav-shelf-dim-');
    const pngPath = path.join(dir, 'cover.png');
    const jpgPath = path.join(dir, 'thumb.jpg');
    fs.writeFileSync(pngPath, makeMinimalPng(800, 538));
    fs.writeFileSync(jpgPath, makeMinimalJpeg(147, 200));

    expect(readImageDimensions(pngPath)).toEqual({ width: 800, height: 538 });
    expect(readImageDimensions(jpgPath)).toEqual({ width: 147, height: 200 });
  });

  it('upgrades low-res 147x200 posters to high-res fanart while preserving high-res local posters', () => {
    const dataDir = makeTempDir('jav-shelf-upgrade-');
    const paths = initAppPaths({ customDir: dataDir });
    const db = openDatabase(paths.dbPath);
    const repo = new LibraryRepository(db);

    const drive = repo.createDrive({ name: 'TestDrive', rootPath: dataDir });
    const now = new Date().toISOString();

    db.prepare(
      `INSERT INTO movies (id, code, title, drive_id, poster_path, fanart_path, added_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run('movie-low', 'SSIS-001', 'Low Res Poster Movie', drive.id, 'posters/low.jpg', 'fanart/low.jpg', now, now);

    db.prepare(
      `INSERT INTO movies (id, code, title, drive_id, poster_path, fanart_path, added_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run('movie-high', 'SSIS-002', 'High Res Local Poster Movie', drive.id, 'posters/high.jpg', 'fanart/high.jpg', now, now);

    fs.writeFileSync(path.join(paths.postersDir, 'low.jpg'), makeMinimalJpeg(147, 200));
    fs.writeFileSync(path.join(paths.fanartDir, 'low.jpg'), makeMinimalJpeg(800, 538));
    fs.writeFileSync(path.join(paths.postersDir, 'high.jpg'), makeMinimalJpeg(420, 600));
    fs.writeFileSync(path.join(paths.fanartDir, 'high.jpg'), makeMinimalJpeg(800, 538));

    const upgraded = upgradeLowResPosters(db, paths);
    expect(upgraded).toBe(1);

    expect(repo.getMovie('movie-low')?.posterPath).toBe('fanart/low.jpg');
    expect(repo.getMovie('movie-high')?.posterPath).toBe('posters/high.jpg');

    db.close();
  });
});
