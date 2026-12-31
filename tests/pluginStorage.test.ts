import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PluginCenter } from '../electron/pluginCenter.js';
import { PluginStorage } from '../electron/pluginStorage.js';
import assets from '../electron/speech-models.json';

describe('desktop plugin storage', () => {
  let base: string;
  let source: string;
  let target: string;
  const offline = async () => { throw new Error('unexpected network'); };
  const load = () => new PluginCenter(source, () => {}, offline);

  beforeEach(() => {
    base = fs.mkdtempSync(path.join(os.tmpdir(), 'shelf-storage-'));
    source = path.join(base, 'plugins');
    target = path.join(base, '新资源目录');
  });
  afterEach(() => fs.rmSync(base, { recursive: true, force: true }));

  function add(relative: string, content: string | Buffer) {
    const file = path.join(source, relative);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
    return file;
  }

  it('counts owned resources, relocates plugin records and models, and restores the default after restart', async () => {
    const current = load();
    const file = path.join(base, 'audio.json');
    const id = 'example.audio';
    fs.writeFileSync(file, JSON.stringify({
      id, name: 'Audio', version: '1.0.0', apiVersion: 1,
      page: { type: 'media.export', modes: ['audio'], defaultMode: 'audio' },
    }));
    await current.installPlugin({ file }, async () => true);
    await current.enablePlugin(id, false);
    const pluginBytes = fs.statSync(path.join(source, 'installed', id + '.json')).size;
    const model = add('speech/tiny.bin', Buffer.alloc(1024));
    add('speech/' + assets.cli.name + '/Release/whisper-cli.exe', 'engine');
    add('speech/' + assets.cli.name + '/silero.bin', 'vad');
    add('speech/' + assets.cuda.name + '/Release/ggml-cuda.dll', 'cuda');
    add('speech/' + assets.vulkan.name + '/whisper-cli.exe', 'vulkan');
    expect(await current.storage.info()).toMatchObject({
      directory: source, defaultDirectory: source, pluginBytes, runtimeBytes: 19, modelBytes: 1024,
      totalBytes: pluginBytes + 19 + 1024,
    });
    await current.moveStorage(target);
    expect(fs.existsSync(model)).toBe(false);
    expect(current.speech.info().models.find(m => m.id === 'tiny')?.installed).toBe(true);
    expect(current.speech.info().accelerators.vulkan.installed).toBe(true);
    expect(current.state().installed[0].enabled).toBe(false);
    await current.enablePlugin(id, true);
    const restart = load();
    expect(restart.storage.directory).toBe(target);
    expect(restart.state().installed[0].enabled).toBe(true);
    await restart.speech.remove('tiny');
    expect(fs.existsSync(path.join(target, 'speech', 'tiny.bin'))).toBe(false);
    await restart.moveStorage(null);
    expect(load().storage.directory).toBe(source);
    expect(load().state().installed[0].id).toBe(id);
    expect(fs.readdirSync(target)).toEqual([]);
    expect(fs.existsSync(file)).toBe(true);
  });

  it('switches an empty installation and directs future installations to the new location', async () => {
    const center = load();
    expect((await center.storage.info()).totalBytes).toBe(0);
    await center.moveStorage(target);
    const plugin = path.join(base, 'fresh.json');
    fs.writeFileSync(plugin, JSON.stringify({ id: 'new.audio', name: 'New', version: '1.0.0', apiVersion: 1,
      page: { type: 'media.export', modes: ['audio'], defaultMode: 'audio' } }));
    await center.installPlugin({ file: plugin }, async () => true);
    expect(fs.existsSync(path.join(target, 'installed', 'new.audio.json'))).toBe(true);
    expect(fs.readdirSync(source)).toEqual([]);
    expect(new PluginStorage(source).directory).toBe(target);
  });

  it('rebases managed FFmpeg metadata without enabling a disabled runtime', async () => {
    const digest = 'a'.repeat(64);
    const name = 'ffmpeg-' + digest;
    const ffmpegPath = add(name + '/bin/ffmpeg.exe', 'ffmpeg');
    add(name + '/bin/ffprobe.exe', 'ffprobe');
    add('ffmpeg.json', JSON.stringify({ ffmpegPath, managed: true, digest, version: '1.0-1', enabled: false, format: 1 }));
    const center = load();
    await center.initialize();
    await center.moveStorage(target);
    const restart = load();
    await restart.initialize();
    const next = path.join(target, name, 'bin', 'ffmpeg.exe');
    expect(center.state().runtime?.ffmpegPath).toBe(next);
    expect(restart.state().runtime?.ffmpegPath).toBe(next);
    expect(restart.tools).toBeUndefined();
    expect(fs.existsSync(ffmpegPath)).toBe(false);
    expect(fs.readFileSync(next, 'utf8')).toBe('ffmpeg');
  });

  it('leaves external tools, user data and unrecognized files alone', async () => {
    const external = path.join(base, 'ffmpeg.exe');
    fs.writeFileSync(external, 'external');
    const unrelated = add('unrelated.mp4', 'keep');
    const secret = add('ai-services.json', 'private');
    add('ffmpeg.json', JSON.stringify({ managed: false, enabled: false, version: 'abc', ffmpegPath: external, format: 1 }));
    const center = load();
    await center.initialize();
    await center.moveStorage(target);
    expect(center.state().runtime?.ffmpegPath).toBe(external);
    expect(fs.readFileSync(external, 'utf8')).toBe('external');
    expect(fs.readFileSync(unrelated, 'utf8')).toBe('keep');
    expect(fs.readFileSync(secret, 'utf8')).toBe('private');
    expect(fs.readdirSync(target)).toEqual(['ffmpeg.json']);
  });

  it('blocks overlapping, relative and occupied targets without touching their files', async () => {
    const file = add('speech/small.bin', 'unchanged');
    const center = load();
    for (const dir of [source, base, path.join(source, 'inside'), 'relative']) {
      await expect(center.moveStorage(dir)).rejects.toThrow();
    }
    fs.mkdirSync(target);
    fs.writeFileSync(path.join(target, 'file'), 'keep');
    await expect(center.moveStorage(target)).rejects.toThrow('空目录');
    expect(fs.readFileSync(path.join(target, 'file'), 'utf8')).toBe('keep');
    expect(fs.readFileSync(file, 'utf8')).toBe('unchanged');
    expect(load().storage.directory).toBe(source);
  });

  it('cancels a copy without switching roots or leaving partial files', async () => {
    const file = add('speech/tiny.bin', Buffer.alloc(1024 * 1024, 42));
    const center = new PluginCenter(source, () => {
      const operation = center.state().operation;
      if (operation?.moving && operation.progress !== null) center.cancelInstall();
    }, offline);
    await expect(center.moveStorage(target)).rejects.toThrow('已取消迁移');
    expect(fs.readdirSync(target)).toEqual([]);
    expect(fs.statSync(file).size).toBe(1024 * 1024);
    expect(center.state().operation).toBeNull();
    expect(load().storage.directory).toBe(source);
  });

  it('rechecks runtime usage before switching and removes only staged copies', async () => {
    let busy = false;
    const file = add('speech/base.bin', 'asset');
    const center = new PluginCenter(source, () => {
      if (center.state().operation?.progress === 99) busy = true;
    }, offline, undefined, () => busy ? ['兼容播放'] : []);
    await expect(center.moveStorage(target)).rejects.toThrow('兼容播放');
    expect(fs.readdirSync(target)).toEqual([]);
    expect(fs.readFileSync(file, 'utf8')).toBe('asset');
    expect(center.storage.directory).toBe(source);
  });
});
