import fs from 'node:fs';
import path from 'node:path';
import * as cheerio from 'cheerio';

export interface LocalNfoMetadata {
  code?: string;
  title?: string;
  originalTitle?: string;
  plot?: string;
  studio?: string;
  label?: string;
  series?: string;
  director?: string;
  releaseDate?: string;
  year?: number;
  durationSec?: number;
  actors: string[];
  tags: string[];
}

export interface LocalArtworkFiles {
  posterFile: string | null;
  fanartFile: string | null;
  extrafanartFiles: string[];
}

export function parseNfoXml(xmlContent: string): LocalNfoMetadata {
  const $ = cheerio.load(xmlContent, { xmlMode: true });

  const textOf = (selectors: string[]): string | undefined => {
    for (const sel of selectors) {
      const val = $(sel).first().text().trim();
      if (val) return val;
    }
    return undefined;
  };

  const actors: string[] = [];
  $('actor > name').each((_, el) => {
    const name = $(el).text().trim();
    if (name && !actors.includes(name)) actors.push(name);
  });

  const actorSet = new Set(actors.map((a) => a.toLowerCase()));
  const tags: string[] = [];
  $('genre, tag').each((_, el) => {
    const name = $(el).text().trim();
    if (name && !actorSet.has(name.toLowerCase()) && !tags.includes(name)) tags.push(name);
  });

  const releaseDate = textOf(['premiered', 'releasedate', 'release']);
  const yearStr = textOf(['year']) || (releaseDate ? releaseDate.slice(0, 4) : undefined);
  const year = yearStr ? Number.parseInt(yearStr, 10) : undefined;
  const runtimeStr = textOf(['runtime']);
  const runtimeMins = runtimeStr ? Number.parseInt(runtimeStr, 10) : undefined;

  return {
    code: textOf(['num', 'id', 'uniqueid']),
    title: textOf(['title']),
    originalTitle: textOf(['originaltitle']),
    plot: textOf(['plot', 'outline']),
    studio: textOf(['studio', 'maker']),
    label: textOf(['label', 'publisher']),
    series: textOf(['set > name', 'set', 'series']),
    director: textOf(['director']),
    releaseDate,
    year: year && Number.isFinite(year) ? year : undefined,
    durationSec: runtimeMins && Number.isFinite(runtimeMins) ? runtimeMins * 60 : undefined,
    actors,
    tags,
  };
}

export function findLocalNfo(videoFilePath: string): LocalNfoMetadata | null {
  const dir = path.dirname(videoFilePath);
  const stem = path.basename(videoFilePath, path.extname(videoFilePath));
  const candidates = [
    path.join(dir, `${stem}.nfo`),
    path.join(dir, 'movie.nfo'),
  ];

  try {
    const dirFiles = fs.readdirSync(dir);
    for (const f of dirFiles) {
      if (f.toLowerCase().endsWith('.nfo')) {
        const full = path.join(dir, f);
        if (!candidates.includes(full)) candidates.push(full);
      }
    }
  } catch {
    // ignore read errors
  }

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      try {
        const xml = fs.readFileSync(candidate, 'utf8');
        if (xml.includes('<movie') || xml.includes('<title')) {
          return parseNfoXml(xml);
        }
      } catch {
        // ignore broken nfo
      }
    }
  }
  return null;
}

export function findLocalArtwork(videoFilePath: string): LocalArtworkFiles {
  const dir = path.dirname(videoFilePath);
  const stem = path.basename(videoFilePath, path.extname(videoFilePath)).toLowerCase();
  let posterFile: string | null = null;
  let fanartFile: string | null = null;
  const extrafanartFiles: string[] = [];

  try {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      const lower = entry.name.toLowerCase();
      if (!/\.(jpg|jpeg|png|webp)$/.test(lower)) continue;

      const fullPath = path.join(dir, entry.name);
      if (
        !posterFile &&
        (lower === 'poster.jpg' ||
          lower === 'poster.png' ||
          lower === 'folder.jpg' ||
          lower.startsWith(`${stem}-poster`) ||
          lower.includes('-poster.'))
      ) {
        posterFile = fullPath;
      } else if (
        !fanartFile &&
        (lower === 'fanart.jpg' ||
          lower === 'fanart.png' ||
          lower === 'thumb.jpg' ||
          lower.startsWith(`${stem}-fanart`) ||
          lower.includes('-fanart.') ||
          lower.includes('-thumb.'))
      ) {
        fanartFile = fullPath;
      }
    }

    const extraDir = path.join(dir, 'extrafanart');
    if (fs.existsSync(extraDir) && fs.statSync(extraDir).isDirectory()) {
      for (const f of fs.readdirSync(extraDir)) {
        if (/\.(jpg|jpeg|png|webp)$/i.test(f)) {
          extrafanartFiles.push(path.join(extraDir, f));
        }
      }
    }
  } catch {
    // ignore read errors
  }

  return { posterFile, fanartFile, extrafanartFiles };
}
