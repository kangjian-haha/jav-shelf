import fs from 'node:fs';
import path from 'node:path';
import * as cheerio from 'cheerio';
import type { AppSettings } from '../db/database.js';
import type { AppPaths } from '../utils/paths.js';
import { fetchBinaryBuffer, fetchText } from './httpClient.js';

export type KnownSiteId = 'javbus' | 'javdb' | 'wikipedia';

const CACHED_EXTS = ['.png', '.webp', '.svg', '.jpg', '.ico'];
const NEGATIVE_TTL_MS = 5 * 60 * 1000;

const inFlight = new Map<string, Promise<{ contentType: string; data: Buffer; cached: boolean; isFallback: boolean }>>();
const failedAt = new Map<string, number>();

export function detectImageMimeAndExt(
  buf: Buffer,
  headerContentType?: string,
): { mime: string; ext: string } | null {
  if (!buf || buf.length < 32) return null;

  // PNG: 89 50 4E 47
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return { mime: 'image/png', ext: '.png' };
  }
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { mime: 'image/jpeg', ext: '.jpg' };
  }
  // GIF: 47 49 46 38
  if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38) {
    return { mime: 'image/gif', ext: '.gif' };
  }
  // WEBP: RIFF....WEBP
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { mime: 'image/webp', ext: '.webp' };
  }
  // ICO: 00 00 01 00
  if (buf[0] === 0x00 && buf[1] === 0x00 && buf[2] === 0x01 && buf[3] === 0x00) {
    return { mime: 'image/x-icon', ext: '.ico' };
  }
  // SVG text check (must not be an HTML document)
  const head = buf.subarray(0, 512).toString('utf8').trimStart();
  if (/^(?:<\?xml[^>]*>\s*)?<svg[\s>]/i.test(head)) {
    return { mime: 'image/svg+xml', ext: '.svg' };
  }
  if (/^<!doctype\s+html|^<html/i.test(head)) {
    return null;
  }

  const ct = (headerContentType || '').toLowerCase();
  if (ct.includes('image/png')) return { mime: 'image/png', ext: '.png' };
  if (ct.includes('image/webp')) return { mime: 'image/webp', ext: '.webp' };
  if (ct.includes('image/jpeg') || ct.includes('image/jpg')) return { mime: 'image/jpeg', ext: '.jpg' };
  if (ct.includes('image/x-icon') || ct.includes('image/vnd.microsoft.icon')) {
    return { mime: 'image/x-icon', ext: '.ico' };
  }

  return null;
}

export function extToMime(ext: string): string {
  switch (ext.toLowerCase()) {
    case '.png':
      return 'image/png';
    case '.svg':
      return 'image/svg+xml';
    case '.webp':
      return 'image/webp';
    case '.ico':
      return 'image/x-icon';
    case '.gif':
      return 'image/gif';
    default:
      return 'image/jpeg';
  }
}

export function readCachedLogo(dir: string, slug: string): { contentType: string; data: Buffer } | null {
  for (const ext of CACHED_EXTS) {
    const filePath = path.join(dir, `${slug}${ext}`);
    if (fs.existsSync(filePath)) {
      try {
        const data = fs.readFileSync(filePath);
        if (data.length >= 32) {
          return { contentType: extToMime(ext), data };
        }
      } catch {
        // continue
      }
    }
  }
  return null;
}

export function clearCachedLogo(dir: string, slug: string): void {
  for (const ext of CACHED_EXTS) {
    const filePath = path.join(dir, `${slug}${ext}`);
    if (fs.existsSync(filePath)) {
      try {
        fs.unlinkSync(filePath);
      } catch {
        // ignore
      }
    }
  }
}

export function extractIconCandidatesFromHtml(html: string, baseUrl: string): string[] {
  const $ = cheerio.load(html);
  const scored: { url: string; priority: number }[] = [];
  const seen = new Set<string>();

  const push = (raw: string | undefined, priority: number) => {
    if (!raw) return;
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith('data:') || trimmed.startsWith('javascript:')) return;
    try {
      const abs = new URL(trimmed, baseUrl).toString();
      if (!/^https?:\/\//i.test(abs) || seen.has(abs)) return;
      seen.add(abs);
      scored.push({ url: abs, priority });
    } catch {
      // ignore invalid URL
    }
  };

  $('link[rel]').each((_, el) => {
    const rel = ($(el).attr('rel') || '').toLowerCase();
    const href = $(el).attr('href');
    const sizes = $(el).attr('sizes') || '';
    const sizeNum = Number.parseInt(sizes.split('x')[0] || '0', 10) || 0;

    if (rel.includes('apple-touch-icon')) {
      push(href, 100 + sizeNum);
    } else if (rel.includes('icon')) {
      const bonus = /\.svg(\?|$)/i.test(href || '') ? 80 : /\.png(\?|$)/i.test(href || '') ? 50 : 10;
      push(href, 40 + bonus + Math.min(sizeNum, 256));
    }
  });

  scored.sort((a, b) => b.priority - a.priority);
  return scored.map((s) => s.url);
}

