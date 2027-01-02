import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import { ProxyAgent, fetch as undiciFetch } from 'undici';
import { SocksProxyAgent } from 'socks-proxy-agent';
import { assertSafeRemoteUrl, isCookieAllowedForUrl } from '../utils/urlSecurity.js';

export interface HttpFetchOptions {
  proxyEnabled?: boolean;
  proxyUrl?: string;
  headers?: Record<string, string>;
  timeoutMs?: number;
  blockPrivateNetwork?: boolean;
  cookieAllowedBases?: (string | undefined)[];
}

const DEFAULT_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36';

export async function fetchText(url: string, opts: HttpFetchOptions = {}): Promise<{ status: number; body: string }> {
  const headers: Record<string, string> = {
    'User-Agent': DEFAULT_UA,
    'Accept-Language': 'zh-CN,zh;q=0.9,ja;q=0.8,en;q=0.7',
    Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    ...(opts.headers ?? {}),
  };

  const proxy = opts.proxyEnabled && opts.proxyUrl?.trim() ? opts.proxyUrl.trim() : null;

  if (proxy && proxy.toLowerCase().startsWith('socks')) {
    const buf = await nodeSocksRequest(url, proxy, headers, opts.timeoutMs ?? 15000);
    return { status: buf.status, body: buf.data.toString('utf8') };
  }

  const dispatcher = proxy ? new ProxyAgent(proxy) : undefined;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? 15000);

  try {
    const res = await undiciFetch(url, {
      headers,
      dispatcher,
      signal: controller.signal,
      redirect: 'follow',
    });
    const body = await res.text();
    return { status: res.status, body };
  } finally {
    clearTimeout(timer);
    if (dispatcher) {
      await dispatcher.close().catch(() => {});
    }
  }
}

const IMAGE_HEADERS_BASE: Record<string, string> = {
  'User-Agent': DEFAULT_UA,
  'Accept-Language': 'zh-CN,zh;q=0.9,ja;q=0.8,en;q=0.7',
  Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
  'Sec-Fetch-Dest': 'image',
  'Sec-Fetch-Mode': 'no-cors',
  'Sec-Fetch-Site': 'cross-site',
};

export interface ImageSignature {
  ext: string;
  mime: string;
}

export function detectImageSignature(buf: Buffer): ImageSignature | null {
  if (!buf || buf.length < 12) return null;
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { ext: '.jpg', mime: 'image/jpeg' };
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return { ext: '.png', mime: 'image/png' };
  }
  // GIF: GIF87a / GIF89a
  if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38) {
    return { ext: '.gif', mime: 'image/gif' };
  }
  // WebP: RIFF....WEBP
  if (
    buf[0] === 0x52 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x46 &&
    buf[8] === 0x57 &&
    buf[9] === 0x45 &&
    buf[10] === 0x42 &&
    buf[11] === 0x50
  ) {
    return { ext: '.webp', mime: 'image/webp' };
  }
  // AVIF / HEIF: ....ftyp(avif|avis|heic|heix|mif1)
  if (buf.subarray(4, 8).toString('ascii') === 'ftyp') {
    const brand = buf.subarray(8, 12).toString('ascii');
    if (brand === 'avif' || brand === 'avis' || brand === 'heic' || brand === 'heix' || brand === 'mif1') {
      return { ext: '.avif', mime: 'image/avif' };
    }
  }
  return null;
}

function looksLikeHtmlBuffer(buf: Buffer, contentType?: string | null): boolean {
  if (contentType && /\btext\/html\b/i.test(contentType)) return true;
  const head = buf.subarray(0, 64).toString('utf8').trimStart().toLowerCase();
  return head.startsWith('<!doctype html') || head.startsWith('<html') || head.startsWith('<head');
}

