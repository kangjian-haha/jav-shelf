import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import type { FastifyInstance } from 'fastify';
import type { LibraryRepository } from '../db/repository.js';
import type { AppPaths } from '../utils/paths.js';
import { generateQrDataUrl, getLanAddresses } from '../utils/network.js';
import { findSubtitlesForVideo, loadSubtitleAsVtt } from '../utils/subtitleConverter.js';

const MIME_BY_EXT: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.webm': 'video/webm',
  '.mkv': 'video/x-matroska',
  '.avi': 'video/x-msvideo',
  '.wmv': 'video/x-ms-wmv',
  '.mov': 'video/quicktime',
  '.ts': 'video/mp2t',
  '.m2ts': 'video/mp2t',
  '.flv': 'video/x-flv',
  '.mpg': 'video/mpeg',
  '.mpeg': 'video/mpeg',
};

const IMAGE_MIME: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.avif': 'image/avif',
};

export function registerStreamAndMediaRoutes(
  app: FastifyInstance,
  repo: LibraryRepository,
  paths: AppPaths,
  getActivePort: () => number,
): void {
  // Serve cached artwork (posters, fanart, extrafanart, thumbs) safely from app mediaDir
  app.get<{ Params: { '*': string } }>('/media/*', async (request, reply) => {
    const rel = request.params['*'] || '';
    const resolved = path.resolve(paths.mediaDir, rel);
    if (!resolved.startsWith(path.resolve(paths.mediaDir) + path.sep)) {
      return reply.code(403).send({ error: 'Forbidden' });
    }
    if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
      return reply.code(404).send({ error: 'Not found' });
    }
    const ext = path.extname(resolved).toLowerCase();
    reply.header('Content-Type', IMAGE_MIME[ext] || 'application/octet-stream');
    reply.header('Cache-Control', 'public, max-age=86400');
    return reply.send(fs.createReadStream(resolved));
  });

  // LAN connection info + QR code for mobile browsers
  app.get('/api/lan/info', async () => {
    const settings = repo.getSettings();
    const port = getActivePort();
    const addresses = getLanAddresses(port);
    const primary = addresses[0] ?? {
      interfaceName: 'localhost',
      ip: '127.0.0.1',
      url: `http://127.0.0.1:${port}`,
    };
    const qrDataUrl = await generateQrDataUrl(primary.url);
    return {
      enabled: settings.lanEnabled,
      port,
      primaryUrl: primary.url,
      addresses,
      qrDataUrl,
    };
  });

  // HTTP Range direct video streaming for mobile browsers & external LAN players (VLC/nPlayer/Infuse/MX Player)
  app.get<{ Params: { fileId: string } }>('/api/stream/:fileId', async (request, reply) => {
    const file = repo.getMovieFileById(request.params.fileId);
    if (!file) {
      return reply.code(404).send({ error: '视频文件记录不存在' });
    }

    const absPath = path.join(file.driveRootPath, file.relativePath);
    if (!fs.existsSync(absPath)) {
      return reply.code(503).send({ error: '视频所在硬盘当前离线，请接入对应移动硬盘后再试' });
    }

    const stat = fs.statSync(absPath);
    const fileSize = stat.size;
    const contentType = MIME_BY_EXT[file.extension.toLowerCase()] || 'application/octet-stream';
    const encodedName = encodeURIComponent(file.fileName);
    const range = request.headers.range;

    reply.header('Accept-Ranges', 'bytes');
    reply.header('Content-Type', contentType);
    reply.header('Content-Disposition', `inline; filename*=UTF-8''${encodedName}`);

    if (!range) {
      reply.code(200);
      reply.header('Content-Length', fileSize);
      return reply.send(fs.createReadStream(absPath));
    }

    const match = range.match(/^bytes=(\d*)-(\d*)$/);
    if (!match || (!match[1] && !match[2])) {
      return reply.code(416).header('Content-Range', `bytes */${fileSize}`).send();
    }

    let start: number;
    let end: number;
    if (!match[1] && match[2]) {
      // RFC 9110 suffix-byte-range-spec: bytes=-N requests the last N bytes
      const suffix = Number.parseInt(match[2], 10);
      if (Number.isNaN(suffix) || suffix <= 0) {
        return reply.code(416).header('Content-Range', `bytes */${fileSize}`).send();
      }
      start = Math.max(0, fileSize - suffix);
      end = fileSize - 1;
    } else {
      start = Number.parseInt(match[1], 10);
      end = match[2] ? Math.min(Number.parseInt(match[2], 10), fileSize - 1) : fileSize - 1;
    }

    if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= fileSize) {
      return reply.code(416).header('Content-Range', `bytes */${fileSize}`).send();
    }

    const chunkSize = end - start + 1;
    reply.code(206);
    reply.header('Content-Range', `bytes ${start}-${end}/${fileSize}`);
    reply.header('Content-Length', chunkSize);
    return reply.send(fs.createReadStream(absPath, { start, end }));
  });

  // Optional on-the-fly FFmpeg fragmented MP4 remux/transcode for MKV/AVI/TS playback directly in mobile browsers
  app.get<{ Params: { fileId: string }; Querystring: { start?: string; transcode?: string } }>(
    '/api/stream/:fileId/remux',
    async (request, reply) => {
      const file = repo.getMovieFileById(request.params.fileId);
      if (!file) {
        return reply.code(404).send({ error: '视频文件记录不存在' });
      }
      const absPath = path.join(file.driveRootPath, file.relativePath);
      if (!fs.existsSync(absPath)) {
        return reply.code(503).send({ error: '视频所在硬盘当前离线' });
      }

      const settings = repo.getMediaSettings();
      if (!settings.ffmpegPath) {
        return reply.code(503).send({ error: 'FFmpeg 未就绪，请在桌面端「设置 → 播放与媒体」中配置运行库' });
      }
      const startSec = Number.parseFloat(request.query.start || '0') || 0;
      const forceTranscode = request.query.transcode === '1';

      const args: string[] = ['-hide_banner', '-loglevel', 'error'];
      if (startSec > 0) {
        args.push('-ss', String(startSec));
      }
      args.push('-i', absPath);

      if (forceTranscode) {
        args.push(
          '-c:v',
          'libx264',
          '-preset',
          'veryfast',
          '-crf',
          '23',
          '-pix_fmt',
          'yuv420p',
          '-c:a',
          'aac',
          '-b:a',
          '128k',
        );
      } else {
        // Fast remux copy video + AAC audio for near-zero CPU overhead
        args.push('-c:v', 'copy', '-c:a', 'aac', '-b:a', '128k');
      }

      args.push('-movflags', 'frag_keyframe+empty_moov+default_base_moof', '-f', 'mp4', 'pipe:1');

      const child = spawn(settings.ffmpegPath, args, {
        // Ignore stderr so FFmpeg warnings can never fill the OS pipe buffer and deadlock playback.
        stdio: ['ignore', 'pipe', 'ignore'],
      });
      const releaseTool = repo.trackMediaTool(settings.ffmpegPath, '兼容播放');
      let released = false;
      const cleanupTool = () => {
        if (released) return;
        released = true;
        releaseTool();
      };
      child.once('close', cleanupTool);
      child.once('error', cleanupTool);

      request.raw.on('close', () => {
        if (!child.killed) {
          child.kill('SIGKILL');
        }
      });

      const spawned = await new Promise<boolean>((resolve) => {
        child.once('spawn', () => resolve(true));
        child.once('error', () => resolve(false));
      });
      if (!spawned) {
        cleanupTool();
        return reply
          .code(500)
          .send({ error: '未检测到 FFmpeg，请在设置中配置 FFmpeg 路径，或直接使用手机本地播放器打开' });
      }

      reply.header('Content-Type', 'video/mp4');
      reply.header('Cache-Control', 'no-store');
      return reply.send(child.stdout);
    },
  );

  // Discover external subtitle files (.srt / .ass / .ssa / .vtt) alongside the video (read-only)
  app.get<{ Params: { fileId: string } }>('/api/stream/:fileId/subtitles', async (request, reply) => {
    const file = repo.getMovieFileById(request.params.fileId);
    if (!file) return reply.code(404).send({ error: '视频文件记录不存在' });

    const absPath = path.join(file.driveRootPath, file.relativePath);
    if (!fs.existsSync(absPath)) {
      return { tracks: [] };
    }
    const movie = repo.getMovie(file.movieId);
    const tracks = findSubtitlesForVideo(absPath, movie?.code).map((t) => ({
      index: t.index,
      fileName: t.fileName,
      ext: t.ext,
      label: t.label,
      lang: t.lang,
      url: `/api/stream/${encodeURIComponent(file.id)}/subtitles/${t.index}.vtt`,
    }));
    return { tracks };
  });

  // Convert and serve external subtitle file on-the-fly as WebVTT
  app.get<{ Params: { fileId: string; trackFile: string } }>(
    '/api/stream/:fileId/subtitles/:trackFile',
    async (request, reply) => {
      const file = repo.getMovieFileById(request.params.fileId);
      if (!file) return reply.code(404).send({ error: '视频文件记录不存在' });

      const absPath = path.join(file.driveRootPath, file.relativePath);
      if (!fs.existsSync(absPath)) return reply.code(404).send({ error: '视频所在硬盘离线' });

      const idxMatch = request.params.trackFile.match(/^(\d+)\.vtt$/);
      if (!idxMatch) return reply.code(400).send({ error: 'Invalid subtitle track' });
      const idx = Number.parseInt(idxMatch[1], 10);

      const movie = repo.getMovie(file.movieId);
      const tracks = findSubtitlesForVideo(absPath, movie?.code);
      const track = tracks[idx];
      if (!track) return reply.code(404).send({ error: '字幕轨道不存在' });

      const vtt = loadSubtitleAsVtt(track.absPath);
      reply.header('Content-Type', 'text/vtt; charset=utf-8');
      reply.header('Cache-Control', 'private, max-age=300');
      return reply.send(vtt);
    },
  );
}
