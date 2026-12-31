import fs from 'node:fs';
import { createHash } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PluginCenter } from '../electron/pluginCenter.js';
import { PluginRegistry, readCatalog } from '../electron/pluginRegistry.js';
import type { PluginManifest, VideoOptions } from '../shared/plugins';
import runtime from '../electron/plugins.json';

const video: PluginManifest = {
  id: 'javshelf.ffmpeg', name: '视频工具', version: '1.0.0', apiVersion: 1,
  contributes: { 'movie.file.actions': [{ command: 'open', label: 'FFmpeg' }] },
  page: { type: 'media.export', modes: ['h264', 'audio'], defaultMode: 'h264' },
};
const audio: PluginManifest = {
  ...video, id: 'example.audio', name: '提取音频',
  contributes: { 'movie.file.actions': [{ command: 'open', label: '提取音频' }] },
  page: { type: 'media.export', modes: ['audio'], defaultMode: 'audio' },
};
const accept = async () => true;
const offline = async () => { throw new Error('unexpected network'); };
const pack = (value: unknown) => Buffer.from(JSON.stringify(value));

describe('declarative plugins', () => {
  let root: string;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'shelf-registry-'));
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  function publish(manifest: PluginManifest) {
    const { id, name, apiVersion, version } = manifest;
    const data = pack(manifest);
    const relative = `packages/${id}/${version}.json`;
    fs.mkdirSync(path.join(root, 'packages', id), { recursive: true });
    fs.writeFileSync(path.join(root, relative), data);
    const listing = { id, name, apiVersion, version, description: '导出工具', path: relative,
      size: data.length, sha256: createHash('sha256').update(data).digest('hex') };
    fs.writeFileSync(path.join(root, 'catalog-v1.json'), pack({ plugins: [listing] }));
    fs.writeFileSync(path.join(root, 'plugins.json'), pack(runtime));
    return listing;
  }

  it('discovers without installing, confirms a verified package and preserves the disabled state across updates', async () => {
    publish(video);
    const center = new PluginCenter(root, () => {}, offline, path.join(root, 'plugins.json'));
    await center.check();
    expect(center.state().installed).toEqual([]);
    expect(center.state().fileActions).toEqual([]);
    expect(await center.installPlugin({ id: video.id }, async () => false)).toBe(false);
    expect(center.state().installed).toEqual([]);
    await center.installPlugin({ id: video.id }, accept);
    expect(center.state().fileActions).toMatchObject([{ pluginId: video.id, source: 'official' }]);
    expect(center.state().runtime).toBeNull();
    await center.enablePlugin(video.id, false);
    const next = publish({ ...video, version: '1.0.10' });
    await center.check();
    expect(center.state().installed[0].update).toBe('1.0.10');
    fs.appendFileSync(path.join(root, next.path), ' ');
    await expect(center.installPlugin({ id: video.id }, accept)).rejects.toThrow('SHA-256');
    expect(center.state().installed[0].version).toBe('1.0.0');
    publish({ ...video, version: '1.0.10' });
    await center.installPlugin({ id: video.id }, accept);
    const restart = new PluginCenter(root, () => {}, offline);
    expect(restart.state().installed[0]).toMatchObject({ enabled: false, version: '1.0.10' });
    expect(restart.state().fileActions).toEqual([]);
    await restart.enablePlugin(video.id, true);
    await restart.uninstallPlugin(video.id);
    expect(new PluginRegistry(root).state().installed).toEqual([]);
  });

  it('only lets an installed and enabled AI subtitle plugin manage speech models', async () => {
    const id = 'javshelf.subtitle';
    publish({ id, name: 'AI 字幕', version: '1.0.0', apiVersion: 2, page: { type: 'ai.subtitle' },
      contributes: { 'movie.file.actions': [{ command: 'open', label: 'AI 字幕' }] } });
    const center = new PluginCenter(root, () => {}, offline, path.join(root, 'plugins.json'));
    await center.check();
    await expect(center.manageModel('tiny', false)).rejects.toThrow('未安装');
    await center.installPlugin({ id }, accept);
    const file = path.join(root, 'speech', 'tiny.bin');
    fs.mkdirSync(path.dirname(file));
    fs.writeFileSync(file, 'fixture');
    await center.enablePlugin(id, false);
    await expect(center.manageModel('tiny', true)).rejects.toThrow('启用');
    expect(fs.existsSync(file)).toBe(true);
    await center.enablePlugin(id, true);
    await center.manageModel('tiny', true);
    expect(fs.existsSync(file)).toBe(false);
    await center.uninstallPlugin(id);
    await expect(center.manageModel('tiny', true)).rejects.toThrow('未安装');
  });

  it('isolates plugin modes and removes stale file commands while leaving the other plugin intact', async () => {
    const registry = new PluginRegistry(root);
    registry.catalog = [publish(video)];
    await registry.install(pack(video), accept);
    await registry.install(pack(audio), accept);
    expect(registry.state().fileActions).toHaveLength(2);
    expect(() => registry.authorize(audio.id, 'hevc', true)).toThrow('未声明');
    registry.enable(video.id, false);
    expect(() => registry.authorize(video.id, 'h264', true)).toThrow('不可用');
    registry.uninstall(video.id);
    expect(() => registry.authorize(video.id, 'h264', true)).toThrow('未安装');
    expect(registry.authorize(audio.id, 'audio', true).id).toBe(audio.id);
    const { contributes, ...noAction } = audio;
    await registry.install(pack({ ...noAction, version: '2.0.0' }), accept);
    expect(registry.state().fileActions).toEqual([]);
    expect(() => registry.authorize(audio.id, 'audio', true)).toThrow('未注册');
    expect(registry.authorize(audio.id, 'audio', false).id).toBe(audio.id);
  });

  it('rejects unsafe catalog paths, unsupported capabilities, reserved ids and invalid defaults before confirmation', async () => {
    const registry = new PluginRegistry(root);
    const listing = publish(video);
    expect(() => readCatalog({ plugins: [{ ...listing, path: '../plugin.json' }] })).toThrow('包路径');
    const confirm = vi.fn(accept);
    for (const invalid of [
      video, { ...audio, id: '../audio' }, { ...audio, apiVersion: 2 }, { ...audio, script: 'untrusted' },
      { ...audio, page: { ...audio.page, defaultMode: 'h264' } },
      { ...audio, page: { ...audio.page, modes: ['audio', 'audio'] } },
      { ...audio, contributes: { 'movie.file.actions': [{ command: 'execute', label: 'test' }] } },
    ]) await expect(registry.install(pack(invalid), confirm)).rejects.toThrow();
    expect(confirm).not.toHaveBeenCalled();
    expect(registry.state().installed).toEqual([]);
  });

  it('recovers a failed deletion without re-registering commands on restart', async () => {
    const registry = new PluginRegistry(root);
    await registry.install(pack(audio), accept);
    const unlink = vi.spyOn(fs, 'unlinkSync').mockImplementationOnce(() => { throw new Error('occupied'); });
    try {
      expect(() => registry.uninstall(audio.id)).toThrow('occupied');
    } finally {
      unlink.mockRestore();
    }
    const restart = new PluginRegistry(root);
    expect(restart.state().fileActions).toEqual([]);
    expect(restart.state().installed[0].removing).toBe(true);
    restart.uninstall(audio.id);
    expect(restart.state().installed).toEqual([]);
  });

  it('blocks only the owning plugin during processing, and protects a shared runtime in use', async () => {
    const record = { format: 1, managed: false, enabled: false, ffmpegPath: path.join(root, 'ffmpeg.exe'), version: '8.1' };
    fs.writeFileSync(path.join(root, 'ffmpeg.json'), pack(record));
    const center = new PluginCenter(root, () => {}, offline, undefined, () => ['扫描']);
    await center.initialize();
    for (const manifest of [audio, { ...video, id: 'example.video' }]) {
      const file = path.join(root, manifest.id + '.json');
      fs.writeFileSync(file, pack(manifest));
      await center.installPlugin({ file }, accept);
    }
    const input = path.join(root, 'test.mp4');
    fs.writeFileSync(path.join(root, 'test.audio.m4a'), 'original');
    const options: VideoOptions = { mode: 'audio', container: 'mp4', hardware: 'cpu', height: 0, quality: 23, fps: 0 };
    center.queue.enqueue(audio, { ffmpegPath: record.ffmpegPath, ffprobePath: 'unused' }, [input], null, options);
    const blocked = center.uninstallPlugin(audio.id);
    expect(center.state().jobs[0]).toMatchObject({ pluginId: audio.id, pluginName: audio.name });
    await expect(blocked).rejects.toThrow('该插件的任务');
    await center.uninstallPlugin('example.video');
    await vi.waitFor(() => expect(center.busy).toBe(false));
    await expect(center.removeRuntime()).rejects.toThrow('扫描');
    await center.uninstallPlugin(audio.id);
    expect(center.state().runtime?.ffmpegPath).toBe(record.ffmpegPath);
    expect(fs.readFileSync(path.join(root, 'test.audio.m4a'), 'utf8')).toBe('original');
  });

  it('migrates a disabled runtime once without installing a plugin or starting a program', async () => {
    const old = { managed: false, enabled: false, ffmpegPath: path.join(root, 'offline', 'ffmpeg.exe'), version: 'local' };
    fs.writeFileSync(path.join(root, 'ffmpeg.json'), pack(old));
    const center = new PluginCenter(root, () => {}, offline);
    await center.initialize();
    expect(center.state()).toMatchObject({ runtime: old, installed: [], migratedRuntime: true });
    const restart = new PluginCenter(root, () => {}, offline);
    await restart.initialize();
    expect(restart.state().migratedRuntime).toBe(false);
    expect(restart.tools).toBeUndefined();
  });

  it('keeps the original record and reports invalid runtime data without blocking plugin management', async () => {
    const file = path.join(root, 'ffmpeg.json');
    fs.writeFileSync(file, '{');
    const center = new PluginCenter(root, () => {}, offline);
    await center.initialize();
    expect(center.state().runtimeError).toContain('无法加载');
    expect(center.tools).toBeUndefined();
    expect(fs.readFileSync(file, 'utf8')).toBe('{');
    expect(center.state().catalog.length).toBeGreaterThan(0);
  });
});
