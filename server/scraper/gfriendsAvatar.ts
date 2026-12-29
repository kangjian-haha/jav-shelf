import fs from 'node:fs';
import path from 'node:path';
import type { ActorRecord, LibraryRepository } from '../db/repository.js';
import type { AppPaths } from '../utils/paths.js';
import { sanitizeFilename } from '../utils/paths.js';
import { fetchJavBusActorAvatar, fetchWikipediaActorAvatar } from './actorProfileScraper.js';
import { downloadBinaryFile, fetchText } from './httpClient.js';

export const GFRIENDS_FILETREE_URL =
  'https://raw.githubusercontent.com/gfriends/gfriends/master/Filetree.json';
export const GFRIENDS_CONTENT_BASE =
  'https://raw.githubusercontent.com/gfriends/gfriends/master/Content';

const INDEX_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const DOWNLOAD_CONCURRENCY = 4;

export interface GfriendsEntry {
  dir: string;
  file: string;
  url: string;
  ext: string;
}

export interface ActorAvatarCandidate {
  id: string;
  url: string;
  source: 'gfriends' | 'javbus' | 'wikipedia';
  sourceLabel: string;
  sourceDetail: string;
  isAiFix?: boolean;
  referer?: string;
}

export interface ActorAvatarSyncStatus {
  running: boolean;
  stage: 'idle' | 'loading_index' | 'downloading';
  total: number;
  processed: number;
  matched: number;
  updated: number;
  skipped: number;
  failed: number;
  indexCount: number;
  lastError: string | null;
}

interface RawFiletree {
  Content?: Record<string, Record<string, string>>;
  Information?: {
    TotalNum?: number;
  };
}

export function normalizeActorKey(name: string): string {
  return name.normalize('NFKC').replace(/\s+/g, '').toLowerCase();
}

export function stripImageExtension(filename: string): string {
  return filename.replace(/\.(jpg|jpeg|png|webp|gif)$/i, '');
}

export function formatGfriendsSource(dir: string, file: string): {
  sourceLabel: string;
  sourceDetail: string;
  isAiFix: boolean;
} {
  const isAiFix = /^AI-Fix-/i.test(file);
  const stripped = dir.replace(/^[0-9a-zA-Z]-/, '').trim() || dir;
  const friendlyMap: Record<string, string> = {
    'Hand-Storage': '手工精选',
    'AI-Fix': 'AI 修复库',
  };
  const displayFolder = friendlyMap[stripped] ?? stripped;
  return {
    sourceLabel: `Gfriends · ${displayFolder}`,
    sourceDetail: dir,
    isAiFix,
  };
}

export function parseGfriendsFiletreeAll(rawJson: string): Map<string, GfriendsEntry[]> {
  const parsed = JSON.parse(rawJson) as RawFiletree;
  const content = parsed?.Content;
  if (!content || typeof content !== 'object') {
    throw new Error('Gfriends Filetree.json 格式无效');
  }

  const index = new Map<string, GfriendsEntry[]>();
  const dirs = Object.keys(content).sort((a, b) => a.localeCompare(b));

  for (const dir of dirs) {
    const entries = content[dir];
    if (!entries || typeof entries !== 'object') continue;

    for (const [displayKey, actualRaw] of Object.entries(entries)) {
      if (typeof actualRaw !== 'string' || !actualRaw) continue;
      const baseName = stripImageExtension(displayKey);
      const normKey = normalizeActorKey(baseName);
      if (!normKey) continue;

      const cleanFile = actualRaw.split('?')[0];
      const extMatch = cleanFile.match(/\.(jpg|jpeg|png|webp)$/i);
      const ext = extMatch ? `.${extMatch[1].toLowerCase()}` : '.jpg';
      const url = `${GFRIENDS_CONTENT_BASE}/${encodeURIComponent(dir)}/${encodeURIComponent(cleanFile)}`;

      const list = index.get(normKey);
      if (list) {
        if (!list.some((item) => item.url === url)) {
          list.push({ dir, file: cleanFile, url, ext });
        }
      } else {
        index.set(normKey, [{ dir, file: cleanFile, url, ext }]);
      }
    }
  }

  return index;
}

