import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import type { AppSettings } from '../db/database.js';
import {
  normalizeActorGender,
  type ActorGender,
  type LibraryRepository,
  type MovieQueryOptions,
} from '../db/repository.js';
import type { LibraryScanner } from '../scanner/libraryScanner.js';
import type { ScrapeQueue } from '../scraper/scrapeQueue.js';
import type { ScrapedMetadata } from '../scraper/types.js';
import type { GfriendsAvatarService } from '../scraper/gfriendsAvatar.js';
import { fetchAndSaveActorProfile, resolveActorHomepageUrl } from '../scraper/actorProfileScraper.js';
import { inspectPathVolume } from '../scanner/driveDetector.js';
import {
  detectLocalPlayers,
  launchExternalPlayer,
  openDirectoryInExplorer,
  revealInFileExplorer,
} from '../player/externalPlayer.js';
import {
  calculateDirectoryBytesAsync,
  copyDirectoryRecursiveAsync,
  pathsOverlap,
  sanitizeFilename,
  saveImageDataUrl,
  writeBootstrapConfig,
  type AppPaths,
} from '../utils/paths.js';
import {
  assertSafeRemoteUrl,
  isBlockedPlayerExecutable,
  isLoopbackIp,
} from '../utils/urlSecurity.js';
import { downloadBinaryFile, downloadImageWithFallback } from '../scraper/httpClient.js';
import { getSiteLogo } from '../scraper/brandLogos.js';
import { getStudioLogo } from '../scraper/studioLogos.js';
import { generateUserscript } from '../utils/userscriptGenerator.js';

const pageQuery = {
  type: 'object',
  properties: {
    page: { type: 'integer', minimum: 1 },
    pageSize: { type: 'integer', minimum: 1, maximum: 200 },
  },
};

