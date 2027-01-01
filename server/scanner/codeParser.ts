import path from 'node:path';

export interface ParsedVideoInfo {
  code: string;
  hasRecognizedCode: boolean;
  partNumber: number;
  partLabel: string | null;
  hasSubtitle: boolean;
  isUncensored: boolean;
  is4k: boolean;
  isLtx: boolean;
}

const NOISE_DOMAINS =
  /(?:[a-z0-9-]+\.(?:com|net|org|tv|cc|me|xyz|top|vip|club|info|la|tw|jp|uk|io)\s*[@_-]?)/gi;
const BRACKET_NOISE = /(?:\[[^\]]*(?:hd|fhd|4k|uhd|1080p|720p|2160p|thz|sis|hhd800|jav|mp4|mkv|ch|sub)[^\]]*\]|\([^)]*(?:hd|fhd|4k|1080p|720p)[^)]*\))/gi;

export function parseVideoFilename(fileName: string, parentDirName = ''): ParsedVideoInfo {
  const ext = path.extname(fileName);
  const baseName = fileName.slice(0, fileName.length - ext.length);
  const fullContext = `${parentDirName} ${baseName}`;

  const hasSubtitle =
    /(?:^|[-_.\s\[\(])(?:c|ch|chs|cht|cn|sub|uc|cd\d+[-_]?c)(?:$|[-_.\s\]\)])/i.test(baseName) ||
    /(?:中文字幕|中字|字幕版|中文)/.test(fullContext);

  const isUncensored =
    /(?:^|[-_.\s\[\(])(?:u|uc|uncensored|leaked|hack)(?:$|[-_.\s\]\)])/i.test(baseName) ||
    /(?:无码|無碼|破解|流出)/.test(fullContext);

  const is4k = /(?:^|[-_.\s\[\(])(?:4k|2160p|uhd)(?:$|[-_.\s\]\)])/i.test(fullContext);

  const isLtx =
    /(?:^|[-_.\s\[\(])(?:ltx|restored(?:[-_.\s]?wm)?)(?:$|[-_.\s\]\)])/i.test(fullContext);

  const { partNumber, partLabel, stripped } = extractPartInfo(baseName);

  const codeFromFile = extractCode(stripped);
  if (codeFromFile) {
    return {
      code: codeFromFile,
      hasRecognizedCode: true,
      partNumber,
      partLabel,
      hasSubtitle,
      isUncensored,
      is4k,
      isLtx,
    };
  }

  const codeFromDir = parentDirName ? extractCode(parentDirName) : null;
  if (codeFromDir) {
    return {
      code: codeFromDir,
      hasRecognizedCode: true,
      partNumber,
      partLabel,
      hasSubtitle,
      isUncensored,
      is4k,
      isLtx,
    };
  }

  return {
    code: cleanFallbackTitle(stripped || baseName),
    hasRecognizedCode: false,
    partNumber,
    partLabel,
    hasSubtitle,
    isUncensored,
    is4k,
    isLtx,
  };
}

function extractPartInfo(name: string): {
  partNumber: number;
  partLabel: string | null;
  stripped: string;
} {
  // Match -CD1, _cd2, part1, disc2
  const cdMatch = name.match(/[-_.\s]?(cd|part|disc)[-_.\s]?(\d+)\b/i);
  if (cdMatch) {
    const num = Number.parseInt(cdMatch[2], 10);
    const label = `${cdMatch[1].toUpperCase()}${num}`;
    const stripped = name.replace(cdMatch[0], '');
    return { partNumber: Number.isFinite(num) ? num : 1, partLabel: label, stripped };
  }

  // Match trailing -A / -B / -C (note: -C is usually Chinese subtitle, only treat -A / -B / -D as parts unless paired)
  const letterMatch = name.match(/[-_]([AB])(?=$|[-_.\s])/i);
  if (letterMatch) {
    const letter = letterMatch[1].toUpperCase();
    const num = letter === 'A' ? 1 : 2;
    const stripped = name.replace(letterMatch[0], '');
    return { partNumber: num, partLabel: `CD${num}`, stripped };
  }

  // Match trailing -1 / -2 right after a recognized code e.g. SSIS-001-1
  const numericPart = name.match(/^(.+?[A-Za-z]{2,6}-\d{3,5})[-_]([1-4])(?=$|[-_.\s])/);
  if (numericPart) {
    const num = Number.parseInt(numericPart[2], 10);
    return {
      partNumber: num,
      partLabel: `CD${num}`,
      stripped: numericPart[1],
    };
  }

  return { partNumber: 1, partLabel: null, stripped: name };
}

