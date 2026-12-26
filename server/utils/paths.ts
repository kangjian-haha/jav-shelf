import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

export interface AppPaths {
  dataDir: string;
  dbPath: string;
  mediaDir: string;
  postersDir: string;
  fanartDir: string;
  extrafanartDir: string;
  actorsDir: string;
  thumbsDir: string;
}

export function resolveDataDir(customDir?: string): string {
  if (customDir) return path.resolve(customDir);
  if (process.env.JAV_SHELF_DATA_DIR) return path.resolve(process.env.JAV_SHELF_DATA_DIR);

  if (process.platform === 'win32') {
    const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
    return path.join(appData, 'JAV Shelf');
  }
  return path.join(process.cwd(), '.jav-shelf-data');
}

export function initAppPaths(customDir?: string): AppPaths {
  const dataDir = resolveDataDir(customDir);
  const mediaDir = path.join(dataDir, 'media');
  const paths: AppPaths = {
    dataDir,
    dbPath: path.join(dataDir, 'jav-shelf.sqlite'),
    mediaDir,
    postersDir: path.join(mediaDir, 'posters'),
    fanartDir: path.join(mediaDir, 'fanart'),
    extrafanartDir: path.join(mediaDir, 'extrafanart'),
    actorsDir: path.join(mediaDir, 'actors'),
    thumbsDir: path.join(mediaDir, 'thumbs'),
  };

  for (const dir of [
    paths.dataDir,
    paths.mediaDir,
    paths.postersDir,
    paths.fanartDir,
    paths.extrafanartDir,
    paths.actorsDir,
    paths.thumbsDir,
  ]) {
    fs.mkdirSync(dir, { recursive: true });
  }

  return paths;
}

export function sanitizeFilename(input: string): string {
  return input.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120);
}
