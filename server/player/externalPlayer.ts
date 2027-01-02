import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import type { AppSettings } from '../db/database.js';
import { isBlockedPlayerExecutable } from '../utils/urlSecurity.js';

const COMMON_POTPLAYER_PATHS = [
  'C:\\Program Files\\DAUM\\PotPlayer\\PotPlayerMini64.exe',
  'C:\\Program Files (x86)\\DAUM\\PotPlayer\\PotPlayerMini.exe',
  'D:\\Program Files\\DAUM\\PotPlayer\\PotPlayerMini64.exe',
  'C:\\Program Files\\PotPlayer\\PotPlayerMini64.exe',
];

const COMMON_VLC_PATHS = [
  'C:\\Program Files\\VideoLAN\\VLC\\vlc.exe',
  'C:\\Program Files (x86)\\VideoLAN\\VLC\\vlc.exe',
];

const COMMON_MPV_PATHS = [
  'C:\\Program Files\\mpv\\mpv.exe',
  'C:\\mpv\\mpv.exe',
];

export interface DetectedPlayers {
  potplayer: string | null;
  vlc: string | null;
  mpv: string | null;
}

export function detectLocalPlayers(): DetectedPlayers {
  return {
    potplayer: COMMON_POTPLAYER_PATHS.find((p) => fs.existsSync(p)) ?? null,
    vlc: COMMON_VLC_PATHS.find((p) => fs.existsSync(p)) ?? null,
    mpv: COMMON_MPV_PATHS.find((p) => fs.existsSync(p)) ?? null,
  };
}

export function launchExternalPlayer(
  filePath: string,
  settings: AppSettings,
): { launched: boolean; command: string; error?: string } {
  if (!fs.existsSync(filePath)) {
    return { launched: false, command: '', error: `找不到视频文件: ${filePath}` };
  }

  try {
    if (settings.playerMode === 'potplayer') {
      if (isBlockedPlayerExecutable(settings.potplayerPath)) {
        return { launched: false, command: '', error: '不允许将系统脚本或命令行解释器设为外部播放器' };
      }
      const exe = resolveExecutable(settings.potplayerPath, COMMON_POTPLAYER_PATHS);
      if (exe) {
        const extraArgs = splitArgs(settings.customPlayerArgs);
        spawnDetached(exe, [...extraArgs, filePath]);
        return { launched: true, command: `${exe} "${filePath}"` };
      }
      // Fallback to system default if PotPlayer not found at configured path
      return launchSystemDefault(filePath);
    }

    if (settings.playerMode === 'vlc') {
      if (isBlockedPlayerExecutable(settings.customPlayerPath)) {
        return { launched: false, command: '', error: '不允许将系统脚本或命令行解释器设为外部播放器' };
      }
      const exe = resolveExecutable(settings.customPlayerPath, COMMON_VLC_PATHS) || 'vlc';
      spawnDetached(exe, [...splitArgs(settings.customPlayerArgs), filePath]);
      return { launched: true, command: `${exe} "${filePath}"` };
    }

    if (settings.playerMode === 'mpv') {
      if (isBlockedPlayerExecutable(settings.customPlayerPath)) {
        return { launched: false, command: '', error: '不允许将系统脚本或命令行解释器设为外部播放器' };
      }
      const exe = resolveExecutable(settings.customPlayerPath, COMMON_MPV_PATHS) || 'mpv';
      spawnDetached(exe, [...splitArgs(settings.customPlayerArgs), filePath]);
      return { launched: true, command: `${exe} "${filePath}"` };
    }

    return launchSystemDefault(filePath);
  } catch (err) {
    return {
      launched: false,
      command: '',
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

interface ElectronShellLike {
  showItemInFolder: (fullPath: string) => void;
  openPath: (targetPath: string) => Promise<string>;
}

function getElectronShell(): ElectronShellLike | null {
  if (!process.versions.electron) return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const mod = require('electron') as { shell?: Partial<ElectronShellLike> };
    if (typeof mod?.shell?.showItemInFolder === 'function' && typeof mod?.shell?.openPath === 'function') {
      return mod.shell as ElectronShellLike;
    }
  } catch {
    // Not running inside Electron main process
  }
  return null;
}

export function revealInFileExplorer(filePath: string): { ok: boolean; error?: string } {
  const resolved = path.resolve(filePath);
  if (!fs.existsSync(resolved)) {
    return { ok: false, error: '文件当前不存在或硬盘已离线' };
  }
  try {
    const electronShell = getElectronShell();
    if (electronShell) {
      electronShell.showItemInFolder(resolved);
      return { ok: true };
    }
    if (process.platform === 'win32') {
      // explorer.exe expects /select,"C:\path with spaces\file" — NOT "/select,C:\path..."
      spawnDetached('explorer.exe', [`/select,"${resolved}"`], { windowsVerbatimArguments: true });
      return { ok: true };
    }
    if (process.platform === 'darwin') {
      spawnDetached('open', ['-R', resolved]);
      return { ok: true };
    }
    spawnDetached('xdg-open', [path.dirname(resolved)]);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export function openDirectoryInExplorer(dirPath: string): { ok: boolean; error?: string } {
  const resolved = path.resolve(dirPath);
  if (!fs.existsSync(resolved)) {
    return { ok: false, error: '目录不存在' };
  }
  try {
    const electronShell = getElectronShell();
    if (electronShell) {
      void electronShell.openPath(resolved);
      return { ok: true };
    }
    if (process.platform === 'win32') {
      spawnDetached('explorer.exe', [`"${resolved}"`], { windowsVerbatimArguments: true });
      return { ok: true };
    }
    if (process.platform === 'darwin') {
      spawnDetached('open', [resolved]);
      return { ok: true };
    }
    spawnDetached('xdg-open', [resolved]);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

function launchSystemDefault(filePath: string): { launched: boolean; command: string } {
  const resolved = path.resolve(filePath);
  const electronShell = getElectronShell();
  if (electronShell) {
    void electronShell.openPath(resolved);
    return { launched: true, command: `shell.openPath "${resolved}"` };
  }
  if (process.platform === 'win32') {
    // Invoke explorer.exe directly without cmd.exe /c so filenames containing &, |, ^, % cannot inject shell commands.
    spawnDetached('explorer.exe', [resolved]);
    return { launched: true, command: `explorer "${resolved}"` };
  }
  if (process.platform === 'darwin') {
    spawnDetached('open', [resolved]);
    return { launched: true, command: `open "${resolved}"` };
  }
  spawnDetached('xdg-open', [resolved]);
  return { launched: true, command: `xdg-open "${resolved}"` };
}

function resolveExecutable(configured: string, fallbacks: string[]): string | null {
  if (configured?.trim() && fs.existsSync(configured.trim())) {
    return configured.trim();
  }
  return fallbacks.find((p) => fs.existsSync(p)) ?? null;
}

function spawnDetached(
  command: string,
  args: string[],
  extraOpts?: { windowsVerbatimArguments?: boolean },
): void {
  const child = spawn(command, args, {
    detached: true,
    stdio: 'ignore',
    windowsHide: false,
    ...extraOpts,
  });
  child.unref();
}

function splitArgs(raw: string): string[] {
  if (!raw?.trim()) return [];
  const matches = raw.match(/(?:[^\s"]+|"[^"]*")+/g) ?? [];
  return matches.map((m) => m.replace(/^"|"$/g, ''));
}
