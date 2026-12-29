import { describe, expect, it } from 'vitest';
import {
  buildJavDbSearchQueries,
  detectJavDbBlockReason,
  findBestJavDbCandidate,
  normalizeJavDbCode,
  parseJavDbDetailHtml,
  parseJavDbScoreText,
  parseJavDbSearchHtml,
} from '../server/scraper/providers/javdb.js';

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

  it('extracts origin-title, preserves actors ordered by female first with actorGenders, and ignores trailer preview anchors', () => {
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
            <a href="/actors/UNKN">素人出演</a>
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
    expect(parsed?.actors).toEqual(['葵つかさ', '乙白さやか', '素人出演', '平田司']);
    expect(parsed?.actorGenders).toEqual({
      '葵つかさ': 'female',
      '乙白さやか': 'female',
      '素人出演': 'unknown',
      '平田司': 'male',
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
});
