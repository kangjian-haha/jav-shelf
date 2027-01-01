import { app, ipcMain, type BrowserWindow, type IpcMainInvokeEvent } from 'electron';
import { autoUpdater, type ProgressInfo, type UpdateInfo } from 'electron-updater';
import type { UpdaterState } from '../shared/updater';

const RELEASES_URL = 'https://github.com/kangjian-haha/jav-shelf/releases';

interface ProxyConfig {
  proxyEnabled: boolean;
  proxyUrl: string;
}

interface AppUpdaterOptions {
  uiUrl: string;
  getWindow: () => BrowserWindow | null;
  getProxyConfig: () => ProxyConfig;
  prepareForQuit: () => Promise<void>;
}

function stripHtml(raw: string): string {
  return raw
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6])>/gi, '\n')
    .replace(/<li[^>]*>/gi, '• ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function formatReleaseNotes(raw: UpdateInfo['releaseNotes']): string | null {
  if (!raw) return null;
  if (typeof raw === 'string') {
    const cleaned = stripHtml(raw);
    return cleaned || null;
  }
  if (Array.isArray(raw)) {
    const parts = raw
      .map((entry) => {
        const note = typeof entry.note === 'string' ? stripHtml(entry.note) : '';
        if (!note) return '';
        return entry.version ? `v${entry.version}\n${note}` : note;
      })
      .filter(Boolean);
    return parts.length > 0 ? parts.join('\n\n') : null;
  }
  return null;
}

function formatUpdaterError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  if (!msg) return '检查更新失败，请稍后重试';
  if (/ERR_CONNECTION|ETIMEDOUT|ENOTFOUND|ECONNREFUSED|ECONNRESET|net::ERR_/i.test(msg)) {
    return '无法连接 GitHub Releases，请检查网络连接或在「刮削与数据源」中配置代理后重试。';
  }
  if (/404|Cannot find latest\.yml/i.test(msg)) {
    return '未在 GitHub Releases 找到安装包更新索引 (latest.yml)，请稍后重试或前往发布页手动下载。';
  }
  return msg.length > 180 ? `${msg.slice(0, 180)}…` : msg;
}

export interface AppUpdaterController {
  checkSilently: () => Promise<void>;
}

