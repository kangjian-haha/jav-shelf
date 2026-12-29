import path from 'node:path';
import fs from 'node:fs';
import type { LibraryRepository } from '../db/repository.js';
import type { AppPaths } from '../utils/paths.js';
import { sanitizeFilename } from '../utils/paths.js';
import { captureVideoThumbnail } from '../scanner/ffprobe.js';
import { downloadBinaryFile, fetchBinaryBuffer, fetchText, looksLikeAntiBotPage } from './httpClient.js';
import { JavBusProvider } from './providers/javbus.js';
import { JavDbProvider } from './providers/javdb.js';
import { CustomJsonProvider } from './providers/customJson.js';
import type { GfriendsAvatarService } from './gfriendsAvatar.js';
import type {
  ScrapedMetadata,
  ScrapeQueueStatus,
  ScraperContext,
  ScraperProvider,
} from './types.js';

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
    private readonly avatarService?: GfriendsAvatarService,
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

  private buildContext(): ScraperContext {
    const settings = this.repo.getSettings();
    return {
      proxyEnabled: settings.proxyEnabled,
      proxyUrl: settings.proxyUrl,
      javbusBaseUrl: settings.javbusBaseUrl,
      javbusCookie: settings.javbusCookie,
      javdbBaseUrl: settings.javdbBaseUrl,
      javdbCookie: settings.javdbCookie,
      customScraperUrl: settings.customScraperUrl,
    };
  }

  async scrapeMovieNow(
    movieId: string,
    overrideCode?: string,
    providerId?: string,
  ): Promise<{ ok: boolean; error?: string }> {
    const movie = this.repo.getMovie(movieId);
    if (!movie) return { ok: false, error: '影片不存在' };

    const raw = overrideCode?.trim();
    const isDirectUrl = Boolean(raw && /^(?:https?:\/\/|\/v\/)/i.test(raw));
    const targetCode = raw ? (isDirectUrl ? raw : raw.toUpperCase()) : movie.code;
    if (raw && !isDirectUrl) {
      this.repo.updateMovieMetadata(movieId, { code: targetCode });
    }

    return this.executeScrape(movieId, targetCode, providerId);
  }

  /**
   * Preview scraping metadata from a specific provider or enabled priority order
   * WITHOUT modifying the database or writing any files to disk.
   */
  async previewScrape(
    code: string,
    providerId?: string,
  ): Promise<{ ok: boolean; error?: string; metadata?: ScrapedMetadata; triedProviders: string[] }> {
    const raw = code.trim();
    const isDirectUrl = /^(?:https?:\/\/|\/v\/)/i.test(raw);
    const targetCode = isDirectUrl ? raw : raw.toUpperCase();
    if (!targetCode) {
      return { ok: false, error: '请输入有效番号', triedProviders: [] };
    }

    const settings = this.repo.getSettings();
    const ctx = this.buildContext();
    const providerIds =
      providerId && providerId !== 'auto'
        ? [providerId]
        : settings.scraperOrder.length > 0
          ? settings.scraperOrder
          : ['javbus', 'javdb', 'custom'];

    const errors: string[] = [];
    const triedProviders: string[] = [];

    for (const id of providerIds) {
      const provider = this.providers.get(id);
      if (!provider) continue;
      triedProviders.push(id);
      try {
        const result = await provider.scrape(targetCode, ctx);
        if (result) {
          return {
            ok: true,
            metadata: {
              ...result,
              studio: this.repo.normalizeStudioName(result.studio) ?? result.studio,
            },
            triedProviders,
          };
        }
      } catch (err) {
        errors.push(`${provider.name}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    const errorMsg =
      errors.length > 0
        ? errors.join('；')
        : providerId && providerId !== 'auto'
          ? `未在 ${this.providers.get(providerId)?.name ?? providerId} 中找到番号 ${targetCode}`
          : `未在已启用的数据源中匹配到番号 ${targetCode}`;

    return { ok: false, error: errorMsg, triedProviders };
  }

  async searchJavDbCandidates(query: string) {
    const trimmed = query.trim();
    if (!trimmed) return { ok: false as const, error: '请输入搜索关键词或番号', items: [] };
    const provider = this.providers.get('javdb');
    if (!(provider instanceof JavDbProvider)) {
      return { ok: false as const, error: 'JavDB 数据源未启用', items: [] };
    }
    try {
      const items = await provider.searchCandidates(trimmed, this.buildContext());
      return { ok: true as const, items };
    } catch (err) {
      return {
        ok: false as const,
        error: err instanceof Error ? err.message : String(err),
        items: [],
      };
    }
  }

  /**
   * Commit user-confirmed preview metadata to a movie (downloading artwork and syncing actor avatars).
   */
  async applyScrapedMetadata(
    movieId: string,
    metadata: ScrapedMetadata,
  ): Promise<{ ok: boolean; error?: string }> {
    const movie = this.repo.getMovie(movieId);
    if (!movie) return { ok: false, error: '影片不存在' };

    const ctx = this.buildContext();
    const normalizedCode = (metadata.code || movie.code).trim().toUpperCase();
    const artwork = await this.cacheArtwork(movieId, { ...metadata, code: normalizedCode }, ctx);

    this.repo.updateMovieMetadata(movieId, {
      code: normalizedCode,
      title: metadata.title || normalizedCode,
      originalTitle: metadata.originalTitle ?? null,
      plot: metadata.plot ?? null,
      studio: this.repo.normalizeStudioName(metadata.studio),
      label: metadata.label ?? null,
      series: metadata.series ?? null,
      director: metadata.director ?? null,
      releaseDate: metadata.releaseDate ?? null,
      year: metadata.year ?? null,
      durationSec: metadata.durationSec ?? undefined,
      ...(metadata.communityRating != null && metadata.communityRating > 0
        ? {
            communityRating: metadata.communityRating,
            communityRatingCount: metadata.communityRatingCount ?? null,
          }
        : {}),
      posterPath: artwork.posterPath ?? undefined,
      fanartPath: artwork.fanartPath ?? undefined,
      extrafanart: artwork.extrafanart,
      actors: Array.isArray(metadata.actors) ? metadata.actors : [],
      actorGenders: metadata.actorGenders,
      scrapedTags: Array.isArray(metadata.tags) ? metadata.tags : [],
      scrapeStatus: 'done',
      scrapeSource: metadata.source || 'manual',
      scrapeUrl: metadata.sourceUrl ?? null,
      scrapeError: null,
    });

    if (this.avatarService && Array.isArray(metadata.actors) && metadata.actors.length > 0) {
      void this.avatarService.syncActorsForMovie(metadata.actors, metadata.actorAvatars, metadata.referer);
    }

    this.pushLog(normalizedCode, 'ok', `已确认应用来自 ${metadata.source || '手动选择'} 的刮削资料`);
    return { ok: true };
  }

  async testProvider(
    providerId: string,
    override?: { baseUrl?: string; cookie?: string; proxyEnabled?: boolean; proxyUrl?: string },
  ): Promise<{ ok: boolean; status?: number; latencyMs: number; message: string }> {
    const settings = this.repo.getSettings();
    const proxyEnabled = override?.proxyEnabled ?? settings.proxyEnabled;
    const proxyUrl = override?.proxyUrl ?? settings.proxyUrl;
    const started = Date.now();

    try {
      if (providerId === 'javbus') {
        const base = (override?.baseUrl?.trim() || settings.javbusBaseUrl || 'https://www.javbus.com').replace(/\/+$/, '');
        const rawCookie = (override?.cookie ?? settings.javbusCookie ?? '').trim();
        const cookie = rawCookie
          ? /\bexistmag=/i.test(rawCookie)
            ? rawCookie
            : `${rawCookie}; existmag=all`
          : 'existmag=all';
        const res = await fetchText(`${base}/`, {
          proxyEnabled,
          proxyUrl,
          timeoutMs: 10000,
          headers: { Referer: `${base}/`, Cookie: cookie },
        });
        const latencyMs = Date.now() - started;
        if (looksLikeAntiBotPage(res.status, res.body)) {
          return { ok: false, status: res.status, latencyMs, message: '触发反爬或访问限制，请检查代理或更换备用域名' };
        }
        return res.status >= 200 && res.status < 400
          ? { ok: true, status: res.status, latencyMs, message: `连通正常 (${latencyMs}ms)` }
          : { ok: false, status: res.status, latencyMs, message: `HTTP ${res.status}` };
      }

      if (providerId === 'javdb') {
        const base = (override?.baseUrl?.trim() || settings.javdbBaseUrl || 'https://javdb.com').replace(/\/+$/, '');
        const rawCookie = (override?.cookie ?? settings.javdbCookie ?? '').trim();
        const cookieHeader = rawCookie
          ? [
              rawCookie,
              /\bover18=/i.test(rawCookie) ? '' : 'over18=1',
              /\blocale=/i.test(rawCookie) ? '' : 'locale=zh',
            ]
              .filter(Boolean)
              .join('; ')
          : 'over18=1; locale=zh';
        const res = await fetchText(`${base}/`, {
          proxyEnabled,
          proxyUrl,
          timeoutMs: 12000,
          headers: { Referer: `${base}/`, Cookie: cookieHeader },
        });
        const latencyMs = Date.now() - started;
        if (looksLikeAntiBotPage(res.status, res.body)) {
          return {
            ok: false,
            status: res.status,
            latencyMs,
            message: '触发 Cloudflare / 访问限制，请检查代理节点、更换镜像域名或填写有效 Cookie',
          };
        }
        return res.status >= 200 && res.status < 400
          ? { ok: true, status: res.status, latencyMs, message: `连通正常 (${latencyMs}ms)` }
          : { ok: false, status: res.status, latencyMs, message: `HTTP ${res.status}` };
      }

      if (providerId === 'custom') {
        const rawUrl = override?.baseUrl?.trim() || settings.customScraperUrl?.trim();
        if (!rawUrl) {
          return { ok: false, latencyMs: 0, message: '请先填写自定义 JSON API 地址' };
        }
        const testUrl = rawUrl.includes('{code}') ? rawUrl.replace(/\{code\}/g, 'TEST-001') : rawUrl;
        const res = await fetchText(testUrl, { proxyEnabled, proxyUrl, timeoutMs: 10000 });
        const latencyMs = Date.now() - started;
        return res.status >= 200 && res.status < 500
          ? { ok: true, status: res.status, latencyMs, message: `接口可达 (HTTP ${res.status}, ${latencyMs}ms)` }
          : { ok: false, status: res.status, latencyMs, message: `接口返回 HTTP ${res.status}` };
      }

      return { ok: false, latencyMs: 0, message: '未知数据源' };
    } catch (err) {
      return {
        ok: false,
        latencyMs: Date.now() - started,
        message: `连接失败：${err instanceof Error ? err.message : String(err)}`,
      };
    }
  }

  async fetchPreviewImage(
    imageUrl: string,
    source?: string,
  ): Promise<{ contentType: string; data: Buffer } | null> {
    let parsed: URL;
    try {
      parsed = new URL(imageUrl);
    } catch {
      return null;
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;

    const settings = this.repo.getSettings();
    const referer =
      source === 'javdb'
        ? `${(settings.javdbBaseUrl || 'https://javdb.com').replace(/\/+$/, '')}/`
        : source === 'javbus'
          ? `${(settings.javbusBaseUrl || 'https://www.javbus.com').replace(/\/+$/, '')}/`
          : undefined;

    const opts = {
      proxyEnabled: settings.proxyEnabled,
      proxyUrl: settings.proxyUrl,
      headers: referer ? { Referer: referer } : undefined,
      timeoutMs: 15000,
    };

    return fetchBinaryBuffer(imageUrl, opts);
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

  private async executeScrape(
    movieId: string,
    code: string,
    providerId?: string,
  ): Promise<{ ok: boolean; error?: string }> {
    const settings = this.repo.getSettings();
    this.repo.updateMovieMetadata(movieId, { scrapeStatus: 'scraping', scrapeError: null });

    const ctx = this.buildContext();
    const providerIds =
      providerId && providerId !== 'auto' ? [providerId] : settings.scraperOrder;

    const errors: string[] = [];
    let metadata: ScrapedMetadata | null = null;

    for (const id of providerIds) {
      const provider = this.providers.get(id);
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
        studio: this.repo.normalizeStudioName(metadata.studio),
        label: metadata.label ?? null,
        series: metadata.series ?? null,
        director: metadata.director ?? null,
        releaseDate: metadata.releaseDate ?? null,
        year: metadata.year ?? null,
        durationSec: metadata.durationSec ?? undefined,
        ...(metadata.communityRating != null && metadata.communityRating > 0
          ? {
              communityRating: metadata.communityRating,
              communityRatingCount: metadata.communityRatingCount ?? null,
            }
          : {}),
        posterPath: artwork.posterPath ?? undefined,
        fanartPath: artwork.fanartPath ?? undefined,
        extrafanart: artwork.extrafanart,
        actors: metadata.actors,
        actorGenders: metadata.actorGenders,
        scrapedTags: metadata.tags,
        scrapeStatus: 'done',
        scrapeSource: metadata.source,
        scrapeUrl: metadata.sourceUrl ?? null,
        scrapeError: null,
      });

      if (this.avatarService && metadata.actors.length > 0) {
        void this.avatarService.syncActorsForMovie(metadata.actors, metadata.actorAvatars, metadata.referer);
      }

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
    const downloader = downloadBinaryFile;

    let fanartPath: string | null = null;
    let posterPath: string | null = null;
    const extrafanart: string[] = [];

    if (metadata.fanartUrl) {
      const targetName = `${prefix}.jpg`;
      const ok = await downloader(metadata.fanartUrl, path.join(this.paths.fanartDir, targetName), dlOpts);
      if (ok) fanartPath = `fanart/${targetName}`;
    }

    if (metadata.posterUrl && metadata.posterUrl !== metadata.fanartUrl) {
      const targetName = `${prefix}.jpg`;
      const ok = await downloader(metadata.posterUrl, path.join(this.paths.postersDir, targetName), dlOpts);
      if (ok) posterPath = `posters/${targetName}`;
    }

    if (!posterPath && fanartPath) posterPath = fanartPath;
    if (!fanartPath && posterPath) fanartPath = posterPath;

    const maxExtras = Math.min(metadata.extrafanartUrls.length, 8);
    for (let i = 0; i < maxExtras; i++) {
      const url = metadata.extrafanartUrls[i];
      const targetName = `${prefix}-${i + 1}.jpg`;
      const ok = await downloader(url, path.join(this.paths.extrafanartDir, targetName), dlOpts);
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
