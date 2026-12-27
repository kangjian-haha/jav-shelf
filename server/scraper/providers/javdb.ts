import * as cheerio from 'cheerio';
import { fetchText, looksLikeAntiBotPage } from '../httpClient.js';
import type { ScrapedMetadata, ScraperContext, ScraperProvider } from '../types.js';

const DEFAULT_BASE_URL = 'https://javdb.com';

export class JavDbProvider implements ScraperProvider {
  readonly id = 'javdb';
  readonly name = 'JavDB';

  async scrape(code: string, ctx: ScraperContext): Promise<ScrapedMetadata | null> {
    const baseUrl = (ctx.javdbBaseUrl?.trim() || DEFAULT_BASE_URL).replace(/\/+$/, '');
    const normalized = code.trim().toUpperCase();
    const searchUrl = `${baseUrl}/search?q=${encodeURIComponent(normalized)}&f=all`;
    const fetcher = ctx.javdbFetchText ?? fetchText;
    const useElectronSession = Boolean(ctx.javdbFetchText);
    const blockedHint = useElectronSession
      ? 'JavDB 触发访问限制或登录已过期，请在「设置 / 刮削中心」点击「打开 JavDB 登录窗口」手动完成后重试'
      : 'JavDB 触发访问限制，请在 Electron 桌面端打开 JavDB 登录窗口后重试';

    const userCookie = ctx.javdbCookie?.trim() || '';
    const cookieHeader = userCookie
      ? [
          userCookie,
          /\bover18=/i.test(userCookie) ? '' : 'over18=1',
          /\blocale=/i.test(userCookie) ? '' : 'locale=zh',
        ]
          .filter(Boolean)
          .join('; ')
      : 'over18=1; locale=zh';

    const searchHeaders: Record<string, string> = { Referer: `${baseUrl}/` };
    if (!useElectronSession || userCookie) {
      searchHeaders.Cookie = cookieHeader;
    }

    const searchRes = await fetcher(searchUrl, {
      proxyEnabled: ctx.proxyEnabled,
      proxyUrl: ctx.proxyUrl,
      headers: searchHeaders,
    });

    if (looksLikeAntiBotPage(searchRes.status, searchRes.body)) {
      throw new Error(blockedHint);
    }
    if (searchRes.status !== 200) return null;

    const $search = cheerio.load(searchRes.body);
    let detailHref: string | null = null;
    $search('.movie-list .item a.box').each((_, el) => {
      if (detailHref) return;
      const uid = $search(el).find('.video-title strong').first().text().trim().toUpperCase();
      if (uid === normalized || uid.replace(/-/g, '') === normalized.replace(/-/g, '')) {
        detailHref = $search(el).attr('href') || null;
      }
    });

    if (!detailHref) return null;
    const detailUrl = new URL(detailHref, baseUrl).toString();

    const detailHeaders: Record<string, string> = { Referer: searchUrl };
    if (!useElectronSession || userCookie) {
      detailHeaders.Cookie = cookieHeader;
    }

    const detailRes = await fetcher(detailUrl, {
      proxyEnabled: ctx.proxyEnabled,
      proxyUrl: ctx.proxyUrl,
      headers: detailHeaders,
    });

    if (looksLikeAntiBotPage(detailRes.status, detailRes.body)) {
      throw new Error(blockedHint);
    }
    if (detailRes.status !== 200) return null;

    const $ = cheerio.load(detailRes.body);
    const titleRaw = $('.current-title').first().text().trim() || $('h2.title').first().text().trim();
    if (!titleRaw) return null;

    const fanartUrl = $('.video-cover').first().attr('src') || $('.column-video-cover img').first().attr('src') || null;

    let releaseDate: string | null = null;
    let durationSec: number | null = null;
    let director: string | null = null;
    let studio: string | null = null;
    let label: string | null = null;
    let series: string | null = null;
    const tags: string[] = [];
    const actors: string[] = [];

    $('.movie-panel-info .panel-block').each((_, el) => {
      const labelText = $(el).find('strong').first().text().trim();
      const valueEl = $(el).find('.value');
      const valueText = valueEl.text().trim();

      if (labelText.includes('日期')) {
        const m = valueText.match(/(\d{4}-\d{2}-\d{2})/);
        if (m) releaseDate = m[1];
      } else if (labelText.includes('時長') || labelText.includes('时长')) {
        const m = valueText.match(/(\d+)/);
        if (m) durationSec = Number.parseInt(m[1], 10) * 60;
      } else if (labelText.includes('導演') || labelText.includes('导演')) {
        director = valueEl.find('a').first().text().trim() || null;
      } else if (labelText.includes('片商')) {
        studio = valueEl.find('a').first().text().trim() || null;
      } else if (labelText.includes('發行') || labelText.includes('发行')) {
        label = valueEl.find('a').first().text().trim() || null;
      } else if (labelText.includes('系列')) {
        series = valueEl.find('a').first().text().trim() || null;
      } else if (labelText.includes('類別') || labelText.includes('类别')) {
        valueEl.find('a').each((__, a) => {
          const t = $(a).text().trim();
          if (t && !tags.includes(t)) tags.push(t);
        });
      } else if (labelText.includes('演員') || labelText.includes('演员')) {
        valueEl.find('a').each((__, a) => {
          const name = $(a).text().trim();
          if (name && !actors.includes(name)) actors.push(name);
        });
      }
    });

    const extrafanartUrls: string[] = [];
    $('.preview-images a.tile-item').each((_, el) => {
      const href = $(el).attr('href');
      if (href && href.startsWith('http') && !extrafanartUrls.includes(href)) {
        extrafanartUrls.push(href);
      }
    });

    const finalReleaseDate = releaseDate as string | null;
    const year = finalReleaseDate ? Number.parseInt(finalReleaseDate.slice(0, 4), 10) : null;

    return {
      source: this.id,
      code: normalized,
      title: titleRaw,
      originalTitle: titleRaw,
      studio,
      label,
      series,
      director,
      releaseDate,
      year: year && Number.isFinite(year) ? year : null,
      durationSec,
      posterUrl: fanartUrl,
      fanartUrl,
      extrafanartUrls: extrafanartUrls.slice(0, 12),
      actors,
      tags,
      referer: `${baseUrl}/`,
    };
  }
}
