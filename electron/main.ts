import path from 'node:path';
import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, Tray } from 'electron';

interface RunningServer {
  port: number;
  start: () => Promise<number>;
  stop: () => Promise<void>;
}

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let serverInstance: RunningServer | null = null;
let isQuitting = false;

const isDev = !app.isPackaged && Boolean(process.env.VITE_DEV_SERVER_URL || process.env.JAV_SHELF_DEV);

function createTrayIcon() {
  // Minimal 16x16 warm amber SVG data URL icon for Windows tray
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32">
    <rect width="32" height="32" rx="7" fill="#e0a458"/>
    <text x="16" y="21" text-anchor="middle" font-family="Arial,sans-serif" font-weight="700" font-size="14" fill="#14120f">JS</text>
  </svg>`;
  return nativeImage.createFromDataURL(`data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`);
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
  mainWindow = new BrowserWindow({
    width: 1380,
    height: 880,
    minWidth: 960,
    minHeight: 620,
    title: 'JAV Shelf',
    backgroundColor: '#0c0d10',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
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
