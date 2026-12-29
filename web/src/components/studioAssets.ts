// Eagerly bundle all harvested official studio logos via Vite glob import
const logoModules = import.meta.glob<string>('../assets/studios/*.{png,jpg,jpeg,webp,svg,gif}', {
  eager: true,
  import: 'default',
});

const ASSET_BY_SLUG: Record<string, string> = {};
for (const [filePath, url] of Object.entries(logoModules)) {
  const fileName = filePath.split('/').pop() || '';
  const slug = fileName.replace(/\.[^.]+$/, '').toLowerCase();
  if (slug) ASSET_BY_SLUG[slug] = url;
}

interface StudioAliasRule {
  slug: string;
  plate: 'light' | 'dark';
  aliases: string[];
}

const STUDIO_ALIAS_RULES: StudioAliasRule[] = [
  {
    slug: 's1',
    plate: 'light',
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
  },
  { slug: 'moodyz', plate: 'light', aliases: ['moodyz', 'ムーディーズ'] },
  { slug: 'ideapocket', plate: 'light', aliases: ['ideapocket', 'idea pocket', 'アイデアポケット'] },
  { slug: 'madonna', plate: 'light', aliases: ['madonna', 'マドンナ'] },
  { slug: 'prestige', plate: 'light', aliases: ['prestige', 'プレステージ'] },
  {
    slug: 'sod',
    plate: 'light',
    aliases: ['sod', 'sod create', 'sodクリエイト', 'ソフト・オン・デマンド', 'ソフトオンデマンド', 'soft on demand'],
  },
  { slug: 'faleno', plate: 'light', aliases: ['faleno', 'faleno star', 'ファレノ', 'ファレノスター'] },
  { slug: 'msvg', plate: 'light', aliases: ['ms video group', "m's video group", 'エムズビデオグループ', 'mvg'] },
  { slug: 'attackers', plate: 'light', aliases: ['attackers', 'アタッカーズ'] },
  { slug: 'kawaii', plate: 'light', aliases: ['kawaii', 'kawaii*', 'カワイイ'] },
  { slug: 'wanz', plate: 'light', aliases: ['wanz', 'wanz factory', 'ワンズファクトリー'] },
  { slug: 'premium', plate: 'light', aliases: ['premium', 'プレミアム'] },
  { slug: 'fitch', plate: 'light', aliases: ['fitch', 'フィッチ'] },
  { slug: 'das', plate: 'light', aliases: ['das', 'das!', 'ダスッ！', 'ダスッ'] },
  { slug: 'honnaka', plate: 'light', aliases: ['honnaka', '本中'] },
  { slug: 'tameike', plate: 'light', aliases: ['tameike goro', '溜池ゴロー'] },
  { slug: 'muku', plate: 'light', aliases: ['muku', '無垢'] },
  { slug: 'oppai', plate: 'light', aliases: ['oppai', 'オッパイ'] },
  { slug: 'rookie', plate: 'light', aliases: ['rookie', 'ルーキー'] },
  { slug: 'muteki', plate: 'dark', aliases: ['muteki', 'ムテキ'] },
  { slug: 'befree', plate: 'light', aliases: ['befree', 'be free', 'ビーフリー'] },
  { slug: 'bi', plate: 'light', aliases: ['bi', '美'] },
  { slug: 'dahlia', plate: 'dark', aliases: ['dahlia', 'ダリア'] },
  { slug: 'maxing', plate: 'light', aliases: ['maxing', 'マキシング'] },
];

function normalizeKey(raw: string): string {
  return raw
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[（(][^）)]*[）)]/g, '')
    .replace(/株式会社|有限会社/g, '')
    .replace(/['’`]/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function compactKey(norm: string): string {
  return norm.replace(/[^a-z0-9\u3040-\u30ff\u4e00-\u9fff]/g, '');
}

function matchesAlias(norm: string, compact: string, alias: string, allowLoose: boolean): boolean {
  const aNorm = normalizeKey(alias);
  if (!aNorm) return false;
  if (norm === aNorm) return true;
  const aCompact = compactKey(aNorm);
  if (aCompact.length >= 2 && compact === aCompact) return true;
  if (!allowLoose) return false;
  const isPureAscii = /^[a-z0-9\s.&*'\-]+$/.test(aNorm);
  if (isPureAscii) return aCompact.length >= 5 && compact.includes(aCompact);
  return Array.from(aCompact).length >= 4 && compact.includes(aCompact);
}

export interface ResolvedStudioLogo {
  slug: string;
  url: string;
  plate: 'light' | 'dark';
}

export function resolveBundledStudioLogo(studioName: string): ResolvedStudioLogo | null {
  const norm = normalizeKey(studioName);
  if (!norm) return null;
  const compact = compactKey(norm);

  for (const allowLoose of [false, true]) {
    for (const rule of STUDIO_ALIAS_RULES) {
      const url = ASSET_BY_SLUG[rule.slug];
      if (!url) continue;
      for (const alias of rule.aliases) {
        if (matchesAlias(norm, compact, alias, allowLoose)) {
          return { slug: rule.slug, url, plate: rule.plate };
        }
      }
    }
  }
  return null;
}
