import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createAppServer } from '../server/app.js';
import { detectImageMimeAndExt, extractIconCandidatesFromHtml } from '../server/scraper/brandLogos.js';
import { resolveStudioSpec } from '../server/scraper/studioLogos.js';

describe('Brand and Studio Logo services', () => {
  const dirs: string[] = [];

  afterEach(() => {
    for (const d of dirs) {
      fs.rmSync(d, { recursive: true, force: true });
    }
    dirs.length = 0;
  });

  it('resolves Japanese, English, and full-width studio aliases accurately', () => {
    expect(resolveStudioSpec('エスワン ナンバーワンスタイル')?.slug).toBe('s1');
    expect(resolveStudioSpec('S1 NO.1 STYLE')?.slug).toBe('s1');
    expect(resolveStudioSpec('ムーディーズ')?.slug).toBe('moodyz');
    expect(resolveStudioSpec('アイデアポケット')?.slug).toBe('ideapocket');
    expect(resolveStudioSpec('エムズビデオグループ')?.slug).toBe('msvg');
    expect(resolveStudioSpec('プレステージ')?.slug).toBe('prestige');
    expect(resolveStudioSpec('マドンナ')?.slug).toBe('madonna');
    expect(resolveStudioSpec('未知小片商 Studio XYZ')).toBeNull();
  });

  it('validates image magic bytes and rejects HTML error pages', () => {
    const pngBuf = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC',
      'base64',
    );
    expect(detectImageMimeAndExt(pngBuf)).toEqual({ mime: 'image/png', ext: '.png' });

    const htmlBuf = Buffer.from('<!DOCTYPE html><html><title>403 Forbidden</title></html>', 'utf8');
    expect(detectImageMimeAndExt(htmlBuf, 'text/html')).toBeNull();

    const icons = extractIconCandidatesFromHtml(
      `<html><head>
        <link rel="shortcut icon" href="/favicon.ico">
        <link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png">
        <link rel="icon" type="image/svg+xml" href="/logo.svg">
      </head></html>`,
      'https://example.com/',
    );
    expect(icons[0]).toBe('https://example.com/apple-touch-icon.png');
    expect(icons).toContain('https://example.com/logo.svg');
    expect(icons).toContain('https://example.com/favicon.ico');
  });

  it('serves cached real logos or crisp SVG fallbacks from /api/assets/site-logo and /api/assets/studio-logo', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jav-shelf-logos-'));
    dirs.push(tmp);
    const dataDir = path.join(tmp, 'data');

    const srv = createAppServer({ defaultDataDir: dataDir });
    try {
      // 1. Offline fallback returns valid SVG for site & studio
      const siteSvgRes = await srv.app.inject({
        method: 'GET',
        url: '/api/assets/site-logo/javbus?offline=1',
      });
      expect(siteSvgRes.statusCode).toBe(200);
      expect(siteSvgRes.headers['content-type']).toContain('image/svg+xml');
      expect(siteSvgRes.body).toContain('<svg');

      const studioSvgRes = await srv.app.inject({
        method: 'GET',
        url: '/api/assets/studio-logo?name=' + encodeURIComponent('エスワン ナンバーワンスタイル') + '&offline=1',
      });
      expect(studioSvgRes.statusCode).toBe(200);
      expect(studioSvgRes.headers['content-type']).toContain('image/svg+xml');
      expect(studioSvgRes.body).toContain('S1');

      // 2. When a cached PNG exists on disk, endpoint serves it directly
      const pngBuf = Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC',
        'base64',
      );
      fs.writeFileSync(path.join(srv.paths.brandsDir, 'javdb.png'), pngBuf);
      fs.writeFileSync(path.join(srv.paths.studiosDir, 'moodyz.png'), pngBuf);

      const cachedSiteRes = await srv.app.inject({
        method: 'GET',
        url: '/api/assets/site-logo/javdb',
      });
      expect(cachedSiteRes.statusCode).toBe(200);
      expect(cachedSiteRes.headers['content-type']).toContain('image/png');
      expect(cachedSiteRes.rawPayload.equals(pngBuf)).toBe(true);

      const cachedStudioRes = await srv.app.inject({
        method: 'GET',
        url: '/api/assets/studio-logo?name=' + encodeURIComponent('ムーディーズ'),
      });
      expect(cachedStudioRes.statusCode).toBe(200);
      expect(cachedStudioRes.headers['content-type']).toContain('image/png');
      expect(cachedStudioRes.rawPayload.equals(pngBuf)).toBe(true);
    } finally {
      await srv.stop();
    }
  });
});
