import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { AppSettings } from '../db/database.js';
import type { AppPaths } from '../utils/paths.js';
import { fetchBinaryBuffer, fetchText } from './httpClient.js';
import {
  clearCachedLogo,
  detectImageMimeAndExt,
  extractIconCandidatesFromHtml,
  readCachedLogo,
} from './brandLogos.js';

export interface StudioBrandSpec {
  slug: string;
  label: string;
  canonicalName: string;
  aliases: string[];
  siteUrl?: string;
  bg: string;
  bgEnd?: string;
  fg: string;
  accent?: string;
}

export const STUDIO_CATALOG: StudioBrandSpec[] = [
  {
    slug: 's1',
    label: 'S1',
    canonicalName: 'S1 NO.1 STYLE',
    aliases: [
      's1',
      's1 no.1 style',
      's1 no1 style',
      's1 no 1 style',
      's1 number 1 style',
      's1 number one style',
      'エスワン',
      'エスワン ナンバーワンスタイル',
      'エスワンナンバーワンスタイル',
    ],
    siteUrl: 'https://s1s1s1.com',
    bg: '#dc2626',
    bgEnd: '#991b1b',
    fg: '#ffffff',
  },
  {
    slug: 'moodyz',
    label: 'MOODYZ',
    canonicalName: 'MOODYZ',
    aliases: ['moodyz', 'ムーディーズ'],
    siteUrl: 'https://moodyz.com',
    bg: '#ec4899',
    bgEnd: '#be185d',
    fg: '#ffffff',
  },
  {
    slug: 'ideapocket',
    label: 'IP',
    canonicalName: 'IDEA POCKET',
    aliases: ['ideapocket', 'idea pocket', 'アイデアポケット'],
    siteUrl: 'https://ideapocket.com',
    bg: '#0284c7',
    bgEnd: '#0369a1',
    fg: '#ffffff',
  },
  {
    slug: 'madonna',
    label: 'Madonna',
    canonicalName: 'Madonna',
    aliases: ['madonna', 'マドンナ'],
    siteUrl: 'https://madonna-av.com',
    bg: '#7e22ce',
    bgEnd: '#4c1d95',
    fg: '#fde68a',
  },
  {
    slug: 'prestige',
    label: 'PRESTIGE',
    canonicalName: 'PRESTIGE',
    aliases: ['prestige', 'プレステージ'],
    siteUrl: 'https://www.prestige-av.com',
    bg: '#18181b',
    bgEnd: '#27272a',
    fg: '#f59e0b',
    accent: '#f59e0b',
  },
  {
    slug: 'sod',
    label: 'SOD',
    canonicalName: 'SOD Create',
    aliases: ['sod', 'sod create', 'sodクリエイト', 'ソフト・オン・デマンド', 'ソフトオンデマンド', 'soft on demand'],
    siteUrl: 'https://www.sod.co.jp',
    bg: '#ef4444',
    bgEnd: '#b91c1c',
    fg: '#ffffff',
  },
  {
    slug: 'faleno',
    label: 'FALENO',
    canonicalName: 'FALENO',
    aliases: ['faleno', 'faleno star', 'ファレノ', 'ファレノスター'],
    siteUrl: 'https://faleno.jp',
    bg: '#e11d48',
    bgEnd: '#881337',
    fg: '#ffffff',
  },
  {
    slug: 'msvg',
    label: "M's",
    canonicalName: "M's Video Group",
    aliases: ['ms video group', "m's video group", 'エムズビデオグループ', 'mvg'],
    siteUrl: 'https://mvg.jp',
    bg: '#9333ea',
    bgEnd: '#581c87',
    fg: '#ffffff',
  },
  {
    slug: 'attackers',
    label: 'ATK',
    canonicalName: 'Attackers',
    aliases: ['attackers', 'アタッカーズ'],
    siteUrl: 'https://attackers.net',
    bg: '#1f2937',
    bgEnd: '#111827',
    fg: '#f87171',
    accent: '#ef4444',
  },
  {
    slug: 'ebody',
    label: 'E-BODY',
    canonicalName: 'E-BODY',
    aliases: ['e-body', 'ebody', 'イーボディ'],
    siteUrl: 'https://e-body.jp',
    bg: '#db2777',
    bgEnd: '#831843',
    fg: '#ffffff',
  },
  {
    slug: 'kawaii',
    label: 'kawaii*',
    canonicalName: 'kawaii*',
    aliases: ['kawaii', 'kawaii*', 'カワイイ'],
    siteUrl: 'https://kawaiikawaii.jp',
    bg: '#f472b6',
    bgEnd: '#ec4899',
    fg: '#ffffff',
  },
  {
    slug: 'wanz',
    label: 'WANZ',
    canonicalName: 'WANZ FACTORY',
    aliases: ['wanz', 'wanz factory', 'ワンズファクトリー'],
    siteUrl: 'https://wanz-factory.com',
    bg: '#ea580c',
    bgEnd: '#9a3412',
    fg: '#ffffff',
  },
  {
    slug: 'premium',
    label: 'PREM',
    canonicalName: 'PREMIUM',
    aliases: ['premium', 'プレミアム'],
    siteUrl: 'https://premium-beauty.com',
    bg: '#b45309',
    bgEnd: '#78350f',
    fg: '#fef3c7',
  },
  {
    slug: 'fitch',
    label: 'Fitch',
    canonicalName: 'Fitch',
    aliases: ['fitch', 'フィッチ'],
    siteUrl: 'https://fitch-av.com',
    bg: '#be123c',
    bgEnd: '#881337',
    fg: '#ffffff',
  },
  {
    slug: 'das',
    label: 'DAS!',
    canonicalName: 'DAS!',
    aliases: ['das', 'das!', 'ダスッ！', 'ダスッ'],
    siteUrl: 'https://dasdas.jp',
    bg: '#16a34a',
    bgEnd: '#14532d',
    fg: '#ffffff',
  },
  {
    slug: 'honnaka',
    label: '本中',
    canonicalName: '本中',
    aliases: ['honnaka', '本中'],
    siteUrl: 'https://honnaka.jp',
    bg: '#0891b2',
    bgEnd: '#164e63',
    fg: '#ffffff',
  },
  {
    slug: 'tameike',
    label: '溜池',
    canonicalName: '溜池ゴロー',
    aliases: ['tameike goro', '溜池ゴロー'],
    siteUrl: 'https://tameikegoro.jp',
    bg: '#a16207',
    bgEnd: '#713f12',
    fg: '#fef9c3',
  },
  {
    slug: 'muku',
    label: '無垢',
    canonicalName: '無垢',
    aliases: ['muku', '無垢'],
    siteUrl: 'https://muku.tv',
    bg: '#38bdf8',
    bgEnd: '#0284c7',
    fg: '#ffffff',
  },
  {
    slug: 'oppai',
    label: 'OPPAI',
    canonicalName: 'OPPAI',
    aliases: ['oppai', 'オッパイ'],
    siteUrl: 'https://oppai-av.com',
    bg: '#fb7185',
    bgEnd: '#e11d48',
    fg: '#ffffff',
  },
  {
    slug: 'rookie',
    label: 'ROOKIE',
    canonicalName: 'ROOKIE',
    aliases: ['rookie', 'ルーキー'],
    siteUrl: 'https://rookie-av.jp',
    bg: '#2563eb',
    bgEnd: '#1e3a8a',
    fg: '#ffffff',
  },
  {
    slug: 'muteki',
    label: 'MUTEKI',
    canonicalName: 'MUTEKI',
    aliases: ['muteki', 'ムテキ'],
    siteUrl: 'https://mutekimuteki.com',
    bg: '#0f172a',
    bgEnd: '#1e293b',
    fg: '#facc15',
    accent: '#eab308',
  },
  {
    slug: 'befree',
    label: 'BeFree',
    canonicalName: 'BeFree',
    aliases: ['befree', 'be free', 'ビーフリー'],
    siteUrl: 'https://befreebe.com',
    bg: '#10b981',
    bgEnd: '#047857',
    fg: '#ffffff',
  },
  {
    slug: 'bi',
    label: '美',
    canonicalName: '美',
    aliases: ['bi', '美'],
    siteUrl: 'https://bi-av.com',
    bg: '#c026d3',
    bgEnd: '#701a75',
    fg: '#ffffff',
  },
  {
    slug: 'kmp',
    label: 'KMP',
    canonicalName: 'K.M.Produce',
    aliases: ['kmp', 'k.m.produce', 'km produce', 'ケイ・エム・プロデュース', 'ケイエムプロデュース'],
    siteUrl: 'https://www.km-produce.com',
    bg: '#4f46e5',
    bgEnd: '#312e81',
    fg: '#ffffff',
  },
  {
    slug: 'maxing',
    label: 'MAXING',
    canonicalName: 'MAXING',
    aliases: ['maxing', 'マキシング'],
    siteUrl: 'https://www.maxing.jp',
    bg: '#0ea5e9',
    bgEnd: '#0369a1',
    fg: '#ffffff',
  },
  {
    slug: 'alicejapan',
    label: 'ALICE',
    canonicalName: 'Alice Japan',
    aliases: ['alice japan', 'アリスjapan', 'アリスジャパン'],
    siteUrl: 'https://www.alicejapan.co.jp',
    bg: '#e879f9',
    bgEnd: '#a21caf',
    fg: '#ffffff',
  },
  {
    slug: 'mousouzoku',
    label: '妄想族',
    canonicalName: '妄想族',
    aliases: ['mousouzoku', '妄想族'],
    siteUrl: 'https://mousouzoku-av.com',
    bg: '#7c3aed',
    bgEnd: '#4c1d95',
    fg: '#ffffff',
  },
  {
    slug: 'hitozuma',
    label: '花園',
    canonicalName: '人妻花園劇場',
    aliases: ['人妻花園劇場'],
    bg: '#be185d',
    bgEnd: '#831843',
    fg: '#fce7f3',
  },
  {
    slug: 'centervillage',
    label: 'CV',
    canonicalName: 'Center Village',
    aliases: ['center village', 'センタービレッジ'],
    siteUrl: 'https://www.centervillage.co.jp',
    bg: '#059669',
    bgEnd: '#065f46',
    fg: '#ffffff',
  },
  {
    slug: 'deeps',
    label: 'DEEP',
    canonicalName: 'Deeps',
    aliases: ['deeps', 'ディープス'],
    siteUrl: 'https://www.deeps.net',
    bg: '#1d4ed8',
    bgEnd: '#1e3a8a',
    fg: '#ffffff',
  },
  {
    slug: 'naturalhigh',
    label: 'NH',
    canonicalName: 'Natural High',
    aliases: ['natural high', 'ナチュラルハイ'],
    siteUrl: 'https://www.naturalhigh.co.jp',
    bg: '#65a30d',
    bgEnd: '#3f6212',
    fg: '#ffffff',
  },
  {
    slug: 'nampajapan',
    label: 'ナンパ',
    canonicalName: 'Nampa JAPAN',
    aliases: ['nampa japan', 'ナンパjapan', 'ナンパジャパン'],
    siteUrl: 'https://nampajapan.jp',
    bg: '#f59e0b',
    bgEnd: '#b45309',
    fg: '#111827',
  },
  {
    slug: 'nagae',
    label: 'ながえ',
    canonicalName: 'ながえスタイル',
    aliases: ['nagae style', 'ながえスタイル'],
    siteUrl: 'https://nagaestyle.com',
    bg: '#475569',
    bgEnd: '#1e293b',
    fg: '#f8fafc',
  },
  {
    slug: 'dogma',
    label: 'DOGMA',
    canonicalName: 'DOGMA',
    aliases: ['dogma', 'ドグマ'],
    siteUrl: 'https://www.dogma.co.jp',
    bg: '#18181b',
    bgEnd: '#09090b',
    fg: '#ef4444',
    accent: '#ef4444',
  },
  {
    slug: 'gloryquest',
    label: 'GQ',
    canonicalName: 'Glory Quest',
    aliases: ['glory quest', 'グローリークエスト'],
    siteUrl: 'https://www.gloryquest.tv',
    bg: '#0d9488',
    bgEnd: '#115e59',
    fg: '#ffffff',
  },
  {
    slug: 'tma',
    label: 'TMA',
    canonicalName: 'TMA',
    aliases: ['tma', 'ティーエムエー'],
    siteUrl: 'https://www.tma.co.jp',
    bg: '#2563eb',
    bgEnd: '#1d4ed8',
    fg: '#ffffff',
  },
  {
    slug: 'dahlia',
    label: 'DAHLIA',
    canonicalName: 'DAHLIA',
    aliases: ['dahlia', 'ダリア'],
    siteUrl: 'https://dahlia-av.jp',
    bg: '#9f1239',
    bgEnd: '#4c0519',
    fg: '#ffe4e6',
  },
  {
    slug: 'venus',
    label: 'VENUS',
    canonicalName: 'VENUS',
    aliases: ['venus', 'ヴィーナス'],
    bg: '#db2777',
    bgEnd: '#831843',
    fg: '#ffffff',
  },
  {
    slug: 'maxa',
    label: 'MAX-A',
    canonicalName: 'MAX-A',
    aliases: ['max-a', 'maxa', 'マックスエー', 'マックス・エー'],
    bg: '#1d4ed8',
    bgEnd: '#1e3a8a',
    fg: '#ffffff',
  },
  {
    slug: 'kirakira',
    label: 'kira',
    canonicalName: 'kira☆kira',
    aliases: ['kira☆kira', 'kirakira', 'kira★kira', 'キラ☆キラ', 'キラ★キラ'],
    bg: '#f59e0b',
    bgEnd: '#b45309',
    fg: '#111827',
  },
  {
    slug: 'crystaleizou',
    label: 'CRYSTAL',
    canonicalName: 'Crystal-Eizou',
    aliases: ['crystal-eizou', 'crystal eizou', 'クリスタル映像'],
    bg: '#0284c7',
    bgEnd: '#0369a1',
    fg: '#ffffff',
  },
  {
    slug: 'rocket',
    label: 'ROCKET',
    canonicalName: 'ROCKET',
    aliases: ['rocket', 'ロケット'],
    bg: '#dc2626',
    bgEnd: '#7f1d1d',
    fg: '#ffffff',
  },
  {
    slug: 'vrproducts',
    label: 'V&R',
    canonicalName: 'V&R Products',
    aliases: ['v&r products', 'v&r produce', 'v&rプロダクツ', 'v&rプランニング'],
    bg: '#475569',
    bgEnd: '#1e293b',
    fg: '#ffffff',
  },
  {
    slug: 'hibino',
    label: 'HIBINO',
    canonicalName: 'HIBINO',
    aliases: ['hibino', 'ヒビノ'],
    bg: '#059669',
    bgEnd: '#065f46',
    fg: '#ffffff',
  },
  {
    slug: 'tokyohot',
    label: 'TH',
    canonicalName: 'Tokyo Hot',
    aliases: ['tokyo hot', 'tokyo-hot', '東京熱'],
    bg: '#dc2626',
    bgEnd: '#7f1d1d',
    fg: '#ffffff',
  },
  {
    slug: 'caribbeancom',
    label: 'CARIB',
    canonicalName: 'Caribbeancom',
    aliases: ['caribbeancom', 'カリビアンコム'],
    bg: '#0891b2',
    bgEnd: '#164e63',
    fg: '#ffffff',
  },
  {
    slug: '1pondo',
    label: '1PON',
    canonicalName: '1Pondo',
    aliases: ['1pondo', '一本道'],
    bg: '#2563eb',
    bgEnd: '#1e3a8a',
    fg: '#ffffff',
  },
  {
    slug: 'heyzo',
    label: 'HEYZO',
    canonicalName: 'Heyzo',
    aliases: ['heyzo', 'ヘイゾー'],
    bg: '#ea580c',
    bgEnd: '#9a3412',
    fg: '#ffffff',
  },
  {
    slug: 'pacopacomama',
    label: 'PACO',
    canonicalName: 'Pacopacomama',
    aliases: ['pacopacomama', 'パコパコママ'],
    bg: '#db2777',
    bgEnd: '#831843',
    fg: '#ffffff',
  },
  {
    slug: '10musume',
    label: '10MU',
    canonicalName: '10musume',
    aliases: ['10musume', '天然むすめ'],
    bg: '#ec4899',
    bgEnd: '#be185d',
    fg: '#ffffff',
  },
  {
    slug: 'fc2',
    label: 'FC2',
    canonicalName: 'FC2',
    aliases: ['fc2', 'fc2ppv', 'fc2-ppv'],
    bg: '#6d28d9',
    bgEnd: '#4c1d95',
    fg: '#ffffff',
  },
];

