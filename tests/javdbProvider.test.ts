import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  parseJavDbActorSearchHtml,
  resolveActorHomepageUrl,
} from '../server/scraper/actorProfileScraper.js';
import {
  deriveJavDbThumbFallback,
  detectImageSignature,
  downloadImageWithFallback,
} from '../server/scraper/httpClient.js';
import {
  buildJavDbSearchQueries,
  detectJavDbBlockReason,
  findBestJavDbCandidate,
  normalizeJavDbCode,
  parseJavDbDetailHtml,
  parseJavDbScoreText,
  parseJavDbSearchHtml,
} from '../server/scraper/providers/javdb.js';

// Valid tiny PNG and JPEG buffers (> 512 bytes to satisfy default downloadImageWithFallback minBytes)
const SAMPLE_PNG_BUF = Buffer.concat([
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC',
    'base64',
  ),
  Buffer.alloc(600, 0),
]);
const SAMPLE_JPG_BUF = Buffer.concat([
  Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]),
  Buffer.alloc(600, 0x22),
  Buffer.from([0xff, 0xd9]),
]);

describe('JavDbProvider helpers', () => {
  it('normalizes FC2-PPV, zero-padded, and hyphenated codes consistently', () => {
    expect(normalizeJavDbCode('FC2-PPV-3912045')).toBe('FC2-3912045');
    expect(normalizeJavDbCode('fc2-3912045')).toBe('FC2-3912045');
    expect(normalizeJavDbCode('SSIS-00001')).toBe('SSIS-1');
    expect(normalizeJavDbCode('SSIS-001')).toBe('SSIS-1');
    expect(buildJavDbSearchQueries('FC2-PPV-3912045')).toEqual(['FC2-PPV-3912045', 'FC2-3912045']);
  });

  it('parses search HTML and picks exact candidate over nearby codes', () => {
    const html = `
      <div class="movie-list">
        <div class="item">
          <a class="box" href="/v/V4kqEA">
            <div class="cover"><img src="https://c0.jdbstatic.com/covers/v4/V4kqEA.jpg" /></div>
            <div class="video-title"><strong>FCZ-039</strong> みこと</div>
            <div class="meta">2026-12-25</div>
          </a>
        </div>
        <div class="item">
          <a class="box" href="/v/GZQpGJ">
            <div class="cover"><img src="https://c0.jdbstatic.com/covers/gz/GZQpGJ.jpg" /></div>
            <div class="video-title"><strong>FCZ-032</strong> まいか</div>
            <div class="meta">2026-08-27</div>
          </a>
        </div>
      </div>
    `;
    const candidates = parseJavDbSearchHtml(html, 'https://javdb.com');
    expect(candidates).toHaveLength(2);
    const best = findBestJavDbCandidate(candidates, 'FCZ-032');
    expect(best?.href).toBe('/v/GZQpGJ');
    expect(best?.title).toBe('まいか');
    expect(best?.releaseDate).toBe('2026-08-27');
  });

  it('classifies class="actor-female" as female and classless JavDB actor links as male, ordering females first', () => {
    const html = `
      <h2 class="title is-4">
        <strong>ABP-178 </strong>
        <strong class="current-title">桃谷エリカ测试作品</strong>
      </h2>
      <div class="column-video-cover">
        <img class="video-cover" src="https://c0.jdbstatic.com/covers/mn/MnA4.jpg" />
      </div>
      <nav class="movie-panel-info">
        <div class="panel-block"><strong>番號:</strong><span class="value">ABP-178</span></div>
        <div class="panel-block">
          <strong>演員:</strong>
          <span class="value">
            <a href="/actors/m1">森林原人</a>
            <a class="actor-female" href="/actors/gwE">桃谷エリカ</a>
            <a href="/actors/m2">南佳也</a>
          </span>
        </div>
      </nav>
      <div class="tile-images preview-images">
        <a class="tile-item preview-video-container" href="/login">
          <img class="video-cover" src="https://c0.jdbstatic.com/covers/mn/MnA4.jpg" />
        </a>
        <a class="tile-item" href="https://c0.jdbstatic.com/samples/mn/MnA4_l_0.jpg" data-fancybox="gallery">
          <img src="https://c0.jdbstatic.com/samples/mn/MnA4_s_0.jpg" />
        </a>
        <a class="tile-item" href="https://c0.jdbstatic.com/samples/mn/MnA4_l_1.jpg" data-fancybox="gallery">
          <img src="https://c0.jdbstatic.com/samples/mn/MnA4_s_1.jpg" />
        </a>
      </div>
    `;

    const parsed = parseJavDbDetailHtml(html, 'ABP-178', 'https://javdb.com');
    expect(parsed).not.toBeNull();
    expect(parsed?.actors).toEqual(['桃谷エリカ', '森林原人', '南佳也']);
    expect(parsed?.actorGenders).toEqual({
      '桃谷エリカ': 'female',
      '森林原人': 'male',
      '南佳也': 'male',
    });
    expect(parsed?.actorUrls).toEqual({
      '桃谷エリカ': { javdbUrl: 'https://javdb.com/actors/gwE' },
      '森林原人': { javdbUrl: 'https://javdb.com/actors/m1' },
      '南佳也': { javdbUrl: 'https://javdb.com/actors/m2' },
    });
    expect(parsed?.extrafanartUrls).toEqual([
      'https://c0.jdbstatic.com/samples/mn/MnA4_l_0.jpg',
      'https://c0.jdbstatic.com/samples/mn/MnA4_l_1.jpg',
    ]);
    expect(parsed?.extrafanartFallbacks).toEqual({
      'https://c0.jdbstatic.com/samples/mn/MnA4_l_0.jpg': 'https://c0.jdbstatic.com/samples/mn/MnA4_s_0.jpg',
      'https://c0.jdbstatic.com/samples/mn/MnA4_l_1.jpg': 'https://c0.jdbstatic.com/samples/mn/MnA4_s_1.jpg',
    });
  });

  it('extracts origin-title, handles legacy symbol tags alongside classless male links, and ignores trailer anchors', () => {
    const html = `
      <h2 class="title is-4">
        <strong>SSIS-001 </strong>
        <strong class="current-title">中文标题示例</strong>
        <span style="display: none" class="origin-title">日本語オリジナルタイトル</span>
      </h2>
      <div class="column-video-cover">
        <a href="https://c0.jdbstatic.com/covers/zy/ZY5eq_full.jpg">
          <img class="video-cover" src="https://c0.jdbstatic.com/covers/zy/ZY5eq.jpg" />
        </a>
      </div>
      <nav class="movie-panel-info">
        <div class="panel-block"><strong>番號:</strong><span class="value">SSIS-001</span><a data-clipboard-text="SSIS-001">复制</a></div>
        <div class="panel-block"><strong>日期:</strong><span class="value">2021-02-19</span></div>
        <div class="panel-block"><strong>時長:</strong><span class="value">150 分鍾</span></div>
        <div class="panel-block"><strong>評分:</strong><span class="value"><span class="score-stars"></span> 4.42分, 由1,280人評價</span></div>
        <div class="panel-block"><strong>片商:</strong><span class="value"><a href="/makers/1">S1 NO.1 STYLE</a></span></div>
        <div class="panel-block"><strong>導演:</strong><span class="value">N/A</span></div>
        <div class="panel-block"><strong>類別:</strong><span class="value"><a href="/tags/1">戲劇</a><a href="/tags/2">4K</a></span></div>
        <div class="panel-block">
          <strong>演員:</strong>
          <span class="value">
            <a href="/actors/8VNb9">平田司</a><strong class="symbol male">♂</strong>
            <a class="actor-female" href="/actors/A5yq">葵つかさ</a><strong class="symbol female">♀</strong>
            <a href="/actors/AGR0">乙白さやか</a><strong class="symbol female">♀</strong>
            <a href="/actors/UNKN">素人男优</a>
          </span>
        </div>
      </nav>
      <div class="preview-images">
        <a class="tile-item preview-video" href="#preview-video">Trailer</a>
        <a class="tile-item" href="https://c0.jdbstatic.com/trailers/zy.mp4">Video</a>
        <a class="tile-item" href="https://c0.jdbstatic.com/samples/zy/ZY5eq_l_0.jpg">Img0</a>
        <a class="tile-item" href="/samples/fallback"><img data-src="https://c0.jdbstatic.com/samples/zy/ZY5eq_l_1.jpg" /></a>
      </div>
    `;

    const parsed = parseJavDbDetailHtml(html, 'SSIS-001', 'https://javdb.com');
    expect(parsed).not.toBeNull();
    expect(parsed?.title).toBe('中文标题示例');
    expect(parsed?.originalTitle).toBe('日本語オリジナルタイトル');
    expect(parsed?.fanartUrl).toBe('https://c0.jdbstatic.com/covers/zy/ZY5eq_full.jpg');
    expect(parsed?.director).toBeNull();
    expect(parsed?.actors).toEqual(['葵つかさ', '乙白さやか', '平田司', '素人男优']);
    expect(parsed?.actorGenders).toEqual({
      '葵つかさ': 'female',
      '乙白さやか': 'female',
      '平田司': 'male',
      '素人男优': 'male',
    });
    expect(parsed?.extrafanartUrls).toEqual([
      'https://c0.jdbstatic.com/samples/zy/ZY5eq_l_0.jpg',
      'https://c0.jdbstatic.com/samples/zy/ZY5eq_l_1.jpg',
    ]);
    expect(parsed?.durationSec).toBe(9000);
    expect(parsed?.communityRating).toBe(4.42);
    expect(parsed?.communityRatingCount).toBe(1280);
    expect(parsed?.studio).toBe('S1 NO.1 STYLE');
    expect(parsed?.tags).toEqual(['戲劇', '4K']);
  });

  it('supports plain-text Maker/Seller/Label fields and clipboard code matching userscript behavior', () => {
    const html = `
      <h2 class="title is-4">
        <strong class="current-title">FC2-PPV-3912045 - 卖家测试标题</strong>
      </h2>
      <div class="column-video-cover"><img class="video-cover" data-src="https://c0.jdbstatic.com/covers/fc/3912045.jpg" /></div>
      <nav class="movie-panel-info">
        <div class="panel-block"><strong>番號:</strong><span class="value">FC2-3912045</span><button data-clipboard-text="FC2-PPV-3912045"></button></div>
        <div class="panel-block"><strong>賣家:</strong><span class="value">独立卖家A</span></div>
        <div class="panel-block"><strong>標籤:</strong><span class="value"><a href="/tags/9">素人</a></span></div>
      </nav>
    `;

    const parsed = parseJavDbDetailHtml(html, 'FC2-3912045', 'https://javdb.com');
    expect(parsed).not.toBeNull();
    expect(parsed?.code).toBe('FC2-PPV-3912045');
    expect(parsed?.title).toBe('卖家测试标题');
    expect(parsed?.studio).toBe('独立卖家A');
    expect(parsed?.tags).toEqual(['素人']);
    expect(parsed?.fanartUrl).toBe('https://c0.jdbstatic.com/covers/fc/3912045.jpg');
  });

  it('parses JavDB score strings across Traditional, Simplified, English, and invalid inputs', () => {
    expect(parseJavDbScoreText('4.35分, 由256人評價')).toEqual({ rating: 4.35, count: 256 });
    expect(parseJavDbScoreText('4.48分, 由 1,234 人评价')).toEqual({ rating: 4.48, count: 1234 });
    expect(parseJavDbScoreText('4.12, by 89 users')).toEqual({ rating: 4.12, count: 89 });
    expect(parseJavDbScoreText('0分, 由0人評價')).toBeNull();
    expect(parseJavDbScoreText('N/A')).toBeNull();
  });

  it('detects HTTP 200 region blocks and real JavDB /auth/signin login walls accurately', () => {
    expect(detectJavDbBlockReason(200, '<html><body>由於版權限制，您所在的地區禁止訪問</body></html>', false)).toContain(
      '地区或版权限制',
    );
    expect(
      detectJavDbBlockReason(
        200,
        '<html><head><title>登入 | JavDB 成人影片數據庫</title></head><body><form action="/auth/signin"></form></body></html>',
        true,
      ),
    ).toContain('登录');
    expect(detectJavDbBlockReason(200, '<div class="movie-list"></div>', false)).toBeNull();
  });

  it('validates image magic bytes and falls back from blocked HTML _l_ still to valid _s_ still and no-Referer retry', async () => {
    expect(detectImageSignature(SAMPLE_PNG_BUF)).toEqual({ ext: '.png', mime: 'image/png' });
    expect(detectImageSignature(SAMPLE_JPG_BUF)).toEqual({ ext: '.jpg', mime: 'image/jpeg' });
    expect(detectImageSignature(Buffer.from('<!doctype html><html>Cloudflare</html>'))).toBeNull();
    expect(deriveJavDbThumbFallback('https://c0.jdbstatic.com/samples/mn/MnA4_l_0.jpg')).toBe(
      'https://c0.jdbstatic.com/samples/mn/MnA4_s_0.jpg',
    );
    expect(deriveJavDbThumbFallback('https://c0.jdbstatic.com/covers/mn/MnA4.jpg')).toBeNull();

    const server = http.createServer((req, res) => {
      if (req.url === '/samples/mn/MnA4_l_0.jpg') {
        // Simulate Cloudflare challenge HTML returned with 200
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end('<!DOCTYPE html><html><title>Just a moment...</title><body>' + 'x'.repeat(800) + '</body></html>');
        return;
      }
      if (req.url === '/samples/mn/MnA4_s_0.jpg') {
        res.writeHead(200, { 'Content-Type': 'image/png' });
        res.end(SAMPLE_PNG_BUF);
        return;
      }
      if (req.url === '/samples/mn/no_ref_l_1.jpg') {
        if (req.headers.referer) {
          res.writeHead(403, { 'Content-Type': 'text/plain' });
          res.end('Hotlink blocked');
          return;
        }
        res.writeHead(200, { 'Content-Type': 'image/jpeg' });
        res.end(SAMPLE_JPG_BUF);
        return;
      }
      res.writeHead(404);
      res.end('not found');
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jav-shelf-still-test-'));

    try {
      const dest1 = path.join(tmp, 'still-1');
      const res1 = await downloadImageWithFallback(
        [`http://127.0.0.1:${port}/samples/mn/MnA4_l_0.jpg`],
        dest1,
        { headers: { Referer: 'https://javdb.com/v/MnA4' } },
      );
      expect(res1).toMatchObject({
        ok: true,
        ext: '.png',
        filePath: `${dest1}.png`,
        usedUrl: `http://127.0.0.1:${port}/samples/mn/MnA4_s_0.jpg`,
      });
      expect(fs.existsSync(`${dest1}.png`)).toBe(true);
      expect(fs.existsSync(`${dest1}.jpg`)).toBe(false);

      const dest2 = path.join(tmp, 'still-2');
      const res2 = await downloadImageWithFallback(
        [`http://127.0.0.1:${port}/samples/mn/no_ref_l_1.jpg`],
        dest2,
        { headers: { Referer: 'https://javdb.com/v/MnA4' } },
      );
      expect(res2).toMatchObject({
        ok: true,
        ext: '.jpg',
        filePath: `${dest2}.jpg`,
        usedUrl: `http://127.0.0.1:${port}/samples/mn/no_ref_l_1.jpg`,
      });
      expect(fs.existsSync(`${dest2}.jpg`)).toBe(true);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('parses JavDB actor search cards by name/aliases and rebases actor homepage URLs onto configured mirrors', () => {
    const html = `
      <nav>
        <a class="navbar-item" href="/actors/censored">有碼</a>
        <a class="navbar-item" href="/actors/uncensored">無碼</a>
      </nav>
      <div class="box actor-box">
        <a href="/actors/Nw9Qr" title="　大島丈　森林原人">
          <strong>大島丈　森林原人</strong>
        </a>
      </div>
      <div class="box actor-box">
        <a href="/actors/PpQ0" title="森林原人">
          <strong>森林原人</strong>
        </a>
      </div>
      <div class="box actor-box">
        <a href="/actors/gwE" title="桃谷繪裏香, 桃谷エリカ, りりか, ももえり">
          <strong>桃谷繪裏香</strong>
        </a>
      </div>
    `;

    expect(parseJavDbActorSearchHtml(html, ['森林原人'], 'https://javdb.com')).toBe(
      'https://javdb.com/actors/PpQ0',
    );
    expect(parseJavDbActorSearchHtml(html, ['桃谷エリカ'], 'https://javdb584.com')).toBe(
      'https://javdb584.com/actors/gwE',
    );
    expect(parseJavDbActorSearchHtml(html, ['不存在演员'], 'https://javdb.com')).toBeNull();

    expect(
      resolveActorHomepageUrl(
        'https://javdb.com/actors/gwE',
        'https://javdb584.com/',
        'javdb',
        'https://javdb584.com/search?q=x&f=actor',
      ),
    ).toBe('https://javdb584.com/actors/gwE');
    expect(
      resolveActorHomepageUrl(
        'https://www.javbus.com/star/abc',
        'https://busfan.cfd',
        'javbus',
        'https://busfan.cfd/searchstar/x',
      ),
    ).toBe('https://busfan.cfd/star/abc');
    expect(
      resolveActorHomepageUrl(
        null,
        'https://javdb.com',
        'javdb',
        'https://javdb.com/search?q=x&f=actor',
      ),
    ).toBe('https://javdb.com/search?q=x&f=actor');
  });

  it('extracts all official preview stills from .video-detail > div:nth-child(3) without capping at 8/12 and excludes div:nth-child(5) message-body galleries', () => {
    const officialAnchors = Array.from({ length: 15 }, (_, i) => `
      <a class="tile-item" href="https://c0.jdbstatic.com/samples/ab/AB_${i + 1}.jpg" data-fancybox="gallery">
        <img src="https://c0.jdbstatic.com/samples/ab/AB_${i + 1}_s.jpg" />
      </a>
    `).join('');

    const html = `
      <body>
        <section>
          <div>
            <div class="video-detail">
              <div class="header-wrap"><h2 class="title is-4"><strong>STILL-015</strong><strong class="current-title">全量剧照测试</strong></h2></div>
              <div class="video-meta-panel">
                <div class="column-video-cover"><img class="video-cover" src="https://c0.jdbstatic.com/covers/ab/AB.jpg" /></div>
              </div>
              <div class="columns">
                <div class="column">
                  <article class="message video-panel">
                    <div class="message-body">
                      <div class="tile-images preview-images">
                        ${officialAnchors}
                      </div>
                    </div>
                  </article>
                </div>
              </div>
              <div class="magnets-panel"></div>
              <div class="columns">
                <div class="column">
                  <article class="message video-panel">
                    <div class="message-body">
                      <div class="tile-images preview-images">
                        <a class="tile-item" href="https://c0.jdbstatic.com/reviews/noise_1.jpg" data-fancybox="gallery">
                          <img src="https://c0.jdbstatic.com/reviews/noise_1_s.jpg" />
                        </a>
                        <a class="tile-item" href="https://c0.jdbstatic.com/reviews/noise_2.jpg" data-fancybox="gallery">
                          <img src="https://c0.jdbstatic.com/reviews/noise_2_s.jpg" />
                        </a>
                      </div>
                    </div>
                  </article>
                </div>
              </div>
            </div>
          </div>
        </section>
      </body>
    `;

    const parsed = parseJavDbDetailHtml(html, 'STILL-015', 'https://javdb.com');
    expect(parsed).not.toBeNull();
    expect(parsed!.extrafanartUrls).toHaveLength(15);
    expect(parsed!.extrafanartUrls[0]).toBe('https://c0.jdbstatic.com/samples/ab/AB_1.jpg');
    expect(parsed!.extrafanartUrls[14]).toBe('https://c0.jdbstatic.com/samples/ab/AB_15.jpg');
    expect(parsed!.extrafanartUrls.some((u) => u.includes('noise_'))).toBe(false);

    // Even if div:nth-child(3) has no preview-images and div:nth-child(5) has .preview-images, return empty
    const noOfficialHtml = html.replace(officialAnchors, '').replace('tile-images preview-images', 'empty-box');
    const parsedNoOfficial = parseJavDbDetailHtml(noOfficialHtml, 'STILL-015', 'https://javdb.com');
    expect(parsedNoOfficial!.extrafanartUrls).toEqual([]);
  });
});
