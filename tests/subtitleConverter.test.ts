import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  convertSubtitleToVtt,
  findSubtitlesForVideo,
  loadSubtitleAsVtt,
} from '../server/utils/subtitleConverter.js';

describe('subtitleConverter', () => {
  const dirs: string[] = [];

  afterEach(() => {
    for (const d of dirs) {
      fs.rmSync(d, { recursive: true, force: true });
    }
    dirs.length = 0;
  });

  it('assigns language and preview subtitles to the longest matching video name', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'shelf-versions-'));
    dirs.push(tmp);
    for (const name of ['IPX-127.mp4', 'IPX-127-LTX.mp4', 'IPX-127.ja.srt', 'IPX-127-LTX.zh-CN.srt', 'IPX-127-LTX.preview.en.srt']) {
      fs.writeFileSync(path.join(tmp, name), '');
    }
    const matches = (name: string) => findSubtitlesForVideo(path.join(tmp, name), 'IPX-127').map(t => t.fileName);
    expect(matches('IPX-127.mp4')).toEqual(['IPX-127.ja.srt']);
    expect(matches('IPX-127-LTX.mp4')).toEqual(['IPX-127-LTX.zh-CN.srt', 'IPX-127-LTX.preview.en.srt']);
  });

  it('converts SRT timestamps and strips ASS inline tags into valid WebVTT', () => {
    const srt = `1
00:00:01,500 --> 00:00:04,250
{\\an8}你好，世界！

2
00:00:05,000 --> 00:00:07,100
第二行测试`;
    const vtt = convertSubtitleToVtt(srt, '.srt');
    expect(vtt.startsWith('WEBVTT')).toBe(true);
    expect(vtt).toContain('00:00:01.500 --> 00:00:04.250');
    expect(vtt).toContain('你好，世界！');
    expect(vtt).not.toContain('{\\an8}');
  });

  it('converts ASS Dialogue events into valid WebVTT cues', () => {
    const ass = `[Script Info]
Title: Test

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
Dialogue: 0,0:00:02.15,0:00:05.50,Default,,0,0,0,,{\\b1}第一行\\N第二行`;
    const vtt = convertSubtitleToVtt(ass, '.ass');
    expect(vtt.startsWith('WEBVTT')).toBe(true);
    expect(vtt).toContain('00:00:02.150 --> 00:00:05.500');
    expect(vtt).toContain('第一行\n第二行');
    expect(vtt).not.toContain('{\\b1}');
  });

  it('discovers matching subtitles in the video directory (read-only) and loads them as WebVTT', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jav-shelf-subs-'));
    dirs.push(tmp);
    const videoPath = path.join(tmp, 'SSIS-123.mp4');
    const subPath = path.join(tmp, 'SSIS-123.chs.srt');
    fs.writeFileSync(videoPath, 'fake video');
    fs.writeFileSync(subPath, '1\n00:00:01,000 --> 00:00:03,000\n中文字幕测试\n', 'utf8');

    const tracks = findSubtitlesForVideo(videoPath, 'SSIS-123');
    expect(tracks).toHaveLength(1);
    expect(tracks[0].lang).toBe('zh');
    expect(tracks[0].label).toContain('简体中文');

    const vtt = loadSubtitleAsVtt(tracks[0].absPath);
    expect(vtt).toContain('00:00:01.000 --> 00:00:03.000');
    expect(vtt).toContain('中文字幕测试');
  });
});
