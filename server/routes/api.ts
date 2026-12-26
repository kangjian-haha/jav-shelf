import fs from 'node:fs';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import type { AppSettings } from '../db/database.js';
import type { LibraryRepository, MovieQueryOptions } from '../db/repository.js';
import type { LibraryScanner } from '../scanner/libraryScanner.js';
import type { ScrapeQueue } from '../scraper/scrapeQueue.js';
import { inspectPathVolume } from '../scanner/driveDetector.js';
import {
  detectLocalPlayers,
  launchExternalPlayer,
  openDirectoryInExplorer,
  revealInFileExplorer,
} from '../player/externalPlayer.js';
import {
  calculateDirectoryBytes,
  copyDirectoryRecursive,
  writeBootstrapConfig,
  type AppPaths,
} from '../utils/paths.js';

export function registerApiRoutes(
  app: FastifyInstance,
  repo: LibraryRepository,
  scanner: LibraryScanner,
  scraper: ScrapeQueue,
  paths: AppPaths,
): void {
  // ---------- Health & Stats ----------

  app.get('/api/health', async () => ({ ok: true, name: 'JAV Shelf', version: '1.0.0' }));

  app.get('/api/stats', async () => repo.getStats());

  app.get('/api/facets', async () => ({
    studios: repo.listStudios(),
    years: repo.listYears(),
    tags: repo.listTags(),
    drives: repo.listDrives(),
  }));

  // ---------- Drives ----------

  app.get('/api/drives', async () => repo.listDrives());

  app.post<{
    Body: {
      name?: string;
      rootPath: string;
      autoWatch?: boolean;
      preferLocalNfo?: boolean;
      scanImmediately?: boolean;
    };
  }>('/api/drives', async (request, reply) => {
    const rawPath = request.body?.rootPath?.trim();
    if (!rawPath) {
      return reply.code(400).send({ error: '请填写有效的文件夹路径' });
    }
    if (!fs.existsSync(rawPath) || !fs.statSync(rawPath).isDirectory()) {
      return reply.code(400).send({ error: `文件夹不存在或无法访问: ${rawPath}` });
    }

    const volumeInfo = await inspectPathVolume(rawPath);
    const displayName =
      request.body.name?.trim() ||
      (volumeInfo.volumeLabel ? `${volumeInfo.volumeLabel} (${path.basename(rawPath) || rawPath})` : path.basename(rawPath) || rawPath);

    try {
      const drive = repo.createDrive({
        name: displayName,
        rootPath: rawPath,
        volumeLabel: volumeInfo.volumeLabel,
        volumeSerial: volumeInfo.volumeSerial,
        relativeSubpath: volumeInfo.relativeSubpath,
        autoWatch: request.body.autoWatch ?? true,
        preferLocalNfo: request.body.preferLocalNfo ?? true,
      });

      if (request.body.scanImmediately !== false) {
        void scanner.scanDrive(drive.id);
      }

      return reply.code(201).send(drive);
    } catch (err) {
      return reply.code(409).send({
        error: err instanceof Error ? err.message : '该文件夹已在片库中',
      });
    }
  });

  app.patch<{
    Params: { id: string };
    Body: { name?: string; autoWatch?: boolean; preferLocalNfo?: boolean };
  }>('/api/drives/:id', async (request, reply) => {
    const updated = repo.updateDrive(request.params.id, request.body ?? {});
    if (!updated) return reply.code(404).send({ error: '硬盘目录不存在' });
    if (updated.autoWatch && updated.isOnline) {
      scanner.ensureWatcher(updated.id, updated.rootPath);
    } else {
      scanner.stopWatcher(updated.id);
    }
    return updated;
  });

  app.delete<{ Params: { id: string } }>('/api/drives/:id', async (request, reply) => {
    scanner.stopWatcher(request.params.id);
    const ok = repo.deleteDrive(request.params.id);
    if (!ok) return reply.code(404).send({ error: '硬盘目录不存在' });
    return { ok: true };
  });

  app.post('/api/drives/refresh', async () => {
    const drives = await scanner.refreshAllDriveStatuses();
    return { drives };
  });

  app.post<{ Params: { id: string } }>('/api/drives/:id/scan', async (request, reply) => {
    const drive = repo.getDrive(request.params.id);
    if (!drive) return reply.code(404).send({ error: '硬盘目录不存在' });
    void scanner.scanDrive(drive.id);
    return { started: true, progress: scanner.getProgress() };
  });

  app.post('/api/drives/scan-all', async () => {
    void scanner.scanAllOnlineDrives();
    return { started: true, progress: scanner.getProgress() };
  });

  app.get('/api/scan/progress', async () => scanner.getProgress());

  // ---------- Movies ----------

  app.get<{
    Querystring: {
      search?: string;
      driveId?: string;
      actorId?: string;
      tagId?: string;
      studio?: string;
      year?: string;
      onlineOnly?: string;
      watched?: 'all' | 'watched' | 'unwatched';
      favoriteOnly?: string;
      subtitleOnly?: string;
      is4kOnly?: string;
      scrapeStatus?: string;
      sortBy?: MovieQueryOptions['sortBy'];
      page?: string;
      pageSize?: string;
    };
  }>('/api/movies', async (request) => {
    const q = request.query;
    return repo.queryMovies({
      search: q.search,
      driveId: q.driveId || undefined,
      actorId: q.actorId || undefined,
      tagId: q.tagId || undefined,
      studio: q.studio || undefined,
      year: q.year ? Number.parseInt(q.year, 10) : undefined,
      onlineOnly: q.onlineOnly === 'true' || q.onlineOnly === '1',
      watched: q.watched,
      favoriteOnly: q.favoriteOnly === 'true' || q.favoriteOnly === '1',
      subtitleOnly: q.subtitleOnly === 'true' || q.subtitleOnly === '1',
      is4kOnly: q.is4kOnly === 'true' || q.is4kOnly === '1',
      scrapeStatus: q.scrapeStatus || undefined,
      sortBy: q.sortBy,
      page: q.page ? Number.parseInt(q.page, 10) : 1,
      pageSize: q.pageSize ? Number.parseInt(q.pageSize, 10) : 48,
    });
  });

  app.get<{ Params: { id: string } }>('/api/movies/:id', async (request, reply) => {
    const movie = repo.getMovie(request.params.id);
    if (!movie) return reply.code(404).send({ error: '影片不存在' });
    return movie;
  });

  app.patch<{
    Params: { id: string };
    Body: {
      code?: string;
      title?: string;
      plot?: string | null;
      studio?: string | null;
      label?: string | null;
      series?: string | null;
      director?: string | null;
      releaseDate?: string | null;
      year?: number | null;
      rating?: number;
      isWatched?: boolean;
      isFavorite?: boolean;
      hasSubtitle?: boolean;
      isUncensored?: boolean;
      notes?: string;
      actors?: string[];
    };
  }>('/api/movies/:id', async (request, reply) => {
    const updated = repo.updateMovieMetadata(request.params.id, request.body ?? {});
    if (!updated) return reply.code(404).send({ error: '影片不存在' });
    return updated;
  });

  // Launch external player (PotPlayer / MPV / VLC / System) on desktop host
  app.post<{ Params: { id: string }; Body: { fileId?: string; markPlayedOnly?: boolean } }>(
    '/api/movies/:id/play',
    async (request, reply) => {
      const movie = repo.getMovie(request.params.id);
      if (!movie) return reply.code(404).send({ error: '影片不存在' });

      if (request.body?.markPlayedOnly) {
        const updated = repo.recordPlay(movie.id);
        return { launched: true, movie: updated };
      }

      const targetFile = request.body?.fileId
        ? movie.files.find((f) => f.id === request.body.fileId)
        : movie.files[0];

      if (!targetFile) {
        return reply.code(404).send({ error: '该影片没有关联的视频文件' });
      }

      const absPath = path.join(movie.driveRootPath, targetFile.relativePath);
      const settings = repo.getSettings();
      const result = launchExternalPlayer(absPath, settings);
      if (!result.launched) {
        return reply.code(409).send({ error: result.error || '无法启动外部播放器' });
      }

      const updated = repo.recordPlay(movie.id);
      return { launched: true, command: result.command, movie: updated };
    },
  );

  // Reveal original video file in Windows Explorer without modifying it
  app.post<{ Params: { id: string }; Body: { fileId?: string } }>(
    '/api/movies/:id/reveal',
    async (request, reply) => {
      const movie = repo.getMovie(request.params.id);
      if (!movie) return reply.code(404).send({ error: '影片不存在' });
      const targetFile = request.body?.fileId
        ? movie.files.find((f) => f.id === request.body.fileId)
        : movie.files[0];
      if (!targetFile) return reply.code(404).send({ error: '未找到视频文件' });

      const absPath = path.join(movie.driveRootPath, targetFile.relativePath);
      const res = revealInFileExplorer(absPath);
      if (!res.ok) return reply.code(409).send({ error: res.error });
      return { ok: true };
    },
  );

  // Rescrape single movie (optionally with manually corrected code)
  app.post<{ Params: { id: string }; Body: { code?: string } }>(
    '/api/movies/:id/rescrape',
    async (request, reply) => {
      const movie = repo.getMovie(request.params.id);
      if (!movie) return reply.code(404).send({ error: '影片不存在' });
      const res = await scraper.scrapeMovieNow(movie.id, request.body?.code);
      return {
        ...res,
        movie: repo.getMovie(movie.id),
      };
    },
  );

  // Movie Tags
  app.post<{ Params: { id: string }; Body: { name: string; color?: string } }>(
    '/api/movies/:id/tags',
    async (request, reply) => {
      const name = request.body?.name?.trim();
      if (!name) return reply.code(400).send({ error: '标签名称不能为空' });
      const tag = repo.addTagToMovie(request.params.id, name, 'custom', request.body.color);
      return { tag, movie: repo.getMovie(request.params.id) };
    },
  );

  app.delete<{ Params: { id: string; tagId: string } }>(
    '/api/movies/:id/tags/:tagId',
    async (request) => {
      repo.removeTagFromMovie(request.params.id, request.params.tagId);
      return { ok: true, movie: repo.getMovie(request.params.id) };
    },
  );

  app.post<{ Body: { movieIds: string[]; tagName: string; color?: string } }>(
    '/api/movies/batch-tag',
    async (request, reply) => {
      const { movieIds, tagName, color } = request.body ?? {};
      if (!Array.isArray(movieIds) || movieIds.length === 0 || !tagName?.trim()) {
        return reply.code(400).send({ error: '请选择至少一部影片并输入标签名' });
      }
      const tag = repo.batchAddCustomTag(movieIds, tagName.trim(), color);
      return { tag, count: movieIds.length };
    },
  );

  // ---------- Actors & Tags ----------

  app.get<{ Querystring: { search?: string } }>('/api/actors', async (request) =>
    repo.listActors(request.query.search),
  );

  app.get<{ Querystring: { kind?: 'scraped' | 'custom' } }>('/api/tags', async (request) =>
    repo.listTags(request.query.kind),
  );

  app.delete<{ Params: { id: string } }>('/api/tags/:id', async (request, reply) => {
    const ok = repo.deleteTag(request.params.id);
    if (!ok) return reply.code(404).send({ error: '标签不存在' });
    return { ok: true };
  });

  // ---------- Scraper Queue ----------

  app.get('/api/scraper/status', async () => scraper.getStatus());

  app.post<{ Body: { includeFailed?: boolean; movieIds?: string[] } }>(
    '/api/scraper/start',
    async (request) => {
      const ids = request.body?.movieIds;
      const queued = Array.isArray(ids) && ids.length > 0
        ? scraper.enqueue(ids)
        : scraper.enqueuePending(Boolean(request.body?.includeFailed));
      return { queued, status: scraper.getStatus() };
    },
  );

  app.post('/api/scraper/stop', async () => {
    scraper.stop();
    return { ok: true, status: scraper.getStatus() };
  });

  // ---------- Settings & Player Detection ----------

  app.get('/api/settings', async () => repo.getSettings());

  app.patch<{ Body: Partial<AppSettings> }>('/api/settings', async (request) =>
    repo.updateSettings(request.body ?? {}),
  );

  app.get('/api/player/detect', async () => detectLocalPlayers());

  // ---------- Storage / Custom Data Directory ----------

  app.get('/api/storage/info', async () => {
    const dbSizeBytes = fs.existsSync(paths.dbPath) ? fs.statSync(paths.dbPath).size : 0;
    const mediaSizeBytes = calculateDirectoryBytes(paths.mediaDir);
    return {
      dataDir: paths.dataDir,
      defaultDataDir: paths.defaultDataDir,
      portableDir: paths.portableDir,
      portableSuggestedDir: paths.portableDir ? path.join(paths.portableDir, 'JAV-Shelf-Data') : null,
      isCustom: path.resolve(paths.dataDir) !== path.resolve(paths.defaultDataDir),
      dbSizeBytes,
      mediaSizeBytes,
      totalSizeBytes: dbSizeBytes + mediaSizeBytes,
    };
  });

  app.post('/api/storage/open', async (_request, reply) => {
    const res = openDirectoryInExplorer(paths.dataDir);
    if (!res.ok) return reply.code(409).send({ error: res.error || '无法打开数据目录' });
    return { ok: true };
  });

  app.post<{ Body: { targetDir?: string; migrateExisting?: boolean; resetToDefault?: boolean } }>(
    '/api/storage/change',
    async (request, reply) => {
      const resetToDefault = Boolean(request.body?.resetToDefault);
      const rawTarget = resetToDefault ? paths.defaultDataDir : request.body?.targetDir?.trim();
      if (!rawTarget) {
        return reply.code(400).send({ error: '请输入或选择目标数据目录路径' });
      }

      const resolvedTarget = path.resolve(rawTarget);
      const resolvedCurrent = path.resolve(paths.dataDir);

      // Verify target directory can be created and written to
      try {
        fs.mkdirSync(resolvedTarget, { recursive: true });
        const probeFile = path.join(resolvedTarget, `.jav-shelf-write-test-${Date.now()}`);
        fs.writeFileSync(probeFile, 'ok');
        fs.unlinkSync(probeFile);
      } catch (err) {
        return reply.code(400).send({
          error: `目标目录不可写或无效：${err instanceof Error ? err.message : String(err)}`,
        });
      }

      let migrated = false;
      const shouldMigrate = request.body?.migrateExisting !== false;

      if (shouldMigrate && resolvedTarget !== resolvedCurrent) {
        try {
          // Flush SQLite WAL into main database file before copying
          repo.checkpoint();
          if (fs.existsSync(paths.dbPath)) {
            fs.copyFileSync(paths.dbPath, path.join(resolvedTarget, 'jav-shelf.sqlite'));
          }
          if (fs.existsSync(paths.mediaDir)) {
            copyDirectoryRecursive(paths.mediaDir, path.join(resolvedTarget, 'media'));
          }
          migrated = true;
        } catch (err) {
          return reply.code(500).send({
            error: `迁移现有数据失败：${err instanceof Error ? err.message : String(err)}`,
          });
        }
      }

      writeBootstrapConfig(paths.bootstrapPath, {
        customDataDir: resetToDefault ? null : resolvedTarget,
      });

      return {
        ok: true,
        targetDir: resolvedTarget,
        migrated,
        requiresRestart: true,
      };
    },
  );
}