export function parseGfriendsFiletree(rawJson: string): Map<string, GfriendsEntry> {
  const all = parseGfriendsFiletreeAll(rawJson);
  const firstOnly = new Map<string, GfriendsEntry>();
  for (const [key, list] of all.entries()) {
    if (list.length > 0) {
      firstOnly.set(key, list[0]);
    }
  }
  return firstOnly;
}

export class GfriendsAvatarService {
  private readonly cachePath: string;
  private index: Map<string, GfriendsEntry> | null = null;
  private allIndex: Map<string, GfriendsEntry[]> | null = null;
  private indexLoadedAt = 0;
  private indexLoadingPromise: Promise<Map<string, GfriendsEntry[]>> | null = null;
  private status: ActorAvatarSyncStatus = {
    running: false,
    stage: 'idle',
    total: 0,
    processed: 0,
    matched: 0,
    updated: 0,
    skipped: 0,
    failed: 0,
    indexCount: 0,
    lastError: null,
  };

  constructor(
    private readonly repo: LibraryRepository,
    private readonly paths: AppPaths,
    private readonly filetreeUrl = GFRIENDS_FILETREE_URL,
  ) {
    this.cachePath = path.join(this.paths.dataDir, 'gfriends-filetree.json');
  }

  getStatus(): ActorAvatarSyncStatus {
    return { ...this.status };
  }

  private hasValidLocalAvatar(avatarPath: string | null): boolean {
    if (!avatarPath) return false;
    const abs = path.join(this.paths.mediaDir, avatarPath);
    try {
      const stat = fs.statSync(abs);
      return stat.isFile() && stat.size > 512;
    } catch {
      return false;
    }
  }

  async loadAllIndex(forceRefresh = false): Promise<Map<string, GfriendsEntry[]>> {
    const now = Date.now();
    if (!forceRefresh && this.allIndex && now - this.indexLoadedAt < INDEX_TTL_MS) {
      return this.allIndex;
    }

    if (this.indexLoadingPromise && !forceRefresh) {
      return this.indexLoadingPromise;
    }

    const loader = (async () => {
      // 1. Check local disk cache if fresh
      if (!forceRefresh && fs.existsSync(this.cachePath)) {
        try {
          const stat = fs.statSync(this.cachePath);
          if (now - stat.mtimeMs < INDEX_TTL_MS && stat.size > 1024) {
            const raw = fs.readFileSync(this.cachePath, 'utf8');
            const parsedAll = parseGfriendsFiletreeAll(raw);
            this.setIndexes(parsedAll, stat.mtimeMs);
            return parsedAll;
          }
        } catch {
          // Corrupted cache; fall through to re-download
        }
      }

      // 2. Fetch fresh Filetree.json from GitHub (respecting proxy settings)
      const settings = this.repo.getSettings();
      const res = await fetchText(this.filetreeUrl, {
        proxyEnabled: settings.proxyEnabled,
        proxyUrl: settings.proxyUrl,
        timeoutMs: 30000,
        headers: {
          Accept: 'application/json,text/plain,*/*',
        },
      });

      if (res.status !== 200 || !res.body) {
        throw new Error(`拉取 Gfriends 索引失败 (HTTP ${res.status})，如无法直连 GitHub 请在设置中开启代理`);
      }

      const parsedAll = parseGfriendsFiletreeAll(res.body);
      try {
        const tmpPath = `${this.cachePath}.tmp`;
        fs.writeFileSync(tmpPath, res.body, 'utf8');
        fs.renameSync(tmpPath, this.cachePath);
      } catch {
        // Non-fatal if cache write fails
      }

      this.setIndexes(parsedAll, Date.now());
      return parsedAll;
    })();

    this.indexLoadingPromise = loader;
    try {
      return await loader;
    } finally {
      if (this.indexLoadingPromise === loader) {
        this.indexLoadingPromise = null;
      }
    }
  }

