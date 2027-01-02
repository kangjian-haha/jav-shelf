import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it } from 'vitest';
import { createAppServer } from '../server/app.js';
import { fetchImageWithFallback } from '../server/scraper/httpClient.js';
import {
  assertSafeRemoteUrl,
  isAllowedAppOrigin,
  isBlockedIpAddress,
  isBlockedPlayerExecutable,
  isCookieAllowedForUrl,
} from '../server/utils/urlSecurity.js';
import { pathsOverlap } from '../server/utils/paths.js';

describe('P0 security and storage migration hardening', () => {
  const dirs: string[] = [];

  afterEach(() => {
    for (const d of dirs.splice(0)) {
      fs.rmSync(d, { recursive: true, force: true });
    }
  });

  it('enforces CORS allowlist, blocks cross-origin mutations, blocks LAN host actions, and redacts LAN secrets', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'shelf-sec-'));
    dirs.push(tmp);
    const server = createAppServer({
      defaultDataDir: path.join(tmp, 'data'),
      bootstrapPath: path.join(tmp, 'bootstrap.json'),
      host: '127.0.0.1',
      port: 9821,
    });

    try {
      // Seed sensitive settings on loopback
      const seed = await server.app.inject({
        method: 'PATCH',
        url: '/api/settings',
        payload: {
          javdbCookie: 'secret_javdb=123',
          javbusCookie: 'secret_javbus=456',
          proxyUrl: 'http://user:pass@127.0.0.1:7890',
        },
      });
      expect(seed.statusCode).toBe(200);

      // 1. Third-party browser origin cannot read via CORS or mutate
      const evilGet = await server.app.inject({
        method: 'GET',
        url: '/api/settings',
        headers: { origin: 'https://evil.example' },
      });
      expect(evilGet.headers['access-control-allow-origin']).toBeUndefined();

      const evilPatch = await server.app.inject({
        method: 'PATCH',
        url: '/api/settings',
        headers: { origin: 'https://evil.example' },
        payload: { potplayerPath: 'C:\\Windows\\System32\\cmd.exe' },
      });
      expect(evilPatch.statusCode).toBe(403);

      // Allowed local dev origin passes CORS
      expect(isAllowedAppOrigin('http://127.0.0.1:5173', 9821)).toBe(true);
      expect(isAllowedAppOrigin('http://localhost:9821', 9821)).toBe(true);
      expect(isAllowedAppOrigin('https://evil.example', 9821)).toBe(false);

      // 2. Shell interpreters are rejected even from loopback
      const cmdPatch = await server.app.inject({
        method: 'PATCH',
        url: '/api/settings',
        payload: { potplayerPath: 'C:\\Windows\\System32\\cmd.exe' },
      });
      expect(cmdPatch.statusCode).toBe(400);
      expect(isBlockedPlayerExecutable('powershell.exe')).toBe(true);
      expect(isBlockedPlayerExecutable('C:\\Program Files\\DAUM\\PotPlayer\\PotPlayerMini64.exe')).toBe(false);

      // 3. Non-loopback LAN clients cannot access host-privileged routes and get redacted settings
      const lanGetSettings = await server.app.inject({
        method: 'GET',
        url: '/api/settings',
        remoteAddress: '192.168.1.55',
      });
      expect(lanGetSettings.statusCode).toBe(200);
      const lanSettings = lanGetSettings.json();
      expect(lanSettings.javdbCookie).toBe('');
      expect(lanSettings.javbusCookie).toBe('');
      expect(lanSettings.proxyUrl).toBe('');

      for (const req of [
        { method: 'PATCH' as const, url: '/api/settings', payload: { playerMode: 'system' } },
        { method: 'POST' as const, url: '/api/storage/open' },
        { method: 'POST' as const, url: '/api/storage/change', payload: { targetDir: path.join(tmp, 'evil') } },
        { method: 'GET' as const, url: '/api/player/detect' },
        { method: 'POST' as const, url: '/api/drives', payload: { rootPath: tmp } },
        { method: 'POST' as const, url: '/api/scraper/test-provider', payload: { provider: 'javdb' } },
      ]) {
        const res = await server.app.inject({ ...req, remoteAddress: '192.168.1.55' });
        expect(res.statusCode, `${req.method} ${req.url} should be 403 for LAN`).toBe(403);
      }
    } finally {
      await server.stop();
    }
  });

  it('blocks SSRF targets, preserves fake-IP compatibility, and never leaks cookies to untrusted hosts', async () => {
    await expect(assertSafeRemoteUrl('http://127.0.0.1:9821/api/settings', { skipDnsLookup: true })).rejects.toThrow();
    await expect(assertSafeRemoteUrl('http://localhost:9821/', { skipDnsLookup: true })).rejects.toThrow();
    await expect(assertSafeRemoteUrl('http://169.254.169.254/latest/meta-data/', { skipDnsLookup: true })).rejects.toThrow();
    await expect(assertSafeRemoteUrl('http://192.168.1.1/admin', { skipDnsLookup: true })).rejects.toThrow();
    await expect(assertSafeRemoteUrl('http://[::1]:9821/', { skipDnsLookup: true })).rejects.toThrow();
    await expect(assertSafeRemoteUrl('file:///etc/passwd', { skipDnsLookup: true })).rejects.toThrow();
    // TUN fake-IP (198.18.0.0/15) must remain allowed so proxy setups work
    expect(isBlockedIpAddress('198.18.0.97')).toBe(false);

    expect(isCookieAllowedForUrl('https://javdb.com/v/abc', ['https://javdb.com'])).toBe(true);
    expect(isCookieAllowedForUrl('https://www.javdb.com/cover.jpg', ['https://javdb.com'])).toBe(true);
    expect(isCookieAllowedForUrl('https://evil.example/cover.jpg', ['https://javdb.com'])).toBe(false);
    expect(isCookieAllowedForUrl('https://javdb.com.evil.example/cover.jpg', ['https://javdb.com'])).toBe(false);

    // Local trap server returning 403 should NEVER receive the cookie when cookieAllowedBases doesn't match
    const seenCookies: (string | undefined)[] = [];
    const trap = http.createServer((req, res) => {
      seenCookies.push(req.headers.cookie);
      res.statusCode = 403;
      res.end('forbidden');
    });
    await new Promise<void>((resolve) => trap.listen(0, '127.0.0.1', () => resolve()));
    const { port } = trap.address() as { port: number };
    try {
      // Without blockPrivateNetwork (direct call) but with cookieAllowedBases: cookie must NOT be sent
      await fetchImageWithFallback([`http://127.0.0.1:${port}/img.jpg`], {
        cookie: 'secret_session=leak_me',
        cookieAllowedBases: ['https://javdb.com'],
      });
      expect(seenCookies.length).toBeGreaterThan(0);
      expect(seenCookies.every((c) => c === undefined)).toBe(true);

      // With blockPrivateNetwork: trap server must not even be contacted
      seenCookies.length = 0;
      const blocked = await fetchImageWithFallback([`http://127.0.0.1:${port}/img.jpg`], {
        cookie: 'secret_session=leak_me',
        cookieAllowedBases: ['https://javdb.com'],
        blockPrivateNetwork: true,
      });
      expect(blocked.ok).toBe(false);
      expect(seenCookies.length).toBe(0);
    } finally {
      await new Promise<void>((resolve) => trap.close(() => resolve()));
    }
  });

  it('prevents nested storage migration recursion and avoids stale WAL replay corruption', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'shelf-mig-'));
    dirs.push(tmp);
    const dataDir = path.join(tmp, 'data');
    const targetDir = path.join(tmp, 'target');
    fs.mkdirSync(targetDir, { recursive: true });

    // Plant stale corrupted WAL/SHM files in targetDir (simulating a previous directory)
    fs.writeFileSync(path.join(targetDir, 'jav-shelf.sqlite-wal'), Buffer.from('corrupt-stale-wal'));
    fs.writeFileSync(path.join(targetDir, 'jav-shelf.sqlite-shm'), Buffer.from('corrupt-stale-shm'));

    const server = createAppServer({
      defaultDataDir: dataDir,
      bootstrapPath: path.join(tmp, 'bootstrap.json'),
      host: '127.0.0.1',
      port: 0,
    });

    try {
      server.repo.updateSettings({ javbusBaseUrl: 'https://custom-migrated.example' });

      // Nested target inside current dataDir must be rejected
      expect(pathsOverlap(dataDir, path.join(dataDir, 'sub'))).toBe(true);
      const nestedRes = await server.app.inject({
        method: 'POST',
        url: '/api/storage/change',
        payload: { targetDir: path.join(dataDir, 'nested'), migrateExisting: true },
      });
      expect(nestedRes.statusCode).toBe(400);

      // Valid target migration removes stale WAL/SHM and snapshots via VACUUM INTO
      const okRes = await server.app.inject({
        method: 'POST',
        url: '/api/storage/change',
        payload: { targetDir, migrateExisting: true },
      });
      expect(okRes.statusCode).toBe(200);
      expect(fs.existsSync(path.join(targetDir, 'jav-shelf.sqlite-wal'))).toBe(false);
      expect(fs.existsSync(path.join(targetDir, 'jav-shelf.sqlite-shm'))).toBe(false);

      const migratedDb = new DatabaseSync(path.join(targetDir, 'jav-shelf.sqlite'));
      const row = migratedDb.prepare("SELECT value FROM settings WHERE key = 'javbusBaseUrl'").get() as { value: string };
      migratedDb.close();
      expect(JSON.parse(row.value)).toBe('https://custom-migrated.example');
    } finally {
      await server.stop();
    }
  });
});
