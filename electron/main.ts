import fs from 'node:fs';
import path from 'node:path';
import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, session, shell, Tray } from 'electron';

interface AppSettingsSummary {
  proxyEnabled: boolean;
  proxyUrl: string;
  javdbBaseUrl?: string;
  theme?: string;
  themeBg?: string;
  themeAccent?: string;
}

const THEME_TITLEBAR_MAP: Record<string, { color: string; symbolColor: string; backgroundColor: string }> = {
  midnight: { color: '#0c0f18', symbolColor: '#cbd5e1', backgroundColor: '#0a0c13' },
  obsidian: { color: '#0d0d10', symbolColor: '#d4d4d8', backgroundColor: '#09090b' },
  slate: { color: '#131820', symbolColor: '#cbd5e1', backgroundColor: '#11151c' },
  warm: { color: '#13100e', symbolColor: '#d6cfc4', backgroundColor: '#100e0d' },
  ocean: { color: '#0a141c', symbolColor: '#cbd5e1', backgroundColor: '#081016' },
  paper: { color: '#eaeef5', symbolColor: '#1e293b', backgroundColor: '#f3f5f9' },
};

interface RunningServer {
  port: number;
  repo: {
    getSettings: () => AppSettingsSummary;
  };
  start: () => Promise<number>;
  stop: () => Promise<void>;
}

const JAVDB_PARTITION = 'persist:javdb';
const JAVDB_LOGIN_URL = 'https://javdb.com/login';

let mainWindow: BrowserWindow | null = null;
let javdbLoginWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let serverInstance: RunningServer | null = null;
let isQuitting = false;

const isDev =
  !app.isPackaged &&
  (Boolean(process.env.VITE_DEV_SERVER_URL || process.env.JAV_SHELF_DEV) || process.argv.includes('--dev'));

