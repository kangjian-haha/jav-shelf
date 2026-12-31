import fs from 'node:fs';
import path from 'node:path';
import * as cheerio from 'cheerio';
import { movieCodeKey } from './codeParser.js';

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

export function indexLocalFiles(entries: fs.Dirent[]) {
  const nfos = new Map<string, string>();
  const images: string[] = [];
  let hasExtras = false;
  for (const entry of entries) {
    const name = entry.name.toLowerCase();
    if (entry.isDirectory() && name === 'extrafanart') hasExtras = true;
    if (!entry.isFile()) continue;
    if (name.endsWith('.nfo')) nfos.set(name, entry.name);
    if (/\.(jpg|jpeg|png|webp)$/.test(name)) images.push(entry.name);
  }
  return { nfos, images, hasExtras, metadata: new Map<string, LocalNfoMetadata | null>() };
}

function* nfoCandidates(names: Map<string, string>, exact: string | undefined) {
  const generic = names.get('movie.nfo');
  if (exact) yield exact;
  if (generic && generic !== exact) yield generic;
  for (const name of names.values()) {
    if (name !== exact && name !== generic) yield name;
  }
}

function readNfo(filePath: string): LocalNfoMetadata | null {
  try {
    const xml = fs.readFileSync(filePath, 'utf8');
    return xml.includes('<movie') || xml.includes('<title') ? parseNfoXml(xml) : null;
  } catch {
    // A malformed sidecar should not prevent checking the next candidate.
    return null;
  }
}

export function findLocalNfo(
  videoFilePath: string, expectedCode?: string, local?: ReturnType<typeof indexLocalFiles>,
): LocalNfoMetadata | null {
  const dir = path.dirname(videoFilePath);
  const stem = path.basename(videoFilePath, path.extname(videoFilePath));
  const { nfos, metadata } = local ?? indexLocalFiles(fs.readdirSync(dir, { withFileTypes: true }));
  const sameName = nfos.get(`${stem}.nfo`.toLowerCase());
  for (const name of nfoCandidates(nfos, sameName)) {
    if (!metadata.has(name)) metadata.set(name, readNfo(path.join(dir, name)));
    const nfo = metadata.get(name);
    if (!nfo) continue;
    if (name !== sameName && expectedCode && nfo.code && movieCodeKey(nfo.code) !== expectedCode) continue;
    return nfo;
  }
  return null;
}

export function findLocalArtwork(videoFilePath: string, local?: ReturnType<typeof indexLocalFiles>): LocalArtworkFiles {
  const dir = path.dirname(videoFilePath);
  const stem = path.basename(videoFilePath, path.extname(videoFilePath)).toLowerCase();
  let posterFile: string | null = null;
  let fanartFile: string | null = null;
  const extrafanartFiles: string[] = [];

  try {
    const { images, hasExtras } = local ?? indexLocalFiles(fs.readdirSync(dir, { withFileTypes: true }));
    for (const name of images) {
      const lower = name.toLowerCase();
      if (
        !posterFile &&
        (lower === 'poster.jpg' ||
          lower === 'poster.png' ||
          lower === 'folder.jpg' ||
          lower.startsWith(`${stem}-poster`) ||
          lower.includes('-poster.'))
      ) {
        posterFile = path.join(dir, name);
      } else if (
        !fanartFile &&
        (lower === 'fanart.jpg' ||
          lower === 'fanart.png' ||
          lower === 'thumb.jpg' ||
          lower.startsWith(`${stem}-fanart`) ||
          lower.includes('-fanart.') ||
          lower.includes('-thumb.'))
      ) {
        fanartFile = path.join(dir, name);
      }
      if (posterFile && fanartFile) break;
    }

    const extraDir = path.join(dir, 'extrafanart');
    if (hasExtras) {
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
