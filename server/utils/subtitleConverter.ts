import fs from 'node:fs';
import path from 'node:path';

export interface DiscoveredSubtitle {
  index: number;
  fileName: string;
  ext: string;
  label: string;
  lang: string;
  absPath: string;
}

const SUB_EXTS = new Set(['.vtt', '.srt', '.ass', '.ssa']);

function detectLanguageLabel(fileName: string): { label: string; lang: string } {
  const lower = fileName.toLowerCase();
  if (/(bilingual|双语|雙語)/.test(lower)) return { label: '双语字幕', lang: 'zh' };
  if (/(chs|zh-cn|sc|gb|简体|简中)/.test(lower)) return { label: '简体中文', lang: 'zh' };
  if (/(cht|zh-tw|tc|big5|繁体|繁體|繁中)/.test(lower)) return { label: '繁體中文', lang: 'zh-Hant' };
  if (/(zh|cn|chi|中字|中文)/.test(lower)) return { label: '中文字幕', lang: 'zh' };
  if (/(jp|jpn|ja|日语|日文|日本語)/.test(lower)) return { label: '日本語', lang: 'ja' };
  if (/(en|eng|english|英文)/.test(lower)) return { label: 'English', lang: 'en' };
  return { label: path.basename(fileName), lang: 'zh' };
}

function normalizeMatchToken(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/**
 * Discovers external subtitle files located alongside the video file (strictly read-only).
 */
export function findSubtitlesForVideo(videoAbsPath: string, movieCode?: string): DiscoveredSubtitle[] {
  const dir = path.dirname(videoAbsPath);
  if (!fs.existsSync(dir)) return [];

  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }

  const videoStem = path.basename(videoAbsPath, path.extname(videoAbsPath));
  const videoStemLower = videoStem.toLowerCase();
  const codeToken = movieCode ? normalizeMatchToken(movieCode) : '';

  const allSubFiles = entries
    .filter((e) => e.isFile() && SUB_EXTS.has(path.extname(e.name).toLowerCase()))
    .map((e) => e.name);

  const videoStems = entries.filter((e) =>
    e.isFile() && /\.(mp4|mkv|avi|wmv|mov|ts|m2ts|flv|m4v|webm|mpg|mpeg)$/i.test(e.name),
  ).map(e => path.parse(e.name).name.toLowerCase()).sort((a, b) => b.length - a.length);

  const matched = allSubFiles.filter((name) => {
    const stem = path.basename(name, path.extname(name));
    const stemLower = stem.toLowerCase();
    // A version such as IPX-127-LTX owns its subtitles before the shorter IPX-127 prefix.
    const owner = videoStems.find(video => stemLower === video ||
      (stemLower.startsWith(video) && ['.', '_', '-'].includes(stemLower[video.length])));
    if (owner) return owner === videoStemLower;
    if (codeToken && codeToken.length >= 4 && normalizeMatchToken(stem).includes(codeToken)) {
      return true;
    }
    // If the folder only holds this single video, include subtitle files in the same folder
    if (videoStems.length <= 1) return true;
    return false;
  });

  // Sort preferred formats (.vtt / .srt / .ass) and Chinese tracks first
  matched.sort((a, b) => {
    const aZh = /(zh|cn|chs|cht|中)/i.test(a) ? 0 : 1;
    const bZh = /(zh|cn|chs|cht|中)/i.test(b) ? 0 : 1;
    if (aZh !== bZh) return aZh - bZh;
    return a.localeCompare(b);
  });

  return matched.map((fileName, index) => {
    const ext = path.extname(fileName).toLowerCase();
    const { label, lang } = detectLanguageLabel(fileName);
    const displayLabel = label === fileName ? fileName : `${label} (${ext.slice(1).toUpperCase()})`;
    return {
      index,
      fileName,
      ext,
      label: displayLabel,
      lang,
      absPath: path.join(dir, fileName),
    };
  });
}

