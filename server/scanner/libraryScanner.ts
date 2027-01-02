import fs from 'node:fs';
import path from 'node:path';
import chokidar, { type FSWatcher } from 'chokidar';
import type { LibraryRepository, DriveRecord } from '../db/repository.js';
import type { AppPaths } from '../utils/paths.js';
import { sanitizeFilename } from '../utils/paths.js';
import { movieCodeKey, parseVideoFilename } from './codeParser.js';
import { checkDriveAvailability } from './driveDetector.js';
import { findLocalArtwork, findLocalNfo, indexLocalFiles, type LocalNfoMetadata, type LocalArtworkFiles } from './nfoParser.js';
import { captureVideoThumbnail, probeVideoFile } from './ffprobe.js';

export const VIDEO_EXTENSIONS = new Set([
  '.mp4',
  '.mkv',
  '.avi',
  '.wmv',
  '.mov',
  '.ts',
  '.m2ts',
  '.flv',
  '.webm',
  '.rmvb',
  '.mpg',
  '.mpeg',
  '.m4v',
  '.iso',
]);

const IGNORED_DIR_NAMES = new Set(['$recycle.bin', 'system volume information', 'extrafanart', 'extrathumbs', '.git']);
const MIN_VIDEO_BYTES = 5 * 1024 * 1024; // Ignore tiny trailer/sample clips under 5MB unless explicitly allowed

export interface ScanProgress {
  running: boolean;
  driveId: string | null;
  driveName: string | null;
  scannedFiles: number;
  addedMovies: number;
  updatedFiles: number;
  removedFiles: number;
  lastFinishedAt: string | null;
  error: string | null;
}

export class LibraryScanner {
  private watchers = new Map<string, { watcher: FSWatcher; rootPath: string }>();
  private scanning = false;
  private progress: ScanProgress = {
    running: false,
    driveId: null,
    driveName: null,
    scannedFiles: 0,
    addedMovies: 0,
    updatedFiles: 0,
    removedFiles: 0,
    lastFinishedAt: null,
    error: null,
  };

  constructor(
    private readonly repo: LibraryRepository,
    private readonly paths: AppPaths,
    private readonly onNewMovieIds?: (movieIds: string[]) => void,
    private readonly minVideoBytes: number = MIN_VIDEO_BYTES,
  ) {}

  getProgress(): ScanProgress {
    return { ...this.progress };
  }

  async refreshAllDriveStatuses(): Promise<DriveRecord[]> {
    const drives = this.repo.listDrives();
    for (const drive of drives) {
      const check = await checkDriveAvailability({
        root_path: drive.rootPath,
        volume_serial: drive.volumeSerial,
        relative_subpath: drive.relativeSubpath,
      });

      const changed = check.isOnline !== drive.isOnline || check.resolvedRootPath !== drive.rootPath;
      if (changed) {
        this.repo.updateDrive(drive.id, {
          isOnline: check.isOnline,
          rootPath: check.resolvedRootPath,
          volumeLabel: check.volumeLabel ?? drive.volumeLabel,
        });
      }

      if (check.isOnline && drive.autoWatch) {
        this.ensureWatcher(drive.id, check.resolvedRootPath);
      } else {
        this.stopWatcher(drive.id);
      }
    }
    return this.repo.listDrives();
  }

  async scanAllOnlineDrives(): Promise<ScanProgress> {
    const drives = (await this.refreshAllDriveStatuses()).filter((d) => d.isOnline);
    for (const drive of drives) {
      await this.scanDrive(drive.id);
    }
    return this.getProgress();
  }