  private setIndexes(all: Map<string, GfriendsEntry[]>, loadedAt: number): void {
    this.allIndex = all;
    const firstOnly = new Map<string, GfriendsEntry>();
    for (const [k, list] of all.entries()) {
      if (list.length > 0) firstOnly.set(k, list[0]);
    }
    this.index = firstOnly;
    this.indexLoadedAt = loadedAt;
    this.status.indexCount = all.size;
  }

  async loadIndex(forceRefresh = false): Promise<Map<string, GfriendsEntry>> {
    await this.loadAllIndex(forceRefresh);
    return this.index ?? new Map();
  }

  lookupEntry(names: string[], index: Map<string, GfriendsEntry>): GfriendsEntry | null {
    for (const rawName of names) {
      if (!rawName) continue;
      const key = normalizeActorKey(rawName);
      const hit = index.get(key);
      if (hit) return hit;
    }
    return null;
  }

  lookupAllEntries(names: string[], allIndex: Map<string, GfriendsEntry[]>): GfriendsEntry[] {
    const out: GfriendsEntry[] = [];
    const seen = new Set<string>();
    for (const rawName of names) {
      if (!rawName) continue;
      const key = normalizeActorKey(rawName);
      const hits = allIndex.get(key);
      if (!hits) continue;
      for (const h of hits) {
        if (seen.has(h.url)) continue;
        seen.add(h.url);
        out.push(h);
      }
    }
    return out;
  }

  async getAvatarCandidates(
    actor: ActorRecord,
    opts: { refreshIndex?: boolean } = {},
  ): Promise<ActorAvatarCandidate[]> {
    const settings = this.repo.getSettings();
    const netOpts = { proxyEnabled: settings.proxyEnabled, proxyUrl: settings.proxyUrl };

    const [gfriendsAll, javbusHit, wikiHit] = await Promise.all([
      this.loadAllIndex(Boolean(opts.refreshIndex)).catch(() => null),
      fetchJavBusActorAvatar(actor.name, actor.javbusUrl, settings).catch(() => null),
      fetchWikipediaActorAvatar(actor.name, netOpts).catch(() => null),
    ]);

    const candidates: ActorAvatarCandidate[] = [];
    const seenUrls = new Set<string>();

    if (gfriendsAll) {
      const entries = this.lookupAllEntries([actor.name, ...actor.aliases], gfriendsAll);
      for (const entry of entries) {
        if (seenUrls.has(entry.url)) continue;
        seenUrls.add(entry.url);
        const fmt = formatGfriendsSource(entry.dir, entry.file);
        candidates.push({
          id: `gfriends:${entry.dir}/${entry.file}`,
          url: entry.url,
          source: 'gfriends',
          sourceLabel: fmt.sourceLabel,
          sourceDetail: `${fmt.sourceDetail} / ${entry.file}`,
          isAiFix: fmt.isAiFix,
        });
      }
    }

    if (javbusHit && !seenUrls.has(javbusHit.url)) {
      seenUrls.add(javbusHit.url);
      candidates.push({
        id: `javbus:${javbusHit.url}`,
        url: javbusHit.url,
        source: 'javbus',
        sourceLabel: 'JavBus 官方站',
        sourceDetail: javbusHit.pageUrl,
        referer: javbusHit.referer,
      });
    }

    if (wikiHit && !seenUrls.has(wikiHit.url)) {
      seenUrls.add(wikiHit.url);
      candidates.push({
        id: `wiki:${wikiHit.url}`,
        url: wikiHit.url,
        source: 'wikipedia',
        sourceLabel: wikiHit.lang === 'zh' ? '中文 Wikipedia' : '日文 Wikipedia',
        sourceDetail: wikiHit.pageUrl,
      });
    }

    return candidates;
  }

  private removePreviousAvatarFile(prevAvatarPath: string | null, keepFileName: string): void {
    if (!prevAvatarPath || !prevAvatarPath.startsWith('actors/')) return;
    const prevBase = path.basename(prevAvatarPath);
    if (prevBase === keepFileName) return;
    const prevAbs = path.join(this.paths.actorsDir, prevBase);
    try {
      if (fs.existsSync(prevAbs)) fs.unlinkSync(prevAbs);
    } catch {
      // ignore cleanup error
    }
  }