export function decodeSubtitleBuffer(buf: Buffer): string {
  // Handle UTF-16LE / UTF-16BE BOM
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) {
    return new TextDecoder('utf-16le').decode(buf.subarray(2));
  }
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) {
    return new TextDecoder('utf-16be').decode(buf.subarray(2));
  }
  // Strip UTF-8 BOM
  const sliced = buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf ? buf.subarray(3) : buf;

  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(sliced);
  } catch {
    // Fallback for GBK / GB18030 Chinese subtitles
    try {
      return new TextDecoder('gb18030', { fatal: true }).decode(sliced);
    } catch {
      try {
        return new TextDecoder('shift_jis').decode(sliced);
      } catch {
        return sliced.toString('utf8');
      }
    }
  }
}

function assTimeToVtt(raw: string): string {
  // H:MM:SS.cc -> HH:MM:SS.mmm
  const m = raw.trim().match(/^(\d+):(\d{1,2}):(\d{1,2})[.,](\d{1,3})$/);
  if (!m) return '00:00:00.000';
  const hh = m[1].padStart(2, '0');
  const mm = m[2].padStart(2, '0');
  const ss = m[3].padStart(2, '0');
  const frac = m[4].length === 2 ? `${m[4]}0` : m[4].padEnd(3, '0').slice(0, 3);
  return `${hh}:${mm}:${ss}.${frac}`;
}

export function convertSubtitleToVtt(rawText: string, ext: string): string {
  const normalized = rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  const lowerExt = ext.toLowerCase();

  if (lowerExt === '.vtt') {
    return normalized.startsWith('WEBVTT') ? normalized : `WEBVTT\n\n${normalized}`;
  }

  if (lowerExt === '.srt') {
    const converted = normalized
      .replace(/(\d{1,2}:\d{2}:\d{2}),(\d{3})\s*-->\s*(\d{1,2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2 --> $3.$4')
      .replace(/\{\\[^}]*\}/g, '');
    return `WEBVTT\n\n${converted}\n`;
  }

  if (lowerExt === '.ass' || lowerExt === '.ssa') {
    const lines = normalized.split('\n');
    let inEvents = false;
    let formatFields: string[] = [];
    const cues: string[] = [];

    for (const line of lines) {
      const trimmed = line.trim();
      if (trimmed.startsWith('[')) {
        inEvents = /^\[Events\]$/i.test(trimmed);
        continue;
      }
      if (!inEvents) continue;

      if (/^Format:/i.test(trimmed)) {
        formatFields = trimmed
          .replace(/^Format:/i, '')
          .split(',')
          .map((s) => s.trim().toLowerCase());
        continue;
      }

      if (/^Dialogue:/i.test(trimmed)) {
        const body = trimmed.replace(/^Dialogue:/i, '').trim();
        const startIdx = formatFields.indexOf('start');
        const endIdx = formatFields.indexOf('end');
        const textIdx = formatFields.indexOf('text');
        const sIdx = startIdx >= 0 ? startIdx : 1;
        const eIdx = endIdx >= 0 ? endIdx : 2;
        const tIdx = textIdx >= 0 ? textIdx : 9;

        const parts: string[] = [];
        let rest = body;
        for (let i = 0; i < tIdx; i++) {
          const comma = rest.indexOf(',');
          if (comma < 0) break;
          parts.push(rest.slice(0, comma).trim());
          rest = rest.slice(comma + 1);
        }
        parts.push(rest);

        const start = parts[sIdx];
        const end = parts[eIdx];
        const rawDialogue = parts[tIdx] ?? '';
        const text = rawDialogue
          .replace(/\{[^}]*\}/g, '')
          .replace(/\\N|\\n/g, '\n')
          .replace(/\\h/g, ' ')
          .trim();

        if (start && end && text) {
          cues.push(`${assTimeToVtt(start)} --> ${assTimeToVtt(end)}\n${text}`);
        }
      }
    }

    return `WEBVTT\n\n${cues.join('\n\n')}\n`;
  }

  return `WEBVTT\n\n${normalized}\n`;
}

export function loadSubtitleAsVtt(absPath: string): string {
  const buf = fs.readFileSync(absPath);
  const text = decodeSubtitleBuffer(buf);
  return convertSubtitleToVtt(text, path.extname(absPath));
}