export function registerAppUpdater(options: AppUpdaterOptions): AppUpdaterController {
  const canAutoUpdate = app.isPackaged && process.platform === 'win32';
  const uiOrigin = new URL(options.uiUrl).origin;
  let silentCheck = false;
  let installing = false;

  let state: UpdaterState = {
    status: canAutoUpdate ? 'idle' : 'unsupported',
    currentVersion: app.getVersion(),
    availableVersion: null,
    releaseDate: null,
    releaseNotes: null,
    progress: null,
    error: null,
    checkedAt: null,
    canAutoUpdate,
    releasesUrl: RELEASES_URL,
  };

  const emit = () => {
    const win = options.getWindow();
    if (!win || win.isDestroyed()) return;
    try {
      if (new URL(win.webContents.getURL()).origin === uiOrigin) {
        win.webContents.send('updater:changed', state);
      }
    } catch {
      // Ignore invalid or unloaded window URL
    }
  };

  const setState = (patch: Partial<UpdaterState>) => {
    state = { ...state, ...patch };
    emit();
  };

  const requireDesktop = (event: IpcMainInvokeEvent) => {
    const win = options.getWindow();
    if (
      !win ||
      event.senderFrame !== win.webContents.mainFrame ||
      new URL(event.senderFrame.url).origin !== uiOrigin
    ) {
      throw new Error('仅允许桌面主窗口执行软件更新操作');
    }
  };

  const syncProxy = async () => {
    try {
      const { proxyEnabled, proxyUrl } = options.getProxyConfig();
      const trimmed = proxyUrl?.trim();
      if (proxyEnabled && trimmed) {
        await autoUpdater.netSession.setProxy({ proxyRules: trimmed });
      } else {
        await autoUpdater.netSession.setProxy({ mode: 'system' });
      }
    } catch {
      // Fall back to existing session proxy config
    }
  };

  if (canAutoUpdate) {
    autoUpdater.autoDownload = false;
    autoUpdater.autoInstallOnAppQuit = true;
    autoUpdater.allowDowngrade = false;

    autoUpdater.on('checking-for-update', () => {
      setState({
        status: 'checking',
        error: null,
        progress: null,
      });
    });

    autoUpdater.on('update-available', (info: UpdateInfo) => {
      setState({
        status: 'available',
        availableVersion: info.version,
        releaseDate: info.releaseDate ?? null,
        releaseNotes: formatReleaseNotes(info.releaseNotes),
        progress: null,
        error: null,
        checkedAt: new Date().toISOString(),
      });
    });

    autoUpdater.on('update-not-available', (info: UpdateInfo) => {
      setState({
        status: 'not-available',
        availableVersion: info.version ?? null,
        releaseDate: info.releaseDate ?? null,
        releaseNotes: null,
        progress: null,
        error: null,
        checkedAt: new Date().toISOString(),
      });
    });

    autoUpdater.on('download-progress', (progress: ProgressInfo) => {
      setState({
        status: 'downloading',
        progress: {
          percent: Math.max(0, Math.min(100, progress.percent)),
          bytesPerSecond: progress.bytesPerSecond,
          transferred: progress.transferred,
          total: progress.total,
        },
        error: null,
      });
    });

    autoUpdater.on('update-downloaded', (info: UpdateInfo) => {
      setState({
        status: 'downloaded',
        availableVersion: info.version,
        releaseDate: info.releaseDate ?? state.releaseDate,
        releaseNotes: formatReleaseNotes(info.releaseNotes) ?? state.releaseNotes,
        progress: state.progress
          ? { ...state.progress, percent: 100, transferred: state.progress.total }
          : { percent: 100, bytesPerSecond: 0, transferred: 0, total: 0 },
        error: null,
      });
    });

    autoUpdater.on('error', (err) => {
      if (silentCheck) {
        setState({
          status: 'idle',
          error: null,
          progress: null,
        });
        return;
      }
      setState({
        status: 'error',
        error: formatUpdaterError(err),
        progress: null,
      });
    });
  }

  const runCheck = async (silent: boolean): Promise<UpdaterState> => {
    if (!canAutoUpdate) {
      setState({
        status: 'unsupported',
        checkedAt: new Date().toISOString(),
        error: null,
      });
      return state;
    }
    if (state.status === 'checking' || state.status === 'downloading') {
      return state;
    }
    if (state.status === 'downloaded') {
      return state;
    }
    silentCheck = silent;
    setState({ status: 'checking', error: null, progress: null });
    try {
      await syncProxy();
      await autoUpdater.checkForUpdates();
    } catch (err) {
      if (silent) {
        setState({ status: 'idle', error: null, progress: null });
      } else {
        setState({ status: 'error', error: formatUpdaterError(err), progress: null });
      }
    } finally {
      silentCheck = false;
    }
    return state;
  };

  const runDownload = async (): Promise<UpdaterState> => {
    if (!canAutoUpdate) return state;
    if (state.status === 'downloading' || state.status === 'downloaded') {
      return state;
    }
    silentCheck = false;
    setState({
      status: 'downloading',
      error: null,
      progress: { percent: 0, bytesPerSecond: 0, transferred: 0, total: 0 },
    });
    try {
      await syncProxy();
      await autoUpdater.downloadUpdate();
    } catch (err) {
      setState({
        status: 'error',
        error: formatUpdaterError(err),
        progress: null,
      });
    }
    return state;
  };

  const runInstall = async (): Promise<void> => {
    if (!canAutoUpdate || state.status !== 'downloaded' || installing) return;
    installing = true;
    try {
      await options.prepareForQuit();
      autoUpdater.quitAndInstall(false, true);
    } catch (err) {
      installing = false;
      setState({
        status: 'error',
        error: formatUpdaterError(err),
      });
    }
  };

  ipcMain.handle('updater:state', (event) => {
    requireDesktop(event);
    return state;
  });

  ipcMain.handle('updater:check', (event) => {
    requireDesktop(event);
    return runCheck(false);
  });

  ipcMain.handle('updater:download', (event) => {
    requireDesktop(event);
    return runDownload();
  });

  ipcMain.handle('updater:install', (event) => {
    requireDesktop(event);
    return runInstall();
  });

  return {
    checkSilently: async () => {
      if (!canAutoUpdate) return;
      await runCheck(true);
    },
  };
}