export function registerApiRoutes(
  app: FastifyInstance,
  repo: LibraryRepository,
  scanner: LibraryScanner,
  scraper: ScrapeQueue,
  avatars: GfriendsAvatarService,
  paths: AppPaths,
): void {
  const requireLocalHost = (
    request: { ip: string },
    reply: { code: (status: number) => { send: (payload: unknown) => unknown } },
  ): boolean => {
    if (!isLoopbackIp(request.ip)) {
      reply.code(403).send({ error: '此操作仅允许在宿主机桌面端执行' });
      return false;
    }
    return true;
  };

  // ---------- Health & Stats ----------

  app.get('/api/health', async () => ({ ok: true, name: 'JAV Shelf', version: '1.0.0' }));

  app.get('/api/stats', async () => repo.getStats());

  app.get('/api/stats/analytics', async () => repo.getAnalytics());

  app.get('/api/home', async () => repo.getHomeFeed());
  app.get('/api/home/cinema', async () => repo.getHomeCinema());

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
    if (!requireLocalHost(request, reply)) return;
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
    if (!requireLocalHost(request, reply)) return;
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
    if (!requireLocalHost(request, reply)) return;
    scanner.stopWatcher(request.params.id);
    const ok = repo.deleteDrive(request.params.id);
    if (!ok) return reply.code(404).send({ error: '硬盘目录不存在' });
    return { ok: true };
  });

  app.post<{ Params: { id: string }; Body: { newRootPath?: string } }>(
    '/api/drives/:id/relocate/preview',
    async (request, reply) => {
      if (!requireLocalHost(request, reply)) return;
      const drive = repo.getDrive(request.params.id);
      if (!drive) return reply.code(404).send({ error: '硬盘目录不存在' });

      const newRootPath = request.body?.newRootPath?.trim();
      if (!newRootPath) {
        return reply.code(400).send({ error: '请选择或输入新的文件夹路径' });
      }
      if (!fs.existsSync(newRootPath) || !fs.statSync(newRootPath).isDirectory()) {
        return reply.code(400).send({ error: `目标文件夹不存在或无法访问: ${newRootPath}` });
      }

      const conflict = repo.findDriveByRootPath(newRootPath, drive.id);
      if (conflict) {
        return reply.code(409).send({
          error: `目标路径已被另一个目录「${conflict.name}」使用，请先移除或选择其他路径`,
        });
      }

      const files = repo.getDriveRelativeFilePaths(drive.id);
      const movieIds = new Set<string>();
      let matchedFiles = 0;
      const sampleMissing: string[] = [];

      for (let i = 0; i < files.length; i += 32) {
        const batch = files.slice(i, i + 32);
        const checks = await Promise.all(
          batch.map((f) =>
            fs.promises
              .access(path.join(newRootPath, f.relativePath))
              .then(() => true)
              .catch(() => false),
          ),
        );
        batch.forEach((f, idx) => {
          movieIds.add(f.movieId);
          if (checks[idx]) {
            matchedFiles++;
          } else if (sampleMissing.length < 5) {
            sampleMissing.push(f.relativePath);
          }
        });
      }

      const volumeInfo = await inspectPathVolume(newRootPath);
      const suggestedName = volumeInfo.volumeLabel
        ? `${volumeInfo.volumeLabel} (${path.basename(newRootPath) || newRootPath})`
        : path.basename(newRootPath) || newRootPath;

      return {
        driveId: drive.id,
        oldRootPath: drive.rootPath,
        newRootPath,
        totalMovies: movieIds.size,
        totalFiles: files.length,
        matchedFiles,
        missingFiles: files.length - matchedFiles,
        sampleMissing,
        volumeInfo,
        suggestedName,
      };
    },
  );

  app.post<{
    Params: { id: string };
    Body: { newRootPath?: string; newName?: string; scanAfter?: boolean };
  }>('/api/drives/:id/relocate', async (request, reply) => {
    if (!requireLocalHost(request, reply)) return;
    const drive = repo.getDrive(request.params.id);
    if (!drive) return reply.code(404).send({ error: '硬盘目录不存在' });

    const newRootPath = request.body?.newRootPath?.trim();
    if (!newRootPath) {
      return reply.code(400).send({ error: '请选择或输入新的文件夹路径' });
    }
    if (!fs.existsSync(newRootPath) || !fs.statSync(newRootPath).isDirectory()) {
      return reply.code(400).send({ error: `目标文件夹不存在或无法访问: ${newRootPath}` });
    }

    const conflict = repo.findDriveByRootPath(newRootPath, drive.id);
    if (conflict) {
      return reply.code(409).send({
        error: `目标路径已被另一个目录「${conflict.name}」使用`,
      });
    }

    scanner.stopWatcher(drive.id);

    const volumeInfo = await inspectPathVolume(newRootPath);
    const nextName = request.body?.newName?.trim() || drive.name;

    const updated = repo.updateDrive(drive.id, {
      name: nextName,
      rootPath: newRootPath,
      volumeLabel: volumeInfo.volumeLabel,
      volumeSerial: volumeInfo.volumeSerial,
      relativeSubpath: volumeInfo.relativeSubpath,
      isOnline: true,
    });

    if (!updated) {
      return reply.code(404).send({ error: '硬盘目录不存在' });
    }

    if (updated.autoWatch) {
      scanner.ensureWatcher(updated.id, updated.rootPath);
    }

    const files = repo.getDriveRelativeFilePaths(updated.id);
    let matchedFiles = 0;
    for (let i = 0; i < files.length; i += 32) {
      const batch = files.slice(i, i + 32);
      const checks = await Promise.all(
        batch.map((f) =>
          fs.promises
            .access(path.join(newRootPath, f.relativePath))
            .then(() => true)
            .catch(() => false),
        ),
      );
      for (const ok of checks) if (ok) matchedFiles++;
    }

    if (request.body?.scanAfter) {
      void scanner.scanDrive(updated.id);
    }

    return {
      ok: true,
      drive: updated,
      totalFiles: files.length,
      matchedFiles,
      missingFiles: files.length - matchedFiles,
    };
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
      series?: string;
      year?: string;
      onlineOnly?: string;
      watched?: 'all' | 'watched' | 'unwatched';
      favoriteOnly?: string;
      subtitleOnly?: string;
      uncensoredOnly?: string;
      is4kOnly?: string;
      ltxOnly?: string;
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
      series: q.series || undefined,
      year: q.year ? Number.parseInt(q.year, 10) : undefined,
      onlineOnly: q.onlineOnly === 'true' || q.onlineOnly === '1',
      watched: q.watched,
      favoriteOnly: q.favoriteOnly === 'true' || q.favoriteOnly === '1',
      subtitleOnly: q.subtitleOnly === 'true' || q.subtitleOnly === '1',
      uncensoredOnly: q.uncensoredOnly === 'true' || q.uncensoredOnly === '1',
      is4kOnly: q.is4kOnly === 'true' || q.is4kOnly === '1',
      ltxOnly: q.ltxOnly === 'true' || q.ltxOnly === '1',
      scrapeStatus: q.scrapeStatus || undefined,
      sortBy: q.sortBy,
      page: q.page ? Number.parseInt(q.page, 10) : 1,
      pageSize: q.pageSize ? Number.parseInt(q.pageSize, 10) : 48,
    });
  });

  app.get<{ Querystring: { page?: number; pageSize?: number } }>(
    '/api/movies/duplicates',
    { schema: { querystring: pageQuery } },
    async ({ query }) => repo.getDuplicateMovieGroups(query.page, query.pageSize),
  );

  app.get<{
    Querystring: {
      search?: string;
      driveId?: string;
      actorId?: string;
      tagId?: string;
      studio?: string;
      series?: string;
      year?: string;
      onlineOnly?: string;
      watched?: 'all' | 'watched' | 'unwatched';
      favoriteOnly?: string;
      subtitleOnly?: string;
      uncensoredOnly?: string;
      is4kOnly?: string;
      ltxOnly?: string;
      scrapeStatus?: string;
      maxDurationSec?: string;
      minDurationSec?: string;
      excludeId?: string;
    };
  }>('/api/movies/random', async (request) => {
    const q = request.query;
    const movie = repo.getRandomMovie({
      search: q.search,
      driveId: q.driveId || undefined,
      actorId: q.actorId || undefined,
      tagId: q.tagId || undefined,
      studio: q.studio || undefined,
      series: q.series || undefined,
      year: q.year ? Number.parseInt(q.year, 10) : undefined,
      onlineOnly: q.onlineOnly === 'true' || q.onlineOnly === '1',
      watched: q.watched,
      favoriteOnly: q.favoriteOnly === 'true' || q.favoriteOnly === '1',
      subtitleOnly: q.subtitleOnly === 'true' || q.subtitleOnly === '1',
      uncensoredOnly: q.uncensoredOnly === 'true' || q.uncensoredOnly === '1',
      is4kOnly: q.is4kOnly === 'true' || q.is4kOnly === '1',
      ltxOnly: q.ltxOnly === 'true' || q.ltxOnly === '1',
      scrapeStatus: q.scrapeStatus || undefined,
      maxDurationSec: q.maxDurationSec ? Number.parseInt(q.maxDurationSec, 10) : undefined,
      minDurationSec: q.minDurationSec ? Number.parseInt(q.minDurationSec, 10) : undefined,
      excludeMovieId: q.excludeId || undefined,
    });
    return { movie };
  });

  app.get<{ Querystring: { driveId?: string; path?: string } }>('/api/folders', async (request) =>
    repo.browseFolders(request.query.driveId || undefined, request.query.path || undefined),
  );

  app.get('/api/taxonomy', async () => repo.getTaxonomyOverview());

  app.get<{ Querystring: { name?: string } }>('/api/studios/detail', async (request, reply) => {
    const name = request.query.name?.trim();
    if (!name) return reply.code(400).send({ error: '请指定片商名称' });
    const detail = repo.getStudioDetail(name);
    if (!detail) return reply.code(404).send({ error: '未找到该片商或片商下暂无影片' });
    return detail;
  });

  app.get('/api/taxonomy/studios/normalize-preview', async () =>
    repo.previewStudioNormalization(),
  );

  app.post<{ Body: { targetNames?: string[] } }>(
    '/api/taxonomy/studios/normalize',
    async (request) => {
      const targetNames = Array.isArray(request.body?.targetNames)
        ? request.body.targetNames.filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
        : undefined;
      return repo.applyStudioNormalization(targetNames);
    },
  );

  app.delete<{ Params: { aliasKey: string } }>(
    '/api/taxonomy/studios/aliases/:aliasKey',
    async (request, reply) => {
      const ok = repo.deleteStudioAlias(request.params.aliasKey);
      if (!ok) return reply.code(404).send({ error: '别名规则不存在' });
      return { ok: true };
    },
  );

  app.post<{
    Body: {
      kind?: 'tag' | 'studio' | 'series';
      sources?: string[];
      targetName?: string;
      tagKind?: 'custom' | 'scraped';
    };
  }>('/api/taxonomy/merge', async (request, reply) => {
    const body = request.body ?? {};
    if (!body.kind || !Array.isArray(body.sources) || body.sources.length === 0 || !body.targetName?.trim()) {
      return reply.code(400).send({ error: '请指定分类类型、来源与目标名称' });
    }
    try {
      return repo.mergeTaxonomy({
        kind: body.kind,
        sources: body.sources,
        targetName: body.targetName.trim(),
        tagKind: body.tagKind,
      });
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : '合并分类失败' });
    }
  });

  app.put<{
    Body: { seriesName?: string; coverPath?: string | null; dataUrl?: string | null };
  }>(
    '/api/taxonomy/series/cover',
    { bodyLimit: 12 * 1024 * 1024 },
    async (request, reply) => {
      const seriesName = request.body?.seriesName?.trim();
      if (!seriesName) {
        return reply.code(400).send({ error: '请指定系列名称' });
      }

      const dataUrl = request.body?.dataUrl?.trim();
      if (dataUrl) {
        const hash = crypto.createHash('md5').update(seriesName).digest('hex').slice(0, 10);
        let fileName: string | null;
        try {
          fileName = saveImageDataUrl(dataUrl, paths.fanartDir, `series-${hash}-${Date.now()}`, {
            minBytes: 64,
            maxBytes: 10 * 1024 * 1024,
            strict: true,
          });
        } catch (err) {
          return reply.code(400).send({ error: err instanceof Error ? err.message : '图片无效' });
        }
        const relPath = `fanart/${fileName}`;
        repo.setSeriesCover(seriesName, relPath);
        return { ok: true, coverPath: relPath };
      }

      const coverPath = request.body?.coverPath?.trim() || null;
      repo.setSeriesCover(seriesName, coverPath);
      return { ok: true, coverPath };
    },
  );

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
      durationSec?: number | null;
      rating?: number;
      isWatched?: boolean;
      isFavorite?: boolean;
      hasSubtitle?: boolean;
      isUncensored?: boolean;
      isLeaked?: boolean;
      is4k?: boolean;
      isLtx?: boolean;
      manualLocked?: boolean;
      scrapeStatus?: string;
      notes?: string;
      actors?: string[];
    };
  }>('/api/movies/:id', async (request, reply) => {
    const body = request.body;
    if (body && typeof body !== 'object') {
      return reply.code(400).send({ error: '请求参数格式无效' });
    }
    if (body?.actors !== undefined && (!Array.isArray(body.actors) || !body.actors.every((a) => typeof a === 'string'))) {
      return reply.code(400).send({ error: 'actors 必须为字符串数组' });
    }
    const updated = repo.updateMovieMetadata(request.params.id, body ?? {});
    if (!updated) return reply.code(404).send({ error: '影片不存在' });
    return updated;
  });

  app.post<{
    Params: { id: string };
    Body: { kind?: 'poster' | 'fanart' | 'both'; dataUrl?: string; url?: string };
  }>(
    '/api/movies/:id/artwork',
    { bodyLimit: 12 * 1024 * 1024 },
    async (request, reply) => {
      const movie = repo.getMovie(request.params.id);
      if (!movie) return reply.code(404).send({ error: '影片不存在' });

      const kind = request.body?.kind ?? 'both';
      const dataUrl = request.body?.dataUrl?.trim();
      const imageUrl = request.body?.url?.trim();
      if (!dataUrl && !imageUrl) {
        return reply.code(400).send({ error: '请上传本地图片或输入图片直链' });
      }

      const targetSubdir = kind === 'poster' ? 'posters' : 'fanart';
      const targetDir = kind === 'poster' ? paths.postersDir : paths.fanartDir;
      fs.mkdirSync(targetDir, { recursive: true });

      const stamp = Date.now();
      let ext = '.jpg';
      let fileName = '';
      let destPath = '';

      if (dataUrl) {
        try {
          fileName = saveImageDataUrl(dataUrl, targetDir, `${sanitizeFilename(movie.id)}-${stamp}`, {
            minBytes: 128,
            maxBytes: 10 * 1024 * 1024,
            strict: true,
          })!;
        } catch (err) {
          return reply.code(400).send({ error: err instanceof Error ? err.message : '图片无效' });
        }
      } else if (imageUrl) {
        let parsed: URL;
        const settings = repo.getSettings();
        try {
          parsed = await assertSafeRemoteUrl(imageUrl, {
            skipDnsLookup: Boolean(settings.proxyEnabled && settings.proxyUrl?.trim()),
          });
        } catch (err) {
          return reply.code(400).send({ error: err instanceof Error ? err.message : '图片链接格式无效' });
        }
        const extMatch = parsed.pathname.match(/\.(jpg|jpeg|png|webp|gif)$/i);
        ext = extMatch ? `.${extMatch[1].toLowerCase()}` : '.jpg';
        fileName = `${sanitizeFilename(movie.id)}-${stamp}${ext}`;
        destPath = path.join(targetDir, fileName);
        const ok = await downloadBinaryFile(imageUrl, destPath, {
          proxyEnabled: settings.proxyEnabled,
          proxyUrl: settings.proxyUrl,
          timeoutMs: 25000,
          blockPrivateNetwork: true,
        });
        if (!ok) {
          return reply.code(400).send({ error: '下载封面图片失败，请检查代理或图片地址' });
        }
      }

      const relPath = `${targetSubdir}/${fileName}`;
      const patch: { posterPath?: string; fanartPath?: string; manualLocked: boolean; scrapeStatus?: string } = {
        manualLocked: true,
      };
      if (kind === 'poster') {
        patch.posterPath = relPath;
      } else if (kind === 'fanart') {
        patch.fanartPath = relPath;
      } else {
        patch.fanartPath = relPath;
        patch.posterPath = relPath;
      }
      if (movie.scrapeStatus === 'failed' || movie.scrapeStatus === 'pending') {
        patch.scrapeStatus = 'manual';
      }

      const updated = repo.updateMovieMetadata(movie.id, patch);
      return { ok: true, movie: updated };
    },
  );

  app.patch<{
    Params: { id: string };
    Body: { fileId?: string; positionSec?: number; durationSec?: number };
  }>('/api/movies/:id/progress', async (request, reply) => {
    const pos = Number(request.body?.positionSec ?? 0);
    const dur = request.body?.durationSec !== undefined ? Number(request.body.durationSec) : undefined;
    const updated = repo.updateFileProgress(request.params.id, request.body?.fileId, pos, dur);
    if (!updated) return reply.code(404).send({ error: '影片不存在' });
    return { ok: true, movie: updated };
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
      if (!requireLocalHost(request, reply)) return;

      const targetFile = request.body?.fileId
        ? movie.files.find((f) => f.id === request.body.fileId)
        : movie.files[0];

      if (!targetFile) {
        return reply.code(404).send({ error: '该影片没有关联的视频文件' });
      }

      const absPath = path.join(targetFile.driveRootPath, targetFile.relativePath);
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
      if (!requireLocalHost(request, reply)) return;
      const movie = repo.getMovie(request.params.id);
      if (!movie) return reply.code(404).send({ error: '影片不存在' });
      const targetFile = request.body?.fileId
        ? movie.files.find((f) => f.id === request.body.fileId)
        : movie.files[0];
      if (!targetFile) return reply.code(404).send({ error: '未找到视频文件' });

      const absPath = path.join(targetFile.driveRootPath, targetFile.relativePath);
      const res = revealInFileExplorer(absPath);
      if (!res.ok) return reply.code(409).send({ error: res.error });
      return { ok: true };
    },
  );

  // Rescrape single movie (optionally with manually corrected code & provider)
  app.post<{ Params: { id: string }; Body: { code?: string; provider?: string } }>(
    '/api/movies/:id/rescrape',
    async (request, reply) => {
      const movie = repo.getMovie(request.params.id);
      if (!movie) return reply.code(404).send({ error: '影片不存在' });
      const res = await scraper.scrapeMovieNow(movie.id, request.body?.code, request.body?.provider);
      return {
        ...res,
        movie: repo.getMovie(movie.id),
      };
    },
  );

  // Two-step rescrape: preview metadata from chosen source without saving yet
  app.post<{ Params: { id: string }; Body: { code?: string; provider?: string } }>(
    '/api/movies/:id/scrape-preview',
    async (request, reply) => {
      const movie = repo.getMovie(request.params.id);
      if (!movie) return reply.code(404).send({ error: '影片不存在' });
      const targetCode = request.body?.code?.trim() || movie.code;
      return scraper.previewScrape(targetCode, request.body?.provider);
    },
  );

  // Two-step rescrape: commit user-confirmed metadata to movie
  app.post<{ Params: { id: string }; Body: { metadata?: ScrapedMetadata } }>(
    '/api/movies/:id/scrape-apply',
    async (request, reply) => {
      const movie = repo.getMovie(request.params.id);
      if (!movie) return reply.code(404).send({ error: '影片不存在' });
      const metadata = request.body?.metadata;
      if (!metadata || typeof metadata !== 'object' || !metadata.title) {
        return reply.code(400).send({ error: '缺少有效的刮削预览数据' });
      }
      const res = await scraper.applyScrapedMetadata(movie.id, metadata);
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

  app.get<{ Querystring: { search?: string; gender?: string; favoriteOnly?: string; page?: number; pageSize?: number } }>(
    '/api/actors',
    { schema: { querystring: pageQuery } },
    async ({ query }) => {
      const rawGender = query.gender?.trim().toLowerCase();
      const gender = rawGender === 'female' || rawGender === 'male' || rawGender === 'unknown' ? rawGender : 'all';
      const favoriteOnly = query.favoriteOnly === 'true' || query.favoriteOnly === '1';
      if (query.page !== undefined) return repo.getActorPage(query.search, gender, query.page, query.pageSize ?? 48, favoriteOnly);
      return repo.listActors(query.search, gender, -1, 0, favoriteOnly);
    },
  );

  app.get<{ Params: { id: string } }>('/api/actors/:id', async (request, reply) => {
    const actor = repo.getActor(request.params.id);
    if (!actor) return reply.code(404).send({ error: '演员不存在' });

    const stats = repo.getActorDetailStats(actor.id);
    const settings = repo.getSettings();
    const javbusBase = (settings.javbusBaseUrl?.trim() || 'https://www.javbus.com').replace(/\/+$/, '');
    const javdbBase = (settings.javdbBaseUrl?.trim() || 'https://javdb.com').replace(/\/+$/, '');

    return {
      actor,
      stats,
      externalLinks: {
        javbusUrl: resolveActorHomepageUrl(
          actor.javbusUrl,
          javbusBase,
          'javbus',
          `${javbusBase}/searchstar/${encodeURIComponent(actor.name)}`,
        ),
        javdbUrl: resolveActorHomepageUrl(
          actor.javdbUrl,
          javdbBase,
          'javdb',
          `${javdbBase}/search?q=${encodeURIComponent(actor.name)}&f=actor`,
        ),
        wikiUrl: actor.wikiUrl,
      },
    };
  });

  app.post<{ Params: { id: string } }>('/api/actors/:id/fetch-profile', async (request, reply) => {
    const actor = repo.getActor(request.params.id);
    if (!actor) return reply.code(404).send({ error: '演员不存在' });
    const res = await fetchAndSaveActorProfile(actor.id, repo);
    const settings = repo.getSettings();
    const javbusBase = (settings.javbusBaseUrl?.trim() || 'https://www.javbus.com').replace(/\/+$/, '');
    const javdbBase = (settings.javdbBaseUrl?.trim() || 'https://javdb.com').replace(/\/+$/, '');
    return {
      ...res,
      externalLinks: {
        javbusUrl: resolveActorHomepageUrl(
          res.actor?.javbusUrl,
          javbusBase,
          'javbus',
          `${javbusBase}/searchstar/${encodeURIComponent(actor.name)}`,
        ),
        javdbUrl: resolveActorHomepageUrl(
          res.actor?.javdbUrl,
          javdbBase,
          'javdb',
          `${javdbBase}/search?q=${encodeURIComponent(actor.name)}&f=actor`,
        ),
        wikiUrl: res.actor?.wikiUrl ?? null,
      },
    };
  });

  app.patch<{
    Params: { id: string };
    Body: {
      name?: string;
      gender?: ActorGender;
      isFavorite?: boolean;
      aliases?: string[];
      birthday?: string | null;
      heightCm?: number | null;
      cup?: string | null;
      measurements?: string | null;
      birthplace?: string | null;
      bloodType?: string | null;
      debutYear?: string | null;
      hobbies?: string | null;
      bio?: string | null;
      javbusUrl?: string | null;
      javdbUrl?: string | null;
      wikiUrl?: string | null;
    };
  }>('/api/actors/:id', async (request, reply) => {
    const actor = repo.getActor(request.params.id);
    if (!actor) return reply.code(404).send({ error: '演员不存在' });

    const body = request.body ?? {};
    if (body.isFavorite !== undefined && typeof body.isFavorite !== 'boolean') {
      return reply.code(400).send({ error: '演员收藏状态必须是布尔值' });
    }
    const namesToCheck: string[] = [];
    if (typeof body.name === 'string' && body.name.trim()) {
      namesToCheck.push(body.name.trim());
    }
    if (Array.isArray(body.aliases)) {
      for (const a of body.aliases) {
        if (typeof a === 'string' && a.trim()) namesToCheck.push(a.trim());
      }
    }

    if (namesToCheck.length > 0) {
      const conflicts = repo.findActorConflicts(actor.id, namesToCheck);
      if (conflicts.length > 0) {
        const names = conflicts.map((c) => `${c.name}（${c.movieCount}部作品）`).join('、');
        return reply.code(409).send({
          error: `名称或别名与片库中已有演员冲突：${names}`,
          conflictActors: conflicts,
        });
      }
    }

    try {
      const updated = repo.updateActorProfile(request.params.id, body);
      if (!updated) return reply.code(404).send({ error: '演员不存在' });
      return updated;
    } catch (err) {
      return reply.code(400).send({
        error: err instanceof Error ? err.message : '更新演员资料失败',
      });
    }
  });

  app.post<{
    Params: { id: string };
    Body: { sourceActorIds: string[] };
  }>('/api/actors/:id/merge', async (request, reply) => {
    const sourceActorIds = Array.isArray(request.body?.sourceActorIds)
      ? request.body.sourceActorIds
      : [];
    if (sourceActorIds.length === 0) {
      return reply.code(400).send({ error: '请至少选择一位要合并的重复演员' });
    }
    try {
      const result = repo.mergeActors(request.params.id, sourceActorIds);
      return { ok: true, ...result };
    } catch (err) {
      return reply.code(400).send({
        error: err instanceof Error ? err.message : '合并演员失败',
      });
    }
  });

  app.get('/api/actors/avatars/status', async () => avatars.getStatus());

  app.get<{ Params: { id: string }; Querystring: { refresh?: string } }>(
    '/api/actors/:id/avatar-candidates',
    async (request, reply) => {
      const actor = repo.getActor(request.params.id);
      if (!actor) return reply.code(404).send({ error: '演员不存在' });
      const refreshIndex = request.query.refresh === '1' || request.query.refresh === 'true';
      const candidates = await avatars.getAvatarCandidates(actor, { refreshIndex });
      return { candidates, total: candidates.length };
    },
  );

  app.post<{
    Params: { id: string };
    Body: { url?: string; source?: string; referer?: string; dataUrl?: string };
  }>(
    '/api/actors/:id/avatar',
    { bodyLimit: 12 * 1024 * 1024 },
    async (request, reply) => {
      const actor = repo.getActor(request.params.id);
      if (!actor) return reply.code(404).send({ error: '演员不存在' });

      const body = request.body ?? {};
      try {
        let updated = null;
        if (typeof body.dataUrl === 'string' && body.dataUrl.trim()) {
          updated = avatars.applyAvatarFromDataUrl(actor.id, body.dataUrl.trim());
        } else if (typeof body.url === 'string' && body.url.trim()) {
          updated = await avatars.applyAvatarFromUrl(
            actor.id,
            body.url.trim(),
            body.source,
            body.referer,
          );
        } else {
          return reply.code(400).send({ error: '请提供候选图片地址或上传本地图片' });
        }

        if (!updated) return reply.code(404).send({ error: '演员不存在' });
        return { ok: true, actor: updated };
      } catch (err) {
        return reply.code(400).send({
          error: err instanceof Error ? err.message : '更换头像失败',
        });
      }
    },
  );

  app.post<{ Body: { force?: boolean; refreshIndex?: boolean; actorIds?: string[] } }>(
    '/api/actors/avatars/sync',
    async (request) => {
      const body = request.body ?? {};
      return avatars.startSync({
        force: Boolean(body.force),
        refreshIndex: Boolean(body.refreshIndex),
        actorIds: Array.isArray(body.actorIds) ? body.actorIds : undefined,
      });
    },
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

  app.post<{
    Body: { provider: string; baseUrl?: string; cookie?: string; proxyEnabled?: boolean; proxyUrl?: string };
  }>('/api/scraper/test-provider', async (request, reply) => {
    if (!requireLocalHost(request, reply)) return;
    const provider = request.body?.provider;
    if (!provider) return reply.code(400).send({ error: '请指定数据源' });
    return scraper.testProvider(provider, {
      baseUrl: request.body.baseUrl,
      cookie: request.body.cookie,
      proxyEnabled: request.body.proxyEnabled,
      proxyUrl: request.body.proxyUrl,
    });
  });

  app.post<{ Body: { code?: string; provider?: string } }>(
    '/api/scraper/preview',
    async (request, reply) => {
      const code = request.body?.code?.trim();
      if (!code) return reply.code(400).send({ error: '请输入要爬取的番号或 JavDB 链接' });
      return scraper.previewScrape(code, request.body?.provider);
    },
  );

  app.get<{ Querystring: { url?: string; source?: string; fallback?: string } }>(
    '/api/scraper/preview-image',
    async (request, reply) => {
      const imageUrl = request.query.url?.trim();
      if (!imageUrl) return reply.code(400).send({ error: 'Missing url' });
      const result = await scraper.fetchPreviewImage(
        imageUrl,
        request.query.source,
        request.query.fallback?.trim() || undefined,
      );
      if (!result) return reply.code(404).send({ error: 'Image unavailable' });
      reply.header('Content-Type', result.contentType);
      reply.header('Cache-Control', 'private, max-age=300');
      return reply.send(result.data);
    },
  );

  app.get<{ Params: { site: string }; Querystring: { refresh?: string; offline?: string } }>(
    '/api/assets/site-logo/:site',
    async (request, reply) => {
      const settings = repo.getSettings();
      const refresh = request.query.refresh === '1' || request.query.refresh === 'true';
      const offlineOnly = request.query.offline === '1' || request.query.offline === 'true';
      const result = await getSiteLogo(request.params.site, {
        paths,
        settings,
        refresh,
        offlineOnly,
      });
      reply.header('Content-Type', result.contentType);
      reply.header('Cache-Control', result.isFallback ? 'public, max-age=300' : 'public, max-age=86400');
      return reply.send(result.data);
    },
  );

  app.get<{ Querystring: { name?: string; refresh?: string; offline?: string } }>(
    '/api/assets/studio-logo',
    async (request, reply) => {
      const name = request.query.name?.trim();
      if (!name) return reply.code(400).send({ error: 'Missing studio name' });
      const settings = repo.getSettings();
      const refresh = request.query.refresh === '1' || request.query.refresh === 'true';
      const offlineOnly = request.query.offline === '1' || request.query.offline === 'true';
      const result = await getStudioLogo(name, {
        paths,
        settings,
        refresh,
        offlineOnly,
      });
      reply.header('Content-Type', result.contentType);
      reply.header('Cache-Control', result.isFallback ? 'public, max-age=600' : 'public, max-age=86400');
      return reply.send(result.data);
    },
  );

  // ---------- Settings & Player Detection ----------

  app.get('/api/settings', async (request) => {
    const settings = repo.getSettings();
    const redacted = isLoopbackIp(request.ip)
      ? settings
      : { ...settings, javbusCookie: '', javdbCookie: '', proxyUrl: '' };
    return { ...redacted, desktopMedia: repo.desktopTools !== undefined };
  });

  app.patch<{ Body: Partial<AppSettings> }>('/api/settings', async (request, reply) => {
    if (!requireLocalHost(request, reply)) return;
    const patch = request.body ?? {};
    if (repo.desktopTools !== undefined && (patch.ffmpegPath !== undefined || patch.ffprobePath !== undefined)) {
      return reply.code(403).send({ error: '请在桌面客户端的「播放与媒体」中配置运行库' });
    }
    if (
      (typeof patch.potplayerPath === 'string' && isBlockedPlayerExecutable(patch.potplayerPath)) ||
      (typeof patch.customPlayerPath === 'string' && isBlockedPlayerExecutable(patch.customPlayerPath))
    ) {
      return reply.code(400).send({ error: '不允许将系统脚本或命令行解释器设为外部播放器' });
    }
    return { ...repo.updateSettings(patch), desktopMedia: repo.desktopTools !== undefined };
  });

  app.get('/api/player/detect', async (request, reply) => {
    if (!requireLocalHost(request, reply)) return;
    return detectLocalPlayers();
  });

  // ---------- Browser Userscript Integration ----------

  const saveClippedImage = (
    dataUrl: string | null | undefined,
    targetDir: string,
    baseName: string,
    maxBytes = 12 * 1024 * 1024,
  ): string | null => saveImageDataUrl(dataUrl, targetDir, baseName, { maxBytes, allowAvif: true });

  const cleanText = (val: unknown): string | undefined => {
    if (typeof val !== 'string') return undefined;
    const trimmed = val.replace(/\s+/g, ' ').trim();
    return trimmed ? trimmed : undefined;
  };

  const cleanStringList = (val: unknown, maxItems = 40): string[] | undefined => {
    if (!Array.isArray(val)) return undefined;
    const seen = new Set<string>();
    const out: string[] = [];
    for (const item of val) {
      if (typeof item !== 'string') continue;
      const trimmed = item.replace(/\s+/g, ' ').trim();
      if (!trimmed || seen.has(trimmed)) continue;
      seen.add(trimmed);
      out.push(trimmed);
      if (out.length >= maxItems) break;
    }
    return out;
  };

  app.post<{ Body: { codes?: string[] } }>('/api/integration/check-codes', async (request, reply) => {
    const codes = Array.isArray(request.body?.codes) ? request.body.codes : [];
    if (codes.length === 0) {
      return { matches: {} };
    }
    if (codes.length > 300) {
      return reply.code(400).send({ error: '单次最多查询 300 个番号' });
    }
    const matches = repo.checkOwnedMovieCodes(codes);
    return { matches };
  });

  app.get<{ Querystring: { q?: string; limit?: string } }>(
    '/api/integration/search-local',
    async (request) => {
      const q = request.query.q?.trim() || undefined;
      const rawLimit = Number.parseInt(request.query.limit ?? '15', 10);
      const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(rawLimit, 1), 40) : 15;
      const result = repo.queryMovies({
        search: q,
        page: 1,
        pageSize: limit,
        sortBy: 'added_desc',
      });
      return {
        total: result.total,
        items: result.items.map((m) => ({
          id: m.id,
          code: m.code,
          title: m.title,
          driveName: m.driveName,
          driveOnline: m.driveOnline,
          scrapeStatus: m.scrapeStatus,
          hasCover: Boolean(m.fanartPath || m.posterPath),
        })),
      };
    },
  );

  app.post<{
    Body: {
      movieId?: string;
      targetCode?: string;
      source?: string;
      pageUrl?: string;
      overwriteArtwork?: boolean;
      lockManual?: boolean;
      syncAvatars?: boolean;
      metadata?: {
        code?: string;
        title?: string;
        originalTitle?: string | null;
        releaseDate?: string | null;
        durationSec?: number | null;
        communityRating?: number | null;
        communityRatingCount?: number | null;
        studio?: string | null;
        label?: string | null;
        series?: string | null;
        director?: string | null;
        plot?: string | null;
        actors?: string[];
        actorGenders?: Record<string, string>;
        actorUrls?: Record<string, { javbusUrl?: string; javdbUrl?: string }>;
        genres?: string[];
        coverUrl?: string | null;
        posterUrl?: string | null;
        stillsUrls?: string[];
        coverDataUrl?: string | null;
        posterDataUrl?: string | null;
        stillsDataUrls?: string[];
      };
    };
  }>(
    '/api/integration/import-metadata',
    { bodyLimit: 36 * 1024 * 1024 },
    async (request, reply) => {
      const body = request.body ?? {};
      const meta = body.metadata;
      if (!meta || typeof meta !== 'object') {
        return reply.code(400).send({ error: '缺少有效的影片元数据 (metadata)' });
      }

      // 1. Resolve target movie in local library (by movieId or normalized code)
      let movie = body.movieId?.trim() ? repo.getMovie(body.movieId.trim()) : null;
      if (!movie) {
        const candidateCodes = [body.targetCode, meta.code]
          .map((c) => (typeof c === 'string' ? c.trim() : ''))
          .filter(Boolean);
        if (candidateCodes.length > 0) {
          const ownedMap = repo.checkOwnedMovieCodes(candidateCodes);
          const firstMatch = Object.values(ownedMap)[0];
          if (firstMatch) {
            movie = repo.getMovie(firstMatch.id);
          }
        }
      }

      if (!movie) {
        return reply.code(404).send({
          error: '未在本地影库找到对应影片，请先扫描硬盘或手动指定本地影片',
        });
      }

      const overwriteArtwork = body.overwriteArtwork !== false;
      const lockManual = body.lockManual !== false;
      const settings = repo.getSettings();
      const referer =
        body.pageUrl && /^https?:\/\//i.test(body.pageUrl) ? body.pageUrl : undefined;

      const patch: Parameters<LibraryRepository['updateMovieMetadata']>[1] = {
        scrapeStatus: 'done',
        scrapeSource: cleanText(body.source) || 'userscript',
        scrapeUrl: referer ?? null,
        scrapeError: null,
        manualLocked: lockManual,
      };

      const title = cleanText(meta.title);
      if (title) patch.title = title;

      const originalTitle = cleanText(meta.originalTitle);
      if (originalTitle) patch.originalTitle = originalTitle;

      const releaseDate = cleanText(meta.releaseDate);
      if (releaseDate) {
        patch.releaseDate = releaseDate;
        const yearMatch = releaseDate.match(/^(\d{4})/);
        if (yearMatch) {
          const parsedYear = Number.parseInt(yearMatch[1], 10);
          if (parsedYear >= 1970 && parsedYear <= 2100) {
            patch.year = parsedYear;
          }
        }
      }

      if (typeof meta.durationSec === 'number' && Number.isFinite(meta.durationSec) && meta.durationSec > 0) {
        patch.durationSec = Math.round(meta.durationSec);
      }

      if (
        typeof meta.communityRating === 'number' &&
        Number.isFinite(meta.communityRating) &&
        meta.communityRating > 0 &&
        meta.communityRating <= 5
      ) {
        patch.communityRating = Math.round(meta.communityRating * 100) / 100;
        if (
          typeof meta.communityRatingCount === 'number' &&
          Number.isFinite(meta.communityRatingCount) &&
          meta.communityRatingCount > 0
        ) {
          patch.communityRatingCount = Math.round(meta.communityRatingCount);
        }
      }

      const rawStudio = cleanText(meta.studio);
      const studio = rawStudio ? repo.normalizeStudioName(rawStudio) : null;
      if (studio) patch.studio = studio;

      const label = cleanText(meta.label);
      if (label) patch.label = label;

      const series = cleanText(meta.series);
      if (series) patch.series = series;

      const director = cleanText(meta.director);
      if (director) patch.director = director;

      const plot = cleanText(meta.plot);
      if (plot) patch.plot = plot;

      const actors = cleanStringList(meta.actors, 30);
      if (actors && actors.length > 0) {
        patch.actors = actors;
        if (meta.actorGenders && typeof meta.actorGenders === 'object') {
          const cleanGenders: Record<string, ActorGender> = {};
          for (const [k, v] of Object.entries(meta.actorGenders)) {
            const name = k.trim();
            if (name) cleanGenders[name] = normalizeActorGender(v);
          }
          if (Object.keys(cleanGenders).length > 0) {
            patch.actorGenders = cleanGenders;
          }
        }
        if (meta.actorUrls && typeof meta.actorUrls === 'object') {
          const cleanUrls: Record<string, { javbusUrl?: string; javdbUrl?: string }> = {};
          for (const [k, v] of Object.entries(meta.actorUrls)) {
            const name = k.trim();
            if (!name || !v || typeof v !== 'object') continue;
            const javbusUrl =
              typeof v.javbusUrl === 'string' && /^https?:\/\//i.test(v.javbusUrl.trim())
                ? v.javbusUrl.trim()
                : undefined;
            const javdbUrl =
              typeof v.javdbUrl === 'string' && /^https?:\/\//i.test(v.javdbUrl.trim())
                ? v.javdbUrl.trim()
                : undefined;
            if (javbusUrl || javdbUrl) {
              cleanUrls[name] = { javbusUrl, javdbUrl };
            }
          }
          if (Object.keys(cleanUrls).length > 0) {
            patch.actorUrls = cleanUrls;
          }
        }
      }

      const genres = cleanStringList(meta.genres, 60);
      if (genres && genres.length > 0) {
        patch.scrapedTags = genres;
      }

      let savedCover = false;
      let savedStillsCount = 0;

      if (overwriteArtwork) {
        const stamp = Date.now();
        const safeId = sanitizeFilename(movie.id);

        // Cover (fanart + high-res portrait poster reuse)
        const sourceCookie =
          body.source?.includes('javdb')
            ? settings.javdbCookie
            : body.source?.includes('javbus')
              ? settings.javbusCookie
              : undefined;
        const cookieAllowedBases =
          body.source?.includes('javdb')
            ? [settings.javdbBaseUrl || 'https://javdb.com']
            : body.source?.includes('javbus')
              ? [settings.javbusBaseUrl || 'https://www.javbus.com']
              : [];
        let coverFile = saveClippedImage(meta.coverDataUrl, paths.fanartDir, `${safeId}-${stamp}`);
        if (!coverFile && meta.coverUrl && /^https?:\/\//i.test(meta.coverUrl.trim())) {
          const urlStr = meta.coverUrl.trim();
          const baseName = `${safeId}-${stamp}`;
          fs.mkdirSync(paths.fanartDir, { recursive: true });
          const res = await downloadImageWithFallback([urlStr], path.join(paths.fanartDir, baseName), {
            proxyEnabled: settings.proxyEnabled,
            proxyUrl: settings.proxyUrl,
            timeoutMs: 20000,
            headers: referer ? { Referer: referer } : undefined,
            cookie: sourceCookie,
            cookieAllowedBases,
            blockPrivateNetwork: true,
          });
          if (res.ok) coverFile = `${baseName}${res.ext}`;
        }

        if (coverFile) {
          const relCover = `fanart/${coverFile}`;
          patch.fanartPath = relCover;
          patch.posterPath = relCover;
          savedCover = true;
        }

        // Optional explicit portrait poster override
        const posterFile = saveClippedImage(meta.posterDataUrl, paths.postersDir, `${safeId}-${stamp}`);
        if (posterFile) {
          patch.posterPath = `posters/${posterFile}`;
        }

        // Preview stills (extrafanart)
        const savedStills: string[] = [];
        if (Array.isArray(meta.stillsDataUrls) && meta.stillsDataUrls.length > 0) {
          const maxStills = Math.min(meta.stillsDataUrls.length, 12);
          for (let i = 0; i < maxStills; i++) {
            const file = saveClippedImage(
              meta.stillsDataUrls[i],
              paths.extrafanartDir,
              `${safeId}-${stamp}-${i + 1}`,
              8 * 1024 * 1024,
            );
            if (file) savedStills.push(`extrafanart/${file}`);
          }
        } else if (Array.isArray(meta.stillsUrls) && meta.stillsUrls.length > 0) {
          fs.mkdirSync(paths.extrafanartDir, { recursive: true });
          const urls = meta.stillsUrls
            .filter((u): u is string => typeof u === 'string' && /^https?:\/\//i.test(u.trim()))
            .slice(0, 8);
          for (let i = 0; i < urls.length; i++) {
            const urlStr = urls[i].trim();
            const baseName = `${safeId}-${stamp}-${i + 1}`;
            const res = await downloadImageWithFallback(
              [urlStr],
              path.join(paths.extrafanartDir, baseName),
              {
                proxyEnabled: settings.proxyEnabled,
                proxyUrl: settings.proxyUrl,
                timeoutMs: 15000,
                headers: referer ? { Referer: referer } : undefined,
                cookie: sourceCookie,
                cookieAllowedBases,
                blockPrivateNetwork: true,
              },
            );
            if (res.ok) savedStills.push(`extrafanart/${baseName}${res.ext}`);
          }
        }

        if (savedStills.length > 0) {
          patch.extrafanart = savedStills;
          savedStillsCount = savedStills.length;
        }
      }

      const updated = repo.updateMovieMetadata(movie.id, patch);

      if (body.syncAvatars !== false && actors && actors.length > 0) {
        void avatars.syncActorsForMovie(actors).catch(() => {});
      }

      return {
        ok: true,
        movie: updated,
        savedCover,
        savedStillsCount,
      };
    },
  );

  app.get<{ Querystring: { download?: string; origin?: string; domains?: string } }>(
    '/api/integration/userscript.user.js',
    async (request, reply) => {
      const settings = repo.getSettings();
      const customOrigin = request.query.origin?.trim();
      const defaultOrigin = `http://127.0.0.1:${settings.lanPort || 9821}`;
      const serverOrigin =
        customOrigin && /^https?:\/\/[^/\s]+$/i.test(customOrigin) ? customOrigin : defaultOrigin;

      const extraDomains = [
        settings.javdbBaseUrl,
        settings.javbusBaseUrl,
        settings.userscriptExtraDomains,
        request.query.domains,
      ].filter((v): v is string => Boolean(v && v.trim()));

      const script = generateUserscript({
        serverOrigin,
        version: '1.2.5',
        extraDomains,
      });

      reply.header('Content-Type', 'text/javascript; charset=utf-8');
      reply.header('Cache-Control', 'no-store');
      if (request.query.download === '1' || request.query.download === 'true') {
        reply.header('Content-Disposition', 'attachment; filename="jav-shelf-helper.user.js"');
      }
      return reply.send(script);
    },
  );

  // ---------- Storage / Custom Data Directory ----------

  app.get('/api/storage/info', async () => {
    const [dbStat, mediaSizeBytes] = await Promise.all([
      fs.promises.stat(paths.dbPath).catch(() => null),
      calculateDirectoryBytesAsync(paths.mediaDir),
    ]);
    const dbSizeBytes = dbStat?.size ?? 0;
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

  app.post('/api/storage/open', async (request, reply) => {
    if (!requireLocalHost(request, reply)) return;
    const res = openDirectoryInExplorer(paths.dataDir);
    if (!res.ok) return reply.code(409).send({ error: res.error || '无法打开数据目录' });
    return { ok: true };
  });

  app.post<{ Body: { targetDir?: string; migrateExisting?: boolean; resetToDefault?: boolean } }>(
    '/api/storage/change',
    async (request, reply) => {
      if (!requireLocalHost(request, reply)) return;
      const resetToDefault = Boolean(request.body?.resetToDefault);
      const rawTarget = resetToDefault ? paths.defaultDataDir : request.body?.targetDir?.trim();
      if (!rawTarget) {
        return reply.code(400).send({ error: '请输入或选择目标数据目录路径' });
      }

      const resolvedTarget = path.resolve(rawTarget);
      const resolvedCurrent = path.resolve(paths.dataDir);
      const shouldMigrate = request.body?.migrateExisting !== false;

      if (shouldMigrate && resolvedTarget !== resolvedCurrent && pathsOverlap(resolvedCurrent, resolvedTarget)) {
        return reply.code(400).send({
          error: '目标目录不能与当前数据目录互相包含，请选择独立目录',
        });
      }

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

      if (shouldMigrate && resolvedTarget !== resolvedCurrent) {
        try {
          if (fs.existsSync(paths.dbPath)) {
            repo.exportSnapshotTo(path.join(resolvedTarget, 'jav-shelf.sqlite'));
          }
          if (fs.existsSync(paths.mediaDir)) {
            await copyDirectoryRecursiveAsync(paths.mediaDir, path.join(resolvedTarget, 'media'));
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
