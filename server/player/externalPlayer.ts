import fs from 'node:fs';
import { spawn } from 'node:child_process';
import type { AppSettings } from '../db/database.js';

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
      const exe = resolveExecutable(settings.customPlayerPath, COMMON_VLC_PATHS) || 'vlc';
      spawnDetached(exe, [...splitArgs(settings.customPlayerArgs), filePath]);
      return { launched: true, command: `${exe} "${filePath}"` };
    }

    if (settings.playerMode === 'mpv') {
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

export function revealInFileExplorer(filePath: string): { ok: boolean; error?: string } {
  if (!fs.existsSync(filePath)) {
    return { ok: false, error: '文件当前不存在或硬盘已离线' };
  }
  try {
    if (process.platform === 'win32') {
      spawnDetached('explorer.exe', [`/select,${filePath}`]);
      return { ok: true };
    }
    if (process.platform === 'darwin') {
      spawnDetached('open', ['-R', filePath]);
      return { ok: true };
    }
    spawnDetached('xdg-open', [filePath]);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export function openDirectoryInExplorer(dirPath: string): { ok: boolean; error?: string } {
  if (!fs.existsSync(dirPath)) {
    return { ok: false, error: '目录不存在' };
  }
  try {
    if (process.platform === 'win32') {
      spawnDetached('explorer.exe', [dirPath]);
      return { ok: true };
    }
    if (process.platform === 'darwin') {
      spawnDetached('open', [dirPath]);
      return { ok: true };
    }
    spawnDetached('xdg-open', [dirPath]);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

function launchSystemDefault(filePath: string): { launched: boolean; command: string } {
  if (process.platform === 'win32') {
    spawnDetached('cmd.exe', ['/c', 'start', '', filePath]);
    return { launched: true, command: `start "${filePath}"` };
  }
  if (process.platform === 'darwin') {
    spawnDetached('open', [filePath]);
    return { launched: true, command: `open "${filePath}"` };
  }
  spawnDetached('xdg-open', [filePath]);
  return { launched: true, command: `xdg-open "${filePath}"` };
}

function resolveExecutable(configured: string, fallbacks: string[]): string | null {
  if (configured?.trim() && fs.existsSync(configured.trim())) {
    return configured.trim();
  }
  return fallbacks.find((p) => fs.existsSync(p)) ?? null;
}

function spawnDetached(command: string, args: string[]): void {
  const child = spawn(command, args, {
    detached: true,
    stdio: 'ignore',
    windowsHide: false,
  });
  child.unref();
}

function splitArgs(raw: string): string[] {
  if (!raw?.trim()) return [];
  const matches = raw.match(/(?:[^\s"]+|"[^"]*")+/g) ?? [];
  return matches.map((m) => m.replace(/^"|"$/g, ''));
}
