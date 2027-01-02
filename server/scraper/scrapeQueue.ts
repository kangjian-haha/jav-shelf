import path from 'node:path';
import fs from 'node:fs';
import type { LibraryRepository } from '../db/repository.js';
import type { AppPaths } from '../utils/paths.js';
import { sanitizeFilename } from '../utils/paths.js';
import { captureVideoThumbnail } from '../scanner/ffprobe.js';
import {
  downloadImageWithFallback,
  fetchImageWithFallback,
  fetchText,
  looksLikeAntiBotPage,
} from './httpClient.js';
import { assertSafeRemoteUrl, isCookieAllowedForUrl } from '../utils/urlSecurity.js';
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
  private readonly queue = new Set<string>();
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
      queuedCount: this.queue.size,
      completedCount: this.completedCount,
      failedCount: this.failedCount,
      recentLogs: [...this.recentLogs],
    };
  }

  enqueue(movieIds: string[]): number {
    const ids = [...new Set(movieIds)].filter((id) => id !== this.currentMovieId && !this.queue.has(id));
    if (!ids.length) return 0;
    const added = this.repo.markMoviesQueued(ids);
    for (const id of added) this.queue.add(id);
    if (!this.running && this.queue.size) void this.processLoop();
    return added.length;
  }

  enqueuePending(includeFailed = false): number {
    const ids = this.repo.getPendingScrapeMovieIds(includeFailed);
    return this.enqueue(ids);
  }

  stop(): void {
    this.stopRequested = true;
    this.queue.clear();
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

    const requestedStills = Array.isArray(metadata.extrafanartUrls) ? metadata.extrafanartUrls.length : 0;
    const extrafanartPatch =
      artwork.extrafanart.length > 0
        ? artwork.extrafanart
        : requestedStills === 0
          ? []
          : undefined;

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
      extrafanart: extrafanartPatch,
      actors: Array.isArray(metadata.actors) ? metadata.actors : [],
      actorGenders: metadata.actorGenders,
      actorUrls: metadata.actorUrls,
      scrapedTags: Array.isArray(metadata.tags) ? metadata.tags : [],
      scrapeStatus: 'done',
      scrapeSource: metadata.source || 'manual',
      scrapeUrl: metadata.sourceUrl ?? null,
      scrapeError: null,
    });

    if (this.avatarService && Array.isArray(metadata.actors) && metadata.actors.length > 0) {
      void this.avatarService
        .syncActorsForMovie(metadata.actors, metadata.actorAvatars, metadata.referer)
        .catch(() => {});
    }

    const detailParts: string[] = [];
    if (artwork.fanartPath || artwork.posterPath) detailParts.push('封面');
    if (artwork.extrafanart.length > 0) detailParts.push(`${artwork.extrafanart.length} 张剧照`);
    else if (requestedStills > 0 && artwork.stillError) detailParts.push(`剧照下载失败: ${artwork.stillError}`);
    const suffix = detailParts.length > 0 ? `（${detailParts.join(' + ')}）` : '';
    this.pushLog(normalizedCode, 'ok', `已确认应用来自 ${metadata.source || '手动选择'} 的刮削资料${suffix}`);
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
        const savedBase = (settings.javbusBaseUrl || 'https://www.javbus.com').replace(/\/+$/, '');
        const base = (override?.baseUrl?.trim() || savedBase).replace(/\/+$/, '');
        await assertSafeRemoteUrl(`${base}/`, { skipDnsLookup: Boolean(proxyEnabled && proxyUrl?.trim()) });
        const canReuseSavedCookie = override?.cookie !== undefined || isCookieAllowedForUrl(`${base}/`, [savedBase]);
        const rawCookie = (override?.cookie ?? (canReuseSavedCookie ? settings.javbusCookie : '') ?? '').trim();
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
        const savedBase = (settings.javdbBaseUrl || 'https://javdb.com').replace(/\/+$/, '');
        const base = (override?.baseUrl?.trim() || savedBase).replace(/\/+$/, '');
        await assertSafeRemoteUrl(`${base}/`, { skipDnsLookup: Boolean(proxyEnabled && proxyUrl?.trim()) });
        const canReuseSavedCookie = override?.cookie !== undefined || isCookieAllowedForUrl(`${base}/`, [savedBase]);
        const rawCookie = (override?.cookie ?? (canReuseSavedCookie ? settings.javdbCookie : '') ?? '').trim();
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
    fallbackUrl?: string,
  ): Promise<{ contentType: string; data: Buffer } | null> {
    let parsed: URL;
    try {
      parsed = new URL(imageUrl);
    } catch {
      return null;
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;

    const settings = this.repo.getSettings();
    const normalizeSiteBase = (raw: string | undefined, fallbackBase: string) => {
      const trimmed = raw?.trim() || fallbackBase;
      const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
      return `${withProto.replace(/\/+$/, '')}/`;
    };
    const referer =
      source === 'javdb'
        ? normalizeSiteBase(settings.javdbBaseUrl, 'https://javdb.com')
        : source === 'javbus'
          ? normalizeSiteBase(settings.javbusBaseUrl, 'https://www.javbus.com')
          : undefined;
    const cookieAllowedBases =
      source === 'javdb'
        ? [settings.javdbBaseUrl || 'https://javdb.com']
        : source === 'javbus'
          ? [settings.javbusBaseUrl || 'https://www.javbus.com']
          : [];
    const cookie =
      source === 'javdb'
        ? settings.javdbCookie
        : source === 'javbus'
          ? settings.javbusCookie
          : undefined;

    const urls = [imageUrl];
    if (fallbackUrl && /^https?:\/\//i.test(fallbackUrl.trim())) {
      urls.push(fallbackUrl.trim());
    }

    const fetched = await fetchImageWithFallback(urls, {
      proxyEnabled: settings.proxyEnabled,
      proxyUrl: settings.proxyUrl,
      headers: referer ? { Referer: referer } : undefined,
      cookie,
      cookieAllowedBases,
      blockPrivateNetwork: true,
      timeoutMs: 15000,
      minBytes: 100,
    });

    if (!fetched.ok) return null;
    return { contentType: fetched.contentType, data: fetched.data };
  }

  private async processLoop(): Promise<void> {
    if (this.running) return;
    this.running = true;
    this.stopRequested = false;

    try {
      while (this.queue.size > 0 && !this.stopRequested) {
        const movieId = this.queue.values().next().value!;
        this.queue.delete(movieId);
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
        if (this.queue.size > 0 && !this.stopRequested) {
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
      const requestedStills = Array.isArray(metadata.extrafanartUrls) ? metadata.extrafanartUrls.length : 0;
      const extrafanartPatch =
        artwork.extrafanart.length > 0
          ? artwork.extrafanart
          : requestedStills === 0
            ? []
            : undefined;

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
        extrafanart: extrafanartPatch,
        actors: metadata.actors,
        actorGenders: metadata.actorGenders,
        actorUrls: metadata.actorUrls,
        scrapedTags: metadata.tags,
        scrapeStatus: 'done',
        scrapeSource: metadata.source,
        scrapeUrl: metadata.sourceUrl ?? null,
        scrapeError: null,
      });

      if (this.avatarService && metadata.actors.length > 0) {
        void this.avatarService
          .syncActorsForMovie(metadata.actors, metadata.actorAvatars, metadata.referer)
          .catch(() => {});
      }

      const detailParts: string[] = [];
      if (artwork.fanartPath || artwork.posterPath) detailParts.push('封面');
      if (artwork.extrafanart.length > 0) detailParts.push(`${artwork.extrafanart.length} 张剧照`);
      else if (requestedStills > 0 && artwork.stillError) detailParts.push(`剧照下载失败: ${artwork.stillError}`);
      const suffix = detailParts.length > 0 ? `（${detailParts.join(' + ')}）` : '';
      this.pushLog(code, 'ok', `已从 ${metadata.source} 刮削完成${suffix}`);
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
    ctx: ScraperContext,
  ): Promise<{
    posterPath: string | null;
    fanartPath: string | null;
    extrafanart: string[];
    stillError?: string;
  }> {
    const stamp = Date.now();
    const prefix = sanitizeFilename(`${metadata.code}-${movieId.slice(0, 8)}-${stamp}`);
    const referer = metadata.sourceUrl || metadata.referer;
    const headers = referer ? { Referer: referer } : undefined;
    const cookie =
      metadata.source === 'javdb'
        ? ctx.javdbCookie
        : metadata.source === 'javbus'
          ? ctx.javbusCookie
          : undefined;
    const dlOpts = { proxyEnabled: ctx.proxyEnabled, proxyUrl: ctx.proxyUrl, headers, cookie };

    fs.mkdirSync(this.paths.fanartDir, { recursive: true });
    fs.mkdirSync(this.paths.postersDir, { recursive: true });
    fs.mkdirSync(this.paths.extrafanartDir, { recursive: true });

    let fanartPath: string | null = null;
    let posterPath: string | null = null;

    if (metadata.fanartUrl) {
      const res = await downloadImageWithFallback(
        [metadata.fanartUrl],
        path.join(this.paths.fanartDir, prefix),
        dlOpts,
      );
      if (res.ok) fanartPath = `fanart/${prefix}${res.ext}`;
    }

    if (metadata.posterUrl && metadata.posterUrl !== metadata.fanartUrl) {
      const res = await downloadImageWithFallback(
        [metadata.posterUrl],
        path.join(this.paths.postersDir, prefix),
        dlOpts,
      );
      if (res.ok) posterPath = `posters/${prefix}${res.ext}`;
    }

    if (!posterPath && fanartPath) posterPath = fanartPath;
    if (!fanartPath && posterPath) fanartPath = posterPath;

    const rawExtras = Array.isArray(metadata.extrafanartUrls) ? metadata.extrafanartUrls : [];
    const maxExtras = Math.min(rawExtras.length, 8);
    const results: (string | null)[] = new Array(maxExtras).fill(null);
    let stillError: string | undefined;

    if (maxExtras > 0) {
      const queue = Array.from({ length: maxExtras }, (_, i) => i);
      const workerCount = Math.min(3, maxExtras);
      const worker = async () => {
        while (queue.length > 0) {
          const i = queue.shift()!;
          const url = rawExtras[i];
          const fallback = metadata.extrafanartFallbacks?.[url];
          const candidates = fallback ? [url, fallback] : [url];
          const baseName = `${prefix}-${i + 1}`;
          const res = await downloadImageWithFallback(
            candidates,
            path.join(this.paths.extrafanartDir, baseName),
            dlOpts,
          );
          if (res.ok) {
            results[i] = `extrafanart/${baseName}${res.ext}`;
          } else {
            stillError = res.error;
          }
        }
      };
      await Promise.all(Array.from({ length: workerCount }, () => worker()));
    }

    const extrafanart = results.filter((p): p is string => Boolean(p));
    return { posterPath, fanartPath, extrafanart, stillError };
  }

  private async tryThumbnailFallback(movieId: string): Promise<boolean> {
    const settings = this.repo.getMediaSettings();
    if (!settings.autoThumbnailFallback) return false;

    const movie = this.repo.getMovie(movieId);
    if (!movie || !movie.driveOnline || movie.posterPath || movie.files.length === 0) return false;

    const firstFile = movie.files[0];
    const absPath = path.join(firstFile.driveRootPath, firstFile.relativePath);
    if (!fs.existsSync(absPath)) return false;

    const thumbName = `${sanitizeFilename(movieId)}.jpg`;
    const ok = await captureVideoThumbnail(absPath, path.join(this.paths.thumbsDir, thumbName), settings.ffmpegPath)
      .finally(this.repo.trackMediaTool(settings.ffmpegPath, '截帧'));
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
