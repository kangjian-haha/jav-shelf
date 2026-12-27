import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createAppServer, type ServerInstance } from '../server/app.js';
import type { ScraperProvider } from '../server/scraper/types.js';

const tmpDirs: string[] = [];
let activeServer: ServerInstance | null = null;

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tmpDirs.push(dir);
  return dir;
}

afterEach(async () => {
  if (activeServer) {
    await activeServer.stop();
    activeServer = null;
  }
  while (tmpDirs.length > 0) {
    const dir = tmpDirs.pop()!;
    try {
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
    } catch {
      // ignore Windows temp cleanup locks
    }
  }
}, 15000);

describe('JAV Shelf end-to-end server', () => {
  it('scans read-only without renaming files, merges CD1/CD2, scrapes metadata, tags, and streams via HTTP Range', { timeout: 20000 }, async () => {
    const dataDir = makeTempDir('jav-shelf-data-');
    const driveDir = makeTempDir('jav-shelf-drive-');

    // Create sample multi-part movie files (never modified!)
    const f1 = path.join(driveDir, 'hhd800.com@SSIS-001-CD1-C.mp4');
    const f2 = path.join(driveDir, 'hhd800.com@SSIS-001-CD2-C.mp4');
    const payload = Buffer.from('0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz');
    fs.writeFileSync(f1, payload);
    fs.writeFileSync(f2, payload);

    const mockProvider: ScraperProvider = {
      id: 'javbus',
      name: 'MockProvider',
      async scrape(code) {
        if (code !== 'SSIS-001') return null;
        return {
          source: 'javbus',
          code: 'SSIS-001',
          title: 'Mock Scraped Feature Film',
          studio: 'S1 NO.1 STYLE',
          releaseDate: '2025-03-10',
          year: 2025,
          durationSec: 7200,
          extrafanartUrls: [],
          actors: ['Yua Mikami'],
          tags: ['4K', 'Single Actress'],
        };
      },
    };

    activeServer = createAppServer({
      dataDir,
      port: 0,
      host: '127.0.0.1',
      customProviders: [mockProvider],
      minVideoBytes: 1,
    });
    const port = await activeServer.start();
    const baseUrl = `http://127.0.0.1:${port}`;

    // Disable autoScrape during drive creation so we test deterministic steps
    await fetch(`${baseUrl}/api/settings`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ autoScrapeOnScan: false }),
    });

    // 1. Add drive & scan
    const driveRes = await fetch(`${baseUrl}/api/drives`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'WD_4TB_TEST',
        rootPath: driveDir,
        autoWatch: false,
        scanImmediately: false,
      }),
    });
    expect(driveRes.status).toBe(201);
    const drive = (await driveRes.json()) as { id: string };

    await activeServer.scanner.scanDrive(drive.id);

    // Original files MUST remain untouched with exact original names
    expect(fs.existsSync(f1)).toBe(true);
    expect(fs.existsSync(f2)).toBe(true);

    // 2. Verify CD1 + CD2 merged into 1 movie with 2 files
    const listRes = await fetch(`${baseUrl}/api/movies`);
    const listData = (await listRes.json()) as { total: number; items: { id: string; code: string; hasSubtitle: boolean; files: { id: string; partNumber: number }[] }[] };
    expect(listData.total).toBe(1);
    const movie = listData.items[0];
    expect(movie.code).toBe('SSIS-001');
    expect(movie.hasSubtitle).toBe(true);
    expect(movie.files).toHaveLength(2);

    // 2b. Verify all sortBy modes succeed (regression check for SQLite string literal quoting in release_desc)
    for (const sortMode of ['added_desc', 'release_desc', 'rating_desc', 'code_asc', 'size_desc', 'plays_desc']) {
      const sortRes = await fetch(`${baseUrl}/api/movies?sortBy=${sortMode}`);
      expect(sortRes.status).toBe(200);
    }

    // 3. Add custom tag, then rescrape -> custom tag must survive scrape!
    await fetch(`${baseUrl}/api/movies/${movie.id}/tags`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: '我的最爱' }),
    });

    const scrapeRes = await fetch(`${baseUrl}/api/movies/${movie.id}/rescrape`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    const scrapeBody = (await scrapeRes.json()) as {
      ok: boolean;
      movie: {
        title: string;
        studio: string;
        actors: { name: string }[];
        tags: { name: string; kind: string }[];
      };
    };
    expect(scrapeBody.ok).toBe(true);
    expect(scrapeBody.movie.title).toBe('Mock Scraped Feature Film');
    expect(scrapeBody.movie.studio).toBe('S1 NO.1 STYLE');
    expect(scrapeBody.movie.actors.map((a) => a.name)).toContain('Yua Mikami');
    expect(scrapeBody.movie.tags.some((t) => t.name === '我的最爱' && t.kind === 'custom')).toBe(true);
    expect(scrapeBody.movie.tags.some((t) => t.name === 'Single Actress' && t.kind === 'scraped')).toBe(true);

    // 3b. Verify two-step scrape-preview (read-only) and scrape-apply (commits confirmed metadata)
    const previewRes = await fetch(`${baseUrl}/api/movies/${movie.id}/scrape-preview`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: 'SSIS-001', provider: 'javbus' }),
    });
    expect(previewRes.status).toBe(200);
    const previewBody = (await previewRes.json()) as {
      ok: boolean;
      metadata?: { code: string; title: string; source: string };
    };
    expect(previewBody.ok).toBe(true);
    expect(previewBody.metadata?.title).toBe('Mock Scraped Feature Film');

    // Apply modified preview metadata and verify custom tag survives
    const applyRes = await fetch(`${baseUrl}/api/movies/${movie.id}/scrape-apply`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        metadata: {
          ...previewBody.metadata,
          title: 'Confirmed Preview Title',
          extrafanartUrls: [],
          actors: ['Yua Mikami'],
          tags: ['4K', 'Single Actress'],
        },
      }),
    });
    expect(applyRes.status).toBe(200);
    const applyBody = (await applyRes.json()) as {
      ok: boolean;
      movie: { title: string; tags: { name: string; kind: string }[] };
    };
    expect(applyBody.ok).toBe(true);
    expect(applyBody.movie.title).toBe('Confirmed Preview Title');
    expect(applyBody.movie.tags.some((t) => t.name === '我的最爱' && t.kind === 'custom')).toBe(true);

    // 4. Verify HTTP Range (206 Partial Content) streaming for LAN mobile players
    const streamRes = await fetch(`${baseUrl}/api/stream/${movie.files[0].id}`, {
      headers: { Range: 'bytes=0-9' },
    });
    expect(streamRes.status).toBe(206);
    expect(streamRes.headers.get('content-range')).toBe(`bytes 0-9/${payload.length}`);
    const chunk = await streamRes.text();
    expect(chunk).toBe('0123456789');

    // 5. Verify LAN QR endpoint
    const lanRes = await fetch(`${baseUrl}/api/lan/info`);
    const lan = (await lanRes.json()) as { port: number; qrDataUrl: string };
    expect(lan.port).toBe(port);
    expect(lan.qrDataUrl.startsWith('data:image/png;base64,')).toBe(true);

    // 6. Verify custom data directory inspection & migration
    const storageRes = await fetch(`${baseUrl}/api/storage/info`);
    const storageInfo = (await storageRes.json()) as { dataDir: string; dbSizeBytes: number };
    expect(path.resolve(storageInfo.dataDir)).toBe(path.resolve(dataDir));
    expect(storageInfo.dbSizeBytes).toBeGreaterThan(0);

    const newDataDir = makeTempDir('jav-shelf-custom-data-');
    const migrateRes = await fetch(`${baseUrl}/api/storage/change`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetDir: newDataDir, migrateExisting: true }),
    });
    expect(migrateRes.status).toBe(200);
    const migrateBody = (await migrateRes.json()) as { ok: boolean; migrated: boolean; targetDir: string };
    expect(migrateBody.ok).toBe(true);
    expect(migrateBody.migrated).toBe(true);
    expect(fs.existsSync(path.join(newDataDir, 'jav-shelf.sqlite'))).toBe(true);
  });
});
