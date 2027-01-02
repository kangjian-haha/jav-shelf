import dns from 'node:dns';
import net from 'node:net';
import path from 'node:path';
import { getLanAddresses } from './network.js';

const BLOCKED_PLAYER_EXECUTABLES = new Set([
  'cmd', 'cmd.exe', 'command.com',
  'powershell', 'powershell.exe', 'pwsh', 'pwsh.exe',
  'wscript', 'wscript.exe', 'cscript', 'cscript.exe',
  'mshta', 'mshta.exe', 'rundll32', 'rundll32.exe', 'regsvr32', 'regsvr32.exe',
  'sh', 'bash', 'zsh', 'dash', 'ksh', 'fish', 'csh', 'tcsh',
  'osascript', 'python', 'python3', 'python.exe', 'pythonw.exe', 'node', 'node.exe',
]);

export function isBlockedPlayerExecutable(execPath: string): boolean {
  const trimmed = execPath.trim();
  if (!trimmed) return false;
  const base = path.basename(trimmed).toLowerCase();
  const stem = base.replace(/\.(exe|bat|cmd|com|ps1)$/i, '');
  return BLOCKED_PLAYER_EXECUTABLES.has(base) || BLOCKED_PLAYER_EXECUTABLES.has(stem);
}

export function isLoopbackIp(rawIp: string | undefined): boolean {
  if (!rawIp) return false;
  const ip = rawIp.trim().toLowerCase();
  return ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';
}

function normalizeHost(raw: string): string {
  return raw.trim().toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
}

function extractBaseHost(rawBase: string | undefined): string | null {
  const trimmed = rawBase?.trim();
  if (!trimmed) return null;
  const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(withProto);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return normalizeHost(parsed.hostname);
  } catch {
    return null;
  }
}

export function isAllowedAppOrigin(
  origin: string,
  activePort: number,
  extraBaseUrls?: (string | undefined)[],
): boolean {
  let parsed: URL;
  try {
    parsed = new URL(origin);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;

  const host = normalizeHost(parsed.hostname);
  const port = parsed.port || (parsed.protocol === 'https:' ? '443' : '80');
  const allowedPorts = new Set([String(activePort), '5173']);

  if (allowedPorts.has(port)) {
    if (host === '127.0.0.1' || host === 'localhost' || host === '::1') {
      return true;
    }
    const lanIps = getLanAddresses(activePort).map((a) => normalizeHost(a.ip));
    if (lanIps.includes(host)) {
      return true;
    }
  }

  if (extraBaseUrls && extraBaseUrls.length > 0) {
    for (const rawBase of extraBaseUrls) {
      const baseHost = extractBaseHost(rawBase);
      if (!baseHost) continue;
      const rootDomain = baseHost.replace(/^www\./, '');
      if (host === rootDomain || host.endsWith('.' + rootDomain)) {
        return true;
      }
    }
  }

  return false;
}

function isBlockedIpv4(ip: string): boolean {
  const parts = ip.split('.').map((p) => Number.parseInt(p, 10));
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8 (RFC1918)
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 (CGNAT)
  if (a === 127) return true; // 127.0.0.0/8 (loopback)
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 (link-local / cloud metadata)
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 (RFC1918)
  if (a === 192 && b === 168) return true; // 192.168.0.0/16 (RFC1918)
  if (a >= 224) return true; // multicast / reserved
  // Note: 198.18.0.0/15 is intentionally NOT blocked so TUN fake-IP proxies keep working.
  return false;
}

export function isBlockedIpAddress(rawIp: string): boolean {
  const ip = normalizeHost(rawIp).split('%')[0];
  const family = net.isIP(ip);
  if (family === 4) {
    return isBlockedIpv4(ip);
  }
  if (family === 6) {
    if (ip === '::' || ip === '::1') return true;
    const mapped = ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
    if (mapped) return isBlockedIpv4(mapped[1]);
    // fc00::/7 (unique local) and fe80::/10 (link-local) and ff00::/8 (multicast)
    if (/^(fc|fd|fe[89ab]|ff)/i.test(ip)) return true;
    return false;
  }
  return false;
}

export function isBlockedHostname(rawHost: string): boolean {
  const host = normalizeHost(rawHost);
  if (!host) return true;
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) {
    return true;
  }
  if (net.isIP(host)) {
    return isBlockedIpAddress(host);
  }
  return false;
}

export async function assertSafeRemoteUrl(
  rawUrl: string,
  opts: { skipDnsLookup?: boolean } = {},
): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('链接格式无效');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('仅支持 http / https 链接');
  }
  if (parsed.username || parsed.password) {
    throw new Error('链接不能包含认证信息');
  }
  if (isBlockedHostname(parsed.hostname)) {
    throw new Error('禁止访问本机或内网地址');
  }
  if (!opts.skipDnsLookup && !net.isIP(normalizeHost(parsed.hostname))) {
    try {
      const records = await dns.promises.lookup(parsed.hostname, { all: true });
      if (records.some((r) => isBlockedIpAddress(r.address))) {
        throw new Error('禁止访问本机或内网地址');
      }
    } catch (err) {
      if (err instanceof Error && err.message === '禁止访问本机或内网地址') {
        throw err;
      }
      // DNS lookup errors (ENOTFOUND etc.) are left to the actual HTTP client error path
    }
  }
  return parsed;
}

export function isCookieAllowedForUrl(
  targetUrl: string,
  allowedBaseUrls: (string | undefined)[],
): boolean {
  let parsed: URL;
  try {
    parsed = new URL(targetUrl.trim());
  } catch {
    return false;
  }
  const targetHost = normalizeHost(parsed.hostname);
  for (const rawBase of allowedBaseUrls) {
    const baseHost = extractBaseHost(rawBase);
    if (!baseHost) continue;
    const rootDomain = baseHost.replace(/^www\./, '');
    if (targetHost === rootDomain || targetHost.endsWith('.' + rootDomain)) {
      return true;
    }
  }
  return false;
}
