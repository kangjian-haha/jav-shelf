import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export interface VolumeInfo {
  driveLetter?: string;
  volumeLabel: string | null;
  volumeSerial: string | null;
  relativeSubpath: string | null;
}

export interface SystemVolume {
  driveLetter: string;
  volumeLabel: string | null;
  volumeSerial: string | null;
}

export function extractWindowsDriveParts(targetPath: string): {
  driveLetter: string | null;
  relativeSubpath: string | null;
} {
  const match = targetPath.match(/^([A-Za-z]:)([\\/].*)?$/);
  if (!match) return { driveLetter: null, relativeSubpath: null };
  return {
    driveLetter: match[1].toUpperCase(),
    relativeSubpath: match[2] || '\\',
  };
}

/**
 * Enumerates mounted Windows logical drives (volume label + serial number).
 * On non-Windows systems returns an empty array gracefully.
 */
export async function listWindowsVolumes(): Promise<SystemVolume[]> {
  if (process.platform !== 'win32') return [];

  try {
    const psScript =
      'Get-CimInstance Win32_LogicalDisk | Select-Object DeviceID, VolumeName, VolumeSerialNumber | ConvertTo-Json -Compress';
    const { stdout } = await execFileAsync('powershell.exe', ['-NoProfile', '-Command', psScript], {
      timeout: 5000,
    });
    const trimmed = stdout.trim();
    if (!trimmed) return [];
    const parsed = JSON.parse(trimmed);
    const items = Array.isArray(parsed) ? parsed : [parsed];
    return items
      .filter((item) => item && item.DeviceID)
      .map((item) => ({
        driveLetter: String(item.DeviceID).toUpperCase(),
        volumeLabel: item.VolumeName ? String(item.VolumeName) : null,
        volumeSerial: item.VolumeSerialNumber ? String(item.VolumeSerialNumber).toUpperCase() : null,
      }));
  } catch {
    return [];
  }
}

export async function inspectPathVolume(rootPath: string): Promise<VolumeInfo> {
  if (process.platform === 'win32') {
    const { driveLetter, relativeSubpath } = extractWindowsDriveParts(rootPath);
    if (driveLetter) {
      const volumes = await listWindowsVolumes();
      const match = volumes.find((v) => v.driveLetter === driveLetter);
      return {
        driveLetter,
        volumeLabel: match?.volumeLabel ?? null,
        volumeSerial: match?.volumeSerial ?? null,
        relativeSubpath,
      };
    }
  }

  return {
    volumeLabel: path.basename(rootPath) || rootPath,
    volumeSerial: null,
    relativeSubpath: null,
  };
}

/**
 * Checks if a registered drive is currently online.
 * If the Windows drive letter shifted (e.g. E: -> G:), automatically locates
 * the new root path via the saved volume serial number.
 */
export async function checkDriveAvailability(drive: {
  root_path: string;
  volume_serial: string | null;
  relative_subpath: string | null;
}): Promise<{ isOnline: boolean; resolvedRootPath: string; volumeLabel?: string | null }> {
  if (fs.existsSync(drive.root_path)) {
    return { isOnline: true, resolvedRootPath: drive.root_path };
  }

  if (process.platform === 'win32' && drive.volume_serial && drive.relative_subpath) {
    const volumes = await listWindowsVolumes();
    const matched = volumes.find(
      (v) => v.volumeSerial && v.volumeSerial.toUpperCase() === drive.volume_serial!.toUpperCase(),
    );
    if (matched) {
      const candidate = path.win32.join(`${matched.driveLetter}\\`, drive.relative_subpath);
      if (fs.existsSync(candidate)) {
        return {
          isOnline: true,
          resolvedRootPath: candidate,
          volumeLabel: matched.volumeLabel,
        };
      }
    }
  }

  return { isOnline: false, resolvedRootPath: drive.root_path };
}
