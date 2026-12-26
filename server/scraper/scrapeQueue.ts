import path from 'node:path';
import fs from 'node:fs';
import type { LibraryRepository } from '../db/repository.js';
import type { AppPaths } from '../utils/paths.js';
import { sanitizeFilename } from '../utils/paths.js';
import { captureVideoThumbnail } from '../scanner/ffprobe.js';
import { downloadBinaryFile } from './httpClient.js';
import { JavBusProvider } from './providers/javbus.js';
import { JavDbProvider } from './providers/javdb.js';
import { CustomJsonProvider } from './providers/customJson.js';
import type { ScrapedMetadata, ScrapeQueueStatus, ScraperProvider } from './types.js';

export class ScrapeQueue {
  private readonly providers = new Map<string, ScraperProvider>();
  private queue: string[] = [];
  private running = false;
  private stopRequested = false;
  private currentMovieId: string | null = null;
  private currentCode: string | null = null;
  private completedCount = 0;
  private failedCount = 0;
  private recentLogs: ScrapeQueueStatus['recentLogs'] = [];

  constructor(
    private readonly repo: LibraryRepository,
    private readonly paths: AppPaths,
    customProviders?: ScraperProvider[],
  ) {
    const defaults: ScraperProvider[] = customProviders ?? [
      new JavBusProvider(),
      new JavDbProvider(),
      new CustomJsonProvider(),
    ];
    for (const p of defaults) {
      this.providers.set(p.id, p);
    }
  }

  getStatus(): ScrapeQueueStatus {
    return {
      running: this.running,
      currentMovieId: this.currentMovieId,
      currentCode: this.currentCode,
      queuedCount: this.queue.length,
      completedCount: this.completedCount,
      failedCount: this.failedCount,
      recentLogs: [...this.recentLogs],
    };
  }

  enqueue(movieIds: string[]): number {
    let added = 0;
    for (const id of movieIds) {
      if (id === this.currentMovieId || this.queue.includes(id)) continue;
      this.queue.push(id);
      this.repo.updateMovieMetadata(id, { scrapeStatus: 'queued', scrapeError: null });
      added++;
    }
    if (!this.running && this.queue.length > 0) {
      void this.processLoop();
    }
    return added;
  }

  enqueuePending(includeFailed = false): number {
    const ids = this.repo.getPendingScrapeMovieIds(includeFailed);
    return this.enqueue(ids);
  }

  stop(): void {
    this.stopRequested = true;
    this.queue = [];
  }

  async scrapeMovieNow(movieId: string, overrideCode?: string): Promise<{ ok: boolean; error?: string }> {
    const movie = this.repo.getMovie(movieId);
    if (!movie) return { ok: false, error: '影片不存在' };

    const targetCode = overrideCode?.trim() ? overrideCode.trim().toUpperCase() : movie.code;
    if (overrideCode?.trim()) {
      this.repo.updateMovieMetadata(movieId, { code: targetCode });
    }

    return this.executeScrape(movieId, targetCode);
  }

  private async processLoop(): Promise<void> {
    if (this.running) return;
    this.running = true;
    this.stopRequested = false;

    try {
      while (this.queue.length > 0 && !this.stopRequested) {
        const movieId = this.queue.shift()!;
        const movie = this.repo.getMovie(movieId);
        if (!movie) continue;

        this.currentMovieId = movieId;
        this.currentCode = movie.code;

        const res = await this.executeScrape(movieId, movie.code);
        if (res.ok) {
          this.completedCount++;
        } else {
          this.failedCount++;
        }

        const settings = this.repo.getSettings();
        if (this.queue.length > 0 && !this.stopRequested) {
          await sleep(Math.max(300, settings.scraperDelayMs));
        }
      }
    } finally {
      this.running = false;
      this.currentMovieId = null;
      this.currentCode = null;
    }
  }

