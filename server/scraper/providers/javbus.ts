import * as cheerio from 'cheerio';
import { fetchText, looksLikeAntiBotPage } from '../httpClient.js';
import type { ScrapedMetadata, ScraperContext, ScraperProvider } from '../types.js';

const DEFAULT_BASE_URL = 'https://www.javbus.com';

export class JavBusProvider implements ScraperProvider {
  readonly id = 'javbus';
  readonly name = 'JavBus';

  async scrape(code: string, ctx: ScraperContext): Promise<ScrapedMetadata | null> {
    const baseUrl = (ctx.javbusBaseUrl?.trim() || DEFAULT_BASE_URL).replace(/\/+$/, '');
    const normalized = code.trim().toUpperCase();
    const url = `${baseUrl}/${encodeURIComponent(normalized)}`;

    const userCookie = ctx.javbusCookie?.trim() || '';
    const cookieParts = [userCookie];
    if (!/\bexistmag=/i.test(userCookie)) cookieParts.push('existmag=all');
    if (!/\bage=/i.test(userCookie)) cookieParts.push('age=verified');
    if (!/\bdv=/i.test(userCookie)) cookieParts.push('dv=1');
    const cookieHeader = cookieParts.filter(Boolean).join('; ');

    const res = await fetchText(url, {
      proxyEnabled: ctx.proxyEnabled,
      proxyUrl: ctx.proxyUrl,
      headers: {
        Referer: `${baseUrl}/`,
        Cookie: cookieHeader,
      },
    });

    if (looksLikeAntiBotPage(res.status, res.body)) {
      throw new Error('JavBus 触发访问限制，已自动跳过');
    }
    if (res.status !== 200) {
      return null;
    }

    const $ = cheerio.load(res.body);
    const titleRaw = $('h3').first().text().trim();
    if (!titleRaw) return null;

    const fanartSrc = $('.bigImage').first().attr('href') || $('.bigImage img').first().attr('src') || null;
    const fanartUrl = fanartSrc ? resolveUrl(fanartSrc, baseUrl) : null;

    // Keep the full high-res cover instead of downgrading to JavBus's 147x200 /thumb/ image.
    // Portrait views smartly crop the right half (front cover) at full resolution.
    const posterUrl = fanartUrl;

    let releaseDate: string | null = null;
    let durationSec: number | null = null;
    let director: string | null = null;
    let studio: string | null = null;
    let label: string | null = null;
    let series: string | null = null;
    const tags: string[] = [];
    const actors: string[] = [];
    const actorAvatars: Record<string, string> = {};
    const actorUrls: Record<string, { javbusUrl?: string }> = {};

    const recordStarUrl = (name: string, rawHref: string | undefined) => {
      const href = rawHref?.trim();
      if (!name || !href || !/\/star\/[^/?#]+/i.test(href)) return;
      const resolved = resolveUrl(href, baseUrl);
      if (/^https?:\/\//i.test(resolved)) {
        actorUrls[name] = { javbusUrl: resolved };
      }
    };

    $('.info p').each((_, el) => {
      const text = $(el).text().trim();
      const header = $(el).find('.header').text().trim();

      if (header.includes('發行日期') || header.includes('发行日期') || header.includes('Release')) {
        const m = text.match(/(\d{4}-\d{2}-\d{2})/);
        if (m) releaseDate = m[1];
      } else if (header.includes('長度') || header.includes('长度') || header.includes('Length')) {
        const m = text.match(/(\d+)/);
        if (m) durationSec = Number.parseInt(m[1], 10) * 60;
      } else if (header.includes('導演') || header.includes('导演') || header.includes('Director')) {
        director = $(el).find('a').first().text().trim() || null;
      } else if (header.includes('製作商') || header.includes('制作商') || header.includes('Studio')) {
        studio = $(el).find('a').first().text().trim() || null;
      } else if (header.includes('發行商') || header.includes('发行商') || header.includes('Label')) {
        label = $(el).find('a').first().text().trim() || null;
      } else if (header.includes('系列') || header.includes('Series')) {
        series = $(el).find('a').first().text().trim() || null;
      }
    });

    $('.avatar-box').each((_, el) => {
      const name = $(el).find('span').first().text().trim() || $(el).find('img').first().attr('title')?.trim() || '';
      const imgSrc = $(el).find('img').first().attr('src');
      const starHref = $(el).attr('href') || $(el).find('a[href*="/star/"]').first().attr('href');
      if (name) recordStarUrl(name, starHref);
      if (name && imgSrc && !imgSrc.includes('nowprinting')) {
        actorAvatars[name] = resolveUrl(imgSrc, baseUrl);
      }
    });

    $('.star-name a').each((_, el) => {
      const val = $(el).text().trim();
      if (val) {
        recordStarUrl(val, $(el).attr('href'));
        if (!actors.includes(val)) actors.push(val);
      }
    });

    // JavBus also wraps star links inside `.info .genre` with onmouseover="hoverdiv(...,'star_...')"
    // and href="/star/...". Collect only genuine genre links and exclude actor names.
    const actorNameSet = new Set(actors.map((a) => a.toLowerCase()));
    $('.info .genre a').each((_, el) => {
      const rawHref = $(el).attr('href') || '';
      const href = rawHref.toLowerCase();
      const parentOnMouseOver = ($(el).closest('.genre').attr('onmouseover') || '').toLowerCase();
      if (href.includes('/star/') || parentOnMouseOver.includes('star_')) {
        const starName = $(el).text().trim();
        if (starName) {
          recordStarUrl(starName, rawHref);
          if (!actors.includes(starName)) {
            actors.push(starName);
            actorNameSet.add(starName.toLowerCase());
          }
        }
        return;
      }
      if (href && !href.includes('/genre/')) return;
      const val = $(el).text().trim();
      if (val && !actorNameSet.has(val.toLowerCase()) && !tags.includes(val)) {
        tags.push(val);
      }
    });

    const extrafanartUrls: string[] = [];
    $('#sample-waterfall a.sample-box').each((_, el) => {
      const href = $(el).attr('href');
      if (href) {
        const resolved = resolveUrl(href, baseUrl);
        if (resolved && !extrafanartUrls.includes(resolved)) {
          extrafanartUrls.push(resolved);
        }
      }
    });

    const cleanTitle = titleRaw.replace(new RegExp(`^${escapeRegExp(normalized)}\\s*`, 'i'), '').trim() || titleRaw;
    const finalReleaseDate = releaseDate as string | null;
    const year = finalReleaseDate ? Number.parseInt(finalReleaseDate.slice(0, 4), 10) : null;

    const actorGenders: Record<string, 'female'> = {};
    for (const name of actors) {
      actorGenders[name] = 'female';
    }

    return {
      source: this.id,
      sourceUrl: url,
      code: normalized,
      title: cleanTitle,
      originalTitle: titleRaw,
      studio,
      label,
      series,
      director,
      releaseDate,
      year: year && Number.isFinite(year) ? year : null,
      durationSec,
      posterUrl,
      fanartUrl,
      extrafanartUrls: extrafanartUrls.slice(0, 12),
      actors,
      actorGenders,
      ...(Object.keys(actorUrls).length > 0 ? { actorUrls } : {}),
      actorAvatars,
      tags,
      referer: `${baseUrl}/`,
    };
  }
}

function resolveUrl(href: string, base: string): string {
  if (href.startsWith('http://') || href.startsWith('https://')) return href;
  if (href.startsWith('//')) return `https:${href}`;
  return new URL(href, base).toString();
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
