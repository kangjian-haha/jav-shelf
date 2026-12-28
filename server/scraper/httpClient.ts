import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import { ProxyAgent, fetch as undiciFetch } from 'undici';
import { SocksProxyAgent } from 'socks-proxy-agent';

export interface HttpFetchOptions {
  proxyEnabled?: boolean;
  proxyUrl?: string;
  headers?: Record<string, string>;
  timeoutMs?: number;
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

export async function downloadBinaryFile(
  url: string,
  destPath: string,
  opts: HttpFetchOptions = {},
): Promise<boolean> {
  const headers: Record<string, string> = {
    'User-Agent': DEFAULT_UA,
    Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
    ...(opts.headers ?? {}),
  };

  const proxy = opts.proxyEnabled && opts.proxyUrl?.trim() ? opts.proxyUrl.trim() : null;

  try {
    if (proxy && proxy.toLowerCase().startsWith('socks')) {
      const res = await nodeSocksRequest(url, proxy, headers, opts.timeoutMs ?? 20000);
      if (res.status >= 200 && res.status < 300 && res.data.length > 512) {
        fs.writeFileSync(destPath, res.data);
        return true;
      }
      return false;
    }

    const dispatcher = proxy ? new ProxyAgent(proxy) : undefined;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? 20000);

    try {
      const res = await undiciFetch(url, {
        headers,
        dispatcher,
        signal: controller.signal,
        redirect: 'follow',
      });
      if (!res.ok) return false;
      const arrBuf = await res.arrayBuffer();
      const buf = Buffer.from(arrBuf);
      if (buf.length < 512) return false;
      fs.writeFileSync(destPath, buf);
      return true;
    } finally {
      clearTimeout(timer);
      if (dispatcher) {
        await dispatcher.close().catch(() => {});
      }
    }
  } catch {
    return false;
  }
}

export async function fetchBinaryBuffer(
  url: string,
  opts: HttpFetchOptions = {},
): Promise<{ contentType: string; data: Buffer } | null> {
  const headers: Record<string, string> = {
    'User-Agent': DEFAULT_UA,
    Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
    ...(opts.headers ?? {}),
  };

  const proxy = opts.proxyEnabled && opts.proxyUrl?.trim() ? opts.proxyUrl.trim() : null;

  try {
    if (proxy && proxy.toLowerCase().startsWith('socks')) {
      const res = await nodeSocksRequest(url, proxy, headers, opts.timeoutMs ?? 15000);
      if (res.status >= 200 && res.status < 300 && res.data.length > 100) {
        return { contentType: 'image/jpeg', data: res.data };
      }
      return null;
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
      if (!res.ok) return null;
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length < 100) return null;
      return {
        contentType: res.headers.get('content-type') || 'image/jpeg',
        data: buf,
      };
    } finally {
      clearTimeout(timer);
      if (dispatcher) {
        await dispatcher.close().catch(() => {});
      }
    }
  } catch {
    return null;
  }
}

function nodeSocksRequest(
  url: string,
  proxyUrl: string,
  headers: Record<string, string>,
  timeoutMs: number,
  redirectsLeft = 5,
): Promise<{ status: number; data: Buffer }> {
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
          const nextUrl = new URL(res.headers.location, parsed).toString();
          res.resume();
          nodeSocksRequest(nextUrl, proxyUrl, headers, timeoutMs, redirectsLeft - 1)
            .then(resolve)
            .catch(reject);
          return;
        }
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => resolve({ status, data: Buffer.concat(chunks) }));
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