  private async executeScrape(movieId: string, code: string): Promise<{ ok: boolean; error?: string }> {
    const settings = this.repo.getSettings();
    this.repo.updateMovieMetadata(movieId, { scrapeStatus: 'scraping', scrapeError: null });

    const ctx = {
      proxyEnabled: settings.proxyEnabled,
      proxyUrl: settings.proxyUrl,
      customScraperUrl: settings.customScraperUrl,
    };

    const errors: string[] = [];
    let metadata: ScrapedMetadata | null = null;

    for (const providerId of settings.scraperOrder) {
      const provider = this.providers.get(providerId);
      if (!provider) continue;
      try {
        const result = await provider.scrape(code, ctx);
        if (result) {
          metadata = result;
          break;
        }
      } catch (err) {
        errors.push(`${provider.name}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    if (metadata) {
      const artwork = await this.cacheArtwork(movieId, metadata, ctx);
      this.repo.updateMovieMetadata(movieId, {
        code: metadata.code || code,
        title: metadata.title || code,
        originalTitle: metadata.originalTitle ?? null,
        plot: metadata.plot ?? null,
        studio: metadata.studio ?? null,
        label: metadata.label ?? null,
        series: metadata.series ?? null,
        director: metadata.director ?? null,
        releaseDate: metadata.releaseDate ?? null,
        year: metadata.year ?? null,
        durationSec: metadata.durationSec ?? undefined,
        posterPath: artwork.posterPath ?? undefined,
        fanartPath: artwork.fanartPath ?? undefined,
        extrafanart: artwork.extrafanart,
        actors: metadata.actors,
        scrapedTags: metadata.tags,
        scrapeStatus: 'done',
        scrapeSource: metadata.source,
        scrapeError: null,
      });

      this.pushLog(code, 'ok', `已从 ${metadata.source} 刮削完成`);
      return { ok: true };
    }

    // Fallback: try capturing a local thumbnail with FFmpeg so the poster wall stays clean
    const fallbackCaptured = await this.tryThumbnailFallback(movieId);
    const errorMsg =
      errors.length > 0
        ? errors.join('；')
        : '未在已启用的数据源中匹配到该番号（可尝试开启代理或手动修改番号后重试）';

    this.repo.updateMovieMetadata(movieId, {
      scrapeStatus: 'failed',
      scrapeError: errorMsg,
    });

    this.pushLog(
      code,
      fallbackCaptured ? 'fallback' : 'failed',
      fallbackCaptured ? `在线未匹配，已自动截取视频帧作为封面 (${errorMsg})` : errorMsg,
    );

    return { ok: false, error: errorMsg };
  }

  private async cacheArtwork(
    movieId: string,
    metadata: ScrapedMetadata,
    ctx: { proxyEnabled: boolean; proxyUrl: string },
  ): Promise<{ posterPath: string | null; fanartPath: string | null; extrafanart: string[] }> {
    const prefix = sanitizeFilename(`${metadata.code}-${movieId.slice(0, 8)}`);
    const headers = metadata.referer ? { Referer: metadata.referer } : undefined;
    const dlOpts = { proxyEnabled: ctx.proxyEnabled, proxyUrl: ctx.proxyUrl, headers };

    let fanartPath: string | null = null;
    let posterPath: string | null = null;
    const extrafanart: string[] = [];

    if (metadata.fanartUrl) {
      const targetName = `${prefix}.jpg`;
      const ok = await downloadBinaryFile(metadata.fanartUrl, path.join(this.paths.fanartDir, targetName), dlOpts);
      if (ok) fanartPath = `fanart/${targetName}`;
    }

    if (metadata.posterUrl && metadata.posterUrl !== metadata.fanartUrl) {
      const targetName = `${prefix}.jpg`;
      const ok = await downloadBinaryFile(metadata.posterUrl, path.join(this.paths.postersDir, targetName), dlOpts);
      if (ok) posterPath = `posters/${targetName}`;
    }

    if (!posterPath && fanartPath) posterPath = fanartPath;
    if (!fanartPath && posterPath) fanartPath = posterPath;

    const maxExtras = Math.min(metadata.extrafanartUrls.length, 8);
    for (let i = 0; i < maxExtras; i++) {
      const url = metadata.extrafanartUrls[i];
      const targetName = `${prefix}-${i + 1}.jpg`;
      const ok = await downloadBinaryFile(url, path.join(this.paths.extrafanartDir, targetName), dlOpts);
      if (ok) extrafanart.push(`extrafanart/${targetName}`);
    }

    return { posterPath, fanartPath, extrafanart };
  }

  private async tryThumbnailFallback(movieId: string): Promise<boolean> {
    const settings = this.repo.getSettings();
    if (!settings.autoThumbnailFallback) return false;

    const movie = this.repo.getMovie(movieId);
    if (!movie || !movie.driveOnline || movie.posterPath || movie.files.length === 0) return false;

    const firstFile = movie.files[0];
    const absPath = path.join(movie.driveRootPath, firstFile.relativePath);
    if (!fs.existsSync(absPath)) return false;

    const thumbName = `${sanitizeFilename(movieId)}.jpg`;
    const ok = await captureVideoThumbnail(absPath, path.join(this.paths.thumbsDir, thumbName), settings.ffmpegPath);
    if (ok) {
      this.repo.updateMovieMetadata(movieId, {
        posterPath: `thumbs/${thumbName}`,
        fanartPath: `thumbs/${thumbName}`,
      });
    }
    return ok;
  }

  private pushLog(code: string, status: 'ok' | 'failed' | 'fallback', message: string): void {
    this.recentLogs.unshift({
      timestamp: new Date().toISOString(),
      code,
      status,
      message,
    });
    if (this.recentLogs.length > 50) {
      this.recentLogs.length = 50;
    }
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
