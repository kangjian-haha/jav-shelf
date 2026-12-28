import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

export interface AppPaths {
  dataDir: string;
  defaultDataDir: string;
  bootstrapPath: string;
  portableDir: string | null;
  dbPath: string;
  mediaDir: string;
  postersDir: string;
  fanartDir: string;
  extrafanartDir: string;
  actorsDir: string;
  thumbsDir: string;
  brandsDir: string;
  studiosDir: string;
}

export interface BootstrapConfig {
  customDataDir?: string | null;
}

export function resolveDefaultDataDir(baseDir?: string): string {
  if (baseDir) return path.resolve(baseDir);
  if (process.env.JAV_SHELF_DATA_DIR) return path.resolve(process.env.JAV_SHELF_DATA_DIR);

  if (process.platform === 'win32') {
    const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
    return path.join(appData, 'JAV Shelf');
  }
  return path.join(process.cwd(), '.jav-shelf-data');
}

export function readBootstrapConfig(bootstrapPath: string): BootstrapConfig {
  try {
    if (!fs.existsSync(bootstrapPath)) return {};
    const raw = fs.readFileSync(bootstrapPath, 'utf8');
    const parsed = JSON.parse(raw) as BootstrapConfig;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function writeBootstrapConfig(bootstrapPath: string, config: BootstrapConfig): void {
  fs.mkdirSync(path.dirname(bootstrapPath), { recursive: true });
  fs.writeFileSync(bootstrapPath, JSON.stringify(config, null, 2), 'utf8');
}

export function initAppPaths(options?: {
  customDir?: string;
  defaultDir?: string;
  bootstrapPath?: string;
  portableDir?: string | null;
}): AppPaths {
  const defaultDataDir = resolveDefaultDataDir(options?.defaultDir ?? options?.customDir);
  const bootstrapPath =
    options?.bootstrapPath ?? path.join(defaultDataDir, 'bootstrap.json');
  const portableDir =
    options?.portableDir !== undefined
      ? options.portableDir
      : process.env.PORTABLE_EXECUTABLE_DIR
        ? path.resolve(process.env.PORTABLE_EXECUTABLE_DIR)
        : null;

  let dataDir: string;
  if (options?.customDir) {
    dataDir = path.resolve(options.customDir);
  } else {
    const boot = readBootstrapConfig(bootstrapPath);
    const portableSibling = portableDir ? path.join(portableDir, 'JAV-Shelf-Data') : null;
    if (boot.customDataDir?.trim()) {
      dataDir = path.resolve(boot.customDataDir.trim());
    } else if (portableSibling && fs.existsSync(portableSibling)) {
      dataDir = portableSibling;
    } else {
      dataDir = defaultDataDir;
    }
  }

  const mediaDir = path.join(dataDir, 'media');
  const paths: AppPaths = {
    dataDir,
    defaultDataDir,
    bootstrapPath,
    portableDir,
    dbPath: path.join(dataDir, 'jav-shelf.sqlite'),
    mediaDir,
    postersDir: path.join(mediaDir, 'posters'),
    fanartDir: path.join(mediaDir, 'fanart'),
    extrafanartDir: path.join(mediaDir, 'extrafanart'),
    actorsDir: path.join(mediaDir, 'actors'),
    thumbsDir: path.join(mediaDir, 'thumbs'),
    brandsDir: path.join(mediaDir, 'brands'),
    studiosDir: path.join(mediaDir, 'studios'),
  };

  for (const dir of [
    paths.dataDir,
    paths.mediaDir,
    paths.postersDir,
    paths.fanartDir,
    paths.extrafanartDir,
    paths.actorsDir,
    paths.thumbsDir,
    paths.brandsDir,
    paths.studiosDir,
  ]) {
    fs.mkdirSync(dir, { recursive: true });
  }

  return paths;
}

export function calculateDirectoryBytes(dirPath: string): number {
  if (!fs.existsSync(dirPath)) return 0;
  let total = 0;
  const stack = [dirPath];
  while (stack.length > 0) {
    const cur = stack.pop()!;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(cur, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const full = path.join(cur, entry.name);
      if (entry.isDirectory()) {
        stack.push(full);
      } else if (entry.isFile()) {
        try {
          total += fs.statSync(full).size;
        } catch {
          // ignore
        }
      }
    }
  }
  return total;
}

export function copyDirectoryRecursive(srcDir: string, destDir: string): void {
  if (!fs.existsSync(srcDir)) return;
  fs.mkdirSync(destDir, { recursive: true });
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const srcPath = path.join(srcDir, entry.name);
    const destPath = path.join(destDir, entry.name);
    if (entry.isDirectory()) {
      copyDirectoryRecursive(srcPath, destPath);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

export function sanitizeFilename(input: string): string {
  return input.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120);
}
