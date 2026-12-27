import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import type { AppPaths } from './paths.js';

export interface ImageDimensions {
  width: number;
  height: number;
}

/**
 * Lightweight pure-JS JPEG/PNG dimension reader (zero native dependencies).
 */
export function readImageDimensions(filePath: string): ImageDimensions | null {
  let fd: number | null = null;
  try {
    fd = fs.openSync(filePath, 'r');
    const stat = fs.fstatSync(fd);
    const readLen = Math.min(stat.size, 65536);
    if (readLen < 12) return null;

    const buf = Buffer.allocUnsafe(readLen);
    fs.readSync(fd, buf, 0, readLen, 0);

    // PNG signature: 89 50 4E 47 0D 0A 1A 0A
    if (
      readLen >= 24 &&
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47 &&
      buf[4] === 0x0d &&
      buf[5] === 0x0a &&
      buf[6] === 0x1a &&
      buf[7] === 0x0a
    ) {
      const width = buf.readUInt32BE(16);
      const height = buf.readUInt32BE(20);
      return width > 0 && height > 0 ? { width, height } : null;
    }

    // JPEG signature: FF D8
    if (buf[0] === 0xff && buf[1] === 0xd8) {
      let offset = 2;
      while (offset + 4 < readLen) {
        if (buf[offset] !== 0xff) {
          offset++;
          continue;
        }
        while (offset < readLen && buf[offset] === 0xff) {
          offset++;
        }
        if (offset >= readLen) break;

        const marker = buf[offset++];
        if (marker === 0xd9 || marker === 0xda) break; // EOI or SOS
        if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue; // Standalone

        if (offset + 2 > readLen) break;
        const segmentLen = buf.readUInt16BE(offset);
        if (segmentLen < 2) break;

        const isSof =
          (marker >= 0xc0 && marker <= 0xc3) ||
          (marker >= 0xc5 && marker <= 0xc7) ||
          (marker >= 0xc9 && marker <= 0xcb) ||
          (marker >= 0xcd && marker <= 0xcf);

        if (isSof && offset + 7 <= readLen) {
          const height = buf.readUInt16BE(offset + 3);
          const width = buf.readUInt16BE(offset + 5);
          return width > 0 && height > 0 ? { width, height } : null;
        }

        offset += segmentLen;
      }
    }

    return null;
  } catch {
    return null;
  } finally {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch {
        // ignore
      }
    }
  }
}

/**
 * Automatically upgrades previously downloaded low-res portrait thumbnails (e.g. JavBus 147x200)
 * to use the already-cached high-res fanart cover (typically 800x538) while keeping
 * genuine high-res local posters untouched.
 */
export function upgradeLowResPosters(db: DatabaseSync, paths: AppPaths): number {
  const rows = db
    .prepare(
      `SELECT id, poster_path, fanart_path
       FROM movies
       WHERE poster_path LIKE 'posters/%'
         AND fanart_path LIKE 'fanart/%'
         AND poster_path != fanart_path`,
    )
    .all() as { id: string; poster_path: string; fanart_path: string }[];

  if (rows.length === 0) return 0;

  const updateStmt = db.prepare('UPDATE movies SET poster_path = ? WHERE id = ?');
  let upgraded = 0;

  for (const row of rows) {
    const posterAbs = path.join(paths.mediaDir, row.poster_path);
    const fanartAbs = path.join(paths.mediaDir, row.fanart_path);
    if (!fs.existsSync(fanartAbs)) continue;

    const fanartDim = readImageDimensions(fanartAbs);
    if (!fanartDim || fanartDim.width < 400) continue;

    const posterDim = fs.existsSync(posterAbs) ? readImageDimensions(posterAbs) : null;
    if (!posterDim || posterDim.width < 260) {
      updateStmt.run(row.fanart_path, row.id);
      upgraded++;
    }
  }

  return upgraded;
}