function createAppIcon() {
  const candidates = [
    path.resolve(__dirname, '../build/icon.png'),
    path.resolve(process.resourcesPath || '', 'app.asar/build/icon.png'),
  ];
  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) {
        const img = nativeImage.createFromPath(p);
        if (!img.isEmpty()) return img;
      }
    } catch {
      // fall through
    }
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">
    <defs><linearGradient id="g" x1="6" y1="6" x2="58" y2="58" gradientUnits="userSpaceOnUse"><stop offset="0%" stop-color="#818cf8"/><stop offset="100%" stop-color="#4f46e5"/></linearGradient></defs>
    <rect x="2" y="2" width="60" height="60" rx="16" fill="url(#g)"/>
    <rect x="13" y="16" width="7" height="32" rx="3.5" fill="rgba(255,255,255,0.45)"/>
    <rect x="23" y="13" width="8" height="38" rx="4" fill="rgba(255,255,255,0.78)"/>
    <path d="M36.5 18.8C36.5 16.45 39.08 15.02 41.08 16.26L52.6 23.42C54.48 24.59 54.48 27.33 52.6 28.5L41.08 35.66C39.08 36.9 36.5 35.47 36.5 33.12V18.8Z" fill="#ffffff"/>
    <rect x="36.5" y="42" width="16.5" height="6" rx="3" fill="rgba(255,255,255,0.68)"/>
  </svg>`;
  return nativeImage.createFromDataURL(`data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`);
}

function createTrayIcon() {
  return createAppIcon().resize({ width: 16, height: 16 });
}

function getJavDbSession() {
  return session.fromPartition(JAVDB_PARTITION);
}

async function applyJavDbSessionProxy(proxyEnabled?: boolean, proxyUrl?: string): Promise<void> {
  const ses = getJavDbSession();
  const trimmed = proxyUrl?.trim() ?? '';
  if (proxyEnabled && trimmed) {
    await ses.setProxy({ proxyRules: trimmed, proxyBypassRules: 'localhost,127.0.0.1' });
  } else {
    await ses.setProxy({ mode: 'direct' });
  }
}

function getJavDbOriginAndDomain(): { origin: string; domain: string } {
  const raw = (serverInstance?.repo.getSettings()?.javdbBaseUrl?.trim() || 'https://javdb.com').replace(/\/+$/, '');
  try {
    const parsed = new URL(raw);
    return {
      origin: parsed.origin,
      domain: parsed.hostname.replace(/^www\./i, ''),
    };
  } catch {
    return { origin: 'https://javdb.com', domain: 'javdb.com' };
  }
}

async function ensureJavDbBaseCookies(): Promise<void> {
  const ses = getJavDbSession();
  const { origin, domain } = getJavDbOriginAndDomain();
  const existing = await ses.cookies.get({ domain });
  const names = new Set(existing.map((c) => c.name));
  const expireAt = Math.floor(Date.now() / 1000) + 365 * 24 * 3600;
  if (!names.has('over18')) {
    await ses.cookies.set({ url: origin, name: 'over18', value: '1', path: '/', expirationDate: expireAt }).catch(() => {});
  }
  if (!names.has('locale')) {
    await ses.cookies.set({ url: origin, name: 'locale', value: 'zh', path: '/', expirationDate: expireAt }).catch(() => {});
  }
}

async function getJavDbSessionStatus(): Promise<{
  available: boolean;
  loggedIn: boolean;
  hasSession: boolean;
  cookieCount: number;
  windowOpen: boolean;
}> {
  const ses = getJavDbSession();
  const { domain } = getJavDbOriginAndDomain();
  const cookies = await ses.cookies.get({ domain });
  const names = new Set(cookies.map((c) => c.name));
  const loggedIn = names.has('remember_user_token') || names.has('_jdb_session');
  const hasSession = loggedIn || names.has('cf_clearance');
  return {
    available: true,
    loggedIn,
    hasSession,
    cookieCount: cookies.length,
    windowOpen: Boolean(javdbLoginWindow && !javdbLoginWindow.isDestroyed()),
  };
}

async function openJavDbLoginWindow(): Promise<{
  available: boolean;
  loggedIn: boolean;
  hasSession: boolean;
  cookieCount: number;
  windowOpen: boolean;
}> {
  if (javdbLoginWindow && !javdbLoginWindow.isDestroyed()) {
    javdbLoginWindow.show();
    javdbLoginWindow.focus();
    return getJavDbSessionStatus();
  }

  const settings = serverInstance?.repo.getSettings();
  await applyJavDbSessionProxy(settings?.proxyEnabled, settings?.proxyUrl);
  await ensureJavDbBaseCookies();
  const baseUrl = (settings?.javdbBaseUrl?.trim() || 'https://javdb.com').replace(/\/+$/, '');
  const loginUrl = `${baseUrl}/login`;

  return new Promise((resolve) => {
    const win = new BrowserWindow({
      width: 1080,
      height: 780,
      title: 'JavDB 账号登录 — 完成登录后关闭此窗口即可返回刮削',
      backgroundColor: '#111318',
      autoHideMenuBar: true,
      webPreferences: {
        partition: JAVDB_PARTITION,
        contextIsolation: true,
        nodeIntegration: false,
      },
    });
    javdbLoginWindow = win;

    win.loadURL(loginUrl).catch((err) => {
      console.error('Failed to load JavDB login window:', err);
    });

    win.on('closed', () => {
      javdbLoginWindow = null;
      void getJavDbSessionStatus().then(resolve);
    });
  });
}

async function syncManualCookiesToSession(targetUrl: string, cookieHeader: string): Promise<void> {
  const ses = getJavDbSession();
  const origin = new URL(targetUrl).origin;
  const expireAt = Math.floor(Date.now() / 1000) + 30 * 24 * 3600;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const name = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    if (!name) continue;
    await ses.cookies
      .set({ url: origin, name, value, path: '/', expirationDate: expireAt })
      .catch(() => {});
  }
}

async function javdbSessionFetchText(
  url: string,
  opts?: { proxyEnabled?: boolean; proxyUrl?: string; headers?: Record<string, string>; timeoutMs?: number },
): Promise<{ status: number; body: string }> {
  await applyJavDbSessionProxy(opts?.proxyEnabled, opts?.proxyUrl);
  await ensureJavDbBaseCookies();

  const headers: Record<string, string> = {
    'Accept-Language': 'zh-CN,zh;q=0.9,ja;q=0.8,en;q=0.7',
    ...(opts?.headers ?? {}),
  };
  if (headers.Cookie) {
    await syncManualCookiesToSession(url, headers.Cookie);
    delete headers.Cookie;
  }

  const ses = getJavDbSession();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts?.timeoutMs ?? 15000);
  try {
    const res = await ses.fetch(url, {
      headers,
      redirect: 'follow',
      signal: controller.signal,
    });
    const body = await res.text();
    return { status: res.status, body };
  } finally {
    clearTimeout(timer);
  }
}

async function javdbSessionDownloadBinary(
  url: string,
  destPath: string,
  opts?: { proxyEnabled?: boolean; proxyUrl?: string; headers?: Record<string, string>; timeoutMs?: number },
): Promise<boolean> {
  try {
    await applyJavDbSessionProxy(opts?.proxyEnabled, opts?.proxyUrl);
    const ses = getJavDbSession();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), opts?.timeoutMs ?? 20000);
    try {
      const res = await ses.fetch(url, {
        headers: {
          Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
          ...(opts?.headers ?? {}),
        },
        redirect: 'follow',
        signal: controller.signal,
      });
      if (!res.ok) return false;
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length < 512) return false;
      fs.writeFileSync(destPath, buf);
      return true;
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return false;
  }
}

async function javdbSessionFetchBuffer(
  url: string,
  opts?: { proxyEnabled?: boolean; proxyUrl?: string; headers?: Record<string, string>; timeoutMs?: number },
): Promise<{ contentType: string; data: Buffer } | null> {
  try {
    await applyJavDbSessionProxy(opts?.proxyEnabled, opts?.proxyUrl);
    const ses = getJavDbSession();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), opts?.timeoutMs ?? 15000);
    try {
      const res = await ses.fetch(url, {
        headers: {
          Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
          ...(opts?.headers ?? {}),
        },
        redirect: 'follow',
        signal: controller.signal,
      });
      if (!res.ok) return null;
      const data = Buffer.from(await res.arrayBuffer());
      if (data.length < 100) return null;
      return { contentType: res.headers.get('content-type') || 'image/jpeg', data };
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return null;
  }
}

async function startEmbeddedServer(): Promise<number> {
  const serverModulePath = path.resolve(__dirname, '../dist-server/app.js');
  const webDistDir = path.resolve(__dirname, '../dist-web');
  const userDataDir = app.getPath('userData');
  const defaultDataDir = path.join(userDataDir, 'library-data');
  const bootstrapPath = path.join(userDataDir, 'bootstrap.json');
  const portableDir = process.env.PORTABLE_EXECUTABLE_DIR
    ? path.resolve(process.env.PORTABLE_EXECUTABLE_DIR)
    : null;

  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const mod = require(serverModulePath) as {
    createAppServer: (opts: {
      defaultDataDir?: string;
      bootstrapPath?: string;
      portableDir?: string | null;
      webDistDir?: string;
      javdbFetchText?: typeof javdbSessionFetchText;
      javdbDownloadBinary?: typeof javdbSessionDownloadBinary;
      javdbFetchBuffer?: typeof javdbSessionFetchBuffer;
    }) => RunningServer;
  };

  serverInstance = mod.createAppServer({
    defaultDataDir,
    bootstrapPath,
    portableDir,
    webDistDir,
    javdbFetchText: javdbSessionFetchText,
    javdbDownloadBinary: javdbSessionDownloadBinary,
    javdbFetchBuffer: javdbSessionFetchBuffer,
  });
  return serverInstance.start();
}

function createWindow(targetUrl: string): void {
  const savedBg = serverInstance?.repo.getSettings().themeBg ?? 'obsidian';
  const tb = THEME_TITLEBAR_MAP[savedBg] ?? THEME_TITLEBAR_MAP.obsidian;

  mainWindow = new BrowserWindow({
    width: 1380,
    height: 880,
    minWidth: 960,
    minHeight: 620,
    show: false,
    title: 'JAV Shelf',
    icon: createAppIcon(),
    backgroundColor: tb.backgroundColor,
    titleBarStyle: process.platform === 'win32' ? 'hidden' : 'default',
    titleBarOverlay:
      process.platform === 'win32'
        ? {
            color: tb.color,
            symbolColor: tb.symbolColor,
            height: 36,
          }
        : undefined,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow?.maximize();
    mainWindow?.show();
  });

  mainWindow.loadURL(targetUrl).catch((err) => {
    console.error('Failed to load URL:', err);
  });

  // Minimize to Windows system tray on close so LAN mobile streaming keeps working
  mainWindow.on('close', (event) => {
    if (!isQuitting) {
      event.preventDefault();
      mainWindow?.hide();
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function setupTray(activePort: number): void {
  try {
    tray = new Tray(createTrayIcon());
    tray.setToolTip(`JAV Shelf — 局域网服务运行中 (端口 ${activePort})`);
    const menu = Menu.buildFromTemplate([
      {
        label: '打开 JAV Shelf',
        click: () => {
          if (mainWindow) {
            mainWindow.show();
            mainWindow.focus();
          }
        },
      },
      { type: 'separator' },
      {
        label: '完全退出（停止局域网服务）',
        click: () => {
          isQuitting = true;
          app.quit();
        },
      },
    ]);
    tray.setContextMenu(menu);
    tray.on('double-click', () => {
      mainWindow?.show();
      mainWindow?.focus();
    });
  } catch {
    // Ignore tray setup failure in headless environments
  }
}

function registerIpcHandlers(): void {
  ipcMain.handle('jav-shelf:pick-folder', async () => {
    const result = await dialog.showOpenDialog({
      title: '选择影片所在文件夹 / 移动硬盘目录',
      properties: ['openDirectory'],
    });
    return result.canceled ? null : result.filePaths[0] ?? null;
  });

  ipcMain.handle('jav-shelf:pick-executable', async () => {
    const result = await dialog.showOpenDialog({
      title: '选择播放器可执行文件 (如 PotPlayerMini64.exe)',
      properties: ['openFile'],
      filters:
        process.platform === 'win32'
          ? [{ name: '可执行程序', extensions: ['exe'] }]
          : [{ name: 'All Files', extensions: ['*'] }],
    });
    return result.canceled ? null : result.filePaths[0] ?? null;
  });

  ipcMain.handle('jav-shelf:relaunch', async () => {
    isQuitting = true;
    if (serverInstance) {
      await serverInstance.stop().catch(() => {});
      serverInstance = null;
    }
    app.relaunch();
    app.exit(0);
  });

  ipcMain.handle('jav-shelf:javdb-login', async () => openJavDbLoginWindow());

  ipcMain.handle('jav-shelf:javdb-status', async () => getJavDbSessionStatus());

  ipcMain.handle('jav-shelf:javdb-logout', async () => {
    const ses = getJavDbSession();
    await ses.clearStorageData({ storages: ['cookies', 'localstorage'] });
    return getJavDbSessionStatus();
  });

  ipcMain.handle(
    'jav-shelf:set-titlebar-theme',
    async (_event, payload: { color: string; symbolColor: string; backgroundColor?: string }) => {
      if (!mainWindow || mainWindow.isDestroyed()) return;
      if (process.platform === 'win32' && typeof mainWindow.setTitleBarOverlay === 'function') {
        mainWindow.setTitleBarOverlay({
          color: payload.color,
          symbolColor: payload.symbolColor,
          height: 36,
        });
      }
      if (payload.backgroundColor) {
        mainWindow.setBackgroundColor(payload.backgroundColor);
      }
    },
  );

  ipcMain.handle('jav-shelf:open-external', async (_event, targetUrl: string) => {
    try {
      const parsed = new URL(targetUrl);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return { ok: false };
      }
      await shell.openExternal(parsed.toString());
      return { ok: true };
    } catch {
      return { ok: false };
    }
  });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    registerIpcHandlers();
    const activePort = await startEmbeddedServer();
    const uiUrl = isDev ? process.env.VITE_DEV_SERVER_URL || 'http://127.0.0.1:5173' : `http://127.0.0.1:${activePort}`;
    createWindow(uiUrl);
    setupTray(activePort);
  });

  app.on('before-quit', async () => {
    isQuitting = true;
    if (serverInstance) {
      await serverInstance.stop().catch(() => {});
      serverInstance = null;
    }
  });
}
