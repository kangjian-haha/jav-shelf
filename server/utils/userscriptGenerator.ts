const DEFAULT_MATCH_HOSTS = [
  'javbus.com',
  'javbus.org',
  'javdb.com',
  'jable.tv',
];

/**
 * Extracts normalized hostnames from user-supplied URLs or comma/newline-separated domain lists.
 * Example: "https://www.javdb584.com/v/abc, busfan.cfd" -> ["javdb584.com", "busfan.cfd"]
 */
export function parseExtraDomains(inputs: (string | null | undefined)[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];

  for (const rawInput of inputs) {
    if (!rawInput) continue;
    const tokens = rawInput.split(/[\s,，;；\r\n]+/);
    for (const rawToken of tokens) {
      let token = rawToken.trim().toLowerCase();
      if (!token) continue;

      // Strip leading wildcard prefix like "*."
      token = token.replace(/^\*\./, '');

      let host = '';
      if (/^https?:\/\//i.test(token)) {
        try {
          host = new URL(token).hostname.toLowerCase();
        } catch {
          continue;
        }
      } else {
        // Strip path/query/hash and optional port
        host = token.split(/[/?#]/)[0].replace(/:\d+$/, '');
      }

      host = host.replace(/^www\./, '').replace(/^\.+|\.+$/g, '');
      if (!host || host === 'localhost' || /^\d+\.\d+\.\d+\.\d+$/.test(host)) continue;
      if (!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/.test(host)) {
        continue;
      }

      if (!seen.has(host)) {
        seen.add(host);
        out.push(host);
      }
    }
  }

  return out;
}

/**
 * Generates the Tampermonkey / Violentmonkey userscript (`jav-shelf-helper.user.js`)
 * pre-configured with the local JAV Shelf server address and custom mirror domains.
 */
export function generateUserscript(options: {
  serverOrigin: string;
  version: string;
  extraDomains?: string[];
}): string {
  const origin = options.serverOrigin.replace(/\/+$/, '');
  const version = options.version || '1.2.1';

  const allHosts = parseExtraDomains([...DEFAULT_MATCH_HOSTS, ...(options.extraDomains ?? [])]);
  const matchLines: string[] = [];
  for (const host of allHosts) {
    matchLines.push(`// @match        *://${host}/*`);
    matchLines.push(`// @match        *://*.${host}/*`);
  }

  return `// ==UserScript==
// @name         JAV Shelf 本地影库助手 (已入库提示 + 详情页剪藏同步)
// @namespace    https://github.com/kangjian-haha/jav-shelf
// @version      ${version}
// @description  逛 JavBus / JavDB 等站点时自动检测本地 JAV Shelf 影库：标注已入库影片、一键隐藏已入库、详情页直连 PotPlayer 播放，并支持一键将当前浏览页面的元数据、封面与预览剧照直接同步到本地影库。
// @author       JAV Shelf
${matchLines.join('\n')}
// @include      /^https?:\\/\\/([^/]+\\.)?javdb\\d*\\.com\\/.*/
// @include      /^https?:\\/\\/([^/]+\\.)?(busfan|cdnbus|seejav|javsee|missav)\\.[^/]+\\/.*/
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
// @connect      *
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
  let lastRenderedBannerKey = '';

  // Register Tampermonkey menu commands
  if (typeof GM_registerMenuCommand === 'function') {
    GM_registerMenuCommand('设置 JAV Shelf 服务地址', () => {
      const next = prompt('请输入本地 JAV Shelf 服务地址（默认 ' + DEFAULT_SERVER + '）：', serverUrl);
      if (next && /^https?:\\/\\//i.test(next.trim())) {
        serverUrl = next.trim().replace(/\\/+$/, '');
        GM_setValue(STORAGE_KEY_SERVER, serverUrl);
        codeCache.clear();
        lastRenderedBannerKey = '';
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
    .js-shelf-detail-bar.unmatched {
      background: linear-gradient(135deg, rgba(17, 18, 24, 0.95), rgba(24, 24, 32, 0.95)) !important;
      border-color: rgba(161, 161, 170, 0.34) !important;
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
    .js-shelf-detail-title.muted {
      color: #e4e4e7 !important;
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
    .js-shelf-btn.clip {
      background: rgba(244, 114, 182, 0.18) !important;
      border-color: rgba(244, 114, 182, 0.65) !important;
      color: #fbcfe8 !important;
    }
    .js-shelf-btn.clip:hover {
      background: rgba(244, 114, 182, 0.28) !important;
      color: #fff !important;
    }
    .js-shelf-btn.success {
      background: rgba(16, 185, 129, 0.24) !important;
      border-color: rgba(52, 211, 153, 0.65) !important;
      color: #a7f3d0 !important;
    }
    .js-shelf-btn:disabled {
      opacity: 0.45 !important;
      cursor: not-allowed !important;
    }

    /* Local movie picker modal for manual binding */
    #js-shelf-picker-mask {
      position: fixed !important;
      inset: 0 !important;
      z-index: 2147483645 !important;
      background: rgba(6, 6, 10, 0.72) !important;
      backdrop-filter: blur(8px) !important;
      display: flex !important;
      align-items: center !important;
      justify-content: center !important;
      padding: 16px !important;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans SC", sans-serif !important;
    }
    #js-shelf-picker-card {
      width: 100% !important;
      max-width: 540px !important;
      max-height: 82vh !important;
      display: flex !important;
      flex-direction: column !important;
      background: #121218 !important;
      border: 1px solid rgba(244, 114, 182, 0.45) !important;
      border-radius: 14px !important;
      box-shadow: 0 24px 60px rgba(0, 0, 0, 0.65) !important;
      color: #f4f4f5 !important;
      overflow: hidden !important;
    }
    .js-picker-head {
      padding: 14px 16px !important;
      border-bottom: 1px solid rgba(255, 255, 255, 0.08) !important;
      display: flex !important;
      align-items: center !important;
      justify-content: space-between !important;
      gap: 10px !important;
    }
    .js-picker-body {
      padding: 14px 16px !important;
      display: flex !important;
      flex-direction: column !important;
      gap: 10px !important;
      overflow: hidden !important;
    }
    .js-picker-input {
      width: 100% !important;
      box-sizing: border-box !important;
      padding: 8px 12px !important;
      border-radius: 8px !important;
      border: 1px solid rgba(255, 255, 255, 0.16) !important;
      background: rgba(255, 255, 255, 0.06) !important;
      color: #fff !important;
      font-size: 13px !important;
      outline: none !important;
    }
    .js-picker-input:focus {
      border-color: #f472b6 !important;
    }
    .js-picker-list {
      display: flex !important;
      flex-direction: column !important;
      gap: 6px !important;
      overflow-y: auto !important;
      max-height: 46vh !important;
      padding-right: 2px !important;
    }
    .js-picker-row {
      display: flex !important;
      align-items: center !important;
      justify-content: space-between !important;
      gap: 10px !important;
      padding: 9px 11px !important;
      border-radius: 9px !important;
      border: 1px solid rgba(255, 255, 255, 0.08) !important;
      background: rgba(255, 255, 255, 0.04) !important;
      color: #f4f4f5 !important;
      text-align: left !important;
      cursor: pointer !important;
      width: 100% !important;
    }
    .js-picker-row:hover {
      border-color: rgba(244, 114, 182, 0.65) !important;
      background: rgba(244, 114, 182, 0.12) !important;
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

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function normalizeCode(raw) {
    if (!raw) return '';
    return String(raw).trim().toUpperCase().replace(/[\\s_]+/g, '-');
  }

  function compactKey(raw) {
    return normalizeCode(raw).replace(/[^A-Z0-9]/g, '');
  }

  function extractCodeFromText(text) {
    if (!text) return null;
    const fc2 = text.match(/FC2(?:[-_\\s]*PPV)?[-_\\s]*(\\d{2,8})/i);
    if (fc2) return 'FC2-PPV-' + fc2[1];
    const std = text.match(/\\b([A-Z]{2,6})[-_\\s]?(\\d{2,5})\\b/i);
    if (std) return std[1].toUpperCase() + '-' + std[2];
    const h = text.match(/\\b(\\d{6}[-_]\\d{2,4})\\b/);
    if (h) return h[1].replace('_', '-');
    return null;
  }

  function resolveUrl(raw) {
    if (!raw) return null;
    const trimmed = String(raw).trim();
    if (!trimmed || trimmed.startsWith('javascript:') || trimmed.startsWith('#') || trimmed.startsWith('data:')) {
      return null;
    }
    try {
      return new URL(trimmed, location.href).href;
    } catch {
      return null;
    }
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

  function gmJson(method, path, payload, timeoutMs = 8000) {
    return new Promise((resolve, reject) => {
      GM_xmlhttpRequest({
        method,
        url: serverUrl + path,
        headers: { 'Content-Type': 'application/json' },
        data: payload !== undefined ? JSON.stringify(payload) : undefined,
        timeout: timeoutMs,
        onload: (res) => {
          let parsed = {};
          try {
            parsed = JSON.parse(res.responseText || '{}');
          } catch {
            parsed = {};
          }
          if (res.status >= 200 && res.status < 300) {
            resolve(parsed);
          } else {
            reject(new Error(parsed?.error || 'HTTP ' + res.status));
          }
        },
        onerror: () => reject(new Error('无法连接本地 JAV Shelf')),
        ontimeout: () => reject(new Error('连接本地 JAV Shelf 超时')),
      });
    });
  }

  function inferMimeFromUrl(url) {
    const clean = String(url || '').split('?')[0].toLowerCase();
    if (clean.endsWith('.png')) return 'image/png';
    if (clean.endsWith('.webp')) return 'image/webp';
    if (clean.endsWith('.gif')) return 'image/gif';
    return 'image/jpeg';
  }

  function fetchImageAsDataUrl(url) {
    return new Promise((resolve) => {
      if (!url) return resolve(null);
      GM_xmlhttpRequest({
        method: 'GET',
        url,
        responseType: 'blob',
        headers: { Referer: location.href },
        timeout: 14000,
        onload: (res) => {
          if (res.status < 200 || res.status >= 300 || !res.response) {
            resolve(null);
            return;
          }
          const blob = res.response;
          if (!blob || blob.size < 128) {
            resolve(null);
            return;
          }
          const reader = new FileReader();
          reader.onloadend = () => {
            let result = typeof reader.result === 'string' ? reader.result : '';
            if (!result) {
              resolve(null);
              return;
            }
            if (!/^data:image\\/(jpeg|jpg|png|webp|gif);base64,/i.test(result)) {
              const comma = result.indexOf(',');
              if (comma > 0) {
                result = 'data:' + inferMimeFromUrl(url) + ';base64,' + result.slice(comma + 1);
              } else {
                resolve(null);
                return;
              }
            }
            resolve(result);
          };
          reader.onerror = () => resolve(null);
          reader.readAsDataURL(blob);
        },
        onerror: () => resolve(null),
        ontimeout: () => resolve(null),
      });
    });
  }

  function cleanTitle(rawTitle, code) {
    let title = String(rawTitle || '').replace(/\\s+/g, ' ').trim();
    if (!title) return '';
    if (code) {
      const escaped = code.replace(/[.*+?^$()|[\\]\\\\]/g, '\\\\$&');
      title = title.replace(new RegExp('^' + escaped + '\\\\s*[-–—:]?\\\\s*', 'i'), '').trim();
    }
    return title || String(rawTitle || '').trim();
  }

  function parseMinutesToSec(text) {
    const m = String(text || '').match(/(\\d{1,4})/);
    if (!m) return null;
    const mins = parseInt(m[1], 10);
    return Number.isFinite(mins) && mins > 0 ? mins * 60 : null;
  }

  function isPlaceholderText(text) {
    const t = String(text || '').trim();
    return !t || /^(-|n\\/a|暂无|暫無|無|无|未知)$/i.test(t);
  }

  function extractJavDbDetailMetadata(fallbackCode) {
    const panel = document.querySelector('.movie-panel-info');
    if (!panel) return null;

    let code = fallbackCode || '';
    let releaseDate = null;
    let durationSec = null;
    let communityRating = null;
    let communityRatingCount = null;
    let director = null;
    let studio = null;
    let label = null;
    let series = null;
    const genres = [];
    const actors = [];
    const actorGenders = {};
    const actorUrls = {};

    const blocks = panel.querySelectorAll('.panel-block');
    blocks.forEach((block) => {
      const strong = block.querySelector('strong');
      const valEl = block.querySelector('.value');
      if (!strong || !valEl) return;
      const key = strong.textContent.replace(/[:：\\s]+/g, '');
      const rawVal = valEl.textContent.replace(/\\s+/g, ' ').trim();

      const pickLinkOrText = () => {
        const txt = valEl.querySelector('a')?.textContent?.replace(/\\s+/g, ' ').trim() || rawVal;
        return isPlaceholderText(txt) ? null : txt;
      };

      if (/番號|番号|^ID$/i.test(key)) {
        const copyBtn = block.querySelector('[data-clipboard-text]');
        const candidate = copyBtn?.getAttribute('data-clipboard-text') || valEl.querySelector('span')?.textContent?.trim() || rawVal;
        code = extractCodeFromText(candidate) || normalizeCode(candidate) || code;
      } else if (/日期|ReleasedDate/i.test(key)) {
        const dm = rawVal.match(/\\d{4}-\\d{2}-\\d{2}/);
        if (dm) releaseDate = dm[0];
      } else if (/時長|时长|Duration/i.test(key)) {
        durationSec = parseMinutesToSec(rawVal);
      } else if (/評分|评分|Rating/i.test(key)) {
        const sm = rawVal.match(/(\\d(?:\\.\\d{1,2})?)\\s*(?:分|,|，|\\/|\\s|$)/);
        if (sm) {
          const r = parseFloat(sm[1]);
          if (Number.isFinite(r) && r > 0 && r <= 5) {
            communityRating = Math.round(r * 100) / 100;
          }
        }
        const cm =
          rawVal.match(/(?:由|by)\\s*(\\d[\\d,]*)\\s*(?:人|users?|votes?|評|评)/i) ||
          rawVal.match(/(\\d[\\d,]*)\\s*(?:人評價|人评价|users?)/i);
        if (cm) {
          const cnt = parseInt(cm[1].replace(/,/g, ''), 10);
          if (Number.isFinite(cnt) && cnt > 0) communityRatingCount = cnt;
        }
      } else if (/導演|导演|Director/i.test(key)) {
        director = pickLinkOrText();
      } else if (/片商|製作|制作|賣家|卖家|Maker|Studio/i.test(key)) {
        studio = pickLinkOrText();
      } else if (/發行|发行|Publisher|Label/i.test(key)) {
        label = pickLinkOrText();
      } else if (/系列|Series/i.test(key)) {
        series = pickLinkOrText();
      } else if (/類別|类别|標籤|标签|Tags/i.test(key)) {
        valEl.querySelectorAll('a').forEach((a) => {
          const g = a.textContent.replace(/\\s+/g, ' ').trim();
          if (g && !isPlaceholderText(g) && !genres.includes(g)) genres.push(g);
        });
      } else if (/演員|演员|Actor/i.test(key)) {
        const femaleActors = [];
        const maleActors = [];
        const seen = new Set();

        const actorLinks = valEl.querySelectorAll('a[href*="/actors/"]');
        const linksToParse = actorLinks.length > 0 ? actorLinks : valEl.querySelectorAll('a');

        linksToParse.forEach((a) => {
          const rawText = a.textContent || '';
          const name = rawText.replace(/[♀♂\\s]+/g, ' ').trim();
          if (!name || isPlaceholderText(name)) return;

          const next = a.nextElementSibling;
          const nextIsSymbol = Boolean(next && next.tagName !== 'A');
          const nextText = nextIsSymbol ? (next.textContent || '') : '';
          const isFemale =
            a.classList.contains('actor-female') ||
            a.classList.contains('female') ||
            /♀/.test(rawText) ||
            (nextIsSymbol && (next.classList.contains('female') || /♀/.test(nextText)));

          // On JavDB, female actresses carry class="actor-female" (or legacy ♀ symbol);
          // actor links without that class are male actors.
          const gender = isFemale ? 'female' : 'male';

          if (!actorGenders[name] || gender === 'female') {
            actorGenders[name] = gender;
          }

          const href = (a.getAttribute('href') || '').trim();
          if (href && /\\/actors\\/(?!censored\\b|uncensored\\b|western\\b|fc2\\b|amateur\\b)[^/?#]+/i.test(href)) {
            const resolvedActorUrl = resolveUrl(href);
            if (resolvedActorUrl) actorUrls[name] = { javdbUrl: resolvedActorUrl };
          }

          if (seen.has(name)) return;
          seen.add(name);
          if (gender === 'female') femaleActors.push(name);
          else maleActors.push(name);
        });

        for (const name of [...femaleActors, ...maleActors]) {
          if (!actors.includes(name)) actors.push(name);
        }
      }
    });

    const currentTitleNode =
      document.querySelector('.title.is-4 .current-title') ||
      document.querySelector('h2.title .current-title') ||
      document.querySelector('.current-title');
    const originTitleNode =
      document.querySelector('.title.is-4 .origin-title') ||
      document.querySelector('h2.title .origin-title') ||
      document.querySelector('.origin-title');

    let rawTitle = currentTitleNode?.textContent?.trim() || originTitleNode?.textContent?.trim() || '';
    if (!rawTitle) {
      const h2 = document.querySelector('.title.is-4') || document.querySelector('h2.title');
      if (h2) {
        const clone = h2.cloneNode(true);
        clone.querySelectorAll('.meta-link, .origin-title').forEach((n) => n.remove());
        rawTitle = clone.textContent || '';
      } else {
        rawTitle = document.title;
      }
    }
    const title = cleanTitle(rawTitle, code);
    const originalTitle = originTitleNode?.textContent?.trim()
      ? cleanTitle(originTitleNode.textContent, code)
      : title;

    const coverImg =
      document.querySelector('.column-video-cover img.video-cover') ||
      document.querySelector('.column-video-cover img') ||
      document.querySelector('img.video-cover');
    const coverLink = coverImg?.closest('a[href]');
    const coverHref = coverLink?.getAttribute('href');
    const coverUrl =
      (coverHref && /\\.(jpe?g|png|webp|gif|avif)(?:[?#]|$)/i.test(coverHref) ? resolveUrl(coverHref) : null) ||
      resolveUrl(coverImg?.getAttribute('src') || coverImg?.getAttribute('data-src'));

    const stillsUrls = [];
    const isImageLike = (raw) =>
      /\\.(?:jpe?g|png|webp|gif|avif)(?:[?#]|$)/i.test(raw);
    const addStill = (u) => {
      const resolved = resolveUrl(u);
      if (resolved && resolved !== coverUrl && !stillsUrls.includes(resolved)) {
        stillsUrls.push(resolved);
      }
    };

    // Scope strictly to the official preview-images gallery (preferring .video-detail > :nth-child(3)),
    // never touching 5th+ children such as .video-detail > div:nth-child(5) > div > article > div.message-body.
    const excludedAncestor = '#reviews, .review-items, .comments';
    const videoDetail = document.querySelector('.video-detail');
    const pickPreviewContainer = () => {
      if (videoDetail) {
        const children = Array.from(videoDetail.children);
        const third = children[2];
        if (third) {
          const thirdPreview = third.classList.contains('preview-images')
            ? third
            : third.querySelector('.preview-images');
          if (thirdPreview) return thirdPreview;
        }
        for (let i = 0; i < Math.min(children.length, 4); i++) {
          const child = children[i];
          if (child.id === 'magnets-content' || child.querySelector('#magnets-content')) break;
          const hit = child.classList.contains('preview-images')
            ? child
            : child.querySelector('.preview-images');
          if (hit && !hit.closest(excludedAncestor)) return hit;
        }
        return null;
      }
      for (const node of document.querySelectorAll('.preview-images')) {
        if (!node.closest(excludedAncestor)) return node;
      }
      return null;
    };
    const previewContainer = pickPreviewContainer();

    if (previewContainer) {
      previewContainer
        .querySelectorAll('a.tile-item, a[data-fancybox="gallery"]')
        .forEach((a) => {
          if (a.closest(excludedAncestor)) return;
          if (a.classList.contains('preview-video') || a.classList.contains('preview-video-container')) return;
          const href = (a.getAttribute('href') || '').trim();
          if (href === '#preview-video' || /\\.(mp4|m3u8|webm)(?:[?#]|$)/i.test(href) || /\\/(?:v|actors)\\//i.test(href)) return;
          const img = a.querySelector('img');
          if (img?.classList.contains('video-cover')) return;
          const dataHref = (a.getAttribute('data-src') || a.getAttribute('data-href') || '').trim();
          const imgSrc =
            img?.getAttribute('data-src') ||
            img?.getAttribute('data-original') ||
            img?.getAttribute('data-lazy-src') ||
            img?.getAttribute('src');
          const fullUrl =
            (href && !href.startsWith('#') && !href.startsWith('javascript:') && isImageLike(href) ? href : null) ||
            (dataHref && isImageLike(dataHref) ? dataHref : null) ||
            (imgSrc && !/\\/covers\\//i.test(imgSrc) ? imgSrc : null);
          if (fullUrl) addStill(fullUrl);
        });

      if (stillsUrls.length === 0) {
        previewContainer.querySelectorAll('img').forEach((img) => {
          if (img.closest(excludedAncestor)) return;
          if (img.classList.contains('video-cover') || img.closest('.preview-video, .preview-video-container')) return;
          const src =
            img.getAttribute('data-src') ||
            img.getAttribute('data-original') ||
            img.getAttribute('data-lazy-src') ||
            img.getAttribute('src');
          if (src && !src.startsWith('data:') && !/\\/covers\\//i.test(src)) {
            addStill(src);
          }
        });
      }
    }

    return {
      source: 'userscript-javdb',
      code: code || fallbackCode,
      title,
      originalTitle,
      releaseDate,
      durationSec,
      communityRating,
      communityRatingCount,
      director,
      studio,
      label,
      series,
      actors,
      actorGenders,
      actorUrls,
      genres,
      coverUrl,
      stillsUrls,
    };
  }

  function extractJavBusDetailMetadata(fallbackCode) {
    const info = document.querySelector('.row.movie .info');
    if (!info) return null;

    let code = fallbackCode || '';
    let releaseDate = null;
    let durationSec = null;
    let communityRating = null;
    let communityRatingCount = null;
    let director = null;
    let studio = null;
    let label = null;
    let series = null;
    const genres = [];
    const actors = [];
    const actorUrls = {};

    info.querySelectorAll('p').forEach((p) => {
      const header = p.querySelector('.header')?.textContent || '';
      const fullText = p.textContent.replace(/\\s+/g, ' ').trim();
      const valText = fullText.replace(header, '').trim();

      if (/識別碼|识别码/i.test(header)) {
        const spans = p.querySelectorAll('span');
        const candidate = spans[1]?.textContent?.trim() || valText;
        code = extractCodeFromText(candidate) || normalizeCode(candidate) || code;
      } else if (/發行日期|发行日期/i.test(header)) {
        const dm = valText.match(/\\d{4}-\\d{2}-\\d{2}/);
        if (dm) releaseDate = dm[0];
      } else if (/長度|长度/i.test(header)) {
        durationSec = parseMinutesToSec(valText);
      } else if (/導演|导演/i.test(header)) {
        const txt = p.querySelector('a')?.textContent?.trim() || valText;
        if (!isPlaceholderText(txt)) director = txt;
      } else if (/製作商|制作商/i.test(header)) {
        const txt = p.querySelector('a')?.textContent?.trim() || valText;
        if (!isPlaceholderText(txt)) studio = txt;
      } else if (/發行商|发行商/i.test(header)) {
        const txt = p.querySelector('a')?.textContent?.trim() || valText;
        if (!isPlaceholderText(txt)) label = txt;
      } else if (/系列/i.test(header)) {
        const txt = p.querySelector('a')?.textContent?.trim() || valText;
        if (!isPlaceholderText(txt)) series = txt;
      }
    });

    info.querySelectorAll('a[href*="/genre/"]').forEach((a) => {
      const g = a.textContent.replace(/\\s+/g, ' ').trim();
      if (g && !genres.includes(g)) genres.push(g);
    });

    const starLinks = document.querySelectorAll(
      '#avatar-waterfall .avatar-box span, .row.movie .info .star-name a, .row.movie .info a[href*="/star/"]',
    );
    starLinks.forEach((el) => {
      const name = el.textContent.replace(/\\s+/g, ' ').trim();
      if (!name || isPlaceholderText(name)) return;
      const anchor = el.tagName === 'A' ? el : el.closest('a[href]');
      const href = (anchor?.getAttribute('href') || '').trim();
      if (href && /\\/star\\/[^/?#]+/i.test(href)) {
        const resolved = resolveUrl(href);
        if (resolved) actorUrls[name] = { javbusUrl: resolved };
      }
      if (!actors.includes(name)) {
        actors.push(name);
      }
    });

    const h3 = document.querySelector('h3');
    const title = cleanTitle(h3?.textContent || document.title, code);

    const bigImg = document.querySelector('.row.movie a.bigImage');
    const screenImg = document.querySelector('.row.movie .screencap img');
    const coverUrl =
      resolveUrl(bigImg?.getAttribute('href')) ||
      resolveUrl(screenImg?.getAttribute('src'));

    const stillsUrls = [];
    document.querySelectorAll('#sample-waterfall a.sample-box').forEach((a) => {
      const img = a.querySelector('img');
      const url = resolveUrl(a.getAttribute('href')) || resolveUrl(img?.getAttribute('src'));
      if (url && !stillsUrls.includes(url)) {
        stillsUrls.push(url);
      }
    });

    const actorGenders = {};
    for (const name of actors) {
      actorGenders[name] = 'female';
    }

    return {
      source: 'userscript-javbus',
      code: code || fallbackCode,
      title,
      originalTitle: h3?.textContent?.trim() || title,
      releaseDate,
      durationSec,
      communityRating,
      communityRatingCount,
      director,
      studio,
      label,
      series,
      actors,
      actorGenders,
      actorUrls,
      genres,
      coverUrl,
      stillsUrls,
    };
  }

  function extractCurrentDetailMetadata(detail) {
    if (detail?.site === 'javdb') return extractJavDbDetailMetadata(detail.code);
    if (detail?.site === 'javbus') return extractJavBusDetailMetadata(detail.code);
    return null;
  }

  async function clipPageToMovie({ movieId, targetCode, detail, triggerBtn }) {
    const meta = extractCurrentDetailMetadata(detail);
    if (!meta) {
      alert('未能从当前页面提取到有效的影片信息。');
      return false;
    }

    const originalText = triggerBtn ? triggerBtn.textContent : '';
    if (triggerBtn) {
      triggerBtn.disabled = true;
      triggerBtn.textContent = '⏳ 提取封面中...';
    }

    try {
      const coverDataUrl = meta.coverUrl ? await fetchImageAsDataUrl(meta.coverUrl) : null;

      const stillsDataUrls = [];
      const stillTargets = meta.stillsUrls || [];
      if (stillTargets.length > 0) {
        let doneCount = 0;
        const queue = stillTargets.map((url, idx) => ({ url, idx }));
        const results = new Array(stillTargets.length).fill(null);
        const worker = async () => {
          while (queue.length > 0) {
            const item = queue.shift();
            results[item.idx] = await fetchImageAsDataUrl(item.url);
            doneCount++;
            if (triggerBtn) {
              triggerBtn.textContent = '⏳ 同步剧照 ' + doneCount + '/' + stillTargets.length + '...';
            }
          }
        };
        await Promise.all([worker(), worker(), worker()]);
        for (const r of results) {
          if (r) stillsDataUrls.push(r);
        }
      }

      if (triggerBtn) {
        triggerBtn.textContent = '⏳ 写入本地影库...';
      }

      const res = await gmJson(
        'POST',
        '/api/integration/import-metadata',
        {
          movieId: movieId || undefined,
          targetCode: targetCode || meta.code,
          source: meta.source,
          pageUrl: location.href,
          overwriteArtwork: true,
          lockManual: true,
          metadata: {
            code: meta.code,
            title: meta.title,
            originalTitle: meta.originalTitle ?? null,
            releaseDate: meta.releaseDate,
            durationSec: meta.durationSec,
            communityRating: meta.communityRating ?? null,
            communityRatingCount: meta.communityRatingCount ?? null,
            director: meta.director,
            studio: meta.studio,
            label: meta.label,
            series: meta.series,
            actors: meta.actors,
            actorGenders: meta.actorGenders,
            actorUrls: meta.actorUrls,
            genres: meta.genres,
            coverUrl: meta.coverUrl,
            stillsUrls: meta.stillsUrls,
            coverDataUrl,
            stillsDataUrls,
          },
        },
        30000,
      );

      if (triggerBtn) {
        const parts = [];
        if (res?.savedCover) parts.push('封面');
        if (res?.savedStillsCount > 0) parts.push(res.savedStillsCount + '张剧照');
        const suffix = parts.length > 0 ? '（' + parts.join('+') + '）' : '';
        triggerBtn.classList.add('success');
        triggerBtn.textContent = '✓ 已同步到影库' + suffix;
        triggerBtn.disabled = false;
        setTimeout(() => {
          triggerBtn.classList.remove('success');
          triggerBtn.textContent = originalText || '📥 同步此页资料';
        }, 4500);
      }

      return true;
    } catch (err) {
      alert('同步资料失败：' + (err?.message || err));
      if (triggerBtn) {
        triggerBtn.disabled = false;
        triggerBtn.textContent = originalText || '📥 同步此页资料';
      }
      return false;
    }
  }

  function openLocalMoviePicker(detail, triggerBtn) {
    document.getElementById('js-shelf-picker-mask')?.remove();

    const mask = document.createElement('div');
    mask.id = 'js-shelf-picker-mask';
    mask.innerHTML = \`
      <div id="js-shelf-picker-card">
        <div class="js-picker-head">
          <div>
            <div style="font-size:14px;font-weight:700;color:#f472b6;">选择要注入资料的本地影片</div>
            <div style="font-size:12px;color:#a1a1aa;margin-top:2px;">当前网页识别番号：\${escapeHtml(detail.code)}</div>
          </div>
          <button type="button" class="js-shelf-btn" id="js-picker-close">关闭</button>
        </div>
        <div class="js-picker-body">
          <input
            type="text"
            class="js-picker-input"
            id="js-picker-search"
            placeholder="输入本地番号、标题或文件名关键词搜索（留空显示最近入库影片）..."
          />
          <div id="js-picker-status" style="font-size:12px;color:#a1a1aa;">正在加载本地影库...</div>
          <div class="js-picker-list" id="js-picker-list"></div>
        </div>
      </div>
    \`;
    document.body.appendChild(mask);

    const close = () => mask.remove();
    mask.addEventListener('click', (e) => {
      if (e.target === mask) close();
    });
    mask.querySelector('#js-picker-close').addEventListener('click', close);

    const searchInput = mask.querySelector('#js-picker-search');
    const statusEl = mask.querySelector('#js-picker-status');
    const listEl = mask.querySelector('#js-picker-list');

    async function loadList(keyword) {
      statusEl.textContent = '搜索中...';
      try {
        const res = await gmJson(
          'GET',
          '/api/integration/search-local?limit=20&q=' + encodeURIComponent(keyword || ''),
        );
        const items = Array.isArray(res?.items) ? res.items : [];
        if (items.length === 0) {
          statusEl.textContent = keyword
            ? '未找到匹配「' + keyword + '」的本地影片，可清空关键词浏览最近入库影片'
            : '本地影库暂无影片，请先在客户端扫描硬盘';
          listEl.innerHTML = '';
          return;
        }
        statusEl.textContent = '点击任意本地影片即可将当前页面资料、封面与剧照写入（共 ' + res.total + ' 部）：';
        listEl.innerHTML = items
          .map(
            (m) => \`
              <button type="button" class="js-picker-row" data-id="\${escapeHtml(m.id)}" data-code="\${escapeHtml(m.code)}">
                <div style="min-width:0;flex:1;">
                  <div style="font-weight:700;font-size:13px;color:#f472b6;">
                    \${escapeHtml(m.code)}
                    <span style="font-weight:500;font-size:11px;color:#a1a1aa;margin-left:6px;">
                      \${escapeHtml(m.driveName)} · \${m.scrapeStatus === 'done' ? '已刮削' : '待补全'}
                    </span>
                  </div>
                  <div style="font-size:12px;color:#d4d4d8;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;margin-top:2px;">
                    \${escapeHtml(m.title)}
                  </div>
                </div>
                <span style="font-size:12px;color:#fbcfe8;white-space:nowrap;">注入资料 →</span>
              </button>
            \`,
          )
          .join('');

        listEl.querySelectorAll('.js-picker-row').forEach((row) => {
          row.addEventListener('click', async () => {
            const movieId = row.getAttribute('data-id');
            const targetCode = row.getAttribute('data-code');
            close();
            const ok = await clipPageToMovie({ movieId, targetCode, detail, triggerBtn });
            if (ok) {
              codeCache.clear();
              lastRenderedBannerKey = '';
              void scanPage(true);
            }
          });
        });
      } catch (err) {
        statusEl.textContent = '加载失败：' + (err?.message || err);
        listEl.innerHTML = '';
      }
    }

    let searchTimer = null;
    searchInput.addEventListener('input', () => {
      if (searchTimer) clearTimeout(searchTimer);
      searchTimer = setTimeout(() => void loadList(searchInput.value.trim()), 260);
    });

    // Try searching with digits from current code first; if empty, show recent movies
    void loadList('');
    searchInput.focus();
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
      lastRenderedBannerKey = '';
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
            return { site: 'javbus', code, anchor: document.querySelector('.row.movie') || busInfo };
          }
        }
      }
      const fromPath = extractCodeFromText(location.pathname);
      if (fromPath) {
        return { site: 'javbus', code: fromPath, anchor: document.querySelector('.row.movie') || busInfo };
      }
    }

    // 2. JavDB detail page
    const dbPanel = document.querySelector('.movie-panel-info');
    if (dbPanel) {
      const copyBtn = dbPanel.querySelector('[data-clipboard-text]');
      const codeSpan = dbPanel.querySelector('.first-block .value') || document.querySelector('.title.is-4 strong');
      const raw = copyBtn?.getAttribute('data-clipboard-text') || codeSpan?.textContent || '';
      const code = extractCodeFromText(raw) || normalizeCode(raw);
      if (code) {
        return { site: 'javdb', code, anchor: document.querySelector('.video-meta-panel') || dbPanel };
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

  function renderDetailBanner(detail, match) {
    const renderKey = (match ? 'matched:' + match.id + ':' + match.driveOnline : 'unmatched:' + detail.code) + ':' + serverOnline;
    if (lastRenderedBannerKey === renderKey && document.getElementById('js-shelf-detail-bar')) {
      return;
    }
    lastRenderedBannerKey = renderKey;

    let bar = document.getElementById('js-shelf-detail-bar');
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'js-shelf-detail-bar';
      detail.anchor.parentNode.insertBefore(bar, detail.anchor);
    }

    if (match) {
      bar.className = 'js-shelf-detail-bar';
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
            硬盘：\${escapeHtml(match.driveName)}（\${match.driveOnline ? '在线' : '离线'}）
            \${match.resolution ? ' · ' + escapeHtml(match.resolution) : ''}
            \${match.totalSizeBytes ? ' · ' + formatBytes(match.totalSizeBytes) : ''}
            \${match.isWatched ? ' · 已看 ' + match.playCount + ' 次' : ' · 未看'}
          </span>
        </div>
        <div class="js-shelf-detail-actions">
          <button
            type="button"
            class="js-shelf-btn clip"
            id="js-clip-btn"
            title="将当前网页的元数据、封面与预览剧照直接同步到本地影库（无需服务端爬取）"
          >
            📥 同步此页资料
          </button>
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

      const clipBtn = bar.querySelector('#js-clip-btn');
      clipBtn?.addEventListener('click', () => {
        void clipPageToMovie({
          movieId: match.id,
          targetCode: match.code,
          detail,
          triggerBtn: clipBtn,
        });
      });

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
    } else if (serverOnline) {
      bar.className = 'js-shelf-detail-bar unmatched';
      bar.innerHTML = \`
        <div class="js-shelf-detail-left">
          <span class="js-shelf-detail-title muted">JAV Shelf 本地影库未自动匹配到 \${escapeHtml(detail.code)}</span>
          <span class="js-shelf-detail-meta">若本地文件名番号写法不同，可手动指定本地影片直接注入此页资料与封面</span>
        </div>
        <div class="js-shelf-detail-actions">
          <button type="button" class="js-shelf-btn clip" id="js-clip-pick-btn">
            📥 同步资料到指定本地影片
          </button>
        </div>
      \`;

      const pickBtn = bar.querySelector('#js-clip-pick-btn');
      pickBtn?.addEventListener('click', () => {
        openLocalMoviePicker(detail, pickBtn);
      });
    }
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
      renderDetailBanner(detail, m || null);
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
