import fs from 'node:fs';
import path from 'node:path';
import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, shell, Tray } from 'electron';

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

let mainWindow: BrowserWindow | null = null;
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
    }) => RunningServer;
  };

  serverInstance = mod.createAppServer({
    defaultDataDir,
    bootstrapPath,
    portableDir,
    webDistDir,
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
