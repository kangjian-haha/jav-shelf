import * as cheerio from 'cheerio';
import { fetchText, looksLikeAntiBotPage } from '../httpClient.js';
import type { ActorGender, ScrapedMetadata, ScraperContext, ScraperProvider } from '../types.js';

const DEFAULT_BASE_URL = 'https://javdb.com';

export interface JavDbSearchCandidate {
  uid: string;
  title: string;
  href: string;
  coverUrl: string | null;
  releaseDate: string | null;
}

/**
 * Normalizes a JAV code for resilient comparison across hyphen, zero-padding,
 * underscore, and FC2-PPV vs FC2 formatting differences.
 */
export function normalizeJavDbCode(raw: string): string {
  const upper = raw.trim().toUpperCase();
  const fc2 = upper.match(/^FC2[-_\s]*(?:PPV[-_\s]*)?(\d{5,8})$/);
  if (fc2) {
    return `FC2-${fc2[1]}`;
  }

  const std = upper.match(/^([A-Z0-9]{2,8})[-_\s]+0*(\d+)$/);
  if (std) {
    return `${std[1]}-${std[2]}`;
  }

  return upper.replace(/[-_\s]+/g, '');
}

export function buildJavDbSearchQueries(code: string): string[] {
  const normalized = code.trim().toUpperCase();
  const queries: string[] = [normalized];

  // FC2-PPV-1234567 -> also try FC2-1234567 (JavDB indexes FC2 without PPV)
  const fc2 = normalized.match(/^FC2[-_\s]*(?:PPV[-_\s]*)?(\d{5,8})$/);
  if (fc2) {
    const shortFc2 = `FC2-${fc2[1]}`;
    if (!queries.includes(shortFc2)) queries.push(shortFc2);
    const fullFc2 = `FC2-PPV-${fc2[1]}`;
    if (!queries.includes(fullFc2)) queries.push(fullFc2);
  }

  return queries;
}

export function detectJavDbBlockReason(
  status: number,
  body: string,
  _useElectronSession = false,
): string | null {
  const cookieHint = '请在设置中配置可用代理、备用域名或填写浏览器 Cookie 后重试';

  if (looksLikeAntiBotPage(status, body)) {
    return `JavDB 触发 Cloudflare / 访问限制（HTTP ${status}），${cookieHint}`;
  }

  // Some JavDB restrictions return HTTP 200 with a warning/login page
  if (/<title[^>]*>[^<]*(?:Just a moment|Attention Required|Access denied|403 Forbidden)/i.test(body)) {
    return `JavDB 触发人机验证或访问限制，${cookieHint}`;
  }

  if (
    /由於版權限制|由于版权限制|禁止訪問|禁止访问|您所在的地區|您所在的地区/.test(body) &&
    !body.includes('movie-list') &&
    !body.includes('movie-panel-info')
  ) {
    return 'JavDB 当前节点 IP 受地区或版权限制，请切换代理节点（如新加坡/日本）或备用域名后重试';
  }

  if (
    /請求過於頻繁|请求过于频繁|Too Many Requests|暫時禁止|暂时禁止/i.test(body) &&
    !body.includes('movie-list') &&
    !body.includes('movie-panel-info')
  ) {
    return 'JavDB 请求频率过高被临时限流，请调大刮削请求间隔或稍后再试';
  }

  if (
    (/action="\/auth\/signin"|action="\/users\/sign_in"|name="user\[email\]"/i.test(body) ||
      /<title[^>]*>\s*(?:登入|登录|Sign\s*in|Login)\s*\|/i.test(body)) &&
    !body.includes('movie-list') &&
    !body.includes('movie-panel-info')
  ) {
    return `JavDB 游客搜索已达上限或需要登录账号（已跳转至登录页），请在设置中填写已登录的 JavDB Cookie 后重试`;
  }

  return null;
}

