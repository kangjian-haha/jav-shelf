import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { AiService } from './aiService';
import { subtitleJob, type SpeechRuntimeInput } from './subtitles';
import { HF_MIRROR_ENDPOINT, WhisperXRuntime } from './whisperx';
import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, session, shell, Tray, safeStorage } from 'electron';
import type { InstallConfirmation } from './pluginRegistry';
import { PluginCenter } from './pluginCenter';
import { registerAppUpdater } from './updater';
import type { MediaTools, PluginAction, ProviderInput, ServiceChoice } from '../shared/plugins';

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
  obsidian: { color: '#0d0d10', symbolColor: '#d4d4d8', backgroundColor: '#09090b' },
  graphite: { color: '#15161b', symbolColor: '#d4d6dc', backgroundColor: '#131417' },
  velvet: { color: '#171421', symbolColor: '#d8d2ec', backgroundColor: '#14121d' },
  paper: { color: '#eaeef5', symbolColor: '#1e293b', backgroundColor: '#f3f5f9' },
  cream: { color: '#ece7db', symbolColor: '#292524', backgroundColor: '#f5f2ea' },
  sage: { color: '#e3ece9', symbolColor: '#1e322e', backgroundColor: '#edf3f1' },
};

interface RunningServer {
  port: number;
  repo: {
    getSettings: () => AppSettingsSummary;
    desktopTools?: MediaTools | null;
    getCustomMediaPaths(): MediaTools | null;
    saveCustomMediaPaths(paths: MediaTools | null): void;
    getMovie(id: string): { title: string; plot: string | null; plotZh: string | null } | null;
    saveTranslation(id: string, title: string, plot: string): void;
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
  serverInstance.repo.desktopTools = null;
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

  const allowedOrigin = new URL(targetUrl).origin;
  mainWindow.webContents.on('will-navigate', (event, url) => {
    try {
      if (new URL(url).origin !== allowedOrigin) {
        event.preventDefault();
      }
    } catch {
      event.preventDefault();
    }
  });
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const parsed = new URL(url);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        void shell.openExternal(parsed.toString());
      }
    } catch {
      // ignore invalid URL
    }
    return { action: 'deny' };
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
  const aiFetch: typeof fetch = async (input, init) => {
    const settings = server.repo.getSettings();
    await network.setProxy(settings.proxyEnabled ? { proxyRules: settings.proxyUrl } : { mode: 'system' });
    return network.fetch(input as string | Request, { ...init, credentials: 'omit' });
  };
  const ai = new AiService(app.getPath('userData'), safeStorage, aiFetch);
  const cores = os.cpus();
  const cpu = cores[0].model;
  const ram = os.totalmem();
  const suggestedModel = ram >= 8 * 1024 ** 3 && cores.length >= 8 ? 'small' : 'base';
  let whisperx: WhisperXRuntime | null = null;
  const snapshot = () => ({
    ...plugins.state(),
    ai: { ...ai.info(), ...plugins.speech.info(), whisperx: whisperx!.info(), cpu, ram, suggestedModel },
  });
  const notify = () => {
    server.repo.desktopTools = plugins.tools ?? null;
    if (!mainWindow || mainWindow.isDestroyed()) return;
    try {
      const currentUrl = mainWindow.webContents.getURL();
      if (currentUrl && new URL(currentUrl).origin === new URL(uiUrl).origin) {
        mainWindow.webContents.send('plugins:changed', snapshot());
      }
    } catch {
      // Window may still be loading or closing.
    }
  };
  const downloadRequest = (url: string, signal: AbortSignal) => aiFetch(url, { signal });
  plugins = new PluginCenter(
    path.join(app.getPath('userData'), 'plugins'),
    notify,
    downloadRequest,
    !app.isPackaged && fs.existsSync(sibling) ? sibling : undefined,
    () => server.repo.runtimeUsers,
  );
  whisperx = new WhisperXRuntime(
    app.getPath('userData'),
    () => path.join(plugins.storage.directory, 'speech', 'whisperx-cache'),
  );
  await plugins.initialize(server.repo.getCustomMediaPaths());
  await whisperx.detect().catch(() => {});
  server.repo.desktopTools = plugins.tools ?? null;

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
        pack.page.type === 'media.export' ? pack.page.modes.map(mode => modes[mode]).join('、')
          : pack.page.type === 'ai.subtitle' ? '通过本机 FFmpeg 与 Whisper 识别所选视频，生成外挂字幕。'
          : '翻译标题、简介和 SRT。经你确认后将所选文本发送至指定服务，可能产生费用。',
        pack.contributes ? '在影片详情的「播放文件 → 插件」菜单中添加入口。' : '从插件中心打开。',
        '保留原视频和已有字幕。',
      ].join('\n'),
    });
    return result.response === 1;
  };
  ipcMain.handle('plugins:state', (event) => {
    requireDesktop(event);
    return snapshot();
  });
  ipcMain.handle('plugins:storage-info', event => {
    requireDesktop(event);
    return plugins.storage.info();
  });
  ipcMain.handle('plugins:move-storage', async (event, directory: string | null) => {
    requireDesktop(event);
    const result = await plugins.moveStorage(directory);
    await whisperx!.detect().catch(() => {});
    notify();
    return result;
  });
  ipcMain.handle('ai:list-models', (event, input: ProviderInput) => {
    requireDesktop(event);
    return ai.listModels(input);
  });
  ipcMain.handle('ai:gpu', event => {
    requireDesktop(event);
    if (plugins.state().operation?.moving) throw new Error('请等待资源迁移完成');
    plugins.authorizeAi('ai.subtitle');
    return plugins.speech.hardware();
  });
  ipcMain.handle('ai:translate', async (event, movieId: string, service: ServiceChoice, includePlot: boolean) => {
    requireDesktop(event);
    plugins.authorizeAi('ai.translate');
    const movie = server.repo.getMovie(movieId);
    if (!movie) throw new Error('影片不存在');
    const texts = [movie.title];
    if (includePlot && movie.plot) texts.push(movie.plot);
    const [titleZh, plot] = await ai.translator(service)(texts);
    return { titleZh, plotZh: plot ?? movie.plotZh ?? '' };
  });
  ipcMain.handle('plugins:pick-files', async (event, kind: 'video' | 'subtitle') => {
    requireDesktop(event);
    const isSubtitle = kind === 'subtitle';
    const selection = await dialog.showOpenDialog(mainWindow!, {
      title: isSubtitle ? '选择 UTF-8 SRT 字幕（可多选）' : '选择本地视频（可多选）',
      properties: ['openFile', 'multiSelections'],
      filters: isSubtitle
        ? [{ name: '字幕', extensions: ['srt'] }, { name: '所有文件', extensions: ['*'] }]
        : [
            { name: '视频', extensions: ['mp4', 'mkv', 'avi', 'mov', 'wmv', 'ts', 'm2ts', 'webm', 'm4v', 'flv', 'mpg', 'mpeg'] },
            { name: '所有文件', extensions: ['*'] },
          ],
    });
    return selection.canceled ? [] : selection.filePaths;
  });
  ipcMain.handle('plugins:resolve-subtitle-path', (event, fileId: string, fileName: string) => {
    requireDesktop(event);
    const cleaned = typeof fileName === 'string' ? fileName.trim() : '';
    if (!cleaned || path.basename(cleaned) !== cleaned || /[\\/]/.test(cleaned) || cleaned === '.' || cleaned === '..') {
      throw new Error('无效的字幕文件名');
    }
    if (path.extname(cleaned).toLowerCase() !== '.srt') {
      throw new Error('目前仅支持翻译 UTF-8 SRT 字幕');
    }
    const file = server.repo.getMovieFileById(fileId);
    if (!file?.driveOnline) throw new Error('文件不存在或所在硬盘离线');
    const videoDir = path.dirname(path.join(file.driveRootPath, file.relativePath));
    const subtitlePath = path.join(videoDir, cleaned);
    if (path.dirname(subtitlePath) !== videoDir || !fs.existsSync(subtitlePath) || !fs.statSync(subtitlePath).isFile()) {
      throw new Error('找不到对应的外挂字幕文件');
    }
    return subtitlePath;
  });
  ipcMain.handle('plugins:run', async (event, action: PluginAction) => {
    requireDesktop(event);
    switch (action.type) {
      case 'openPluginStorage': {
        const { directory, defaultDirectory } = plugins.storage;
        if (directory === defaultDirectory) await fs.promises.mkdir(directory, { recursive: true });
        const error = await shell.openPath(directory);
        if (error) throw new Error(error);
        break;
      }
      case 'saveProvider':
        ai.save(action.input, action.models, action.preferred);
        notify();
        break;
      case 'deleteProvider':
        ai.remove(action.provider);
        notify();
        break;
      case 'downloadModel':
      case 'removeModel':
        await plugins.manageModel(action.model, action.type === 'removeModel');
        break;
      case 'installWhisperX': {
        const settings = server.repo.getSettings();
        const proxyUrl = settings.proxyEnabled ? settings.proxyUrl : '';
        await plugins.runSubtitleOperation(
          action.variant === 'cuda' ? '准备安装 WhisperX（CUDA 版）' : '准备安装 WhisperX（CPU 版）',
          async (signal, progress) => {
            await whisperx!.install(
              action.variant,
              signal,
              progress,
              downloadRequest,
              proxyUrl,
              action.mirror ?? 'mirror',
            );
          },
        );
        notify();
        break;
      }
      case 'clearWhisperXCache':
        plugins.authorizeAi('ai.subtitle');
        await whisperx!.clearCache();
        notify();
        break;
      case 'downloadWhisperXModel': {
        const settings = server.repo.getSettings();
        const proxyUrl = settings.proxyEnabled ? settings.proxyUrl : '';
        await plugins.runSubtitleOperation(
          `准备下载 WhisperX 模型（${action.model}）`,
          async (signal, progress) => {
            await whisperx!.downloadModel(
              action.model,
              signal,
              progress,
              proxyUrl,
              action.mirror ?? 'mirror',
            );
          },
        );
        notify();
        break;
      }
      case 'removeWhisperXModel':
        await plugins.runSubtitleOperation(`移除 WhisperX 模型（${action.model}）`, async () => {
          await whisperx!.removeModel(action.model);
        });
        notify();
        break;
      case 'openSpeechModelDir': {
        plugins.authorizeAi('ai.subtitle');
        const dir = action.engine === 'whisperx'
          ? path.join(plugins.storage.directory, 'speech', 'whisperx-cache')
          : path.join(plugins.storage.directory, 'speech');
        await fs.promises.mkdir(dir, { recursive: true });
        const error = await shell.openPath(dir);
        if (error) throw new Error(error);
        break;
      }
      case 'removeWhisperX':
        await plugins.runSubtitleOperation('正在移除托管 WhisperX 环境', async () => {
          await whisperx!.uninstall();
        });
        notify();
        break;
      case 'setWhisperXPath':
        plugins.authorizeAi('ai.subtitle');
        await whisperx!.setCustomPath(action.path);
        notify();
        break;
      case 'detectWhisperX':
        plugins.authorizeAi('ai.subtitle');
        await whisperx!.detect();
        notify();
        break;
      case 'pickWhisperXPath': {
        plugins.authorizeAi('ai.subtitle');
        const choice = await dialog.showOpenDialog(mainWindow!, {
          title: '选择 WhisperX 或 Python 可执行文件（whisperx / python）',
          properties: ['openFile'],
          filters: process.platform === 'win32'
            ? [{ name: '可执行程序', extensions: ['exe'] }, { name: '所有文件', extensions: ['*'] }]
            : [{ name: '所有文件', extensions: ['*'] }],
        });
        if (choice.canceled || !choice.filePaths[0]) return false;
        await whisperx!.setCustomPath(choice.filePaths[0]);
        notify();
        break;
      }
      case 'saveTranslation':
        plugins.authorizeAi('ai.translate');
        server.repo.saveTranslation(action.movieId, action.translation.titleZh, action.translation.plotZh);
        break;
      case 'check': await plugins.check(); break;
      case 'checkRuntime': await plugins.checkRuntime(); break;
      case 'setRuntimePaths':
        await plugins.setRuntimePaths(action.paths, paths => server.repo.saveCustomMediaPaths(paths));
        break;
      case 'openRuntime': {
        const tools = plugins.tools;
        if (!tools) throw new Error('FFmpeg 运行库未就绪');
        const error = await shell.openPath(path.dirname(tools.ffmpegPath));
        if (error) throw new Error(error);
        break;
      }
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
        const isWin = process.platform === 'win32';
        const choice = await dialog.showOpenDialog(mainWindow!, {
          title: zip
            ? '选择插件中心指定的原版 ZIP'
            : isWin
              ? '选择已有的 ffmpeg.exe（同目录需有 ffprobe.exe）'
              : '选择已有的 ffmpeg（同目录需有 ffprobe）',
          defaultPath: !zip && path.isAbsolute(configured) ? configured : undefined,
          properties: ['openFile'],
          filters: zip
            ? [{ name: 'FFmpeg ZIP', extensions: ['zip'] }]
            : isWin
              ? [{ name: 'FFmpeg', extensions: ['exe'] }]
              : [{ name: 'All Files', extensions: ['*'] }],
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
      case 'subtitles':
      case 'convert': {
        const subtitleFile = action.type === 'subtitles' && !action.speech;
        if (subtitleFile && action.fileId !== undefined) throw new Error('请选择一个 SRT 文件');
        let inputs: string[] = [];
        if (action.fileId !== undefined) {
          const file = server.repo.getMovieFileById(action.fileId);
          if (!file?.driveOnline) throw new Error('文件不存在或所在硬盘离线');
          const input = path.join(file.driveRootPath, file.relativePath);
          if (!fs.existsSync(input)) throw new Error('原视频文件不存在');
          inputs = [input];
        } else if (action.inputPaths && action.inputPaths.length > 0) {
          const cleaned = Array.from(new Set(
            action.inputPaths
              .map((p) => p.trim().replace(/^["']|["']$/g, ''))
              .filter(Boolean),
          ));
          if (cleaned.length === 0) {
            throw new Error(subtitleFile ? '请选择或输入至少一个 SRT 字幕路径' : '请选择或输入至少一个视频路径');
          }
          for (const input of cleaned) {
            if (!fs.existsSync(input) || !fs.statSync(input).isFile()) {
              throw new Error(`找不到文件：${input}`);
            }
          }
          inputs = cleaned;
        } else {
          const selection = await dialog.showOpenDialog(mainWindow!, {
            title: subtitleFile ? '选择 UTF-8 SRT 字幕' : '选择视频（可多选）', properties: ['openFile', 'multiSelections'],
            filters: subtitleFile
              ? [{ name: '字幕', extensions: ['srt'] }, { name: '所有文件', extensions: ['*'] }]
              : [
                  { name: '视频', extensions: ['mp4', 'mkv', 'avi', 'mov', 'wmv', 'ts', 'm2ts', 'webm', 'm4v', 'flv', 'mpg', 'mpeg'] },
                  { name: '所有文件', extensions: ['*'] },
                ],
          });
          if (selection.canceled) return false;
          inputs = selection.filePaths;
        }
        let outputDir: string | null = null;
        if (!action.besideSource) {
          const customDir = action.outputDir?.trim().replace(/^["']|["']$/g, '');
          if (customDir) {
            if (!fs.existsSync(customDir) || !fs.statSync(customDir).isDirectory()) {
              throw new Error(`找不到输出文件夹：${customDir}`);
            }
            outputDir = customDir;
          } else {
            const directory = await dialog.showOpenDialog(mainWindow!, {
              title: '选择输出文件夹（不会覆盖已有文件）', properties: ['openDirectory', 'createDirectory'],
            });
            if (directory.canceled) return false;
            outputDir = directory.filePaths[0];
          }
        }
        if (action.type === 'convert') {
          plugins.enqueue(action.pluginId, inputs, outputDir, action.options, action.fileId !== undefined);
          break;
        }
        if (plugins.state().operation) throw new Error('请等待插件操作结束');
        const owner = plugins.authorizeAi(action.speech ? 'ai.subtitle' : 'ai.translate');
        const requires: string[] = [];
        if (action.output !== 'original') requires.push(plugins.authorizeAi('ai.translate').id);
        if (requires.length && !action.service) throw new Error('请选择翻译服务');
        const translate = requires.length ? ai.translator(action.service!) : undefined;
        let speech: SpeechRuntimeInput | undefined;
        if (action.speech) {
          if (!plugins.tools) throw new Error('请先配置 FFmpeg 运行库');
          if (!['ja', 'zh', 'en', 'auto'].includes(action.speech.language)) throw new Error('不支持的识别语言');
          if (action.speech.engine === 'whisperx') {
            const wxRuntime = await whisperx.resolve();
            let wxDevice: 'cuda' | 'cpu' = action.speech.device === 'cpu' ? 'cpu' : 'cuda';
            if (action.speech.device !== 'cpu' && action.speech.device !== 'cuda') {
              try {
                const hw = await plugins.speech.hardware();
                const hasNvidia = Boolean(hw.cuda || hw.cards.some(c => /NVIDIA/i.test(c.name)));
                wxDevice = hasNvidia ? 'cuda' : 'cpu';
              } catch {
                wxDevice = 'cpu';
              }
            }
            const settings = server.repo.getSettings();
            const proxyUrl = settings.proxyEnabled ? settings.proxyUrl : '';
            const hfEndpoint = action.speech.mirror === 'official' ? undefined : HF_MIRROR_ENDPOINT;
            speech = {
              engine: 'whisperx',
              model: action.speech.model,
              language: action.speech.language,
              preview: action.speech.preview,
              vad: action.speech.vad,
              mirror: action.speech.mirror,
              proxyUrl,
              hfEndpoint,
              ...wxRuntime,
              wxDevice,
              tools: plugins.tools,
            };
          } else {
            const runtime = await plugins.speech.resolve(action.speech.model, action.speech.device);
            if (plugins.state().operation?.moving) throw new Error('请等待资源迁移完成');
            speech = { ...action.speech, engine: 'whisper.cpp', ...runtime, tools: plugins.tools };
          }
        }
        for (const input of inputs) {
          const job = subtitleJob(input, outputDir ?? path.dirname(input), action.output, speech, translate);
          plugins.queue.add(owner, input, job.target, job.execute, requires);
        }
        break;
      }
      default: throw new Error('未知的插件操作');
    }
    return true;
  });
}

function registerIpcHandlers(uiUrl: string): void {
  const allowedOrigin = new URL(uiUrl).origin;
  const requireDesktop = (event: Electron.IpcMainInvokeEvent) => {
    if (
      !mainWindow ||
      mainWindow.isDestroyed() ||
      event.senderFrame !== mainWindow.webContents.mainFrame ||
      new URL(event.senderFrame.url).origin !== allowedOrigin
    ) {
      throw new Error('仅允许桌面主窗口调用此操作');
    }
  };

  ipcMain.handle('jav-shelf:pick-folder', async (event) => {
    requireDesktop(event);
    const result = await dialog.showOpenDialog({
      title: '选择文件夹',
      properties: ['openDirectory', 'createDirectory'],
    });
    return result.canceled ? null : result.filePaths[0] ?? null;
  });

  ipcMain.handle('jav-shelf:pick-executable', async (event) => {
    requireDesktop(event);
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

  ipcMain.handle('jav-shelf:relaunch', async (event) => {
    requireDesktop(event);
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
    async (event, payload: { color: string; symbolColor: string; backgroundColor?: string }) => {
      requireDesktop(event);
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

  ipcMain.handle('jav-shelf:open-external', async (event, targetUrl: string) => {
    requireDesktop(event);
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
    const activePort = await startEmbeddedServer();
    const uiUrl = isDev ? process.env.VITE_DEV_SERVER_URL || 'http://127.0.0.1:5173' : `http://127.0.0.1:${activePort}`;
    registerIpcHandlers(uiUrl);
    await registerPlugins(serverInstance!, uiUrl);
    const updater = registerAppUpdater({
      uiUrl,
      getWindow: () => mainWindow,
      getProxyConfig: () => {
        const s = serverInstance?.repo.getSettings();
        return {
          proxyEnabled: Boolean(s?.proxyEnabled),
          proxyUrl: s?.proxyUrl ?? '',
        };
      },
      prepareForQuit: async () => {
        isQuitting = true;
        if (plugins) {
          await plugins.stop().catch(() => {});
        }
        if (serverInstance) {
          await serverInstance.stop().catch(() => {});
          serverInstance = null;
        }
      },
    });
    createWindow(uiUrl);
    setupTray(activePort);
    setTimeout(() => {
      void updater.checkSilently();
    }, 6000);
  }).catch((err) => {
    dialog.showErrorBox('JAV Shelf 启动失败', err instanceof Error ? err.message : String(err));
    app.quit();
  });

  let shuttingDown = false;
  app.on('before-quit', (event) => {
    isQuitting = true;
    if (shuttingDown) return;
    if (plugins?.busy || serverInstance) {
      event.preventDefault();
      shuttingDown = true;
      void (async () => {
        if (plugins?.busy) {
          await plugins.stop().catch(() => {});
        }
        if (serverInstance) {
          const srv = serverInstance;
          serverInstance = null;
          await srv.stop().catch(() => {});
        }
        app.quit();
      })();
    }
  });
}
