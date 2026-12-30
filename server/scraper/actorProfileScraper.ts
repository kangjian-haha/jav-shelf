import * as cheerio from 'cheerio';
import type { AppSettings } from '../db/database.js';
import type { ActorProfilePatch, ActorRecord, LibraryRepository } from '../db/repository.js';
import { fetchText } from './httpClient.js';

interface PartialProfile {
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
}

function normalizeAliasText(raw: string): string {
  const cleaned = raw
    .replace(/\[[^\]]*\]/g, '')
    .replace(/[（(][^）)]*[）)]/g, '')
    .replace(/\u3000/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  // Remove spaces strictly between Japanese/CJK characters (e.g. "設楽 ゆうひ" -> "設楽ゆうひ")
  // while keeping spaces in Latin names (e.g. "Maria Ozawa").
  return cleaned.replace(
    /([\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff])\s+([\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff])/g,
    '$1$2',
  );
}

function compactNameKey(raw: string): string {
  return raw.normalize('NFKC').replace(/\s+/g, '').toLowerCase();
}

export function extractWikiAliasesFromHtml(cellHtml: string): string[] {
  const $ = cheerio.load(`<div id="root">${cellHtml}</div>`);
  const $root = $('#root');
  $root.find('sup, .reference, style, script, .noprint').remove();
  $root.find('br').replaceWith('\n');
  $root.find('li, p, div, dd, dt, tr').each((_, el) => {
    $(el).append('\n');
  });

  const text = $root.text();
  const parts = text
    .split(/[\r\n、，,・/;；|｜]+/)
    .map((s) => normalizeAliasText(s))
    .filter(
      (s) =>
        s.length >= 2 &&
        s.length <= 24 &&
        !/^(旧芸名|舊藝名|別名|别名|本名|爱称|愛称|芸名|藝名|現芸名|现艺名|その他|其他)$/.test(s),
    );

  const out: string[] = [];
  const seen = new Set<string>();
  for (const p of parts) {
    const key = compactNameKey(p);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(p);
  }
  return out;
}

export function healGluedAliases(existingAliases: string[], freshAliases: string[], primaryName: string): string[] {
  const primaryKey = compactNameKey(primaryName);
  const freshCompact = freshAliases.map((a) => compactNameKey(a)).filter(Boolean);

  // Drop existing aliases that are either identical to primaryName or clearly glued concatenations of >= 2 fresh aliases
  const keptExisting = existingAliases.filter((existing) => {
    const key = compactNameKey(existing);
    if (!key || key === primaryKey) return false;
    if (freshCompact.length >= 2) {
      let matchedParts = 0;
      let remainder = key;
      // Sort longest first to avoid partial overlap
      for (const fk of [...freshCompact].sort((a, b) => b.length - a.length)) {
        if (fk.length >= 2 && remainder.includes(fk)) {
          remainder = remainder.replace(fk, '');
          matchedParts++;
        }
      }
      if (matchedParts >= 2 && remainder.length <= 1) {
        return false;
      }
    }
    return true;
  });

  const merged: string[] = [];
  const seen = new Set<string>([primaryKey]);
  for (const item of [...keptExisting, ...freshAliases]) {
    const clean = normalizeAliasText(item);
    const key = compactNameKey(clean);
    if (!clean || !key || seen.has(key)) continue;
    seen.add(key);
    merged.push(clean);
  }
  return merged;
}

