import fs from 'node:fs';
import path from 'node:path';
import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, session, shell, Tray } from 'electron';
import type { InstallConfirmation } from './pluginRegistry';
import { PluginCenter } from './pluginCenter';
import type { MediaTools, PluginAction } from '../shared/plugins';

interface AppSettingsSummary {
  proxyEnabled: boolean;
  proxyUrl: string;
  ffmpegPath: string;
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
    pluginTools?: MediaTools;
    readonly runtimeUsers: string[];
    getMovieFileById: (id: string) => { driveRootPath: string; relativePath: string; driveOnline: boolean } | null;
  };
  start: () => Promise<number>;
  stop: () => Promise<void>;
}

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let serverInstance: RunningServer | null = null;
let plugins: PluginCenter;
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

async function registerPlugins(server: RunningServer, uiUrl: string) {
  const sibling = path.resolve(__dirname, '../../jav-shelf-plugins/plugins.json');
  const network = session.fromPartition('plugin-downloads');
  plugins = new PluginCenter(
    path.join(app.getPath('userData'), 'plugins'),
    () => {
      server.repo.pluginTools = plugins.tools;
      if (mainWindow && new URL(mainWindow.webContents.getURL()).origin === new URL(uiUrl).origin) {
        mainWindow.webContents.send('plugins:changed', plugins.state());
      }
    },
    async (url, signal) => {
      const settings = server.repo.getSettings();
      await network.setProxy(settings.proxyEnabled ? { proxyRules: settings.proxyUrl } : { mode: 'system' });
      return network.fetch(url, { signal, credentials: 'omit' });
    },
    !app.isPackaged && fs.existsSync(sibling) ? sibling : undefined,
    () => server.repo.runtimeUsers,
  );
  await plugins.initialize();
  server.repo.pluginTools = plugins.tools;

  // Only the local desktop page can install tools or start processes.
  function requireDesktop(event: Electron.IpcMainInvokeEvent) {
    if (!mainWindow || event.senderFrame !== mainWindow.webContents.mainFrame ||
        new URL(event.senderFrame.url).origin !== new URL(uiUrl).origin) {
      throw new Error('仅允许桌面主窗口管理插件');
    }
  }
  const confirmInstall: InstallConfirmation = async (pack, source, updating) => {
    const modes = { h264: 'H.264', hevc: 'H.265', copy: '转封装', audio: '提取音频', subtitle: '提取字幕' };
    const action = updating ? '更新' : '安装';
    const result = await dialog.showMessageBox(mainWindow!, {
      type: 'question', buttons: ['取消', action], defaultId: 1, cancelId: 0,
      message: `${action}「${pack.name}」 ${pack.version}？`,
      detail: [
        `${source === 'official' ? '官方目录' : '本地导入'} · ${pack.id}`,
        pack.page.modes.map(mode => modes[mode]).join('、'),
        pack.contributes ? '在影片详情的「播放文件 → 插件」菜单中添加入口。' : '从插件中心打开。',
        '仅读取选中的视频，经确认后在原目录或指定目录新建文件，不覆盖原片。',
      ].join('\n'),
    });
    return result.response === 1;
  };
  ipcMain.handle('plugins:state', (event) => {
    requireDesktop(event);
    return plugins.state();
  });
  ipcMain.handle('plugins:run', async (event, action: PluginAction) => {
    requireDesktop(event);
    switch (action.type) {
      case 'check': await plugins.check(); break;
      case 'installPlugin': return plugins.installPlugin({ id: action.pluginId }, confirmInstall);
      case 'importPlugin': {
        const choice = await dialog.showOpenDialog(mainWindow!, {
          title: '选择插件包', properties: ['openFile'], filters: [{ name: 'JAV Shelf 插件', extensions: ['json'] }],
        });
        if (choice.canceled) return false;
        return plugins.installPlugin({ file: choice.filePaths[0] }, confirmInstall);
      }
      case 'enablePlugin': await plugins.enablePlugin(action.pluginId, action.enabled); break;
      case 'uninstallPlugin': await plugins.uninstallPlugin(action.pluginId); break;
      case 'installRuntime': await plugins.installRuntime(); break;
      case 'cancelInstall': plugins.cancelInstall(); break;
      case 'importRuntime':
      case 'linkRuntime': {
        const zip = action.type === 'importRuntime';
        const configured = server.repo.getSettings().ffmpegPath;
        const choice = await dialog.showOpenDialog(mainWindow!, {
          title: zip ? '选择插件中心指定的原版 ZIP' : '选择已有的 ffmpeg.exe（同目录需有 ffprobe.exe）',
          defaultPath: !zip && path.isAbsolute(configured) ? configured : undefined,
          properties: ['openFile'],
          filters: [{ name: zip ? 'FFmpeg ZIP' : 'FFmpeg', extensions: [zip ? 'zip' : 'exe'] }],
        });
        if (choice.canceled) return false;
        if (zip) await plugins.installRuntime(choice.filePaths[0]);
        else await plugins.linkRuntime(choice.filePaths[0]);
        break;
      }
      case 'enableRuntime': await plugins.enableRuntime(); break;
      case 'removeRuntime': await plugins.removeRuntime(); break;
      case 'cancel': plugins.queue.cancel(action.id); break;
      case 'clear': plugins.queue.clear(); break;
      case 'reveal': {
        const job = plugins.queue.jobs.find((item) => item.id === action.id);
        if (!job || job.status !== 'completed' || !fs.existsSync(job.output)) throw new Error('找不到输出文件');
        shell.showItemInFolder(job.output);
        break;
      }
      case 'convert': {
        let inputs: string[] = [];
        if (action.fileId === undefined) {
          const selection = await dialog.showOpenDialog(mainWindow!, {
            title: '选择视频（可多选）', properties: ['openFile', 'multiSelections'],
            filters: [{ name: '视频', extensions: ['mp4', 'mkv', 'avi', 'mov', 'wmv', 'ts', 'm2ts', 'webm', 'm4v', 'flv', 'mpg', 'mpeg'] }],
          });
          if (selection.canceled) return false;
          inputs = selection.filePaths;
        }
        let outputDir: string | null = null;
        if (!action.besideSource) {
          const directory = await dialog.showOpenDialog(mainWindow!, {
            title: '选择输出文件夹（不会覆盖已有文件）', properties: ['openDirectory', 'createDirectory'],
          });
          if (directory.canceled) return false;
          outputDir = directory.filePaths[0];
        }
        if (action.fileId !== undefined) {
          const file = server.repo.getMovieFileById(action.fileId);
          if (!file?.driveOnline) throw new Error('文件不存在或所在硬盘离线');
          const input = path.join(file.driveRootPath, file.relativePath);
          if (!fs.existsSync(input)) throw new Error('原视频文件不存在');
          inputs = [input];
        }
        plugins.enqueue(action.pluginId, inputs, outputDir, action.options, action.fileId !== undefined);
        break;
      }
      default: throw new Error('未知的插件操作');
    }
    return true;
  });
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
    await plugins.stop();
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
    await registerPlugins(serverInstance!, uiUrl);
    createWindow(uiUrl);
    setupTray(activePort);
  });

  app.on('before-quit', async (event) => {
    isQuitting = true;
    if (plugins?.busy) {
      event.preventDefault();
      await plugins.stop();
      app.quit();
      return;
    }
    if (serverInstance) {
      await serverInstance.stop().catch(() => {});
      serverInstance = null;
    }
  });
}
