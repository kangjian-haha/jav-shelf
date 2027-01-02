import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { AiService } from '../electron/aiService.js';
import { buildWhisperXEnv, compactSubtitleRepetitions, parseSilenceIntervals, parseSrt, refineSubtitleTimeline, subtitleJob } from '../electron/subtitles.js';
import { SpeechModels } from '../electron/speechModels.js';
import { PluginRegistry } from '../electron/pluginRegistry.js';
import {
  PYPI_MIRROR_INDEX,
  PYTORCH_MIRROR_CUDA_INDEX,
  PYTORCH_OFFICIAL_CUDA_INDEX,
  WHISPERX_JA_ALIGN_MODEL,
  WhisperXRuntime,
  buildWhisperXArgs,
  buildWhisperXInstallArgs,
  dirSizeBytes,
  hfRepoCacheFolderName,
  inspectWhisperXModels,
  isPythonExecutable,
  parseUvOutputLine,
  parseWhisperXProgress,
  resolveWhisperXIndexes,
  uvReleaseAsset,
} from '../electron/whisperx.js';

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

  it('recovers from batch mismatch by bisecting, unwrapping fences/containers, and preserving non-lexical cues', async () => {
    const request = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}'));
      const userObj = JSON.parse(body.messages[1].content) as Record<string, string>;
      const keys = Object.keys(userObj);
      if (keys.length === 4) {
        // Simulate DeepSeek dropping one key on a larger batch
        return Response.json({ choices: [{ message: { content: '{"0":"一","1":"二","2":"三"}' } }] });
      }
      if (keys.length === 2 && userObj['0'] === 'おはよう') {
        // Simulate markdown code fence + wrapper container object
        return Response.json({
          choices: [{ message: { content: '```json\n{"translations":{"0":"早上好","1":"谢谢"}}\n```' } }],
        });
      }
      const mapped = Object.fromEntries(keys.map(k => [k, `译:${userObj[k]}`]));
      return Response.json({ choices: [{ message: { content: JSON.stringify(mapped) } }] });
    });
    const ai = new AiService(root, vault, request);
    ai.save(input, [], true);
    const out = await ai.translator(input)(['おはよう', 'ありがとう', '...', '待って', '100', 'はい']);
    expect(out).toEqual(['早上好', '谢谢', '...', '译:待って', '100', '译:はい']);
    expect(request).toHaveBeenCalledTimes(3);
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

  it('provides built-in free Google and Bing translators without API keys', async () => {
    const request = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const target = String(url);
      if (target.startsWith('https://translate.googleapis.com/translate_a/single')) {
        const body = new URLSearchParams(String(init?.body ?? ''));
        const q = body.get('q') ?? '';
        if (q.includes('[[[JSL_SEP]]]')) {
          return Response.json([[['你好\n[[[JSL_SEP]]]\n再见', q]]]);
        }
        return Response.json([[[`译:${q}`, q]]]);
      }
      if (target === 'https://www.bing.com/translator') {
        const html = '<script>IG:"ABCDEF0123456789ABCDEF0123456789";var params_AbusePreventionHelper = [1788995349630, "MOCK-BING-TOKEN", 3600000];</script><div data-iid="translator.5025"></div>';
        return new Response(html, { status: 200 });
      }
      if (target.startsWith('https://www.bing.com/ttranslatev3?')) {
        const body = new URLSearchParams(String(init?.body ?? ''));
        expect(body.get('token')).toBe('MOCK-BING-TOKEN');
        expect(body.get('key')).toBe('1788995349630');
        const text = body.get('text') ?? '';
        const translated = text.split('\n[[[JSL_SEP]]]\n').map(s => `必应:${s}`).join('\n[[[JSL_SEP]]]\n');
        return Response.json([{ translations: [{ text: translated }] }]);
      }
      throw new Error('Unexpected URL: ' + target);
    });

    const ai = new AiService(root, vault, request);
    expect(ai.info().preferred).toBe('google');
    expect(ai.info().providers.map(p => p.provider)).toEqual(['google', 'bing']);

    const googleRes = await ai.translator({ provider: 'google', model: 'gtx-free' })(['こんにちは', 'さようなら']);
    expect(googleRes).toEqual(['你好', '再见']);

    const bingRes = await ai.translator({ provider: 'bing', model: 'edge-free' })(['おはよう', 'ありがとう']);
    expect(bingRes).toEqual(['必应:おはよう', '必应:ありがとう']);

    ai.save({ provider: 'bing', url: '', key: '', model: 'edge-free' }, ['edge-free'], true);
    expect(ai.info().preferred).toBe('bing');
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

  it('trims trailing silence and caps stretched cue durations from whisper.cpp', () => {
    const silences = parseSilenceIntervals([
      '[silencedetect @ 0x1] silence_start: 2.100',
      '[silencedetect @ 0x1] silence_end: 12.000 | silence_duration: 9.900',
      '[silencedetect @ 0x1] silence_start: 25.000',
    ].join('\n'));
    expect(silences).toEqual([
      { startMs: 2100, endMs: 12000 },
      { startMs: 25000, endMs: Number.POSITIVE_INFINITY },
    ]);
    const refined = refineSubtitleTimeline([
      { id: '1', time: '00:00:00,500 --> 00:00:12,000', text: 'ありがとう' },
      { id: '2', time: '00:00:13,000 --> 00:00:24,500', text: 'はい' },
      { id: '3', time: '00:00:24,600 --> 00:00:26,000', text: 'またね' },
    ], silences);
    expect(refined[0].time).toBe('00:00:00,500 --> 00:00:02,350');
    expect(refined[1].time).toBe('00:00:13,000 --> 00:00:16,500');
    expect(refined[2].time).toBe('00:00:24,600 --> 00:00:25,400');
  });

  it('compacts excessive vocalization repetitions while keeping normal dialogue and numbers intact', () => {
    expect(compactSubtitleRepetitions('ああああああ')).toBe('あああ…');
    expect(compactSubtitleRepetitions('あぁぁぁぁ')).toBe('あぁぁ…');
    expect(compactSubtitleRepetitions('啊啊啊啊啊啊')).toBe('啊啊啊…');
    expect(compactSubtitleRepetitions('はぁはぁはぁはぁはぁ')).toBe('はぁはぁはぁ…');
    expect(compactSubtitleRepetitions('あっ、あっ、あっ、あっ、あっ')).toBe('あっ、あっ、あっ…');
    expect(compactSubtitleRepetitions('んっんっんっんっ')).toBe('んっんっんっ…');
    expect(compactSubtitleRepetitions('哈啊哈啊哈啊哈啊')).toBe('哈啊哈啊哈啊…');
    expect(compactSubtitleRepetitions('あーーーーー')).toBe('あーー');
    expect(compactSubtitleRepetitions('あああ')).toBe('あああ');
    expect(compactSubtitleRepetitions('ありがとうございます')).toBe('ありがとうございます');
    expect(compactSubtitleRepetitions('はい、わかりました')).toBe('はい、わかりました');
    expect(compactSubtitleRepetitions('待って、待って、待って')).toBe('待って、待って、待って');
    expect(compactSubtitleRepetitions('10000円と20000円')).toBe('10000円と20000円');

    const refined = refineSubtitleTimeline([
      { id: '1', time: '00:00:01,000 --> 00:00:12,000', text: 'ああああああああああああ' },
    ], []);
    expect(refined[0].text).toBe('あああ…');
    expect(refined[0].time).toBe('00:00:01,000 --> 00:00:04,500');
  });

  it('builds WhisperX arguments with Japanese wav2vec2 alignment, compute type and python mode', () => {
    expect(isPythonExecutable('C:\\venv\\Scripts\\python.exe')).toBe(true);
    expect(isPythonExecutable('/usr/bin/python3.11')).toBe(true);
    expect(isPythonExecutable('C:\\venv\\Scripts\\whisperx.exe')).toBe(false);

    const jaCudaArgs = buildWhisperXArgs({
      viaPython: true,
      audioFile: 'speech.wav',
      model: 'large-v3-turbo-q5_0',
      outputDir: '/tmp/stage',
      cacheDir: '/tmp/cache',
      device: 'cuda',
      language: 'ja',
    });
    expect(jaCudaArgs.slice(0, 3)).toEqual(['-m', 'whisperx', 'speech.wav']);
    expect(jaCudaArgs).toContain('large-v3-turbo');
    expect(jaCudaArgs).toContain('float16');
    expect(jaCudaArgs[jaCudaArgs.indexOf('--chunk_size') + 1]).toBe('8');
    expect(jaCudaArgs[jaCudaArgs.indexOf('--max_line_width') + 1]).toBe('22');
    expect(jaCudaArgs[jaCudaArgs.indexOf('--max_line_count') + 1]).toBe('1');
    expect(jaCudaArgs).toContain('--align_model');
    expect(jaCudaArgs).toContain(WHISPERX_JA_ALIGN_MODEL);
    expect(jaCudaArgs).toContain('--language');
    expect(jaCudaArgs).toContain('ja');

    const autoCpuArgs = buildWhisperXArgs({
      viaPython: false,
      audioFile: 'speech.wav',
      model: 'small',
      outputDir: '/tmp/stage',
      cacheDir: '/tmp/cache',
      device: 'cpu',
      language: 'auto',
    });
    expect(autoCpuArgs[0]).toBe('speech.wav');
    expect(autoCpuArgs).toContain('int8');
    expect(autoCpuArgs[autoCpuArgs.indexOf('--chunk_size') + 1]).toBe('8');
    expect(autoCpuArgs[autoCpuArgs.indexOf('--max_line_width') + 1]).toBe('42');
    expect(autoCpuArgs[autoCpuArgs.indexOf('--max_line_count') + 1]).toBe('1');
    expect(autoCpuArgs).not.toContain('--language');
    expect(autoCpuArgs).not.toContain('--align_model');

    expect(parseWhisperXProgress('>>Performing transcription...')).toEqual({ stage: 'WhisperX 识别对白', percent: undefined });
    expect(parseWhisperXProgress('>>Performing alignment...\nProgress: 64.6%...')).toEqual({
      stage: 'wav2vec2 对齐时间轴',
      percent: 65,
    });
    expect(parseWhisperXProgress('random log line')).toBeNull();
  });

  it('persists verified WhisperX custom path and runs subtitleJob via whisperx engine', async () => {
    const fakePython = path.join(root, 'python.exe');
    fs.writeFileSync(fakePython, '');
    const verifier = vi.fn(async (exe: string, viaPy: boolean) => {
      if (exe !== fakePython || !viaPy) throw new Error('invalid');
    });
    const cacheDir = path.join(root, 'wx-cache');
    const wx = new WhisperXRuntime(root, () => cacheDir, verifier);
    const saved = await wx.setCustomPath(`"${fakePython}"`);
    expect(saved.available).toBe(true);
    expect(saved.source).toBe('custom');
    expect(saved.viaPython).toBe(true);
    expect(saved.executablePath).toBe(fakePython);

    const reloaded = new WhisperXRuntime(root, () => cacheDir, verifier);
    const detected = await reloaded.detect();
    expect(detected.available).toBe(true);
    expect(detected.customPath).toBe(fakePython);

    const isWin = process.platform === 'win32';
    const mockFfmpeg = path.join(root, isWin ? 'mock-ffmpeg.cmd' : 'mock-ffmpeg.sh');
    fs.writeFileSync(
      mockFfmpeg,
      isWin
        ? [
            '@echo off',
            'setlocal',
            ':loop',
            'if "%~1"=="" goto done',
            'set "out=%~1"',
            'shift',
            'goto loop',
            ':done',
            'if not "%out%"=="-" type nul > "%out%"',
            '',
          ].join('\r\n')
        : '#!/bin/sh\nout=""\nfor arg in "$@"; do out="$arg"; done\nif [ "$out" != "-" ]; then touch "$out"; fi\n',
      { mode: 0o755 },
    );
    const mockWx = path.join(root, isWin ? 'mock-whisperx.cmd' : 'mock-whisperx.sh');
    fs.writeFileSync(
      mockWx,
      isWin
        ? [
            '@echo off',
            'setlocal',
            'echo ^>^>Performing transcription...',
            'echo Progress: 50.0%%...',
            'echo ^>^>Performing alignment...',
            'echo Progress: 100.0%%...',
            'set "outdir=."',
            ':loop',
            'if "%~1"=="" goto done',
            'if "%~1"=="--output_dir" (',
            '  set "outdir=%~2"',
            '  shift',
            ')',
            'shift',
            'goto loop',
            ':done',
            `node -e "require('fs').writeFileSync(require('path').join(process.argv[1],'speech.srt'),'1\\n00:00:01,000 --> 00:00:02,400\\n\\u304a\\u306f\\u3088\\u3046\\n','utf8')" "%outdir%"`,
            '',
          ].join('\r\n')
        : [
            '#!/bin/sh',
            'echo ">>Performing transcription..."',
            'echo "Progress: 50.0%..."',
            'echo ">>Performing alignment..."',
            'echo "Progress: 100.0%..."',
            'outdir="."',
            'prev=""',
            'for arg in "$@"; do',
            '  if [ "$prev" = "--output_dir" ]; then outdir="$arg"; fi',
            '  prev="$arg"',
            'done',
            'cat << \'EOF\' > "$outdir/speech.srt"',
            '1',
            '00:00:01,000 --> 00:00:02,400',
            'おはよう',
            'EOF',
            '',
          ].join('\n'),
      { mode: 0o755 },
    );
    const videoFile = path.join(root, 'TEST-001.mp4');
    fs.writeFileSync(videoFile, 'dummy');
    const stages: string[] = [];
    const job = subtitleJob(
      videoFile,
      root,
      'bilingual',
      {
        engine: 'whisperx',
        model: 'large-v3-turbo',
        language: 'ja',
        preview: false,
        vad: true,
        executablePath: mockWx,
        viaPython: false,
        cacheDir,
        wxDevice: 'cpu',
        tools: { ffmpegPath: mockFfmpeg, ffprobePath: mockFfmpeg },
      },
      async (texts) => texts.map(() => '早上好'),
    );
    await job.execute(new AbortController().signal, (stage) => { stages.push(stage); });
    expect(stages).toContain('WhisperX 识别对白');
    expect(stages).toContain('wav2vec2 对齐时间轴');
    const jaSrt = parseSrt(fs.readFileSync(path.join(root, 'TEST-001.ja.srt'), 'utf8'));
    expect(jaSrt[0]).toEqual({ id: '1', time: '00:00:01,000 --> 00:00:02,400', text: 'おはよう' });
    const biSrt = parseSrt(fs.readFileSync(job.target, 'utf8'));
    expect(biSrt[0].text).toBe('早上好\nおはよう');
  });

  it('resolves platform uv assets and detects/uninstalls managed WhisperX runtime', async () => {
    expect(uvReleaseAsset('win32', 'x64').archiveName).toBe('uv-x86_64-pc-windows-msvc.zip');
    expect(uvReleaseAsset('darwin', 'arm64').archiveName).toBe('uv-aarch64-apple-darwin.tar.gz');

    const cacheDir = path.join(root, 'speech', 'whisperx-cache');
    const runtimeDir = path.join(root, 'speech', 'whisperx-runtime');
    const managedExe = process.platform === 'win32'
      ? path.join(runtimeDir, 'venv', 'Scripts', 'whisperx.exe')
      : path.join(runtimeDir, 'venv', 'bin', 'whisperx');
    fs.mkdirSync(path.dirname(managedExe), { recursive: true });
    fs.writeFileSync(managedExe, '');
    fs.writeFileSync(path.join(runtimeDir, 'meta.json'), JSON.stringify({ variant: 'cuda', pythonVersion: '3.11', installedAt: '2027-01-01' }));

    const wx = new WhisperXRuntime(root, () => cacheDir, async (exe) => {
      if (exe !== managedExe) throw new Error('unexpected');
    });
    const detected = await wx.detect();
    expect(detected.available).toBe(true);
    expect(detected.source).toBe('managed');
    expect(detected.managed).toBe(true);
    expect(detected.variant).toBe('cuda');

    const afterUninstall = await wx.uninstall();
    expect(afterUninstall.managed).toBe(false);
    expect(fs.existsSync(runtimeDir)).toBe(false);
  });

  it('resolves domestic mirror vs official indexes, parses uv progress lines, and tracks/clears uv cache', async () => {
    const mirrorCuda = resolveWhisperXIndexes('cuda', 'mirror', 'win32');
    expect(mirrorCuda.torchIndex).toBe(PYTORCH_MIRROR_CUDA_INDEX);
    expect(mirrorCuda.pypiIndex).toBe(PYPI_MIRROR_INDEX);

    const wxMirrorArgs = buildWhisperXInstallArgs('/venv/bin/python', mirrorCuda);
    expect(wxMirrorArgs).toContain('--extra-index-url');
    expect(wxMirrorArgs[wxMirrorArgs.indexOf('--extra-index-url') + 1]).toBe(PYTORCH_MIRROR_CUDA_INDEX);
    expect(wxMirrorArgs[wxMirrorArgs.indexOf('--index-url') + 1]).toBe(PYPI_MIRROR_INDEX);
    expect(wxMirrorArgs).toContain('unsafe-first-match');
    expect(wxMirrorArgs).not.toContain('unsafe-best-match');

    const officialCuda = resolveWhisperXIndexes('cuda', 'official', 'win32');
    expect(officialCuda.torchIndex).toBe(PYTORCH_OFFICIAL_CUDA_INDEX);
    expect(officialCuda.pypiIndex).toBeNull();
    const wxOfficialArgs = buildWhisperXInstallArgs('/venv/bin/python', officialCuda);
    expect(wxOfficialArgs[wxOfficialArgs.indexOf('--extra-index-url') + 1]).toBe(PYTORCH_OFFICIAL_CUDA_INDEX);
    expect(wxOfficialArgs).not.toContain('--index-url');
    expect(wxOfficialArgs).toContain('unsafe-first-match');

    const macCpu = resolveWhisperXIndexes('cpu', 'mirror', 'darwin');
    expect(macCpu.torchIndex).toBeNull();
    expect(macCpu.pypiIndex).toBe(PYPI_MIRROR_INDEX);

    expect(parseUvOutputLine('\x1b[32mDownloading torch (2.5GiB)\x1b[0m')).toEqual({
      cleanLine: 'Downloading torch (2.5GiB)',
      stepDetail: '正在下载 torch',
    });
    expect(parseUvOutputLine('Prepared 18 packages in 4.2s')).toEqual({
      cleanLine: 'Prepared 18 packages in 4.2s',
      stepDetail: '已准备 18 个依赖包',
    });
    expect(parseUvOutputLine('Installed 42 packages in 1.1s')).toEqual({
      cleanLine: 'Installed 42 packages in 1.1s',
      stepDetail: '已安装 42 个依赖包',
    });
    expect(parseUvOutputLine('   ⠋ ━━━   ')).toBeNull();

    const cacheDir = path.join(root, 'speech', 'whisperx-cache');
    const uvCacheDir = path.join(root, 'speech', 'whisperx-runtime', 'uv-cache');
    fs.mkdirSync(path.join(uvCacheDir, 'wheels'), { recursive: true });
    fs.writeFileSync(path.join(uvCacheDir, 'wheels', 'torch.whl'), Buffer.alloc(4096));
    expect(dirSizeBytes(uvCacheDir)).toBe(4096);

    const wx = new WhisperXRuntime(root, () => cacheDir, async () => {});
    expect(wx.info().cachedBytes).toBe(4096);
    const cleared = await wx.clearCache();
    expect(cleared.cachedBytes).toBe(0);
    expect(fs.existsSync(uvCacheDir)).toBe(false);

    const env = buildWhisperXEnv({
      cacheDir,
      tools: { ffmpegPath: '/usr/bin/ffmpeg', ffprobePath: '/usr/bin/ffprobe' },
      proxyUrl: 'http://127.0.0.1:7890',
      hfEndpoint: 'https://hf-mirror.com',
    }, {});
    expect(env.HF_ENDPOINT).toBe('https://hf-mirror.com');
    expect(env.HTTP_PROXY).toBe('http://127.0.0.1:7890');
    expect(env.HTTPS_PROXY).toBe('http://127.0.0.1:7890');
    expect(env.ALL_PROXY).toBe('http://127.0.0.1:7890');
    expect(env.http_proxy).toBe('http://127.0.0.1:7890');
    expect(env.HF_HUB_CACHE).toBe(cacheDir);

    // Inspect & remove pre-downloaded WhisperX models
    const turboFolder = hfRepoCacheFolderName('mobiuslabsgmbh/faster-whisper-large-v3-turbo');
    const turboSnap = path.join(cacheDir, turboFolder, 'snapshots', 'rev1');
    fs.mkdirSync(turboSnap, { recursive: true });
    fs.writeFileSync(path.join(turboSnap, 'model.bin'), Buffer.alloc(1024));
    const modelsBefore = inspectWhisperXModels(cacheDir);
    const turbo = modelsBefore.find(m => m.id === 'large-v3-turbo')!;
    expect(turbo.installed).toBe(true);
    expect(turbo.diskBytes).toBe(1024);
    expect(modelsBefore.find(m => m.id === 'align-ja')!.installed).toBe(false);

    // Stale .incomplete blobs must not invalidate an already-completed snapshot
    const blobsDir = path.join(cacheDir, turboFolder, 'blobs');
    fs.mkdirSync(blobsDir, { recursive: true });
    fs.writeFileSync(path.join(blobsDir, 'abc.incomplete'), '');
    expect(inspectWhisperXModels(cacheDir).find(m => m.id === 'large-v3-turbo')!.installed).toBe(true);

    await wx.removeModel('large-v3-turbo');
    expect(fs.existsSync(path.join(cacheDir, turboFolder))).toBe(false);
  });
});
