import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';

const execFileAsync = promisify(execFile);

export interface VideoMediaInfo {
  width: number | null;
  height: number | null;
  durationSec: number | null;
  videoCodec: string | null;
  audioCodec: string | null;
  resolution: string | null;
  is4k: boolean;
}

export async function probeVideoFile(
  filePath: string,
  ffprobePath = 'ffprobe',
): Promise<VideoMediaInfo | null> {
  if (!ffprobePath) return null;
  try {
    const { stdout } = await execFileAsync(
      ffprobePath,
      [
        '-v',
        'quiet',
        '-print_format',
        'json',
        '-show_format',
        '-show_streams',
        filePath,
      ],
      { timeout: 10000 },
    );

    const data = JSON.parse(stdout);
    const streams = Array.isArray(data.streams) ? data.streams : [];
    const videoStream = streams.find((s: { codec_type?: string }) => s.codec_type === 'video');
    const audioStream = streams.find((s: { codec_type?: string }) => s.codec_type === 'audio');

    const width = videoStream?.width ? Number(videoStream.width) : null;
    const height = videoStream?.height ? Number(videoStream.height) : null;
    const durationRaw = data.format?.duration ?? videoStream?.duration;
    const durationSec = durationRaw ? Math.round(Number(durationRaw)) : null;

    let resolution: string | null = null;
    let is4k = false;
    if (height) {
      if (height >= 2000 || (width && width >= 3800)) {
        resolution = '4K';
        is4k = true;
      } else if (height >= 1000) {
        resolution = '1080P';
      } else if (height >= 680) {
        resolution = '720P';
      } else {
        resolution = 'SD';
      }
    }

    return {
      width,
      height,
      durationSec: Number.isFinite(durationSec) ? durationSec : null,
      videoCodec: videoStream?.codec_name ?? null,
      audioCodec: audioStream?.codec_name ?? null,
      resolution,
      is4k,
    };
  } catch {
    return null;
  }
}

export async function captureVideoThumbnail(
  videoPath: string,
  outputImagePath: string,
  ffmpegPath = 'ffmpeg',
  seekSeconds = 180,
): Promise<boolean> {
  if (!ffmpegPath) return false;
  try {
    await execFileAsync(
      ffmpegPath,
      [
        '-y',
        '-ss',
        String(seekSeconds),
        '-i',
        videoPath,
        '-vframes',
        '1',
        '-vf',
        'scale=800:-1',
        '-q:v',
        '3',
        outputImagePath,
      ],
      { timeout: 15000 },
    );
    return fs.existsSync(outputImagePath) && fs.statSync(outputImagePath).size > 0;
  } catch {
    // Retry near beginning for short clips
    if (seekSeconds > 5) {
      return captureVideoThumbnail(videoPath, outputImagePath, ffmpegPath, 5);
    }
    return false;
  }
}