function cleanWikiText(raw: string): string {
  return raw
    .replace(/\[[^\]]*\]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseBirthday(raw: string): string | null {
  const iso = raw.match(/(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})/);
  if (!iso) return null;
  const y = iso[1];
  const m = iso[2].padStart(2, '0');
  const d = iso[3].padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function parseHeightCm(raw: string): number | null {
  const m = raw.match(/(\d{3})\s*cm/i) ?? raw.match(/\b(1[3-9]\d)\b/);
  if (!m) return null;
  const n = Number.parseInt(m[1], 10);
  return n >= 130 && n <= 200 ? n : null;
}

function parseCup(raw: string): string | null {
  const m = raw.match(/\b([A-N])\b/i) ?? raw.match(/([A-N])\s*(?:罩杯|カップ|cup)/i);
  return m ? m[1].toUpperCase() : null;
}

function parseMeasurements(raw: string): string | null {
  const m = raw.match(/(\d{2,3})\s*[-/～~・]\s*(\d{2})\s*[-/～~・]\s*(\d{2,3})/);
  if (!m) return null;
  return `${m[1]} - ${m[2]} - ${m[3]} cm`;
}

async function fetchWikipediaProfile(
  lang: 'zh' | 'ja',
  name: string,
  opts: { proxyEnabled: boolean; proxyUrl: string },
): Promise<PartialProfile | null> {
  const apiBase = `https://${lang}.wikipedia.org`;
  const headers = {
    'User-Agent': 'JAVShelf/1.0 (https://github.com/jav-shelf)',
    Accept: 'application/json',
  };

  try {
    const [summaryRes, parseRes] = await Promise.all([
      fetchText(`${apiBase}/api/rest_v1/page/summary/${encodeURIComponent(name)}`, {
        ...opts,
        timeoutMs: 9000,
        headers,
      }).catch(() => null),
      fetchText(
        `${apiBase}/w/api.php?action=parse&format=json&page=${encodeURIComponent(name)}&prop=text&section=0&redirects=1`,
        { ...opts, timeoutMs: 9000, headers },
      ).catch(() => null),
    ]);

    const result: PartialProfile = {};

    if (summaryRes && summaryRes.status === 200) {
      try {
        const j = JSON.parse(summaryRes.body) as {
          type?: string;
          extract?: string;
          content_urls?: { desktop?: { page?: string } };
        };
        if (j.type !== 'disambiguation' && j.extract?.trim()) {
          result.bio = j.extract.trim();
          result.wikiUrl = j.content_urls?.desktop?.page || `${apiBase}/wiki/${encodeURIComponent(name)}`;
        }
      } catch {
        // ignore JSON parse error
      }
    }

    if (parseRes && parseRes.status === 200) {
      try {
        const j = JSON.parse(parseRes.body) as { parse?: { text?: { '*'?: string }; title?: string } };
        const html = j.parse?.text?.['*'];
        if (html) {
          if (!result.wikiUrl && j.parse?.title) {
            result.wikiUrl = `${apiBase}/wiki/${encodeURIComponent(j.parse.title)}`;
          }
          const $ = cheerio.load(html);
          const hasInfobox = $('.infobox tr').length > 0;
          if (hasInfobox && j.parse?.title) {
            const cleanTitle = normalizeAliasText(j.parse.title);
            if (
              cleanTitle.length >= 2 &&
              cleanTitle.length <= 16 &&
              compactNameKey(cleanTitle) !== compactNameKey(name) &&
              !/(一覧|列表|リスト|Category|分類|分类)/i.test(cleanTitle)
            ) {
              result.aliases = Array.from(new Set([...(result.aliases ?? []), cleanTitle]));
            }
          }
          $('.infobox tr').each((_, tr) => {
            const th = cleanWikiText($(tr).find('th').first().text());
            const td = cleanWikiText($(tr).find('td').first().text());
            if (!th || !td) return;

            if (!result.birthday && /(生年月日|出生|生日)/.test(th)) {
              result.birthday = parseBirthday(td);
            } else if (!result.birthplace && /(出身地|出生地|籍貫|籍贯)/.test(th)) {
              result.birthplace = td.replace(/^(?:日本\s*·?\s*)?/, (m) => m).slice(0, 40);
            } else if (!result.bloodType && /(血液型|血型)/.test(th)) {
              const b = td.match(/(AB|[ABO])\s*型?/i);
              if (b) result.bloodType = `${b[1].toUpperCase()}型`;
            } else if (!result.heightCm && /(身長|身高)/.test(th) && !/ft|in/i.test(td)) {
              result.heightCm = parseHeightCm(td);
            } else if (!result.measurements && /(スリーサイズ|三圍|三围)/.test(th) && !/in\b/i.test(td)) {
              result.measurements = parseMeasurements(td);
            } else if (!result.cup && /(ブラサイズ|カップ|罩杯)/.test(th)) {
              result.cup = parseCup(td);
            } else if (!result.debutYear && /(デビュー|出道|出演期間|活跃年代)/.test(th)) {
              const yr = td.match(/(\d{4})/);
              if (yr) result.debutYear = `${yr[1]}年`;
            } else if (!result.hobbies && /(趣味|特技|爱好|興趣)/.test(th)) {
              result.hobbies = td.slice(0, 80);
            } else if (/(別名|别名|旧芸名|舊藝名|曾用名|旧名)/.test(th)) {
              const tdHtml = $(tr).find('td').first().html() || '';
              const parts = extractWikiAliasesFromHtml(tdHtml);
              if (parts.length > 0) {
                result.aliases = Array.from(new Set([...(result.aliases ?? []), ...parts]));
              }
            }
          });
        }
      } catch {
        // ignore parse error
      }
    }

    return Object.keys(result).length > 0 ? result : null;
  } catch {
    return null;
  }
}

function normalizeSiteBaseUrl(raw: string | undefined, fallback: string): string {
  const trimmed = raw?.trim() || fallback;
  const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  return withProto.replace(/\/+$/, '');
}

const JAVDB_ACTOR_PATH_RE = /^\/actors\/(?!censored\b|uncensored\b|western\b|fc2\b|amateur\b)[^/?#]+/i;
const JAVBUS_STAR_PATH_RE = /^\/star\/[^/?#]+/i;

/**
 * Resolve an actor's external homepage URL for JavBus/JavDB:
 * - If a direct actor homepage URL was captured (e.g. /actors/gwE or /star/xxx),
 *   rebase its origin onto the user's currently configured mirror domain.
 * - Otherwise fall back to the search URL.
 */
export function resolveActorHomepageUrl(
  storedUrl: string | null | undefined,
  configuredBaseUrl: string,
  kind: 'javbus' | 'javdb',
  fallbackSearchUrl: string,
): string {
  const trimmed = storedUrl?.trim();
  if (!trimmed) return fallbackSearchUrl;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return fallbackSearchUrl;
    const pathRe = kind === 'javdb' ? JAVDB_ACTOR_PATH_RE : JAVBUS_STAR_PATH_RE;
    if (pathRe.test(parsed.pathname)) {
      const base = normalizeSiteBaseUrl(
        configuredBaseUrl,
        kind === 'javdb' ? 'https://javdb.com' : 'https://www.javbus.com',
      );
      return `${base}${parsed.pathname}${parsed.search}`;
    }
    return parsed.toString();
  } catch {
    return fallbackSearchUrl;
  }
}

export function parseJavDbActorSearchHtml(
  html: string,
  targetNames: string[],
  baseUrl: string,
): string | null {
  const $ = cheerio.load(html);
  const targetKeys = targetNames.map((n) => compactNameKey(n)).filter(Boolean);
  if (targetKeys.length === 0) return null;

  interface Candidate {
    href: string;
    score: number;
  }

  const candidates: Candidate[] = [];
  $('.actor-box a[href*="/actors/"]').each((_, el) => {
    const $el = $(el);
    const href = ($el.attr('href') || '').trim();
    if (!href) return;
    let resolved: string;
    try {
      const u = new URL(href, baseUrl);
      if (!JAVDB_ACTOR_PATH_RE.test(u.pathname)) return;
      resolved = `${normalizeSiteBaseUrl(baseUrl, 'https://javdb.com')}${u.pathname}`;
    } catch {
      return;
    }

    const strongText = $el.find('strong').first().text().replace(/\s+/g, ' ').trim();
    const titleAttr = ($el.attr('title') || '').trim();
    const titleTokens = titleAttr
      .split(/[,，、/|｜]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const nameKeys = Array.from(
      new Set([strongText, ...titleTokens].map((s) => compactNameKey(s)).filter(Boolean)),
    );

    let bestScore = 0;
    for (const tk of targetKeys) {
      for (const nk of nameKeys) {
        if (nk === tk) {
          bestScore = Math.max(bestScore, 3);
        } else if (nk.startsWith(tk) || tk.startsWith(nk)) {
          bestScore = Math.max(bestScore, 2);
        } else if (nk.includes(tk)) {
          bestScore = Math.max(bestScore, 1);
        }
      }
    }

    candidates.push({ href: resolved, score: bestScore });
  });

  if (candidates.length === 0) return null;
  candidates.sort((a, b) => b.score - a.score);
  if (candidates[0].score > 0) return candidates[0].href;
  return candidates.length === 1 ? candidates[0].href : null;
}

async function fetchJavDbActorProfile(
  actor: ActorRecord,
  settings: AppSettings,
  repo: LibraryRepository,
): Promise<PartialProfile | null> {
  const baseUrl = normalizeSiteBaseUrl(settings.javdbBaseUrl, 'https://javdb.com');
  if (actor.javdbUrl) {
    const resolved = resolveActorHomepageUrl(actor.javdbUrl, baseUrl, 'javdb', '');
    if (resolved && JAVDB_ACTOR_PATH_RE.test(new URL(resolved).pathname)) {
      return { javdbUrl: resolved };
    }
  }

  const rawCookie = settings.javdbCookie?.trim() || '';
  const cookieParts = [rawCookie];
  if (!/\bover18=/i.test(rawCookie)) cookieParts.push('over18=1');
  if (!/\blocale=/i.test(rawCookie)) cookieParts.push('locale=zh');
  const cookie = cookieParts.filter(Boolean).join('; ');

  const reqOpts = {
    proxyEnabled: settings.proxyEnabled,
    proxyUrl: settings.proxyUrl,
    timeoutMs: 10000,
    headers: {
      Referer: `${baseUrl}/`,
      Cookie: cookie,
    },
  };

  const targetNames = [actor.name, ...actor.aliases].filter(Boolean);
  const queries = targetNames.slice(0, 2);

  for (const q of queries) {
    try {
      const searchUrl = `${baseUrl}/search?q=${encodeURIComponent(q)}&f=actor`;
      const res = await fetchText(searchUrl, reqOpts);
      if (res.status !== 200) break;
      if (/\/auth\/signin|cf-browser-verification|Just a moment/i.test(res.body)) break;
      const matched = parseJavDbActorSearchHtml(res.body, targetNames, baseUrl);
      if (matched) return { javdbUrl: matched };
    } catch {
      break;
    }
  }

  // Fallback: if guest /search was rate-limited or missed, inspect one existing JavDB movie page of this actor
  try {
    const { items } = repo.queryMovies({ actorId: actor.id, page: 1, pageSize: 10 });
    const javdbMovie = items.find((m) => m.scrapeUrl && /\/v\/[^/?#]+/i.test(m.scrapeUrl));
    if (javdbMovie?.scrapeUrl) {
      const targetKeys = new Set(targetNames.map((n) => compactNameKey(n)).filter(Boolean));
      const detailUrl = resolveActorHomepageUrl(javdbMovie.scrapeUrl, baseUrl, 'javdb', javdbMovie.scrapeUrl);
      const res = await fetchText(detailUrl, reqOpts);
      if (res.status === 200) {
        const $ = cheerio.load(res.body);
        let foundUrl: string | null = null;
        $('.movie-panel-info a[href*="/actors/"]').each((_, el) => {
          if (foundUrl) return;
          const name = $(el).text().replace(/[♀♂\s]+/g, ' ').trim();
          const href = ($(el).attr('href') || '').trim();
          if (!name || !href || !targetKeys.has(compactNameKey(name))) return;
          try {
            const u = new URL(href, baseUrl);
            if (JAVDB_ACTOR_PATH_RE.test(u.pathname)) {
              foundUrl = `${baseUrl}${u.pathname}`;
            }
          } catch {
            // ignore invalid href
          }
        });
        if (foundUrl) return { javdbUrl: foundUrl };
      }
    }
  } catch {
    // ignore fallback errors
  }

  return null;
}

async function fetchJavBusStarProfile(
  name: string,
  aliases: string[],
  knownStarUrl: string | null | undefined,
  settings: AppSettings,
): Promise<PartialProfile | null> {
  const baseUrl = normalizeSiteBaseUrl(settings.javbusBaseUrl, 'https://www.javbus.com');
  const userCookie = settings.javbusCookie?.trim() || '';
  const cookieParts = [userCookie];
  if (!/\bexistmag=/i.test(userCookie)) cookieParts.push('existmag=all');
  if (!/\bage=/i.test(userCookie)) cookieParts.push('age=verified');
  if (!/\bdv=/i.test(userCookie)) cookieParts.push('dv=1');
  const cookie = cookieParts.filter(Boolean).join('; ');

  const reqOpts = {
    proxyEnabled: settings.proxyEnabled,
    proxyUrl: settings.proxyUrl,
    timeoutMs: 10000,
    headers: {
      Referer: `${baseUrl}/`,
      Cookie: cookie,
    },
  };

  try {
    let starUrl: string | null = null;
    if (knownStarUrl) {
      const rebased = resolveActorHomepageUrl(knownStarUrl, baseUrl, 'javbus', '');
      if (rebased) starUrl = rebased;
    }

    if (!starUrl) {
      const targetNames = [name, ...aliases].filter(Boolean);
      const targetKeys = targetNames.map((n) => compactNameKey(n)).filter(Boolean);

      for (const q of targetNames.slice(0, 2)) {
        const searchRes = await fetchText(`${baseUrl}/searchstar/${encodeURIComponent(q)}`, reqOpts);
        if (searchRes.status !== 200) continue;

        const $search = cheerio.load(searchRes.body);
        let bestHref: string | null = null;
        let bestScore = 0;

        $search('a.avatar-box').each((_, el) => {
          const text = $search(el).find('span').first().text().trim();
          const href = $search(el).attr('href');
          if (!href) return;
          const nk = compactNameKey(text);
          let score = 0;
          for (const tk of targetKeys) {
            if (nk === tk) score = Math.max(score, 3);
            else if (nk.startsWith(tk) || tk.startsWith(nk)) score = Math.max(score, 2);
            else if (nk.includes(tk)) score = Math.max(score, 1);
          }
          if (score > bestScore) {
            bestScore = score;
            bestHref = href;
          }
        });

        if (!bestHref) {
          const boxes = $search('a.avatar-box');
          if (boxes.length === 1) {
            bestHref = boxes.first().attr('href') || null;
          }
        }
        if (bestHref) {
          starUrl = bestHref.startsWith('http') ? bestHref : new URL(bestHref, baseUrl).toString();
          break;
        }
      }
    }

    if (!starUrl) return null;

    const result: PartialProfile = { javbusUrl: starUrl };

    const detailRes = await fetchText(starUrl, reqOpts);
    if (detailRes.status === 200) {
      const $ = cheerio.load(detailRes.body);
      let bust: string | null = null;
      let waist: string | null = null;
      let hip: string | null = null;

      $('.avatar-box .photo-info p').each((_, el) => {
        const text = $(el).text().trim();
        const val = text.replace(/^[^:：]+[:：]\s*/, '').trim();
        if (!val) return;
        if (/生日/.test(text)) result.birthday = parseBirthday(val) ?? val;
        else if (/身高/.test(text)) result.heightCm = parseHeightCm(val);
        else if (/罩杯/.test(text)) result.cup = parseCup(val);
        else if (/胸圍|胸围/.test(text)) bust = val.replace(/cm/i, '').trim();
        else if (/腰圍|腰围/.test(text)) waist = val.replace(/cm/i, '').trim();
        else if (/臀圍|臀围/.test(text)) hip = val.replace(/cm/i, '').trim();
        else if (/出生地/.test(text)) result.birthplace = val;
        else if (/愛好|爱好/.test(text)) result.hobbies = val;
      });

      if (bust && waist && hip) {
        result.measurements = `${bust} - ${waist} - ${hip} cm`;
      }
    }

    return result;
  } catch {
    return null;
  }
}

export async function fetchAndSaveActorProfile(
  actorId: string,
  repo: LibraryRepository,
): Promise<{ ok: boolean; actor: ActorRecord | null; sources: string[] }> {
  const actor = repo.getActor(actorId);
  if (!actor) return { ok: false, actor: null, sources: [] };

  const settings = repo.getSettings();
  const netOpts = { proxyEnabled: settings.proxyEnabled, proxyUrl: settings.proxyUrl };

  const [zhWiki, jaWiki, javbus, javdb] = await Promise.all([
    fetchWikipediaProfile('zh', actor.name, netOpts),
    fetchWikipediaProfile('ja', actor.name, netOpts),
    fetchJavBusStarProfile(actor.name, actor.aliases, actor.javbusUrl, settings),
    fetchJavDbActorProfile(actor, settings, repo),
  ]);

  const sources: string[] = [];
  if (javbus) sources.push('javbus');
  if (javdb) sources.push('javdb');
  if (zhWiki) sources.push('zh.wikipedia');
  if (jaWiki) sources.push('ja.wikipedia');

  const pick = <K extends keyof PartialProfile>(key: K): PartialProfile[K] | undefined =>
    zhWiki?.[key] ?? jaWiki?.[key] ?? javbus?.[key] ?? undefined;

  const wikiAliases = [
    ...(zhWiki?.aliases ?? []),
    ...(jaWiki?.aliases ?? []),
  ].filter((a) => !repo.findActorIdByNameOrAlias(a, actorId));

  const mergedAliases = healGluedAliases(actor.aliases, wikiAliases, actor.name);

  const patch: ActorProfilePatch = {
    aliases: mergedAliases,
    birthday: pick('birthday') ?? actor.birthday,
    heightCm: pick('heightCm') ?? actor.heightCm,
    cup: pick('cup') ?? actor.cup,
    measurements: pick('measurements') ?? actor.measurements,
    birthplace: pick('birthplace') ?? actor.birthplace,
    bloodType: pick('bloodType') ?? actor.bloodType,
    debutYear: pick('debutYear') ?? actor.debutYear,
    hobbies: pick('hobbies') ?? actor.hobbies,
    bio: zhWiki?.bio ?? jaWiki?.bio ?? actor.bio,
    javbusUrl: javbus?.javbusUrl ?? actor.javbusUrl,
    javdbUrl: javdb?.javdbUrl ?? actor.javdbUrl,
    wikiUrl: zhWiki?.wikiUrl ?? jaWiki?.wikiUrl ?? actor.wikiUrl,
    profileUpdatedAt: new Date().toISOString(),
  };

  const updated = repo.updateActorProfile(actorId, patch);
  return { ok: sources.length > 0, actor: updated, sources };
}

export async function fetchJavBusActorAvatar(
  name: string,
  knownStarUrl: string | null | undefined,
  settings: AppSettings,
): Promise<{ url: string; referer: string; pageUrl: string } | null> {
  const baseUrl = (settings.javbusBaseUrl?.trim() || 'https://www.javbus.com').replace(/\/+$/, '');
  const userCookie = settings.javbusCookie?.trim() || '';
  const cookieParts = [userCookie];
  if (!/\bexistmag=/i.test(userCookie)) cookieParts.push('existmag=all');
  if (!/\bage=/i.test(userCookie)) cookieParts.push('age=verified');
  if (!/\bdv=/i.test(userCookie)) cookieParts.push('dv=1');
  const cookie = cookieParts.filter(Boolean).join('; ');

  const reqOpts = {
    proxyEnabled: settings.proxyEnabled,
    proxyUrl: settings.proxyUrl,
    timeoutMs: 9000,
    headers: {
      Referer: `${baseUrl}/`,
      Cookie: cookie,
    },
  };

  try {
    const targetUrl = knownStarUrl || `${baseUrl}/searchstar/${encodeURIComponent(name)}`;
    const res = await fetchText(targetUrl, reqOpts);
    if (res.status !== 200) return null;

    const $ = cheerio.load(res.body);
    let imgSrc: string | null = null;
    let matchedHref: string | null = knownStarUrl ?? null;

    if (knownStarUrl) {
      imgSrc = $('.avatar-box .photo-frame img').first().attr('src') || null;
    } else {
      $('a.avatar-box').each((_, el) => {
        if (imgSrc) return;
        const text = $(el).find('span').first().text().trim();
        const src = $(el).find('.photo-frame img').first().attr('src');
        if (src && (text.startsWith(name) || text.includes(name))) {
          imgSrc = src;
          const href = $(el).attr('href');
          if (href) matchedHref = href.startsWith('http') ? href : new URL(href, baseUrl).toString();
        }
      });
      if (!imgSrc) {
        const firstBox = $('a.avatar-box').first();
        imgSrc = firstBox.find('.photo-frame img').first().attr('src') || null;
        const href = firstBox.attr('href');
        if (href) matchedHref = href.startsWith('http') ? href : new URL(href, baseUrl).toString();
      }
    }

    if (!imgSrc || /nowprinting/i.test(imgSrc)) return null;
    const resolved = imgSrc.startsWith('http') ? imgSrc : new URL(imgSrc, baseUrl).toString();
    return {
      url: resolved,
      referer: `${baseUrl}/`,
      pageUrl: matchedHref || targetUrl,
    };
  } catch {
    return null;
  }
}

export async function fetchWikipediaActorAvatar(
  name: string,
  opts: { proxyEnabled: boolean; proxyUrl: string },
): Promise<{ url: string; lang: 'zh' | 'ja'; pageUrl: string } | null> {
  const headers = {
    'User-Agent': 'JAVShelf/1.0 (https://github.com/jav-shelf)',
    Accept: 'application/json',
  };

  for (const lang of ['zh', 'ja'] as const) {
    try {
      const apiBase = `https://${lang}.wikipedia.org`;
      const res = await fetchText(`${apiBase}/api/rest_v1/page/summary/${encodeURIComponent(name)}`, {
        ...opts,
        timeoutMs: 6000,
        headers,
      });
      if (res.status !== 200) continue;
      const j = JSON.parse(res.body) as {
        type?: string;
        originalimage?: { source?: string };
        thumbnail?: { source?: string };
        content_urls?: { desktop?: { page?: string } };
      };
      if (j.type === 'disambiguation') continue;
      const url = j.originalimage?.source || j.thumbnail?.source;
      if (url && !/\.svg($|\?)/i.test(url)) {
        return {
          url,
          lang,
          pageUrl: j.content_urls?.desktop?.page || `${apiBase}/wiki/${encodeURIComponent(name)}`,
        };
      }
    } catch {
      // try next language
    }
  }
  return null;
}