const FALLBACK_PALETTES: [string, string][] = [
  ['#db2777', '#831843'],
  ['#2563eb', '#1e3a8a'],
  ['#7c3aed', '#4c1d95'],
  ['#0891b2', '#164e63'],
  ['#059669', '#065f46'],
  ['#d97706', '#78350f'],
  ['#dc2626', '#7f1d1d'],
  ['#4f46e5', '#312e81'],
];

const NEGATIVE_TTL_MS = 10 * 60 * 1000;
const inFlight = new Map<string, Promise<{ contentType: string; data: Buffer; isFallback: boolean }>>();
const failedAt = new Map<string, number>();

export function normalizeStudioLookupKey(raw: string): string {
  return raw
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[（(][^）)]*[）)]/g, '')
    .replace(/株式会社|有限会社/g, '')
    .replace(/['’`]/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function compactStudioKey(norm: string): string {
  return norm.replace(/[^a-z0-9\u3040-\u30ff\u4e00-\u9fff]/g, '');
}

function aliasMatchesNormalized(norm: string, compact: string, alias: string, allowLooseContains: boolean): boolean {
  const aNorm = normalizeStudioLookupKey(alias);
  if (!aNorm) return false;
  if (norm === aNorm) return true;

  const aCompact = compactStudioKey(aNorm);
  if (aCompact.length >= 2 && compact === aCompact) return true;

  if (!allowLooseContains) return false;

  // Avoid false positives on short aliases (e.g. "bi", "美", "s1", "das", "sod")
  const isPureAscii = /^[a-z0-9\s.&*'\-]+$/.test(aNorm);
  if (isPureAscii) {
    if (aCompact.length >= 5 && compact.includes(aCompact)) return true;
    return false;
  }

  // Japanese / CJK aliases: only allow substring match when sufficiently specific (>= 4 chars)
  if (Array.from(aCompact).length >= 4 && compact.includes(aCompact)) {
    return true;
  }
  return false;
}

export function resolveStudioSpec(rawName: string): StudioBrandSpec | null {
  const norm = normalizeStudioLookupKey(rawName);
  if (!norm) return null;
  const compact = compactStudioKey(norm);

  // Pass 1: exact normalized / compact match
  for (const spec of STUDIO_CATALOG) {
    for (const alias of spec.aliases) {
      if (aliasMatchesNormalized(norm, compact, alias, false)) return spec;
    }
  }

  // Pass 2: safe containment match for longer descriptive aliases (e.g. "エスワン ナンバーワンスタイル...")
  for (const spec of STUDIO_CATALOG) {
    for (const alias of spec.aliases) {
      if (aliasMatchesNormalized(norm, compact, alias, true)) return spec;
    }
  }
  return null;
}

/**
 * Resolves a raw studio string against the built-in Scheme A canonical dictionary
 * (clean English / official brand names). Returns null when not in the dictionary.
 */
export function resolveBuiltInCanonicalStudio(rawName: string): string | null {
  const spec = resolveStudioSpec(rawName);
  return spec ? spec.canonicalName : null;
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function makeMonogram(name: string): string {
  const cleaned = name.normalize('NFKC').trim();
  if (!cleaned) return 'ST';
  // ASCII words: take up to 3 chars or initials
  const asciiWords = cleaned.match(/[A-Za-z0-9]+/g);
  if (asciiWords && asciiWords.join('').length >= 2 && /^[\x20-\x7E]+$/.test(cleaned)) {
    if (asciiWords.length === 1) return asciiWords[0].slice(0, 4).toUpperCase();
    return asciiWords
      .slice(0, 3)
      .map((w) => w[0])
      .join('')
      .toUpperCase();
  }
  // CJK/Japanese: take first 2 characters
  const stripped = cleaned.replace(/[\s・\-_]+/g, '');
  return Array.from(stripped).slice(0, 2).join('');
}

export function buildStudioFallbackSvg(studioName: string, spec: StudioBrandSpec | null): Buffer {
  const hash = crypto.createHash('md5').update(studioName.trim().toLowerCase()).digest();
  const [palStart, palEnd] = FALLBACK_PALETTES[hash[0] % FALLBACK_PALETTES.length];
  const bg = spec?.bg ?? palStart;
  const bgEnd = spec?.bgEnd ?? palEnd;
  const fg = spec?.fg ?? '#ffffff';
  const label = spec?.label ?? makeMonogram(studioName);
  const len = Array.from(label).length;
  const fontSize = len <= 2 ? 26 : len <= 4 ? 19 : len <= 6 ? 14 : 12;
  const border = spec?.accent ? `stroke="${spec.accent}" stroke-width="2.5"` : '';

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <defs>
      <linearGradient id="stbg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${bg}"/>
        <stop offset="100%" stop-color="${bgEnd}"/>
      </linearGradient>
    </defs>
    <rect x="1.5" y="1.5" width="61" height="61" rx="14" fill="url(#stbg)" ${border}/>
    <text x="32" y="39" text-anchor="middle" font-family="'Segoe UI','Noto Sans SC','Yu Gothic',Arial,sans-serif" font-weight="800" font-size="${fontSize}" fill="${fg}">${escapeXml(label)}</text>
  </svg>`;
  return Buffer.from(svg, 'utf8');
}

export async function getStudioLogo(
  studioName: string,
  opts: {
    paths: AppPaths;
    settings: AppSettings;
    refresh?: boolean;
    offlineOnly?: boolean;
  },
): Promise<{ contentType: string; data: Buffer; isFallback: boolean }> {
  const trimmed = studioName.trim();
  const spec = resolveStudioSpec(trimmed);
  const slug =
    spec?.slug ??
    `custom-${crypto.createHash('md5').update(normalizeStudioLookupKey(trimmed) || 'unknown').digest('hex').slice(0, 10)}`;

  if (opts.refresh) {
    clearCachedLogo(opts.paths.studiosDir, slug);
    failedAt.delete(slug);
  } else {
    const cached = readCachedLogo(opts.paths.studiosDir, slug);
    if (cached) {
      return { ...cached, isFallback: false };
    }
  }

  // Only attempt remote network fetch for studios with a known official website
  if (!spec?.siteUrl || opts.offlineOnly) {
    return {
      contentType: 'image/svg+xml',
      data: buildStudioFallbackSvg(trimmed, spec),
      isFallback: true,
    };
  }

  const lastFail = failedAt.get(slug);
  if (!opts.refresh && lastFail && Date.now() - lastFail < NEGATIVE_TTL_MS) {
    return {
      contentType: 'image/svg+xml',
      data: buildStudioFallbackSvg(trimmed, spec),
      isFallback: true,
    };
  }

  const existing = inFlight.get(slug);
  if (existing) return existing;

  const task = (async () => {
    try {
      const base = spec.siteUrl!.replace(/\/+$/, '');
      const candidates: string[] = [];

      try {
        const htmlRes = await fetchText(`${base}/`, {
          proxyEnabled: opts.settings.proxyEnabled,
          proxyUrl: opts.settings.proxyUrl,
          headers: { Referer: `${base}/` },
          timeoutMs: 5500,
        });
        if (htmlRes.status >= 200 && htmlRes.status < 400 && htmlRes.body) {
          candidates.push(...extractIconCandidatesFromHtml(htmlRes.body, `${base}/`));
        }
      } catch {
        // fallback to direct favicon paths
      }

      candidates.push(`${base}/apple-touch-icon.png`, `${base}/favicon.ico`);
      const unique = Array.from(new Set(candidates)).slice(0, 5);

      for (const url of unique) {
        const img = await fetchBinaryBuffer(url, {
          proxyEnabled: opts.settings.proxyEnabled,
          proxyUrl: opts.settings.proxyUrl,
          headers: { Referer: `${base}/` },
          timeoutMs: 5500,
        });
        if (!img) continue;
        const detected = detectImageMimeAndExt(img.data, img.contentType);
        if (!detected) continue;

        fs.mkdirSync(opts.paths.studiosDir, { recursive: true });
        clearCachedLogo(opts.paths.studiosDir, slug);
        fs.writeFileSync(path.join(opts.paths.studiosDir, `${slug}${detected.ext}`), img.data);
        failedAt.delete(slug);
        return {
          contentType: detected.mime,
          data: img.data,
          isFallback: false,
        };
      }

      failedAt.set(slug, Date.now());
      return {
        contentType: 'image/svg+xml',
        data: buildStudioFallbackSvg(trimmed, spec),
        isFallback: true,
      };
    } finally {
      inFlight.delete(slug);
    }
  })();

  inFlight.set(slug, task);
  return task;
}
