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

function resolveComparablePath(target: string): string {
  let resolved = path.resolve(target);
  try {
    if (fs.existsSync(resolved)) {
      resolved = fs.realpathSync(resolved);
    }
  } catch {
    // keep path.resolve fallback
  }
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function isSameOrNested(parentDir: string, childDir: string): boolean {
  const rel = path.relative(parentDir, childDir);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

export function pathsOverlap(dirA: string, dirB: string): boolean {
  const a = resolveComparablePath(dirA);
  const b = resolveComparablePath(dirB);
  return isSameOrNested(a, b) || isSameOrNested(b, a);
}

export function copyDirectoryRecursive(srcDir: string, destDir: string): void {
  if (!fs.existsSync(srcDir)) return;
  if (pathsOverlap(srcDir, destDir)) {
    throw new Error('源目录与目标目录不能互相包含');
  }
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

export async function calculateDirectoryBytesAsync(dirPath: string): Promise<number> {
  let total = 0;
  const stack = [dirPath];
  while (stack.length > 0) {
    const cur = stack.pop()!;
    let entries: fs.Dirent[];
    try {
      entries = await fs.promises.readdir(cur, { withFileTypes: true });
    } catch {
      continue;
    }
    const filePaths: string[] = [];
    for (const entry of entries) {
      const full = path.join(cur, entry.name);
      if (entry.isDirectory()) {
        stack.push(full);
      } else if (entry.isFile()) {
        filePaths.push(full);
      }
    }
    for (let i = 0; i < filePaths.length; i += 32) {
      const settled = await Promise.allSettled(
        filePaths.slice(i, i + 32).map((p) => fs.promises.stat(p)),
      );
      for (const s of settled) {
        if (s.status === 'fulfilled') total += s.value.size;
      }
    }
  }
  return total;
}

export async function copyDirectoryRecursiveAsync(srcDir: string, destDir: string): Promise<void> {
  try {
    await fs.promises.access(srcDir);
  } catch {
    return;
  }
  if (pathsOverlap(srcDir, destDir)) {
    throw new Error('源目录与目标目录不能互相包含');
  }
  await fs.promises.mkdir(destDir, { recursive: true });
  const entries = await fs.promises.readdir(srcDir, { withFileTypes: true });
  for (const entry of entries) {
    const srcPath = path.join(srcDir, entry.name);
    const destPath = path.join(destDir, entry.name);
    if (entry.isDirectory()) {
      await copyDirectoryRecursiveAsync(srcPath, destPath);
    } else if (entry.isFile()) {
      await fs.promises.copyFile(srcPath, destPath);
    }
  }
}

export function sanitizeFilename(input: string): string {
  return input.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120);
}

export function saveImageDataUrl(
  dataUrl: string | null | undefined,
  targetDir: string,
  baseName: string,
  opts: { minBytes?: number; maxBytes?: number; allowAvif?: boolean; strict?: boolean } = {},
): string | null {
  const raw = dataUrl?.trim();
  if (!raw) return null;
  const pattern = opts.allowAvif
    ? /^data:image\/(jpeg|jpg|png|webp|gif|avif);base64,([A-Za-z0-9+/=\s]+)$/i
    : /^data:image\/(jpeg|jpg|png|webp|gif);base64,([A-Za-z0-9+/=\s]+)$/i;
  const match = raw.match(pattern);
  if (!match) {
    if (opts.strict) throw new Error('仅支持 JPG / PNG / WebP / GIF 格式图片');
    return null;
  }
  const rawExt = match[1].toLowerCase();
  const ext = rawExt === 'jpeg' ? '.jpg' : `.${rawExt}`;
  const buf = Buffer.from(match[2].replace(/\s+/g, ''), 'base64');
  const minBytes = opts.minBytes ?? 64;
  const maxBytes = opts.maxBytes ?? 12 * 1024 * 1024;
  if (buf.length < minBytes) {
    if (opts.strict) throw new Error('图片内容过小或损坏');
    return null;
  }
  if (buf.length > maxBytes) {
    if (opts.strict) throw new Error(`图片不能超过 ${Math.round(maxBytes / (1024 * 1024))} MB`);
    return null;
  }
  fs.mkdirSync(targetDir, { recursive: true });
  const fileName = `${baseName}${ext}`;
  fs.writeFileSync(path.join(targetDir, fileName), buf);
  return fileName;
}
