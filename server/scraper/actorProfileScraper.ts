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
  wikiUrl?: string | null;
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
              const parts = td
                .replace(/[（(][^）)]*[）)]/g, '')
                .split(/[、，,・/\n;；]/)
                .map((s) => s.trim())
                .filter((s) => s.length >= 2 && s.length <= 24 && !/^(旧芸名|別名|别名|本名|爱称|愛称)$/.test(s));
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

async function fetchJavBusStarProfile(
  name: string,
  settings: AppSettings,
): Promise<PartialProfile | null> {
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
    timeoutMs: 10000,
    headers: {
      Referer: `${baseUrl}/`,
      Cookie: cookie,
    },
  };

  try {
    const searchRes = await fetchText(`${baseUrl}/searchstar/${encodeURIComponent(name)}`, reqOpts);
    if (searchRes.status !== 200) return null;

    const $search = cheerio.load(searchRes.body);
    let starHref: string | null = null;
    $search('a.avatar-box').each((_, el) => {
      if (starHref) return;
      const text = $search(el).find('span').first().text().trim();
      const href = $search(el).attr('href');
      if (href && (text.startsWith(name) || text.includes(name))) {
        starHref = href;
      }
    });
    if (!starHref) {
      starHref = $search('a.avatar-box').first().attr('href') || null;
    }
    if (!starHref) return null;

    const starUrl = starHref.startsWith('http') ? starHref : new URL(starHref, baseUrl).toString();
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

  const [zhWiki, jaWiki, javbus] = await Promise.all([
    fetchWikipediaProfile('zh', actor.name, netOpts),
    fetchWikipediaProfile('ja', actor.name, netOpts),
    fetchJavBusStarProfile(actor.name, settings),
  ]);

  const sources: string[] = [];
  if (javbus) sources.push('javbus');
  if (zhWiki) sources.push('zh.wikipedia');
  if (jaWiki) sources.push('ja.wikipedia');

  const pick = <K extends keyof PartialProfile>(key: K): PartialProfile[K] | undefined =>
    zhWiki?.[key] ?? jaWiki?.[key] ?? javbus?.[key] ?? undefined;

  const wikiAliases = [
    ...(zhWiki?.aliases ?? []),
    ...(jaWiki?.aliases ?? []),
  ].filter((a) => !repo.findActorIdByNameOrAlias(a, actorId));

  const mergedAliases = Array.from(new Set([...actor.aliases, ...wikiAliases]));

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
