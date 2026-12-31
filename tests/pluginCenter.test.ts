import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PluginCenter } from '../electron/pluginCenter.js';
import { conversion, VideoQueue } from '../electron/videoQueue.js';
import catalog from '../electron/plugins.json';
import snapshot from '../electron/catalog-v1.json';
import { openDatabase } from '../server/db/database.js';
import { LibraryRepository } from '../server/db/repository.js';
import { createAppServer } from '../server/app.js';
import type { VideoOptions } from '../shared/plugins';

describe('desktop plugin center', () => {
  let root: string;
  const owner = { id: 'example.video', name: '视频工具' };
  const offline = async () => { throw new Error('unexpected network request'); };
  const options: VideoOptions = { mode: 'h264', container: 'mp4', height: 720, fps: 0, quality: 23, hardware: 'cpu' };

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
    fs.writeFileSync(path.join(root, 'catalog-v1.json'), JSON.stringify(snapshot));
    await center.checkRuntime();
    expect(center.state().runtimePackage).toEqual(pkg);
    fs.writeFileSync(local, JSON.stringify({ plugins: [{ ...pkg, url: 'https://example.org/file.zip' }] }));
    await center.check();
    await expect(center.checkRuntime()).rejects.toThrow('插件清单');
    expect(center.state().runtimePackage).toEqual(pkg);
    expect(center.state().operation).toBeNull();
  });

  it('does not offer a downgrade, rejects a broken link at startup and never deletes a linked program', async () => {
    const file = path.join(root, 'ffmpeg.exe');
    fs.writeFileSync(file, 'local executable placeholder');
    const state = path.join(root, 'ffmpeg.json');
    const record = { managed: true, enabled: false, digest: 'a'.repeat(64), ffmpegPath: file };
    fs.writeFileSync(state, JSON.stringify({ ...record, version: '100.1-1' }));
    const newer = new PluginCenter(root, () => {}, offline);
    await newer.initialize();
    expect(newer.state().runtimeUpdateAvailable).toBe(false);
    fs.writeFileSync(state, JSON.stringify({ ...record, version: '1.0-1' }));
    const older = new PluginCenter(root, () => {}, offline);
    await older.initialize();
    expect(older.state().runtimeUpdateAvailable).toBe(true);
    fs.writeFileSync(state, JSON.stringify({ managed: false, enabled: true, version: 'local', ffmpegPath: file }));
    const center = new PluginCenter(root, () => {}, offline);
    await center.initialize();
    expect(center.state().runtimeError).toBeTruthy();
    expect(center.tools).toBeUndefined();
    await center.removeRuntime();
    expect(fs.existsSync(file)).toBe(true);
    expect(center.state().runtime).toBeNull();
  });

  it.runIf(process.platform === 'win32' && process.arch === 'x64')('rejects corrupt ZIPs before extraction', async () => {
    const file = path.join(root, 'bad.zip');
    fs.writeFileSync(file, 'incorrect archive');
    const center = new PluginCenter(root, () => {}, offline);
    await expect(center.installRuntime(file)).rejects.toThrow('SHA-256');
    expect(center.state().runtime).toBeNull();
    expect(fs.readdirSync(root)).toEqual(['bad.zip']);
  });

  it('keeps existing output and rejects unsupported encoder options', async () => {
    const queue = new VideoQueue(() => {});
    const tools = { ffmpegPath: 'unused', ffprobePath: 'unused' };
    const input = path.join(root, 'clip.mp4');
    const output = path.join(root, 'clip.h264-720p.mp4');
    fs.writeFileSync(input, 'input');
    fs.writeFileSync(output, 'keep');
    expect(() => queue.enqueue(owner, tools, [input], root, { ...options, mode: 'other' } as VideoOptions)).toThrow('转码参数');
    queue.enqueue(owner, tools, [input], root, options);
    await vi.waitFor(() => expect(queue.busy).toBe(false));
    expect(queue.jobs[0]).toMatchObject({ status: 'failed', error: expect.stringContaining('目标文件已存在') });
    expect(fs.readFileSync(output, 'utf8')).toBe('keep');
    expect(fs.readFileSync(input, 'utf8')).toBe('input');
  });

  it('applies HEVC compatibility settings only to MP4 transcodes', () => {
    for (const hardware of ['cpu', 'nvenc', 'qsv', 'amf'] as const) {
      const { args } = conversion({ ...options, hardware, mode: 'hevc' });
      expect(args.join(' ')).toContain('-tag:v hvc1 -profile:v main -profile:a aac_low -ac 2 -ar 48000');
      expect(args).toEqual(expect.arrayContaining(['yuv420p', 'aac', '+faststart']));
    }
    expect(conversion({ ...options, mode: 'hevc', container: 'mkv' }).args).not.toContain('hvc1');
    expect(conversion(options).args).not.toContain('hvc1');
    expect(conversion({ ...options, mode: 'copy', fps: 60 }).args).not.toContain('-vf');
  });

  it('combines UHD scaling with precise fractional frame rates and preserves the source by default', () => {
    expect(conversion({ ...options, height: 0 }).args).not.toContain('-vf');
    for (const [fps, rate] of [[23.976, '24000/1001'], [29.97, '30000/1001'], [59.94, '60000/1001'], [60, '60']] as const) {
      const { args, suffix } = conversion({ ...options, height: 2160, fps });
      expect(args.filter(arg => arg === '-vf')).toHaveLength(1);
      const filter = args[args.indexOf('-vf') + 1];
      expect(filter).toContain('3840');
      expect(filter).toContain('2160');
      expect(filter).toContain(`,fps=${rate}`);
      expect(suffix).toContain(`${fps}fps.mp4`);
    }
    expect(() => conversion({ ...options, fps: -1 } as VideoOptions)).toThrow('转码参数');
  });

  it('places each batch result beside its source without overwriting existing files', async () => {
    const queue = new VideoQueue(() => {});
    const inputs = ['a', 'b'].map((dir) => {
      fs.mkdirSync(path.join(root, dir));
      fs.writeFileSync(path.join(root, dir, 'clip.hevc-max2160p-30fps.mp4'), 'keep');
      return path.join(root, dir, 'clip.mkv');
    });
    queue.enqueue(owner, { ffmpegPath: 'unused', ffprobePath: 'unused' }, inputs, null, { ...options, mode: 'hevc', height: 2160, fps: 30 });
    await vi.waitFor(() => expect(queue.busy).toBe(false));
    expect(queue.jobs.map(job => path.dirname(job.output))).toEqual(inputs.map(input => path.dirname(input)));
    for (const job of queue.jobs) {
      expect(job.error).toContain('目标文件已存在');
      expect(fs.readFileSync(job.output, 'utf8')).toBe('keep');
    }
  });

  it('uses one validated desktop pair for all media operations and preserves standalone settings', () => {
    const db = openDatabase(':memory:');
    try {
      const repo = new LibraryRepository(db);
      expect(repo.getCustomMediaPaths()).toBeNull();
      repo.desktopTools = { ffmpegPath: 'installed/ffmpeg', ffprobePath: 'installed/ffprobe' };
      const scan = repo.trackMediaTool('installed/ffprobe', '扫描');
      const playback = repo.trackMediaTool('installed/ffmpeg', '兼容播放');
      expect(repo.runtimeUsers).toEqual(['扫描', '兼容播放']);
      scan();
      expect(repo.runtimeUsers).toEqual(['兼容播放']);
      playback();
      expect(repo.runtimeUsers).toEqual([]);
      expect(repo.getMediaSettings().ffmpegPath).toBe('installed/ffmpeg');
      expect(repo.getSettings().ffmpegPath).toBe('ffmpeg');
      repo.updateSettings({ ffmpegPath: 'user/ffmpeg' });
      expect(repo.getCustomMediaPaths()).toEqual({ ffmpegPath: 'user/ffmpeg', ffprobePath: '' });
      expect(repo.getMediaSettings().ffmpegPath).toBe('installed/ffmpeg');
      repo.desktopTools = undefined;
      expect(repo.getMediaSettings().ffmpegPath).toBe('user/ffmpeg');
      expect(repo.getMediaSettings().ffprobePath).toBe('ffprobe');
      const pair = { ffmpegPath: 'tools/ffmpeg', ffprobePath: 'probe/ffprobe' };
      repo.saveCustomMediaPaths(pair);
      expect(repo.getCustomMediaPaths()).toEqual(pair);
      repo.saveCustomMediaPaths(null);
      expect(repo.getCustomMediaPaths()).toBeNull();
    } finally {
      db.close();
    }
  });

  it('does not save invalid advanced paths or replace a configuration in use', async () => {
    const persist = vi.fn();
    const center = new PluginCenter(root, () => {}, offline);
    const wrong = { ffmpegPath: path.join(root, 'other.exe'), ffprobePath: '' };
    await expect(center.setRuntimePaths(wrong, persist)).rejects.toThrow('ffmpeg.exe');
    await expect(center.setRuntimePaths({ ...wrong, ffmpegPath: path.join(root, 'ffmpeg.exe') }, persist)).rejects.toThrow();
    expect(center.state().customPaths).toBeNull();
    const busy = new PluginCenter(root, () => {}, offline, undefined, () => ['兼容播放']);
    await expect(busy.setRuntimePaths(null, persist)).rejects.toThrow('兼容播放');
    expect(persist).not.toHaveBeenCalled();
  });

  it('keeps broken legacy paths visible and prevents desktop path changes over HTTP', async () => {
    const server = createAppServer({ dataDir: root, customProviders: [] });
    try {
      const { repo, app } = server;
      repo.updateSettings({ ffmpegPath: path.join(root, 'absent', 'ffmpeg.exe') });
      repo.desktopTools = null;
      const center = new PluginCenter(root, () => {}, offline);
      await center.initialize(repo.getCustomMediaPaths());
      expect(center.state().runtimeError).toBeTruthy();
      expect(center.state().customPaths?.ffmpegPath).toBe(repo.getSettings().ffmpegPath);
      expect(center.tools).toBeUndefined();
      expect(repo.getMediaSettings().ffmpegPath).toBe('');
      for (const key of ['ffmpegPath', 'ffprobePath']) {
        const res = await app.inject({ method: 'PATCH', url: '/api/settings', payload: { [key]: 'override' } });
        expect(res.statusCode).toBe(403);
      }
      const result = await app.inject({ method: 'PATCH', url: '/api/settings', payload: { autoScrapeOnScan: false } });
      expect(result.statusCode).toBe(200);
      expect(result.json().desktopMedia).toBe(true);
      expect(repo.getCustomMediaPaths()).toEqual(center.state().customPaths);
    } finally {
      await server.stop();
    }
  });

  it('can clear an override even when the old linked runtime has gone offline', async () => {
    fs.writeFileSync(path.join(root, 'ffmpeg.json'), JSON.stringify({
      format: 1, enabled: true, managed: false, version: 'local', ffmpegPath: path.join(root, 'offline', 'ffmpeg.exe'),
    }));
    const center = new PluginCenter(root, () => {}, offline);
    const save = vi.fn();
    await center.initialize({ ffmpegPath: path.join(root, 'custom', 'ffmpeg.exe'), ffprobePath: '' });
    await expect(center.setRuntimePaths(null, save)).rejects.toThrow('offline');
    expect(save).toHaveBeenCalledWith(null);
    expect(center.state().customPaths).toBeNull();
    expect(center.state().runtimeError).toContain('offline');
    await center.removeRuntime();
    expect(center.state().runtime).toBeNull();
  });
});