export function parseJavDbSearchHtml(html: string, baseUrl: string): JavDbSearchCandidate[] {
  const $ = cheerio.load(html);
  const items: JavDbSearchCandidate[] = [];

  $('.movie-list .item a.box').each((_, el) => {
    const href = $(el).attr('href')?.trim();
    if (!href) return;
    const uid = $(el).find('.video-title strong').first().text().trim().toUpperCase();
    const rawTitle = $(el).find('.video-title').first().text().replace(/\s+/g, ' ').trim();
    const title = uid ? rawTitle.replace(new RegExp(`^${escapeRegExp(uid)}\\s*`, 'i'), '').trim() || rawTitle : rawTitle;
    const imgSrc =
      $(el).find('.cover img').first().attr('data-src') ||
      $(el).find('.cover img').first().attr('src') ||
      $(el).find('img').first().attr('src') ||
      null;
    const metaText = $(el).find('.meta').first().text().trim();
    const dateMatch = metaText.match(/(\d{4}-\d{2}-\d{2})/);

    items.push({
      uid,
      title,
      href,
      coverUrl: imgSrc ? resolveUrl(imgSrc, baseUrl) : null,
      releaseDate: dateMatch ? dateMatch[1] : null,
    });
  });

  return items;
}

export function findBestJavDbCandidate(
  candidates: JavDbSearchCandidate[],
  targetCode: string,
): JavDbSearchCandidate | null {
  const targetExact = targetCode.trim().toUpperCase();
  const targetNorm = normalizeJavDbCode(targetCode);
  const targetFlat = targetExact.replace(/[-_\s]+/g, '');

  for (const item of candidates) {
    if (item.uid === targetExact) return item;
  }
  for (const item of candidates) {
    if (item.uid.replace(/[-_\s]+/g, '') === targetFlat) return item;
  }
  for (const item of candidates) {
    if (normalizeJavDbCode(item.uid) === targetNorm) return item;
  }

  return null;
}

export function parseJavDbScoreText(raw: string): { rating: number; count: number | null } | null {
  const text = String(raw || '').replace(/\s+/g, ' ').trim();
  if (!text) return null;

  const scoreMatch = text.match(/(\d(?:\.\d{1,2})?)\s*(?:分|,|，|\/|$|\s)/);
  if (!scoreMatch) return null;
  const rating = Number.parseFloat(scoreMatch[1]);
  if (!Number.isFinite(rating) || rating <= 0 || rating > 5) return null;

  const countMatch =
    text.match(/(?:由|by)\s*(\d[\d,]*)\s*(?:人|users?|votes?|評|评)/i) ||
    text.match(/(\d[\d,]*)\s*(?:人評價|人评价|users?)/i);
  let count: number | null = null;
  if (countMatch) {
    const parsed = Number.parseInt(countMatch[1].replace(/,/g, ''), 10);
    if (Number.isFinite(parsed) && parsed > 0) {
      count = parsed;
    }
  }

  return {
    rating: Math.round(rating * 100) / 100,
    count,
  };
}

function isPlaceholderText(text: string): boolean {
  const t = text.trim();
  return !t || /^(?:-|n\/a|暂无|暫無|無|无|未知)$/i.test(t);
}

function cleanJavDbTitle(rawTitle: string, canonicalCode: string): string {
  let title = rawTitle.replace(/\s+/g, ' ').trim();
  if (!title) return '';
  if (canonicalCode) {
    title = title
      .replace(new RegExp(`^${escapeRegExp(canonicalCode)}\\s*[-–—:]?\\s*`, 'i'), '')
      .trim();
  }
  return title || rawTitle.replace(/\s+/g, ' ').trim();
}

