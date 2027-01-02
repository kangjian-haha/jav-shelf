export interface ParsedVttCue {
  start: number;
  end: number;
  lines: string[];
}

function parseTimestamp(raw: string): number | null {
  const cleaned = raw.trim().replace(',', '.');
  const parts = cleaned.split(':');
  if (parts.length < 2 || parts.length > 3) return null;

  let hours = 0;
  let minutes = 0;
  let seconds = 0;

  if (parts.length === 3) {
    hours = Number(parts[0]);
    minutes = Number(parts[1]);
    seconds = Number(parts[2]);
  } else {
    minutes = Number(parts[0]);
    seconds = Number(parts[1]);
  }

  if (!Number.isFinite(hours) || !Number.isFinite(minutes) || !Number.isFinite(seconds)) {
    return null;
  }
  return hours * 3600 + minutes * 60 + seconds;
}

function cleanCueLine(raw: string): string {
  return raw
    .replace(/<[^>]+>/g, '')
    .replace(/\{\\[^}]*\}/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .trim();
}

/**
 * Parses WebVTT text into sorted cue objects suitable for custom overlay rendering.
 */
export function parseWebVtt(vttText: string): ParsedVttCue[] {
  const normalized = vttText.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const blocks = normalized.split(/\n{2,}/);
  const cues: ParsedVttCue[] = [];

  for (const block of blocks) {
    const rawLines = block
      .split('\n')
      .map((l) => l.trimEnd())
      .filter((l) => l.length > 0);
    if (rawLines.length === 0) continue;

    // Skip WEBVTT header, NOTE, STYLE, REGION blocks
    const first = rawLines[0].trim();
    if (
      first.startsWith('WEBVTT') ||
      first.startsWith('NOTE') ||
      first.startsWith('STYLE') ||
      first.startsWith('REGION')
    ) {
      continue;
    }

    const timeLineIndex = rawLines.findIndex((line) => line.includes('-->'));
    if (timeLineIndex < 0) continue;

    const timeLine = rawLines[timeLineIndex];
    const arrowIdx = timeLine.indexOf('-->');
    const startRaw = timeLine.slice(0, arrowIdx).trim();
    // End timestamp may be followed by cue settings (e.g. align:center line:80%)
    const endRaw = timeLine.slice(arrowIdx + 3).trim().split(/\s+/)[0] ?? '';

    const start = parseTimestamp(startRaw);
    const end = parseTimestamp(endRaw);
    if (start === null || end === null || end <= start) continue;

    const textLines = rawLines
      .slice(timeLineIndex + 1)
      .map(cleanCueLine)
      .filter((line) => line.length > 0);

    if (textLines.length === 0) continue;
    cues.push({ start, end, lines: textLines });
  }

  cues.sort((a, b) => a.start - b.start || a.end - b.end);
  return cues;
}

/**
 * Finds all cues active at `timeSec` (after applying subtitle offset).
 */
export function getActiveVttCues(cues: ParsedVttCue[], timeSec: number): ParsedVttCue[] {
  if (cues.length === 0 || !Number.isFinite(timeSec)) return [];
  // Binary search upper bound: first cue with start > timeSec
  let lo = 0;
  let hi = cues.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (cues[mid].start <= timeSec) lo = mid + 1;
    else hi = mid;
  }
  const active: ParsedVttCue[] = [];
  for (let i = 0; i < lo; i++) {
    const cue = cues[i];
    if (cue.end >= timeSec) {
      active.push(cue);
    }
  }
  return active;
}
