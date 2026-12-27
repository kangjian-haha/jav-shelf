/**
 * Generates the Tampermonkey / Violentmonkey userscript (`jav-shelf-helper.user.js`)
 * pre-configured with the local JAV Shelf server address.
 */
export function generateUserscript(options: { serverOrigin: string; version: string }): string {
  const origin = options.serverOrigin.replace(/\/+$/, '');
  const version = options.version || '1.1.0';

  return `// ==UserScript==
// @name         JAV Shelf 本地影库助手 (JavBus / JavDB 已入库提示)
// @namespace    https://github.com/kangjian-haha/jav-shelf
// @version      ${version}
// @description  逛 JavBus / JavDB 等站点时自动检测本地 JAV Shelf 影库：标注已入库影片（含 4K/中字/LTX/硬盘信息）、一键隐藏已入库、详情页直连本地 PotPlayer 播放与打开文件位置。
// @author       JAV Shelf
// @match        *://*.javbus.com/*
// @match        *://javbus.com/*
// @match        *://*.javbus.org/*
// @match        *://*.busfan.*/*
// @match        *://*.cdnbus.*/*
// @match        *://*.seejav.*/*
// @match        *://*.javsee.*/*
// @match        *://*.javdb.com/*
// @match        *://javdb.com/*
// @match        *://javdb*.com/*
// @match        *://*.javdb*.com/*
// @match        *://*.missav.*/*
// @match        *://missav.*/*
// @match        *://*.jable.tv/*
// @grant        GM_xmlhttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_addStyle
// @grant        GM_registerMenuCommand
// @connect      127.0.0.1
// @connect      localhost
// @connect      192.168.*
// @connect      10.*
// @connect      172.*
// @run-at       document-end
// ==/UserScript==

(function () {
  'use strict';

  const DEFAULT_SERVER = ${JSON.stringify(origin)};
  const STORAGE_KEY_SERVER = 'jav_shelf_server_url';
  const STORAGE_KEY_HIDE_OWNED = 'jav_shelf_hide_owned';

  let serverUrl = (GM_getValue(STORAGE_KEY_SERVER, DEFAULT_SERVER) || DEFAULT_SERVER).replace(/\\/+$/, '');
  let hideOwned = Boolean(GM_getValue(STORAGE_KEY_HIDE_OWNED, false));
  let serverOnline = false;

  const codeCache = new Map(); // normKey -> match | null
  const inFlightKeys = new Set();
  const matchedCards = new Set();
  let totalDetectedCards = 0;

  // Register Tampermonkey menu commands
  if (typeof GM_registerMenuCommand === 'function') {
    GM_registerMenuCommand('设置 JAV Shelf 服务地址', () => {
      const next = prompt('请输入本地 JAV Shelf 服务地址（默认 ' + DEFAULT_SERVER + '）：', serverUrl);
      if (next && /^https?:\\/\\//i.test(next.trim())) {
        serverUrl = next.trim().replace(/\\/+$/, '');
        GM_setValue(STORAGE_KEY_SERVER, serverUrl);
        codeCache.clear();
        scanPage(true);
      }
    });
    GM_registerMenuCommand('切换：列表页隐藏已入库影片', () => {
      toggleHideOwned();
    });
  }

  GM_addStyle(\`
    .js-shelf-card-host {
      position: relative !important;
    }
    .js-shelf-owned-card {
      outline: 2px solid rgba(244, 114, 182, 0.78) !important;
      outline-offset: -2px;
      border-radius: 8px;
    }
    .js-shelf-hidden-card {
      display: none !important;
    }
    .js-shelf-badge-wrap {
      position: absolute !important;
      top: 7px !important;
      left: 7px !important;
      z-index: 999 !important;
      display: flex !important;
      flex-wrap: wrap !important;
      gap: 4px !important;
      pointer-events: none !important;
      max-width: calc(100% - 14px) !important;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans SC", sans-serif !important;
    }
    .js-shelf-pill {
      display: inline-flex !important;
      align-items: center !important;
      gap: 4px !important;
      padding: 2px 7px !important;
      border-radius: 999px !important;
      font-size: 11px !important;
      font-weight: 700 !important;
      line-height: 1.35 !important;
      color: #fff !important;
      background: rgba(14, 14, 18, 0.88) !important;
      border: 1px solid rgba(244, 114, 182, 0.72) !important;
      box-shadow: 0 3px 10px rgba(0, 0, 0, 0.48) !important;
      backdrop-filter: blur(6px) !important;
      white-space: nowrap !important;
    }
    .js-shelf-pill.owned {
      background: linear-gradient(135deg, rgba(244, 114, 182, 0.95), rgba(219, 39, 119, 0.95)) !important;
      border-color: rgba(255, 228, 241, 0.65) !important;
      color: #fff !important;
    }
    .js-shelf-pill.offline {
      background: rgba(39, 39, 47, 0.9) !important;
      border-color: rgba(161, 161, 170, 0.55) !important;
      color: #d4d4d8 !important;
    }
    .js-shelf-pill.tag-4k {
      background: rgba(245, 158, 11, 0.92) !important;
      border-color: transparent !important;
      color: #111 !important;
    }
    .js-shelf-pill.tag-sub {
      background: rgba(16, 185, 129, 0.92) !important;
      border-color: transparent !important;
      color: #052e16 !important;
    }
    .js-shelf-pill.tag-ltx {
      background: rgba(56, 189, 248, 0.92) !important;
      border-color: transparent !important;
      color: #082f49 !important;
    }
    .js-shelf-pill.tag-uc {
      background: rgba(244, 63, 94, 0.92) !important;
      border-color: transparent !important;
    }

    /* Detail page status banner */
    .js-shelf-detail-bar {
      margin: 12px 0 16px !important;
      padding: 12px 16px !important;
      border-radius: 12px !important;
      background: linear-gradient(135deg, rgba(17, 17, 22, 0.96), rgba(32, 16, 28, 0.96)) !important;
      border: 1px solid rgba(244, 114, 182, 0.52) !important;
      box-shadow: 0 8px 26px rgba(0, 0, 0, 0.36) !important;
      color: #f4f4f5 !important;
      display: flex !important;
      align-items: center !important;
      justify-content: space-between !important;
      gap: 12px !important;
      flex-wrap: wrap !important;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans SC", sans-serif !important;
    }
    .js-shelf-detail-left {
      display: flex !important;
      align-items: center !important;
      gap: 10px !important;
      flex-wrap: wrap !important;
    }
    .js-shelf-detail-title {
      font-size: 14px !important;
      font-weight: 700 !important;
      color: #f472b6 !important;
    }
    .js-shelf-detail-meta {
      font-size: 12.5px !important;
      color: #d4d4d8 !important;
    }
    .js-shelf-detail-actions {
      display: flex !important;
      align-items: center !important;
      gap: 8px !important;
      flex-wrap: wrap !important;
    }
    .js-shelf-btn {
      display: inline-flex !important;
      align-items: center !important;
      gap: 5px !important;
      padding: 6px 12px !important;
      border-radius: 8px !important;
      font-size: 12.5px !important;
      font-weight: 600 !important;
      cursor: pointer !important;
      border: 1px solid rgba(255, 255, 255, 0.16) !important;
      background: rgba(255, 255, 255, 0.08) !important;
      color: #fff !important;
      text-decoration: none !important;
      transition: transform 0.12s ease, filter 0.15s ease, background 0.15s ease !important;
    }
    .js-shelf-btn:hover {
      background: rgba(255, 255, 255, 0.16) !important;
    }
    .js-shelf-btn.primary {
      background: linear-gradient(135deg, #f68bc3, #f472b6) !important;
      border-color: transparent !important;
      color: #0e1118 !important;
      box-shadow: 0 4px 14px rgba(244, 114, 182, 0.38) !important;
    }
    .js-shelf-btn.primary:hover {
      filter: brightness(0.94) !important;
    }
    .js-shelf-btn:disabled {
      opacity: 0.45 !important;
      cursor: not-allowed !important;
    }

    /* Floating bottom-right HUD */
    #js-shelf-hud {
      position: fixed !important;
      right: 16px !important;
      bottom: 16px !important;
      z-index: 2147483640 !important;
      display: flex !important;
      align-items: center !important;
      gap: 9px !important;
      padding: 7px 12px !important;
      border-radius: 999px !important;
      background: rgba(12, 12, 16, 0.92) !important;
      border: 1px solid rgba(244, 114, 182, 0.42) !important;
      box-shadow: 0 10px 30px rgba(0, 0, 0, 0.48) !important;
      backdrop-filter: blur(12px) !important;
      color: #f4f4f5 !important;
      font-size: 12px !important;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans SC", sans-serif !important;
      user-select: none !important;
    }
    #js-shelf-hud .js-dot {
      width: 8px !important;
      height: 8px !important;
      border-radius: 50% !important;
      background: #71717a !important;
      flex-shrink: 0 !important;
    }
    #js-shelf-hud .js-dot.online {
      background: #34d399 !important;
      box-shadow: 0 0 8px rgba(52, 211, 153, 0.65) !important;
    }
    #js-shelf-hud .js-dot.offline {
      background: #f06565 !important;
    }
    #js-shelf-hud button {
      background: rgba(255, 255, 255, 0.08) !important;
      border: 1px solid rgba(255, 255, 255, 0.14) !important;
      color: #e4e4e7 !important;
      border-radius: 999px !important;
      padding: 3px 9px !important;
      font-size: 11.5px !important;
      font-weight: 600 !important;
      cursor: pointer !important;
    }
    #js-shelf-hud button.active {
      background: rgba(244, 114, 182, 0.24) !important;
      border-color: #f472b6 !important;
      color: #f472b6 !important;
    }
  \`);

  function normalizeCode(raw) {
    if (!raw) return '';
    return String(raw).trim().toUpperCase().replace(/[\\s_]+/g, '-');
  }

  function compactKey(raw) {
    return normalizeCode(raw).replace(/[^A-Z0-9]/g, '');
  }

  function extractCodeFromText(text) {
    if (!text) return null;
    const fc2 = text.match(/FC2(?:[-_\\s]*PPV)?[-_\\s]*(\\d{5,8})/i);
    if (fc2) return 'FC2-PPV-' + fc2[1];
    const std = text.match(/\\b([A-Z]{2,6})[-_\\s]?(\\d{2,5})\\b/i);
    if (std) return std[1].toUpperCase() + '-' + std[2];
    const h = text.match(/\\b(\\d{6}[-_]\\d{2,4})\\b/);
    if (h) return h[1].replace('_', '-');
    return null;
  }

  function formatBytes(bytes) {
    if (!bytes || bytes <= 0) return '';
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    let i = 0;
    let v = bytes;
    while (v >= 1024 && i < units.length - 1) {
      v /= 1024;
      i++;
    }
    return v.toFixed(i >= 3 ? 2 : 1) + ' ' + units[i];
  }

  function gmJson(method, path, payload) {
    return new Promise((resolve, reject) => {
      GM_xmlhttpRequest({
        method,
        url: serverUrl + path,
        headers: { 'Content-Type': 'application/json' },
        data: payload !== undefined ? JSON.stringify(payload) : undefined,
        timeout: 6000,
        onload: (res) => {
          if (res.status >= 200 && res.status < 300) {
            try {
              resolve(JSON.parse(res.responseText || '{}'));
            } catch {
              resolve({});
            }
          } else {
            reject(new Error('HTTP ' + res.status));
          }
        },
        onerror: () => reject(new Error('无法连接本地 JAV Shelf')),
        ontimeout: () => reject(new Error('连接本地 JAV Shelf 超时')),
      });
    });
  }

  function ensureHud() {
    let hud = document.getElementById('js-shelf-hud');
    if (hud) return hud;
    hud = document.createElement('div');
    hud.id = 'js-shelf-hud';
    hud.innerHTML = \`
      <span class="js-dot" id="js-hud-dot"></span>
      <span style="font-weight:700;color:#f472b6;">JAV Shelf</span>
      <span id="js-hud-text" style="color:#a1a1aa;">检测中...</span>
      <button type="button" id="js-hud-hide">隐藏已入库</button>
      <button type="button" id="js-hud-refresh" title="重新核查本页">刷新</button>
    \`;
    document.body.appendChild(hud);
    hud.querySelector('#js-hud-hide').addEventListener('click', toggleHideOwned);
    hud.querySelector('#js-hud-refresh').addEventListener('click', () => {
      codeCache.clear();
      scanPage(true);
    });
    updateHud();
    return hud;
  }

  function updateHud() {
    const hud = document.getElementById('js-shelf-hud');
    if (!hud) return;
    const dot = hud.querySelector('#js-hud-dot');
    const txt = hud.querySelector('#js-hud-text');
    const hideBtn = hud.querySelector('#js-hud-hide');
    dot.className = 'js-dot ' + (serverOnline ? 'online' : 'offline');
    if (!serverOnline) {
      txt.textContent = '未连接（请先启动客户端）';
    } else if (totalDetectedCards > 0) {
      txt.textContent = '本页已入库 ' + matchedCards.size + ' / ' + totalDetectedCards;
    } else {
      txt.textContent = '已连接本地影库';
    }
    hideBtn.className = hideOwned ? 'active' : '';
    hideBtn.textContent = hideOwned ? '已隐藏入库 (' + matchedCards.size + ')' : '隐藏已入库';
  }

  function toggleHideOwned() {
    hideOwned = !hideOwned;
    GM_setValue(STORAGE_KEY_HIDE_OWNED, hideOwned);
    for (const cardEl of matchedCards) {
      cardEl.classList.toggle('js-shelf-hidden-card', hideOwned);
    }
    updateHud();
  }

  function collectListCards() {
    const found = [];
    const seenEl = new Set();

    const addCard = (cardEl, badgeTarget, code) => {
      if (!cardEl || !code || seenEl.has(cardEl)) return;
      seenEl.add(cardEl);
      found.push({ cardEl, badgeTarget: badgeTarget || cardEl, code: normalizeCode(code) });
    };

    // 1. JavBus cards: a.movie-box
    document.querySelectorAll('a.movie-box').forEach((a) => {
      const dateEl = a.querySelector('date');
      const fromDate = dateEl ? extractCodeFromText(dateEl.textContent) : null;
      const fromHref = extractCodeFromText(a.getAttribute('href') || '');
      const code = fromDate || fromHref;
      const itemWrap = a.closest('.item') || a;
      const photoFrame = a.querySelector('.photo-frame') || a;
      if (code) addCard(itemWrap, photoFrame, code);
    });

    // 2. JavDB cards: .movie-list .item
    document.querySelectorAll('.movie-list .item').forEach((item) => {
      const strong = item.querySelector('.video-title strong');
      const fromStrong = strong ? extractCodeFromText(strong.textContent) : null;
      const fromTitle = extractCodeFromText(item.querySelector('.video-title')?.textContent || '');
      const code = fromStrong || fromTitle;
      const cover = item.querySelector('.cover') || item.querySelector('a.box') || item;
      if (code) addCard(item, cover, code);
    });

    // 3. MissAV / Jable generic cards
    if (found.length === 0) {
      document.querySelectorAll('.thumbnail, .video-img-box, .group').forEach((el) => {
        const link = el.querySelector('a[href]');
        if (!link) return;
        const code = extractCodeFromText(link.getAttribute('href') || '') || extractCodeFromText(el.textContent || '');
        if (code) addCard(el, el, code);
      });
    }

    return found;
  }

  function detectDetailPage() {
    // 1. JavBus detail page
    const busInfo = document.querySelector('.row.movie .info');
    if (busInfo) {
      const spans = busInfo.querySelectorAll('p span');
      for (let i = 0; i < spans.length; i++) {
        if (/識別碼|识别码/i.test(spans[i].textContent || '')) {
          const val = spans[i + 1]?.textContent?.trim();
          const code = extractCodeFromText(val || '') || normalizeCode(val || '');
          if (code) {
            return { code, anchor: document.querySelector('.row.movie') || busInfo };
          }
        }
      }
      const fromPath = extractCodeFromText(location.pathname);
      if (fromPath) return { code: fromPath, anchor: document.querySelector('.row.movie') || busInfo };
    }

    // 2. JavDB detail page
    const dbPanel = document.querySelector('.movie-panel-info');
    if (dbPanel) {
      const codeSpan = dbPanel.querySelector('.first-block .value') || document.querySelector('.title.is-4 strong');
      const code = extractCodeFromText(codeSpan?.textContent || '') || normalizeCode(codeSpan?.textContent || '');
      if (code) {
        return { code, anchor: document.querySelector('.video-meta-panel') || dbPanel };
      }
    }

    return null;
  }

  function renderCardBadge(entry, match) {
    const { cardEl, badgeTarget } = entry;
    badgeTarget.classList.add('js-shelf-card-host');
    cardEl.classList.add('js-shelf-owned-card');
    if (hideOwned) cardEl.classList.add('js-shelf-hidden-card');
    matchedCards.add(cardEl);

    let wrap = badgeTarget.querySelector('.js-shelf-badge-wrap');
    if (!wrap) {
      wrap = document.createElement('div');
      wrap.className = 'js-shelf-badge-wrap';
      badgeTarget.appendChild(wrap);
    }

    const parts = [];
    parts.push(
      '<span class="js-shelf-pill ' +
        (match.driveOnline ? 'owned' : 'offline') +
        '">✓ 已入库' +
        (match.driveOnline ? '' : '·离线') +
        '</span>',
    );
    if (match.is4k) parts.push('<span class="js-shelf-pill tag-4k">4K</span>');
    if (match.hasSubtitle) parts.push('<span class="js-shelf-pill tag-sub">中字</span>');
    if (match.isLtx) parts.push('<span class="js-shelf-pill tag-ltx">LTX</span>');
    if (match.isUncensored) parts.push('<span class="js-shelf-pill tag-uc">无码</span>');

    wrap.innerHTML = parts.join('');
    cardEl.title =
      'JAV Shelf 已收录：' +
      match.code +
      '\\n硬盘：' +
      match.driveName +
      (match.driveOnline ? '（在线）' : '（离线）') +
      (match.totalSizeBytes ? '\\n体积：' + formatBytes(match.totalSizeBytes) : '') +
      (match.isWatched ? '\\n状态：已看 (' + match.playCount + ' 次)' : '\\n状态：未看');
  }

  function renderDetailBanner(anchor, match) {
    let bar = document.getElementById('js-shelf-detail-bar');
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'js-shelf-detail-bar';
      bar.className = 'js-shelf-detail-bar';
      anchor.parentNode.insertBefore(bar, anchor);
    }

    const badges = [];
    if (match.is4k) badges.push('<span class="js-shelf-pill tag-4k">4K</span>');
    if (match.hasSubtitle) badges.push('<span class="js-shelf-pill tag-sub">中字</span>');
    if (match.isLtx) badges.push('<span class="js-shelf-pill tag-ltx">LTX</span>');
    if (match.isUncensored) badges.push('<span class="js-shelf-pill tag-uc">无码/破解</span>');

    bar.innerHTML = \`
      <div class="js-shelf-detail-left">
        <span class="js-shelf-detail-title">✓ JAV Shelf 本地影库已收录</span>
        \${badges.join('')}
        <span class="js-shelf-detail-meta">
          硬盘：\${match.driveName}（\${match.driveOnline ? '在线' : '离线'}）
          \${match.resolution ? ' · ' + match.resolution : ''}
          \${match.totalSizeBytes ? ' · ' + formatBytes(match.totalSizeBytes) : ''}
          \${match.isWatched ? ' · 已看 ' + match.playCount + ' 次' : ' · 未看'}
        </span>
      </div>
      <div class="js-shelf-detail-actions">
        <button type="button" class="js-shelf-btn primary" id="js-play-btn" \${match.driveOnline ? '' : 'disabled'}>
          ▶ PotPlayer 播放
        </button>
        <button type="button" class="js-shelf-btn" id="js-reveal-btn" \${match.driveOnline ? '' : 'disabled'}>
          📂 打开文件位置
        </button>
        <a class="js-shelf-btn" href="\${serverUrl}" target="_blank" rel="noopener">
          ↗ 打开影库
        </a>
      </div>
    \`;

    const playBtn = bar.querySelector('#js-play-btn');
    playBtn?.addEventListener('click', async () => {
      playBtn.textContent = '正在启动...';
      try {
        await gmJson('POST', '/api/movies/' + encodeURIComponent(match.id) + '/play', {});
        playBtn.textContent = '✓ 已呼起播放器';
        setTimeout(() => {
          playBtn.textContent = '▶ PotPlayer 播放';
        }, 2000);
      } catch (err) {
        alert('启动播放器失败：' + (err?.message || err));
        playBtn.textContent = '▶ PotPlayer 播放';
      }
    });

    const revealBtn = bar.querySelector('#js-reveal-btn');
    revealBtn?.addEventListener('click', async () => {
      try {
        await gmJson('POST', '/api/movies/' + encodeURIComponent(match.id) + '/reveal', {});
      } catch (err) {
        alert('打开目录失败：' + (err?.message || err));
      }
    });
  }

  async function scanPage(force = false) {
    ensureHud();
    const cards = collectListCards();
    const detail = detectDetailPage();
    totalDetectedCards = cards.length;
    if (force) matchedCards.clear();

    const toQuery = [];
    const consider = (code) => {
      const k = compactKey(code);
      if (!k) return;
      if (force || (!codeCache.has(k) && !inFlightKeys.has(k))) {
        inFlightKeys.add(k);
        toQuery.push(code);
      }
    };

    for (const c of cards) consider(c.code);
    if (detail) consider(detail.code);

    if (toQuery.length > 0) {
      try {
        const res = await gmJson('POST', '/api/integration/check-codes', {
          codes: Array.from(new Set(toQuery)),
        });
        serverOnline = true;
        const matches = res?.matches || {};
        for (const raw of toQuery) {
          const k = compactKey(raw);
          inFlightKeys.delete(k);
          codeCache.set(k, matches[k] || null);
        }
      } catch {
        serverOnline = false;
        for (const raw of toQuery) {
          inFlightKeys.delete(compactKey(raw));
        }
      }
    } else if (!serverOnline) {
      try {
        await gmJson('GET', '/api/stats');
        serverOnline = true;
      } catch {
        serverOnline = false;
      }
    }

    for (const c of cards) {
      const m = codeCache.get(compactKey(c.code));
      if (m) renderCardBadge(c, m);
    }

    if (detail) {
      const m = codeCache.get(compactKey(detail.code));
      if (m) renderDetailBanner(detail.anchor, m);
    }

    updateHud();
  }

  let debounceTimer = null;
  function scheduleScan() {
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      void scanPage(false);
    }, 350);
  }

  // Initial scan + watch dynamic infinite-scroll / AJAX content
  void scanPage(false);
  const observer = new MutationObserver(() => scheduleScan());
  observer.observe(document.body, { childList: true, subtree: true });
})();
`;
}
