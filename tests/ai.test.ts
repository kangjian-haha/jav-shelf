import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { AiService } from '../electron/aiService.js';
import { parseSrt, subtitleJob } from '../electron/subtitles.js';
import { SpeechModels } from '../electron/speechModels.js';
import { PluginRegistry } from '../electron/pluginRegistry.js';

const vault = {
  isEncryptionAvailable: () => true,
  encryptString: (s: string) => Buffer.from(s.split('').reverse().join('')),
  decryptString: (b: Buffer) => b.toString().split('').reverse().join(''),
};
const input = { provider: 'compatible' as const, url: 'https://translation.example/v1', model: 'text', key: 'TEST-CREDENTIAL' };
const source = '7\n00:00:02,200 --> 00:00:04,000\nHello\nworld\n\n9\n00:00:04,100 --> 00:00:05,200\nSecond';
let root: string;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'shelf-ai-'));
});
afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

describe('desktop AI settings and translation', () => {
  it('keeps secrets outside public settings, binds keys to endpoints and rejects redirects', async () => {
    const request = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      expect(url).toBe(input.url + '/models');
      expect(init?.redirect).toBe('error');
      expect(new Headers(init?.headers).get('authorization')).toBe('Bearer ' + input.key);
      return Response.json({ data: [{ id: 'text' }] });
    });
    const ai = new AiService(root, vault, request);
    ai.save(input, [], true);
    const restart = new AiService(root, vault, request);
    expect(restart.info().providers[0].hasKey).toBe(true);
    expect(JSON.stringify(restart.info())).not.toContain(input.key);
    expect(fs.readFileSync(path.join(root, 'ai-services.json'), 'utf8')).not.toContain(input.key);
    expect(await restart.listModels({ ...input, key: '' })).toEqual(['text']);
    await expect(restart.listModels({ ...input, url: 'https://other.example/v1', key: '' })).rejects.toThrow('API Key');
    await expect(restart.listModels({ ...input, url: 'http://other.example' })).rejects.toThrow('HTTPS');
    expect(request).toHaveBeenCalledTimes(1);
    restart.remove(input.provider);
    expect(() => restart.translator(input)).toThrow('配置');
  });

  it('does not save a plaintext key if the OS vault is unavailable', () => {
    const ai = new AiService(root, { ...vault, isEncryptionAvailable: () => false });
    expect(() => ai.save(input, [], true)).toThrow('密钥保护');
    expect(fs.readdirSync(root)).toEqual([]);
  });

  it('rejects incomplete responses instead of assigning text to the wrong cue', async () => {
    const ai = new AiService(root, vault, async () => Response.json({ choices: [{ message: { content: '{"0":"一","2":"二"}' } }] }));
    ai.save(input, [], true);
    await expect(ai.translator(input)(['a', 'b'])).rejects.toThrow('不一致');
  });

  it('allows local Ollama without a key and reports HTTP errors', async () => {
    const ai = new AiService(root, vault, async () => new Response(null, { status: 429 }));
    await expect(ai.listModels({ ...input, provider: 'ollama', url: 'http://127.0.0.1:11434/v1', key: '' })).rejects.toThrow('429');
  });

  it('does not allow an imported plugin to claim AI privileges', async () => {
    const registry = new PluginRegistry(root);
    const manifest = { apiVersion: 2, id: 'example.translate', name: 'Test', version: '1.0.0', page: { type: 'ai.translate' } };
    await expect(registry.install(Buffer.from(JSON.stringify(manifest)), async () => true)).rejects.toThrow('未授权');
    await expect(registry.install(Buffer.from(JSON.stringify({ ...manifest, id: 'javshelf.translate' })), async () => true)).rejects.toThrow('官方插件');
    expect(() => registry.authorizeAi('ai.translate')).toThrow('未安装');
  });
});

describe('subtitle output', () => {
  it('translates plain text in order and preserves timeline, source and existing results', async () => {
    const file = path.join(root, 'CLIP-001-LTX.ja.srt');
    fs.writeFileSync(file, source);
    const translate = vi.fn(async (texts: string[]) => {
      expect(texts).toEqual(['Hello\nworld', 'Second']);
      return ['你好', '第二条'];
    });
    const job = subtitleJob(file, root, 'bilingual', undefined, translate);
    const signal = new AbortController().signal;
    await job.execute(signal, () => {});
    const result = parseSrt(fs.readFileSync(job.target, 'utf8'));
    expect(result.map(cue => [cue.id, cue.time])).toEqual(parseSrt(source).map(cue => [cue.id, cue.time]));
    expect(result[0].text).toBe('你好\nHello\nworld');
    expect(path.basename(job.target)).toBe('CLIP-001-LTX.bilingual.srt');
    expect(fs.readFileSync(file, 'utf8')).toBe(source);
    await expect(job.execute(signal, () => {})).rejects.toThrow('已存在');
    expect(translate).toHaveBeenCalledTimes(1);
  });

  it('never publishes cancelled or invalid subtitles', async () => {
    expect(() => parseSrt('')).toThrow('没有识别');
    expect(() => parseSrt('1\nno time\nbad')).toThrow('格式');
    const file = path.join(root, 'clip.srt');
    fs.writeFileSync(file, source);
    const controller = new AbortController();
    const job = subtitleJob(file, root, 'chinese', undefined, async () => {
      controller.abort();
      return ['a', 'b'];
    });
    await expect(job.execute(controller.signal, () => {})).rejects.toThrow();
    expect(fs.existsSync(job.target)).toBe(false);
  });

  it('rejects unlisted assets and incomplete model downloads without leaving a usable model', async () => {
    const speech = new SpeechModels(root, async () => new Response('incomplete'));
    await expect(speech.install('unknown', new AbortController().signal, () => {})).rejects.toThrow('未知');
    await expect(speech.install('tiny', new AbortController().signal, () => {})).rejects.toThrow('校验失败');
    expect(fs.readdirSync(root)).toEqual([]);
    expect(speech.info().engine).toBe(false);
  });
});