  async applyAvatarFromUrl(
    actorId: string,
    url: string,
    source?: string,
    referer?: string,
  ): Promise<ActorRecord | null> {
    const actor = this.repo.getActor(actorId);
    if (!actor) return null;

    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      throw new Error('图片链接格式无效');
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error('仅支持 http / https 图片链接');
    }

    const settings = this.repo.getSettings();
    const effectiveReferer =
      referer ||
      (source === 'javbus'
        ? `${(settings.javbusBaseUrl || 'https://www.javbus.com').replace(/\/+$/, '')}/`
        : undefined);

    const extMatch = parsed.pathname.match(/\.(jpg|jpeg|png|webp|gif)$/i);
    const ext = extMatch ? `.${extMatch[1].toLowerCase()}` : '.jpg';
    const fileName = `${sanitizeFilename(actor.id)}-${Date.now()}${ext}`;
    const destPath = path.join(this.paths.actorsDir, fileName);

    const ok = await downloadBinaryFile(url, destPath, {
      proxyEnabled: settings.proxyEnabled,
      proxyUrl: settings.proxyUrl,
      timeoutMs: 25000,
      headers: effectiveReferer ? { Referer: effectiveReferer } : undefined,
    });

    if (!ok) {
      throw new Error('下载候选头像失败，请检查代理或换一张候选图');
    }