// Unlike filenames, stored identifiers must match as a whole before grouping across drives.
export function movieCodeKey(value: string): string | null {
  const code = value.trim();
  if (/^[nk]\d{4}$/i.test(code)) return code.toLowerCase();
  if (!/^(?:[a-z0-9]+|fc2[-_ ]?ppv)[-_ ]?\d+$/i.test(code)) return null;
  return extractCode(code);
}

export function extractCode(input: string): string | null {
  const cleaned = input
    .replace(NOISE_DOMAINS, ' ')
    .replace(BRACKET_NOISE, ' ')
    .replace(/(?:hhd800|thz\.la|sis001|javdb|javbus|1080p|720p|2160p|4k|fhd|hd|uhd|x264|x265|hevc|h264|h265)/gi, ' ')
    .replace(/[_]+/g, ' ')
    .trim();

  // 1. FC2-PPV-1234567
  const fc2 = cleaned.match(/fc2[-\s]*(?:ppv[-\s]*)?(\d{5,8})/i);
  if (fc2) {
    return `FC2-PPV-${fc2[1]}`;
  }

  // 2. Tokyo-Hot (n1234 / k1234)
  const tokyoHot = cleaned.match(/(?:tokyo[-\s]?hot[-\s]*)?\b([nk]\d{4})\b/i);
  if (tokyoHot && /tokyo|hot/i.test(cleaned)) {
    return tokyoHot[1].toLowerCase();
  }

  // 3. Heyzo-1234
  const heyzo = cleaned.match(/heyzo[-\s]*(\d{4})/i);
  if (heyzo) {
    return `HEYZO-${heyzo[1]}`;
  }

  // 4. Carib / 1pondo / Pacopacomama: 010123-001 or 010123_001
  const dateCode = input.match(/(?<![0-9])(\d{6})[-_](\d{3})(?![0-9])/);
  if (dateCode) {
    return `${dateCode[1]}-${dateCode[2]}`;
  }

  // 5. T28-123 / S2MBD-01 / 259LUXU-1234 / 300MIUM-123
  const alnumPrefix = cleaned.match(/(?<![A-Za-z0-9])(\d{2,3}[a-z]{2,6}|[a-z]\d{2})[-\s]?(\d{3,5})(?![A-Za-z0-9])/i);
  if (alnumPrefix) {
    return `${alnumPrefix[1].toUpperCase()}-${alnumPrefix[2]}`;
  }

  // 6. Standard JAV code: SSIS-001, ABP-123, MIDE-987, IPX-888, MIDV00123
  const standard = cleaned.match(/(?<![A-Za-z0-9])([a-z]{2,6})[-\s]?(\d{3,5})(?![A-Za-z0-9])/i);
  if (standard) {
    const prefix = standard[1].toUpperCase();
    let digits = standard[2];
    // Normalize 5-digit DMM zero-padded codes like SSIS00001 -> SSIS-001
    if (digits.length === 5 && digits.startsWith('00')) {
      digits = digits.slice(2);
    }
    return `${prefix}-${digits}`;
  }

  return null;
}

function cleanFallbackTitle(raw: string): string {
  return raw.replace(NOISE_DOMAINS, '').replace(/[_]+/g, ' ').trim() || 'Untitled';
}