  /**
   * Strictly read-only scan: never renames, moves, or modifies source files.
   */
  async scanDrive(driveId: string): Promise<ScanProgress> {
    if (this.scanning) {
      return this.getProgress();
    }

    const drive = this.repo.getDrive(driveId);
    if (!drive) {
      throw new Error(`Drive not found: ${driveId}`);
    }

    const availability = await checkDriveAvailability({
      root_path: drive.rootPath,
      volume_serial: drive.volumeSerial,
      relative_subpath: drive.relativeSubpath,
    });

    if (!availability.isOnline) {
      this.repo.updateDrive(drive.id, { isOnline: false });
      throw new Error(`硬盘 "${drive.name}" 当前离线 (${drive.rootPath})`);
    }

    if (availability.resolvedRootPath !== drive.rootPath || !drive.isOnline) {
      this.repo.updateDrive(drive.id, {
        isOnline: true,
        rootPath: availability.resolvedRootPath,
        volumeLabel: availability.volumeLabel ?? drive.volumeLabel,
      });
    }

    const rootPath = availability.resolvedRootPath;
    this.scanning = true;
    this.progress = {
      running: true,
      driveId: drive.id,
      driveName: drive.name,
      scannedFiles: 0,
      addedMovies: 0,
      updatedFiles: 0,
      removedFiles: 0,
      lastFinishedAt: null,
      error: null,
    };

    const newlyAddedForScrape: string[] = [];

    try {
      const missing = this.repo.getScanIndex(drive.id);
      for await (const { fullPath, stat, local } of this.videoFiles(rootPath, drive.preferLocalNfo)) {
        const relativePath = path.relative(rootPath, fullPath);
        const mtime = missing.get(relativePath);
        missing.delete(relativePath);
        this.progress.scannedFiles++;
        if (mtime !== undefined && Math.abs(mtime - stat.mtimeMs) < 1000) continue;

        const result = await this.ingestSingleFile(drive, fullPath, relativePath, stat, local);
        if (result.addedMovieId) {
          this.progress.addedMovies++;
          if (result.needsScrape) newlyAddedForScrape.push(result.addedMovieId);
        } else if (result.updated) {
          this.progress.updatedFiles++;
        }
      }

      // Prune only after a complete traversal and only paths indexed when the scan began.
      this.progress.removedFiles = this.repo.pruneMissingDriveFiles(drive.id, [...missing.keys()]);
      this.repo.updateDrive(drive.id, {
        isOnline: true,
        lastScannedAt: new Date().toISOString(),
      });

      this.progress.lastFinishedAt = new Date().toISOString();
    } catch (err) {
      this.progress.error = err instanceof Error ? err.message : String(err);
    } finally {
      this.scanning = false;
      this.progress.running = false;
    }

    const settings = this.repo.getSettings();
    if (settings.autoScrapeOnScan && newlyAddedForScrape.length > 0 && this.onNewMovieIds) {
      this.onNewMovieIds(newlyAddedForScrape);
    }

    if (drive.autoWatch) {
      this.ensureWatcher(drive.id, rootPath);
    }

    return this.getProgress();
  }

