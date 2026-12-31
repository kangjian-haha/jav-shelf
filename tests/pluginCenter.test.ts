import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PluginCenter } from '../electron/pluginCenter.js';
import { VideoQueue } from '../electron/videoQueue.js';
import catalog from '../electron/plugins.json';
import { openDatabase } from '../server/db/database.js';
import { LibraryRepository } from '../server/db/repository.js';
import type { VideoOptions } from '../shared/plugins';

describe('desktop plugin center', () => {
  let root: string;
  const offline = async () => { throw new Error('unexpected network request'); };
  const options: VideoOptions = { mode: 'h264', container: 'mp4', height: 720, quality: 23, hardware: 'cpu' };

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'shelf-plugins-'));
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('checks only the local catalog during development and rejects unrelated download hosts', async () => {
    const local = path.join(root, 'plugins.json');
    const center = new PluginCenter(root, () => {}, offline, local);
    const pkg = catalog.plugins[0];
    fs.writeFileSync(local, JSON.stringify(catalog));
    await center.check();
    expect(center.state().catalog).toEqual(pkg);
    fs.writeFileSync(local, JSON.stringify({ plugins: [{ ...pkg, url: 'https://example.org/file.zip' }] }));
    await expect(center.check()).rejects.toThrow('插件清单');
    expect(center.state().catalog).toEqual(pkg);
    expect(center.state().operation).toBeNull();
  });

  it('does not offer a downgrade after restart and leaves linked programs intact on uninstall', async () => {
    const file = path.join(root, 'ffmpeg.exe');
    fs.writeFileSync(file, 'local executable placeholder');
    const state = path.join(root, 'ffmpeg.json');
    const record = { managed: true, enabled: false, digest: 'a'.repeat(64), ffmpegPath: file };
    fs.writeFileSync(state, JSON.stringify({ ...record, version: '100.1-1' }));
    expect(new PluginCenter(root, () => {}, offline).state().updateAvailable).toBe(false);
    fs.writeFileSync(state, JSON.stringify({ ...record, version: '1.0-1' }));
    expect(new PluginCenter(root, () => {}, offline).state().updateAvailable).toBe(true);
    fs.writeFileSync(state, JSON.stringify({ managed: false, enabled: true, version: 'local', ffmpegPath: file }));
    const center = new PluginCenter(root, () => {}, offline);
    expect(center.tools?.ffmpegPath).toBe(file);
    await center.enable(false);
    expect(new PluginCenter(root, () => {}, offline).tools).toBeUndefined();
    await center.uninstall();
    expect(fs.existsSync(file)).toBe(true);
    expect(center.state().installed).toBeNull();
  });

  it.runIf(process.platform === 'win32' && process.arch === 'x64')('rejects corrupt ZIPs before extraction', async () => {
    const file = path.join(root, 'bad.zip');
    fs.writeFileSync(file, 'incorrect archive');
    const center = new PluginCenter(root, () => {}, offline);
    await expect(center.install(file)).rejects.toThrow('SHA-256');
    expect(center.state().installed).toBeNull();
    expect(fs.readdirSync(root)).toEqual(['bad.zip']);
  });

  it('keeps existing output and rejects unsupported encoder options', async () => {
    const queue = new VideoQueue(() => {});
    const tools = { ffmpegPath: 'unused', ffprobePath: 'unused' };
    const input = path.join(root, 'clip.mp4');
    const output = path.join(root, 'clip.h264-720p.mp4');
    fs.writeFileSync(input, 'input');
    fs.writeFileSync(output, 'keep');
    expect(() => queue.enqueue(tools, [input], root, { ...options, mode: 'other' } as VideoOptions)).toThrow('转码参数');
    queue.enqueue(tools, [input], root, options);
    await vi.waitFor(() => expect(queue.busy).toBe(false));
    expect(queue.jobs[0]).toMatchObject({ status: 'failed', error: expect.stringContaining('目标文件已存在') });
    expect(fs.readFileSync(output, 'utf8')).toBe('keep');
    expect(fs.readFileSync(input, 'utf8')).toBe('input');
  });

  it('resolves plugin tools without changing explicit user settings', () => {
    const db = openDatabase(':memory:');
    try {
      const repo = new LibraryRepository(db);
      repo.pluginTools = { ffmpegPath: 'installed/ffmpeg', ffprobePath: 'installed/ffprobe' };
      expect(repo.getMediaSettings().ffmpegPath).toBe('installed/ffmpeg');
      expect(repo.getSettings().ffmpegPath).toBe('ffmpeg');
      repo.updateSettings({ ffmpegPath: 'user/ffmpeg' });
      expect(repo.getMediaSettings().ffmpegPath).toBe('user/ffmpeg');
      repo.pluginTools = undefined;
      expect(repo.getMediaSettings().ffprobePath).toBe('ffprobe');
    } finally {
      db.close();
    }
  });
});