export function parseJavDbDetailHtml(
  html: string,
  fallbackCode: string,
  baseUrl: string,
): ScrapedMetadata | null {
  const $ = cheerio.load(html);

  const currentTitle =
    $('.title.is-4 .current-title').first().text().trim() ||
    $('h2.title .current-title').first().text().trim() ||
    $('.current-title').first().text().trim();
  const originTitle =
    $('.title.is-4 .origin-title').first().text().trim() ||
    $('h2.title .origin-title').first().text().trim() ||
    $('.origin-title').first().text().trim();

  let titleRaw = currentTitle || originTitle;
  if (!titleRaw) {
    const h2 = ($('.title.is-4').first().length ? $('.title.is-4').first() : $('h2.title').first()).clone();
    h2.find('.meta-link, .origin-title').remove();
    titleRaw = h2.text().replace(/\s+/g, ' ').trim();
  }
  if (!titleRaw) return null;

  const coverImg = $('.column-video-cover img.video-cover').first().length
    ? $('.column-video-cover img.video-cover').first()
    : $('.column-video-cover img').first().length
      ? $('.column-video-cover img').first()
      : $('img.video-cover').first().length
        ? $('img.video-cover').first()
        : $('.video-cover').first();
  const coverHref = coverImg.closest('a[href]').attr('href')?.trim() || '';
  const fanartSrc =
    (coverHref && /\.(jpe?g|png|webp|gif)(\?|$)/i.test(coverHref) ? coverHref : null) ||
    coverImg.attr('src')?.trim() ||
    coverImg.attr('data-src')?.trim() ||
    null;
  const fanartUrl = fanartSrc ? resolveUrl(fanartSrc, baseUrl) : null;

  let canonicalCode = fallbackCode.trim().toUpperCase();
  let releaseDate: string | null = null;
  let durationSec: number | null = null;
  let communityRating: number | null = null;
  let communityRatingCount: number | null = null;
  let director: string | null = null;
  let studio: string | null = null;
  let label: string | null = null;
  let series: string | null = null;
  const tags: string[] = [];
  const actors: string[] = [];
  const actorGenders: Record<string, ActorGender> = {};

  $('.movie-panel-info .panel-block').each((_, el) => {
    const labelText = $(el).find('strong').first().text().replace(/[:：\s]+/g, '').trim();
    const valueEl = $(el).find('.value');
    const valueText = valueEl.text().replace(/\s+/g, ' ').trim();
    if (!labelText || valueEl.length === 0) return;

    const pickLinkOrText = (): string | null => {
      const txt = valueEl.find('a').first().text().replace(/\s+/g, ' ').trim() || valueText;
      return isPlaceholderText(txt) ? null : txt;
    };

    if (/番號|番号|^ID$/i.test(labelText)) {
      const clipboardCode = $(el).find('[data-clipboard-text]').first().attr('data-clipboard-text')?.trim();
      const parsedCode =
        clipboardCode ||
        valueEl.find('span').first().text().trim() ||
        valueText.split(/\s+/)[0]?.trim();
      if (parsedCode && !isPlaceholderText(parsedCode)) {
        canonicalCode = parsedCode.trim().toUpperCase().replace(/[\s_]+/g, '-');
      }
    } else if (/日期|ReleasedDate/i.test(labelText)) {
      const m = valueText.match(/(\d{4}-\d{2}-\d{2})/);
      if (m) releaseDate = m[1];
    } else if (/時長|时长|Duration/i.test(labelText)) {
      const m = valueText.match(/(\d{1,4})/);
      if (m) {
        const mins = Number.parseInt(m[1], 10);
        if (Number.isFinite(mins) && mins > 0) durationSec = mins * 60;
      }
    } else if (/評分|评分|Rating/i.test(labelText)) {
      const parsedScore = parseJavDbScoreText(valueText);
      if (parsedScore) {
        communityRating = parsedScore.rating;
        communityRatingCount = parsedScore.count;
      }
    } else if (/導演|导演|Director/i.test(labelText)) {
      director = pickLinkOrText();
    } else if (/片商|製作|制作|賣家|卖家|Maker|Studio/i.test(labelText)) {
      studio = pickLinkOrText();
    } else if (/發行|发行|Publisher|Label/i.test(labelText)) {
      label = pickLinkOrText();
    } else if (/系列|Series/i.test(labelText)) {
      series = pickLinkOrText();
    } else if (/類別|类别|標籤|标签|Tags/i.test(labelText)) {
      valueEl.find('a').each((__, a) => {
        const t = $(a).text().replace(/\s+/g, ' ').trim();
        if (t && !isPlaceholderText(t) && !tags.includes(t)) tags.push(t);
      });
    } else if (/演員|演员|Actor/i.test(labelText)) {
      const femaleActors: string[] = [];
      const unknownActors: string[] = [];
      const maleActors: string[] = [];
      const seen = new Set<string>();

      valueEl.find('a').each((__, a) => {
        const $a = $(a);
        const name = $a.text().replace(/[♀♂\s]+/g, ' ').trim();
        if (!name || isPlaceholderText(name)) return;

        const nextEl = $a.next();
        const nextText = nextEl.text();
        const isFemale =
          $a.hasClass('actor-female') ||
          (nextEl.length > 0 && (nextEl.hasClass('female') || nextText.includes('♀')));
        const isMale =
          !isFemale &&
          ($a.hasClass('actor-male') ||
            (nextEl.length > 0 && (nextEl.hasClass('male') || nextText.includes('♂'))));

        const gender: ActorGender = isFemale ? 'female' : isMale ? 'male' : 'unknown';

        if (!actorGenders[name] || (actorGenders[name] === 'unknown' && gender !== 'unknown')) {
          actorGenders[name] = gender;
        }
        if (seen.has(name)) return;
        seen.add(name);

        if (gender === 'female') femaleActors.push(name);
        else if (gender === 'male') maleActors.push(name);
        else unknownActors.push(name);
      });

      for (const name of [...femaleActors, ...unknownActors, ...maleActors]) {
        if (!actors.includes(name)) actors.push(name);
      }
    }
  });

  const extrafanartUrls: string[] = [];
  $('.preview-images a.tile-item').each((_, el) => {
    const $el = $(el);
    if ($el.hasClass('preview-video')) return;
    const href = $el.attr('href')?.trim() || '';
    if (
      !href ||
      href.startsWith('#') ||
      href.startsWith('javascript:') ||
      /\.(mp4|m3u8|webm)(\?|$)/i.test(href)
    ) {
      return;
    }
    const img = $el.find('img').first();
    const rawStill =
      (/\.(jpe?g|png|webp|gif)(\?|$)/i.test(href) ? href : null) ||
      img.attr('data-src')?.trim() ||
      img.attr('src')?.trim() ||
      null;
    if (!rawStill) return;
    const resolved = resolveUrl(rawStill, baseUrl);
    if (resolved && !extrafanartUrls.includes(resolved)) {
      extrafanartUrls.push(resolved);
    }
  });

  const cleanTitle = cleanJavDbTitle(titleRaw, canonicalCode);
  const cleanOriginTitle = originTitle ? cleanJavDbTitle(originTitle, canonicalCode) : null;
  const finalReleaseDate = releaseDate as string | null;
  const year = finalReleaseDate ? Number.parseInt(finalReleaseDate.slice(0, 4), 10) : null;

  return {
    source: 'javdb',
    code: canonicalCode,
    title: cleanTitle,
    originalTitle: cleanOriginTitle || cleanTitle,
    studio,
    label,
    series,
    director,
    releaseDate: finalReleaseDate,
    year: year && Number.isFinite(year) ? year : null,
    durationSec,
    communityRating,
    communityRatingCount,
    posterUrl: fanartUrl,
    fanartUrl,
    extrafanartUrls: extrafanartUrls.slice(0, 12),
    actors,
    actorGenders,
    tags,
    referer: `${baseUrl}/`,
  };
}