  private async ingestSingleFile(
    drive: DriveRecord,
    fullPath: string,
    relativePath: string,
    fileStat?: fs.Stats,
    local?: ReturnType<typeof indexLocalFiles>,
  ): Promise<{ addedMovieId?: string; needsScrape?: boolean; updated?: boolean }> {
    let stat: fs.Stats;
    try {
      stat = fileStat ?? await fs.promises.stat(fullPath);
    } catch {
      return {};
    }

    if (stat.size < this.minVideoBytes) {
      return {};
    }

    const existingFile = this.repo.findMovieFile(drive.id, relativePath);
    if (existingFile && Math.abs(existingFile.mtimeMs - stat.mtimeMs) < 1000) {
      return {};
    }

    const fileName = path.basename(fullPath);
    const ext = path.extname(fileName).toLowerCase();
    const parentDirName = path.dirname(relativePath) === '.' ? '' : path.basename(path.dirname(fullPath));
    const parsed = parseVideoFilename(fileName, parentDirName);
    const settings = this.repo.getMediaSettings();

    // Probe media streams if ffprobe is installed
    const mediaInfo = await probeVideoFile(fullPath, settings.ffprobePath)
      .finally(this.repo.trackMediaTool(settings.ffprobePath, '扫描'));

    let movieId: string;
    let isNewMovie = false;
    let needsScrape = false;

    if (drive.preferLocalNfo && !local) {
      local = indexLocalFiles(await fs.promises.readdir(path.dirname(fullPath), { withFileTypes: true }));
    }
    const nfo = local ? findLocalNfo(fullPath, parsed.hasRecognizedCode ? parsed.code : undefined, local) : null;
    const nfoCode = nfo?.code && movieCodeKey(nfo.code);
    const code = nfoCode || parsed.code;
    const existingId = existingFile?.movieId ?? this.repo.findMovieForScan(drive.id, code, !!nfoCode || parsed.hasRecognizedCode);
    if (existingId) {
      movieId = existingId;
      if (parsed.isLtx || parsed.isUncensored || parsed.hasSubtitle || parsed.is4k) {
        this.repo.updateMovieMetadata(movieId, {
          ...(parsed.isLtx ? { isLtx: true } : {}),
          ...(parsed.isUncensored ? { isUncensored: true } : {}),
          ...(parsed.hasSubtitle ? { hasSubtitle: true } : {}),
          ...(parsed.is4k ? { is4k: true } : {}),
        });
      }
    } else {
      isNewMovie = true;
      movieId = this.repo.createMovie({
        code,
        rawCode: parsed.code,
        title: code,
        driveId: drive.id,
        hasSubtitle: parsed.hasSubtitle,
        isUncensored: parsed.isUncensored,
        is4k: parsed.is4k || Boolean(mediaInfo?.is4k),
        isLtx: parsed.isLtx,
        resolution: mediaInfo?.resolution ?? (parsed.is4k ? '4K' : null),
        durationSec: mediaInfo?.durationSec ?? null,
        totalSizeBytes: stat.size,
        scrapeStatus: 'pending',
      });
      needsScrape = true;
    }

    this.repo.upsertMovieFile({
      movieId,
      driveId: drive.id,
      relativePath,
      fileName,
      extension: ext,
      partNumber: parsed.partNumber,
      partLabel: parsed.partLabel,
      sizeBytes: stat.size,
      mtimeMs: Math.round(stat.mtimeMs),
      width: mediaInfo?.width ?? null,
      height: mediaInfo?.height ?? null,
      durationSec: mediaInfo?.durationSec ?? null,
      videoCodec: mediaInfo?.videoCodec ?? null,
      audioCodec: mediaInfo?.audioCodec ?? null,
    });

    if (isNewMovie && local) {
      const imported = this.tryImportLocalMetadata(movieId, code, nfo, findLocalArtwork(fullPath, local));
      if (imported) {
        needsScrape = false;
      }
    }

    // If still no poster and no recognized code, optionally capture an FFmpeg frame
    if (isNewMovie && !parsed.hasRecognizedCode && settings.autoThumbnailFallback) {
      const movie = this.repo.getMovie(movieId);
      if (movie && !movie.posterPath) {
        const thumbName = `${sanitizeFilename(movieId)}.jpg`;
        const thumbAbs = path.join(this.paths.thumbsDir, thumbName);
        const { ffmpegPath } = this.repo.getMediaSettings();
        const ok = await captureVideoThumbnail(fullPath, thumbAbs, ffmpegPath)
          .finally(this.repo.trackMediaTool(ffmpegPath, '截帧'));
        if (ok) {
          this.repo.updateMovieMetadata(movieId, {
            posterPath: `thumbs/${thumbName}`,
            fanartPath: `thumbs/${thumbName}`,
          });
        }
      }
    }

    return isNewMovie
      ? { addedMovieId: movieId, needsScrape }
      : { updated: true };
  }

  /**
   * Copies existing local .nfo & artwork into JAV Shelf's own data folder (read-only on source!).
   */
  private tryImportLocalMetadata(
    movieId: string, fallbackCode: string, nfo: LocalNfoMetadata | null, artwork: LocalArtworkFiles,
  ): boolean {
    if (!nfo && !artwork.posterFile && !artwork.fanartFile) {
      return false;
    }

    let posterRel: string | null = null;
    let fanartRel: string | null = null;
    const extraRels: string[] = [];
    const safePrefix = sanitizeFilename(`${nfo?.code || fallbackCode}-${movieId.slice(0, 8)}`);

    if (artwork.posterFile) {
      const ext = path.extname(artwork.posterFile).toLowerCase() || '.jpg';
      const targetName = `${safePrefix}${ext}`;
      try {
        fs.copyFileSync(artwork.posterFile, path.join(this.paths.postersDir, targetName));
        posterRel = `posters/${targetName}`;
      } catch {
        // ignore copy errors
      }
    }

    if (artwork.fanartFile) {
      const ext = path.extname(artwork.fanartFile).toLowerCase() || '.jpg';
      const targetName = `${safePrefix}${ext}`;
      try {
        fs.copyFileSync(artwork.fanartFile, path.join(this.paths.fanartDir, targetName));
        fanartRel = `fanart/${targetName}`;
      } catch {
        // ignore copy errors
      }
    }

    artwork.extrafanartFiles.slice(0, 12).forEach((src, idx) => {
      const ext = path.extname(src).toLowerCase() || '.jpg';
      const targetName = `${safePrefix}-${idx + 1}${ext}`;
      try {
        fs.copyFileSync(src, path.join(this.paths.extrafanartDir, targetName));
        extraRels.push(`extrafanart/${targetName}`);
      } catch {
        // ignore
      }
    });

    this.repo.updateMovieMetadata(movieId, {
      code: nfo?.code || fallbackCode,
      title: nfo?.title || nfo?.code || fallbackCode,
      originalTitle: nfo?.originalTitle ?? null,
      plot: nfo?.plot ?? null,
      studio: this.repo.normalizeStudioName(nfo?.studio),
      label: nfo?.label ?? null,
      series: nfo?.series ?? null,
      director: nfo?.director ?? null,
      releaseDate: nfo?.releaseDate ?? null,
      year: nfo?.year ?? null,
      durationSec: nfo?.durationSec ?? undefined,
      posterPath: posterRel ?? fanartRel,
      fanartPath: fanartRel ?? posterRel,
      extrafanart: extraRels,
      actors: nfo?.actors,
      scrapedTags: nfo?.tags,
      scrapeStatus: nfo ? 'nfo_loaded' : 'pending',
      scrapeSource: nfo ? 'local_nfo' : null,
    });

    return Boolean(nfo && (posterRel || fanartRel));
  }