export function deriveJavDbThumbFallback(url: string): string | null {
  if (!/\/samples\//i.test(url)) return null;
  if (/_l_(\d+\.[a-z0-9]+)(?:[?#]|$)/i.test(url)) {
    return url.replace(/_l_(\d+\.[a-z0-9]+)(?=[?#]|$)/i, '_s_$1');
  }
  return null;
}

async function rawFetchBinary(
  url: string,
  headers: Record<string, string>,
  opts: { proxy?: string | null; timeoutMs: number; blockPrivateNetwork?: boolean },
): Promise<{ ok: boolean; status: number; contentType: string | null; data: Buffer; error?: string }> {
  try {
    if (opts.blockPrivateNetwork) {
      await assertSafeRemoteUrl(url, { skipDnsLookup: Boolean(opts.proxy) });
    }
    if (opts.proxy && opts.proxy.toLowerCase().startsWith('socks')) {
      const res = await nodeSocksRequest(url, opts.proxy, headers, opts.timeoutMs, 5, Boolean(opts.blockPrivateNetwork));
      return {
        ok: res.status >= 200 && res.status < 300,
        status: res.status,
        contentType: res.contentType ?? null,
        data: res.data,
        error: res.status >= 200 && res.status < 300 ? undefined : `HTTP ${res.status}`,
      };
    }

    const dispatcher = opts.proxy ? new ProxyAgent(opts.proxy) : undefined;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), opts.timeoutMs);

    try {
      let currentUrl = url;
      let currentHeaders = { ...headers };
      const manualRedirect = Boolean(opts.blockPrivateNetwork || currentHeaders.Cookie || currentHeaders.cookie);

      for (let hop = 0; hop <= 5; hop++) {
        const res = await undiciFetch(currentUrl, {
          headers: currentHeaders,
          dispatcher,
          signal: controller.signal,
          redirect: manualRedirect ? 'manual' : 'follow',
        });

        if (manualRedirect && res.status >= 300 && res.status < 400) {
          const loc = res.headers.get('location');
          if (loc && hop < 5) {
            await res.arrayBuffer().catch(() => {});
            const prevParsed = new URL(currentUrl);
            const nextParsed = new URL(loc, prevParsed);
            if (opts.blockPrivateNetwork) {
              await assertSafeRemoteUrl(nextParsed.toString(), { skipDnsLookup: Boolean(opts.proxy) });
            }
            if (nextParsed.origin !== prevParsed.origin) {
              delete currentHeaders.Cookie;
              delete currentHeaders.cookie;
              delete currentHeaders.Authorization;
              delete currentHeaders.authorization;
            }
            currentUrl = nextParsed.toString();
            continue;
          }
        }

        const buf = Buffer.from(await res.arrayBuffer());
        return {
          ok: res.ok,
          status: res.status,
          contentType: res.headers.get('content-type'),
          data: buf,
          error: res.ok ? undefined : `HTTP ${res.status}`,
        };
      }

      return {
        ok: false,
        status: 0,
        contentType: null,
        data: Buffer.alloc(0),
        error: '重定向次数过多',
      };
    } finally {
      clearTimeout(timer);
      if (dispatcher) {
        await dispatcher.close().catch(() => {});
      }
    }
  } catch (err) {
    return {
      ok: false,
      status: 0,
      contentType: null,
      data: Buffer.alloc(0),
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function downloadBinaryFile(
  url: string,
  destPath: string,
  opts: HttpFetchOptions = {},
): Promise<boolean> {
  const headers: Record<string, string> = {
    ...IMAGE_HEADERS_BASE,
    ...(opts.headers ?? {}),
  };

  const proxy = opts.proxyEnabled && opts.proxyUrl?.trim() ? opts.proxyUrl.trim() : null;
  const timeoutMs = opts.timeoutMs ?? 20000;
  const blockPrivateNetwork = Boolean(opts.blockPrivateNetwork);

  let res = await rawFetchBinary(url, headers, { proxy, timeoutMs, blockPrivateNetwork });
  if ((!res.ok || res.data.length < 512 || looksLikeHtmlBuffer(res.data, res.contentType)) && headers.Referer) {
    const withoutReferer = { ...headers };
    delete withoutReferer.Referer;
    res = await rawFetchBinary(url, withoutReferer, { proxy, timeoutMs, blockPrivateNetwork });
  }

  if (!res.ok || res.data.length < 512 || looksLikeHtmlBuffer(res.data, res.contentType)) {
    return false;
  }

  try {
    fs.writeFileSync(destPath, res.data);
    return true;
  } catch {
    return false;
  }
}

export async function fetchBinaryBuffer(
  url: string,
  opts: HttpFetchOptions = {},
): Promise<{ contentType: string; data: Buffer } | null> {
  const headers: Record<string, string> = {
    ...IMAGE_HEADERS_BASE,
    ...(opts.headers ?? {}),
  };

  const proxy = opts.proxyEnabled && opts.proxyUrl?.trim() ? opts.proxyUrl.trim() : null;
  const timeoutMs = opts.timeoutMs ?? 15000;
  const blockPrivateNetwork = Boolean(opts.blockPrivateNetwork);

  let res = await rawFetchBinary(url, headers, { proxy, timeoutMs, blockPrivateNetwork });
  if ((!res.ok || res.data.length < 100 || looksLikeHtmlBuffer(res.data, res.contentType)) && headers.Referer) {
    const withoutReferer = { ...headers };
    delete withoutReferer.Referer;
    res = await rawFetchBinary(url, withoutReferer, { proxy, timeoutMs, blockPrivateNetwork });
  }

  if (!res.ok || res.data.length < 100 || looksLikeHtmlBuffer(res.data, res.contentType)) {
    return null;
  }

  const sig = detectImageSignature(res.data);
  return {
    contentType: sig?.mime || res.contentType || 'image/jpeg',
    data: res.data,
  };
}

export async function fetchImageWithFallback(
  urls: string[],
  opts: HttpFetchOptions & { cookie?: string; minBytes?: number } = {},
): Promise<
  | { ok: true; data: Buffer; contentType: string; ext: string; usedUrl: string }
  | { ok: false; error: string }
> {
  const candidates: string[] = [];
  for (const raw of urls) {
    const trimmed = raw?.trim();
    if (!trimmed || !/^https?:\/\//i.test(trimmed)) continue;
    if (!candidates.includes(trimmed)) candidates.push(trimmed);
    const derivedThumb = deriveJavDbThumbFallback(trimmed);
    if (derivedThumb && !candidates.includes(derivedThumb)) {
      candidates.push(derivedThumb);
    }
  }
  if (candidates.length === 0) {
    return { ok: false, error: '无有效图片地址' };
  }

  const proxy = opts.proxyEnabled && opts.proxyUrl?.trim() ? opts.proxyUrl.trim() : null;
  const timeoutMs = opts.timeoutMs ?? 20000;
  const minBytes = opts.minBytes ?? 256;
  const baseHeaders: Record<string, string> = {
    ...IMAGE_HEADERS_BASE,
    ...(opts.headers ?? {}),
  };

  let lastError = '图片下载失败';

  for (const url of candidates) {
    const headerVariants: Record<string, string>[] = [baseHeaders];
    if (baseHeaders.Referer) {
      const noRef = { ...baseHeaders };
      delete noRef.Referer;
      headerVariants.push(noRef);
    }
    if (opts.cookie?.trim() && !baseHeaders.Cookie) {
      const canSendCookie =
        !opts.cookieAllowedBases || isCookieAllowedForUrl(url, opts.cookieAllowedBases);
      if (canSendCookie) {
        headerVariants.push({ ...baseHeaders, Cookie: opts.cookie.trim() });
      }
    }

    for (const headers of headerVariants) {
      const res = await rawFetchBinary(url, headers, {
        proxy,
        timeoutMs,
        blockPrivateNetwork: Boolean(opts.blockPrivateNetwork),
      });
      if (!res.ok) {
        lastError = res.error || `HTTP ${res.status}`;
        continue;
      }
      if (res.data.length < minBytes) {
        lastError = `图片体积过小 (${res.data.length}B)`;
        continue;
      }
      const sig = detectImageSignature(res.data);
      if (!sig) {
        lastError = looksLikeHtmlBuffer(res.data, res.contentType)
          ? '返回了非图片 HTML（可能触发反爬或防盗链）'
          : `非支持的图片格式 (${res.contentType || 'unknown'})`;
        continue;
      }
      return {
        ok: true,
        data: res.data,
        contentType: sig.mime,
        ext: sig.ext,
        usedUrl: url,
      };
    }
  }

  return { ok: false, error: lastError };
}

export async function downloadImageWithFallback(
  urls: string[],
  destPathWithoutExt: string,
  opts: HttpFetchOptions & { cookie?: string; minBytes?: number } = {},
): Promise<{ ok: true; filePath: string; ext: string; usedUrl: string } | { ok: false; error: string }> {
  const fetched = await fetchImageWithFallback(urls, opts);
  if (!fetched.ok) return fetched;

  const finalPath = `${destPathWithoutExt}${fetched.ext}`;
  try {
    fs.writeFileSync(finalPath, fetched.data);
    return {
      ok: true,
      filePath: finalPath,
      ext: fetched.ext,
      usedUrl: fetched.usedUrl,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : '写入图片失败',
    };
  }
}

function nodeSocksRequest(
  url: string,
  proxyUrl: string,
  headers: Record<string, string>,
  timeoutMs: number,
  redirectsLeft = 5,
  blockPrivateNetwork = false,
): Promise<{ status: number; contentType?: string; data: Buffer }> {
  return new Promise((resolve, reject) => {
    const parsed = new URL(url);
    const agent = new SocksProxyAgent(proxyUrl);
    const client = parsed.protocol === 'https:' ? https : http;

    const req = client.get(
      parsed,
      { agent, headers, timeout: timeoutMs },
      (res) => {
        const status = res.statusCode ?? 0;
        if (status >= 300 && status < 400 && res.headers.location && redirectsLeft > 0) {
          const nextParsed = new URL(res.headers.location, parsed);
          res.resume();
          const nextHeaders = { ...headers };
          if (nextParsed.origin !== parsed.origin) {
            delete nextHeaders.Cookie;
            delete nextHeaders.cookie;
            delete nextHeaders.Authorization;
            delete nextHeaders.authorization;
          }
          const check = blockPrivateNetwork
            ? assertSafeRemoteUrl(nextParsed.toString(), { skipDnsLookup: true })
            : Promise.resolve(nextParsed);
          check
            .then(() =>
              nodeSocksRequest(nextParsed.toString(), proxyUrl, nextHeaders, timeoutMs, redirectsLeft - 1, blockPrivateNetwork),
            )
            .then(resolve)
            .catch(reject);
          return;
        }
        const contentType =
          typeof res.headers['content-type'] === 'string' ? res.headers['content-type'] : undefined;
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => resolve({ status, contentType, data: Buffer.concat(chunks) }));
        res.on('error', reject);
      },
    );

    req.on('timeout', () => {
      req.destroy(new Error('Request timed out'));
    });
    req.on('error', reject);
  });
}

export function looksLikeAntiBotPage(status: number, body: string): boolean {
  if (status === 403 || status === 429 || status === 503) {
    if (/cloudflare|cf-challenge|turnstile|captcha|verify you are human|just a moment/i.test(body)) {
      return true;
    }
  }
  return false;
}