export function buildSiteFallbackSvg(site: string): Buffer {
  let svg: string;
  if (site === 'javbus') {
    svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
      <defs>
        <linearGradient id="jb" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#f97316"/>
          <stop offset="100%" stop-color="#dc2626"/>
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="14" fill="url(#jb)"/>
      <text x="32" y="42" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-weight="900" font-size="27" fill="#ffffff" letter-spacing="-1">JB</text>
    </svg>`;
  } else if (site === 'javdb') {
    svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
      <defs>
        <linearGradient id="jd" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#3b82f6"/>
          <stop offset="100%" stop-color="#1d4ed8"/>
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="14" fill="url(#jd)"/>
      <text x="32" y="42" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-weight="900" font-size="26" fill="#ffffff" letter-spacing="-1">DB</text>
    </svg>`;
  } else {
    svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
      <rect width="64" height="64" rx="14" fill="#27272a"/>
      <text x="32" y="43" text-anchor="middle" font-family="Georgia,serif" font-weight="700" font-size="34" fill="#f4f4f5">W</text>
    </svg>`;
  }
  return Buffer.from(svg, 'utf8');
}

export async function getSiteLogo(
  rawSite: string,
  opts: {
    paths: AppPaths;
    settings: AppSettings;
    refresh?: boolean;
    offlineOnly?: boolean;
  },
): Promise<{ contentType: string; data: Buffer; cached: boolean; isFallback: boolean }> {
  const site = rawSite.trim().toLowerCase() as KnownSiteId;
  if (site !== 'javbus' && site !== 'javdb' && site !== 'wikipedia') {
    return {
      contentType: 'image/svg+xml',
      data: buildSiteFallbackSvg('wikipedia'),
      cached: false,
      isFallback: true,
    };
  }

  if (opts.refresh) {
    clearCachedLogo(opts.paths.brandsDir, site);
    failedAt.delete(site);
  } else {
    const cached = readCachedLogo(opts.paths.brandsDir, site);
    if (cached) {
      return { ...cached, cached: true, isFallback: false };
    }
  }

  if (opts.offlineOnly) {
    return {
      contentType: 'image/svg+xml',
      data: buildSiteFallbackSvg(site),
      cached: false,
      isFallback: true,
    };
  }

  const lastFail = failedAt.get(site);
  if (!opts.refresh && lastFail && Date.now() - lastFail < NEGATIVE_TTL_MS) {
    return {
      contentType: 'image/svg+xml',
      data: buildSiteFallbackSvg(site),
      cached: false,
      isFallback: true,
    };
  }

  const existingPromise = inFlight.get(site);
  if (existingPromise) return existingPromise;

  const task = (async () => {
    try {
      const baseUrl =
        site === 'javbus'
          ? (opts.settings.javbusBaseUrl?.trim() || 'https://www.javbus.com').replace(/\/+$/, '')
          : site === 'javdb'
            ? (opts.settings.javdbBaseUrl?.trim() || 'https://javdb.com').replace(/\/+$/, '')
            : 'https://ja.wikipedia.org';

      const headers: Record<string, string> = { Referer: `${baseUrl}/` };
      if (site === 'javdb' && opts.settings.javdbCookie?.trim()) {
        headers.Cookie = opts.settings.javdbCookie.trim();
      } else if (site === 'javbus' && opts.settings.javbusCookie?.trim()) {
        headers.Cookie = opts.settings.javbusCookie.trim();
      }

      const candidates: string[] = [];

      // 1. Inspect homepage HTML for apple-touch-icon / high-res favicon links
      try {
        const htmlRes = await fetchText(`${baseUrl}/`, {
          proxyEnabled: opts.settings.proxyEnabled,
          proxyUrl: opts.settings.proxyUrl,
          headers,
          timeoutMs: 7000,
        });
        if (htmlRes.status >= 200 && htmlRes.status < 400 && htmlRes.body) {
          candidates.push(...extractIconCandidatesFromHtml(htmlRes.body, `${baseUrl}/`));
        }
      } catch {
        // Fallback to direct favicon URLs below
      }

      // 2. Direct well-known paths as fallback
      if (site === 'javbus') {
        candidates.push(`${baseUrl}/favicon.ico`, `${baseUrl}/imgs/logo.png`);
      } else if (site === 'javdb') {
        candidates.push(
          `${baseUrl}/apple-touch-icon.png`,
          `${baseUrl}/favicon-32x32.png`,
          `${baseUrl}/favicon.ico`,
        );
      } else {
        candidates.push(
          'https://en.wikipedia.org/static/apple-touch/wikipedia.png',
          'https://en.wikipedia.org/static/favicon/wikipedia.ico',
        );
      }

      const uniqueCandidates = Array.from(new Set(candidates)).slice(0, 6);
      for (const url of uniqueCandidates) {
        const img = await fetchBinaryBuffer(url, {
          proxyEnabled: opts.settings.proxyEnabled,
          proxyUrl: opts.settings.proxyUrl,
          headers,
          timeoutMs: 7000,
        });
        if (!img) continue;
        const detected = detectImageMimeAndExt(img.data, img.contentType);
        if (!detected) continue;

        fs.mkdirSync(opts.paths.brandsDir, { recursive: true });
        clearCachedLogo(opts.paths.brandsDir, site);
        fs.writeFileSync(path.join(opts.paths.brandsDir, `${site}${detected.ext}`), img.data);
        failedAt.delete(site);
        return {
          contentType: detected.mime,
          data: img.data,
          cached: false,
          isFallback: false,
        };
      }

      failedAt.set(site, Date.now());
      return {
        contentType: 'image/svg+xml',
        data: buildSiteFallbackSvg(site),
        cached: false,
        isFallback: true,
      };
    } finally {
      inFlight.delete(site);
    }
  })();

  inFlight.set(site, task);
  return task;
}