  private async *videoFiles(rootDir: string, preferLocalNfo: boolean) {
    const stack = [rootDir];
    while (stack.length) {
      const current = stack.pop()!;
      let entries: fs.Dirent[];
      try {
        entries = await fs.promises.readdir(current, { withFileTypes: true });
      } catch (err) {
        // Always propagate root directory failure so scanDrive aborts instead of pruning indexed files.
        if (current === rootDir) throw err;
        // Skip unreadable/permission-denied subdirectories instead of aborting the whole drive scan.
        continue;
      }
      const videos: string[] = [];
      for (const entry of entries) {
        if (entry.name.startsWith('.')) continue;
        if (entry.isDirectory() && !IGNORED_DIR_NAMES.has(entry.name.toLowerCase())) {
          stack.push(path.join(current, entry.name));
        } else if (entry.isFile() && VIDEO_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) {
          videos.push(path.join(current, entry.name));
        }
      }

      const local = preferLocalNfo && videos.length ? indexLocalFiles(entries) : undefined;
      // Bound filesystem work in flight and yield to the Electron event loop between batches.
      const batchSize = 32;
      for (let i = 0; i < videos.length; i += batchSize) {
        const batch = videos.slice(i, i + batchSize);
        const settled = await Promise.allSettled(batch.map((file) => fs.promises.stat(file)));
        for (const [index, fullPath] of batch.entries()) {
          const outcome = settled[index];
          if (outcome.status === 'fulfilled') {
            yield { fullPath, stat: outcome.value, local };
          }
        }
      }
    }
  }

  ensureWatcher(driveId: string, rootPath: string): void {
    const existing = this.watchers.get(driveId);
    if (existing) {
      if (existing.rootPath === rootPath) return;
      this.stopWatcher(driveId);
    }
    if (!fs.existsSync(rootPath)) return;

    try {
      const watcher = chokidar.watch(rootPath, {
        ignoreInitial: true,
        awaitWriteFinish: { stabilityThreshold: 2500, pollInterval: 500 },
        ignored: /(^|[\/\\])\../,
        depth: 6,
      });

      watcher.on('add', async (filePath) => {
        const ext = path.extname(filePath).toLowerCase();
        if (!VIDEO_EXTENSIONS.has(ext)) return;
        const drive = this.repo.getDrive(driveId);
        if (!drive) return;
        const rel = path.relative(drive.rootPath, filePath);
        const res = await this.ingestSingleFile(drive, filePath, rel);
        const settings = this.repo.getSettings();
        if (res.addedMovieId && res.needsScrape && settings.autoScrapeOnScan && this.onNewMovieIds) {
          this.onNewMovieIds([res.addedMovieId]);
        }
      });

      this.watchers.set(driveId, { watcher, rootPath });
    } catch {
      // Ignore watcher errors on unsupported filesystems
    }
  }

  stopWatcher(driveId: string): void {
    const entry = this.watchers.get(driveId);
    if (entry) {
      void entry.watcher.close();
      this.watchers.delete(driveId);
    }
  }

  async closeAllWatchers(): Promise<void> {
    await Promise.all(Array.from(this.watchers.values()).map((entry) => entry.watcher.close()));
    this.watchers.clear();
  }
}