export class JavDbProvider implements ScraperProvider {
  readonly id = 'javdb';
  readonly name = 'JavDB';

  async searchCandidates(query: string, ctx: ScraperContext): Promise<JavDbSearchCandidate[]> {
    const baseUrl = (ctx.javdbBaseUrl?.trim() || DEFAULT_BASE_URL).replace(/\/+$/, '');
    const cookieHeader = buildCookieHeader(ctx.javdbCookie);

    const searchHeaders: Record<string, string> = {
      Referer: `${baseUrl}/`,
      Cookie: cookieHeader,
    };

    const searchUrl = `${baseUrl}/search?q=${encodeURIComponent(query.trim())}&f=all`;
    const searchRes = await fetchText(searchUrl, {
      proxyEnabled: ctx.proxyEnabled,
      proxyUrl: ctx.proxyUrl,
      headers: searchHeaders,
    });

    const blockReason = detectJavDbBlockReason(searchRes.status, searchRes.body);
    if (blockReason) throw new Error(blockReason);
    if (searchRes.status !== 200) return [];

    return parseJavDbSearchHtml(searchRes.body, baseUrl);
  }

  async scrape(code: string, ctx: ScraperContext): Promise<ScrapedMetadata | null> {
    const baseUrl = (ctx.javdbBaseUrl?.trim() || DEFAULT_BASE_URL).replace(/\/+$/, '');
    const trimmed = code.trim();
    const cookieHeader = buildCookieHeader(ctx.javdbCookie);

    const baseHeaders: Record<string, string> = {
      Referer: `${baseUrl}/`,
      Cookie: cookieHeader,
    };

    let detailUrl: string | null = null;
    let refererUrl = `${baseUrl}/`;
    let fallbackCode = trimmed.toUpperCase();

    // Support passing a direct JavDB detail URL or /v/xxxxx path
    const directMatch = trimmed.match(/^(?:https?:\/\/[^/]+)?(\/v\/[A-Za-z0-9]+)/i);
    if (directMatch) {
      detailUrl = `${baseUrl}${directMatch[1]}`;
    } else {
      const queries = buildJavDbSearchQueries(trimmed);
      for (const q of queries) {
        const searchUrl = `${baseUrl}/search?q=${encodeURIComponent(q)}&f=all`;
        const searchRes = await fetchText(searchUrl, {
          proxyEnabled: ctx.proxyEnabled,
          proxyUrl: ctx.proxyUrl,
          headers: baseHeaders,
        });

        const blockReason = detectJavDbBlockReason(searchRes.status, searchRes.body);
        if (blockReason) throw new Error(blockReason);
        if (searchRes.status !== 200) continue;

        const candidates = parseJavDbSearchHtml(searchRes.body, baseUrl);
        const matched = findBestJavDbCandidate(candidates, trimmed);
        if (matched) {
          detailUrl = new URL(matched.href, baseUrl).toString();
          refererUrl = searchUrl;
          if (matched.uid) fallbackCode = matched.uid;
          break;
        }
      }
    }

    if (!detailUrl) return null;

    const detailHeaders: Record<string, string> = { ...baseHeaders, Referer: refererUrl };
    const detailRes = await fetchText(detailUrl, {
      proxyEnabled: ctx.proxyEnabled,
      proxyUrl: ctx.proxyUrl,
      headers: detailHeaders,
    });

    const detailBlockReason = detectJavDbBlockReason(detailRes.status, detailRes.body);
    if (detailBlockReason) throw new Error(detailBlockReason);
    if (detailRes.status !== 200) return null;

    const parsed = parseJavDbDetailHtml(detailRes.body, fallbackCode, baseUrl);
    return parsed ? { ...parsed, sourceUrl: detailUrl } : null;
  }
}

function buildCookieHeader(rawUserCookie?: string): string {
  const userCookie = rawUserCookie?.trim() || '';
  if (!userCookie) return 'over18=1; locale=zh';
  return [
    userCookie,
    /\bover18=/i.test(userCookie) ? '' : 'over18=1',
    /\blocale=/i.test(userCookie) ? '' : 'locale=zh',
  ]
    .filter(Boolean)
    .join('; ');
}

function resolveUrl(href: string, base: string): string {
  if (href.startsWith('http://') || href.startsWith('https://')) return href;
  if (href.startsWith('//')) return `https:${href}`;
  try {
    return new URL(href, base).toString();
  } catch {
    return href;
  }
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