    const prevPath = actor.avatarPath;
    this.repo.updateActorAvatar(actor.id, `actors/${fileName}`);
    this.removePreviousAvatarFile(prevPath, fileName);
    return this.repo.getActor(actor.id);
  }

  applyAvatarFromDataUrl(actorId: string, dataUrl: string): ActorRecord | null {
    const actor = this.repo.getActor(actorId);
    if (!actor) return null;

    const match = dataUrl.match(/^data:image\/(jpeg|jpg|png|webp|gif);base64,([A-Za-z0-9+/=\s]+)$/i);
    if (!match) {
      throw new Error('仅支持 JPG / PNG / WebP / GIF 格式图片');
    }

    const extRaw = match[1].toLowerCase();
    const ext = extRaw === 'jpeg' ? '.jpg' : `.${extRaw}`;
    const buf = Buffer.from(match[2].replace(/\s+/g, ''), 'base64');
    if (buf.length < 128) {
      throw new Error('图片内容过小或损坏');
    }
    if (buf.length > 8 * 1024 * 1024) {
      throw new Error('图片体积不能超过 8 MB');
    }

    fs.mkdirSync(this.paths.actorsDir, { recursive: true });
    const fileName = `${sanitizeFilename(actor.id)}-${Date.now()}${ext}`;
    const destPath = path.join(this.paths.actorsDir, fileName);
    fs.writeFileSync(destPath, buf);

    const prevPath = actor.avatarPath;
    this.repo.updateActorAvatar(actor.id, `actors/${fileName}`);
    this.removePreviousAvatarFile(prevPath, fileName);
    return this.repo.getActor(actor.id);
  }

  startSync(opts: { force?: boolean; refreshIndex?: boolean; actorIds?: string[] } = {}): {
    started: boolean;
    status: ActorAvatarSyncStatus;
  } {
    if (this.status.running) {
      return { started: false, status: this.getStatus() };
    }

    const allActors = this.repo.listActors();
    const idSet = Array.isArray(opts.actorIds) && opts.actorIds.length > 0 ? new Set(opts.actorIds) : null;
    const targets = idSet
      ? allActors.filter((a) => idSet.has(a.id))
      : allActors.filter((a) => a.gender !== 'male');

    this.status = {
      running: true,
      stage: 'loading_index',
      total: targets.length,
      processed: 0,
      matched: 0,
      updated: 0,
      skipped: 0,
      failed: 0,
      indexCount: this.index?.size ?? 0,
      lastError: null,
    };

    void this.runSync(targets, Boolean(opts.force), Boolean(opts.refreshIndex));
    return { started: true, status: this.getStatus() };
  }

  private async runSync(
    targets: { id: string; name: string; aliases: string[]; avatarPath: string | null }[],
    force: boolean,
    refreshIndex: boolean,
  ): Promise<void> {
    try {
      const index = await this.loadIndex(refreshIndex);
      this.status.indexCount = index.size;
      this.status.stage = 'downloading';

      const settings = this.repo.getSettings();
      const dlOpts = {
        proxyEnabled: settings.proxyEnabled,
        proxyUrl: settings.proxyUrl,
        timeoutMs: 20000,
      };

      const queue = [...targets];
      const workerCount = Math.min(DOWNLOAD_CONCURRENCY, Math.max(1, queue.length));

      const worker = async () => {
        while (queue.length > 0) {
          const actor = queue.shift()!;
          if (!force && this.hasValidLocalAvatar(actor.avatarPath)) {
            this.status.skipped++;
            this.status.processed++;
            continue;
          }

          const entry = this.lookupEntry([actor.name, ...actor.aliases], index);
          if (!entry) {
            this.status.processed++;
            continue;
          }

          this.status.matched++;
          const fileName = `${sanitizeFilename(actor.id)}${entry.ext}`;
          const destPath = path.join(this.paths.actorsDir, fileName);
          const ok = await downloadBinaryFile(entry.url, destPath, dlOpts);

          if (ok) {
            this.repo.updateActorAvatar(actor.id, `actors/${fileName}`);
            this.status.updated++;
          } else {
            this.status.failed++;
          }
          this.status.processed++;
        }
      };

      await Promise.all(Array.from({ length: workerCount }, () => worker()));
    } catch (err) {
      this.status.lastError = err instanceof Error ? err.message : String(err);
    } finally {
      this.status.running = false;
      this.status.stage = 'idle';
    }
  }

  /**
   * Automatically fetches missing avatars for actors attached to a freshly scraped movie.
   * Uses Gfriends first, falling back to any scraped source avatar (e.g. JavBus).
   */
  async syncActorsForMovie(
    actorNames: string[],
    fallbackAvatars?: Record<string, string>,
    referer?: string,
  ): Promise<void> {
    if (!actorNames.length) return;

    const missing = actorNames
      .map((name) => this.repo.getActorByName(name))
      .filter(
        (a): a is NonNullable<typeof a> =>
          a !== null && a.gender !== 'male' && !this.hasValidLocalAvatar(a.avatarPath),
      );

    if (missing.length === 0) return;

    let index: Map<string, GfriendsEntry> | null = null;
    try {
      index = await this.loadIndex(false);
    } catch {
      // Offline or GitHub unreachable; still allow fallback avatars from scraper
    }

    const settings = this.repo.getSettings();
    const baseOpts = {
      proxyEnabled: settings.proxyEnabled,
      proxyUrl: settings.proxyUrl,
      timeoutMs: 15000,
    };

    for (const actor of missing) {
      const hit = index ? this.lookupEntry([actor.name, ...actor.aliases], index) : null;
      if (hit) {
        const fileName = `${sanitizeFilename(actor.id)}${hit.ext}`;
        const ok = await downloadBinaryFile(hit.url, path.join(this.paths.actorsDir, fileName), baseOpts);
        if (ok) {
          this.repo.updateActorAvatar(actor.id, `actors/${fileName}`);
          continue;
        }
      }

      const fallbackUrl = fallbackAvatars?.[actor.name];
      if (fallbackUrl) {
        const fileName = `${sanitizeFilename(actor.id)}.jpg`;
        const ok = await downloadBinaryFile(fallbackUrl, path.join(this.paths.actorsDir, fileName), {
          ...baseOpts,
          headers: referer ? { Referer: referer } : undefined,
        });
        if (ok) {
          this.repo.updateActorAvatar(actor.id, `actors/${fileName}`);
        }
      }
    }
  }
}
