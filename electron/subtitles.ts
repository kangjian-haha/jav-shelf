import { execFile } from 'node:child_process';
import { constants, existsSync, promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type { MediaTools, SpeechEngine, SpeechOptions, SubtitleOutput } from '../shared/plugins';
import type { JobRunner } from './videoQueue';
import { deviceArgs, verifyBackend, type InferenceDevice } from './speechDevice';
import { buildWhisperXArgs, inspectWhisperXModels, mapWhisperXStagePercent, nltkDataDir, normalizeWhisperXModel, parseWhisperXProgress } from './whisperx';

const run = promisify(execFile);
const needsShell = (cmd: string) => process.platform === 'win32' && /\.(cmd|bat)$/i.test(cmd);
type Translate = (texts: string[], signal: AbortSignal) => Promise<string[]>;
export type WhisperCppSpeech = Omit<SpeechOptions, 'device' | 'engine'> & {
  engine?: 'whisper.cpp';
  tools: MediaTools; cli: string; vadPath: string; modelPath: string; device: InferenceDevice;
};
export type WhisperXSpeech = Omit<SpeechOptions, 'device' | 'engine'> & {
  engine: 'whisperx';
  tools: MediaTools;
  executablePath: string;
  viaPython: boolean;
  cacheDir: string;
  wxDevice: 'cuda' | 'cpu';
  proxyUrl?: string;
  hfEndpoint?: string;
};
export type SpeechRuntimeInput = WhisperCppSpeech | WhisperXSpeech;

export interface SrtCue {
  id: string;
  time: string;
  text: string;
}

export interface SilenceInterval {
  startMs: number;
  endMs: number;
}

const SRT_TIME_RE = /^(\d+):(\d\d):(\d\d)[,.](\d{3})\s+-->\s+(\d+):(\d\d):(\d\d)[,.](\d{3})$/;

export function parseSrtTimeMs(h: string, m: string, s: string, ms: string): number {
  return ((Number(h) * 60 + Number(m)) * 60 + Number(s)) * 1000 + Number(ms);
}

export function formatSrtTimeMs(totalMs: number): string {
  const safe = Math.max(0, Math.round(totalMs));
  const ms = safe % 1000;
  const totalSec = Math.floor(safe / 1000);
  const s = totalSec % 60;
  const totalMin = Math.floor(totalSec / 60);
  const m = totalMin % 60;
  const h = Math.floor(totalMin / 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

export function parseSrt(content: string): SrtCue[] {
  const text = content.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim();
  if (!text) throw new Error('没有识别到对白或字幕为空');
  return text.split(/\n[ \t]*\n+/).map((block, index) => {
    const [id, time, ...lines] = block.split('\n');
    if (!/^\d+$/.test(id.trim()) || !SRT_TIME_RE.test(time.trim()) ||
        !lines.join('').trim()) throw new Error('第 ' + (index + 1) + ' 条字幕格式不正确，请使用 UTF-8 SRT');
    return { id: id.trim(), time: time.trim(), text: lines.join('\n').trim() };
  });
}

export function parseSilenceIntervals(stderr: string): SilenceInterval[] {
  const intervals: SilenceInterval[] = [];
  let pendingStart: number | null = null;
  for (const line of stderr.split(/\r?\n/)) {
    const startMatch = /silence_start:\s*([0-9.]+)/.exec(line);
    if (startMatch) {
      pendingStart = Math.round(Number(startMatch[1]) * 1000);
      continue;
    }
    const endMatch = /silence_end:\s*([0-9.]+)/.exec(line);
    if (endMatch && pendingStart !== null) {
      const endMs = Math.round(Number(endMatch[1]) * 1000);
      if (endMs > pendingStart) intervals.push({ startMs: pendingStart, endMs });
      pendingStart = null;
    }
  }
  if (pendingStart !== null) {
    intervals.push({ startMs: pendingStart, endMs: Number.POSITIVE_INFINITY });
  }
  return intervals;
}

const SAME_VOWEL_KANA_RUNS = [
  /[あぁ]{4,}/g,
  /[いぃ]{4,}/g,
  /[うぅ]{4,}/g,
  /[えぇ]{4,}/g,
  /[おぉ]{4,}/g,
  /[アァ]{4,}/g,
  /[イィ]{4,}/g,
  /[ウゥ]{4,}/g,
  /[エェ]{4,}/g,
  /[オォ]{4,}/g,
];

/**
 * Collapse excessive vocalization/interjection repetitions (e.g. "ああああああ" -> "あああ…",
 * "啊啊啊啊啊啊" -> "啊啊啊…", "はぁはぁはぁはぁ" -> "はぁはぁはぁ…") while leaving normal
 * dialogue and numbers untouched.
 */
export function compactSubtitleRepetitions(text: string): string {
  let out = text
    .replace(/[ー]{3,}/g, 'ーー')
    .replace(/[〜～]{3,}/g, '〜〜');
  for (const re of SAME_VOWEL_KANA_RUNS) {
    out = out.replace(re, (match) => match.slice(0, 3) + '…');
  }
  out = out.replace(/([\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff])\1{3,}/g, '$1$1$1…');
  out = out.replace(
    /([\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff]{1,3})([、,， \t…・]*)\1(?:[、,， \t…・]*\1){2,}/g,
    '$1$2$1$2$1…',
  );
  out = out
    .replace(/[…]{2,}/g, '…')
    .replace(/\.{4,}/g, '…');
  return out;
}

function estimateCueBoundsMs(text: string): { minMs: number; maxMs: number } {
  const compact = text.replace(/\s+/g, '');
  const cjkChars = (compact.match(/[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff]/g) ?? []).length;
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  if (cjkChars >= compact.length * 0.4) {
    return {
      minMs: Math.max(800, Math.min(2000, compact.length * 110)),
      maxMs: Math.max(3500, Math.min(12000, 1800 + compact.length * 320)),
    };
  }
  return {
    minMs: Math.max(800, Math.min(2000, words * 220)),
    maxMs: Math.max(3500, Math.min(12000, 1800 + words * 650)),
  };
}

/**
 * Compact repetitive vocalizations, trim trailing silence, and cap abnormally stretched cue durations.
 */
export function refineSubtitleTimeline(cues: SrtCue[], silences: SilenceInterval[]): SrtCue[] {
  const tailPadMs = 250;
  return cues.map((cue) => {
    const text = compactSubtitleRepetitions(cue.text);
    const match = SRT_TIME_RE.exec(cue.time);
    if (!match) return { ...cue, text };
    const startMs = parseSrtTimeMs(match[1], match[2], match[3], match[4]);
    let endMs = parseSrtTimeMs(match[5], match[6], match[7], match[8]);
    if (endMs <= startMs) return { ...cue, text };

    const { minMs, maxMs } = estimateCueBoundsMs(text);

    // 1. If a detected silence covers the tail of this cue, snap endMs back to silence_start + tailPadMs.
    for (const silence of silences) {
      if (silence.startMs >= endMs) break;
      const silenceCoversTail =
        silence.startMs >= startMs + 350 &&
        silence.endMs >= endMs - 250;
      if (silenceCoversTail) {
        const trimmed = Math.max(startMs + Math.min(minMs, endMs - startMs), silence.startMs + tailPadMs);
        if (trimmed < endMs) endMs = trimmed;
        break;
      }
    }

    // 2. Reading-speed ceiling to guard against whisper stretching short lines across noisy gaps.
    if (endMs - startMs > maxMs) {
      endMs = startMs + maxMs;
    }

    return {
      ...cue,
      text,
      time: `${formatSrtTimeMs(startMs)} --> ${formatSrtTimeMs(endMs)}`,
    };
  });
}

function serializeSrt(cues: SrtCue[]): string {
  return cues.map((cue, index) => [String(index + 1), cue.time, cue.text].join('\r\n')).join('\r\n\r\n') + '\r\n';
}

async function detectAudioSilences(ffmpegPath: string, wavPath: string, signal: AbortSignal): Promise<SilenceInterval[]> {
  try {
    const { stderr } = await run(
      ffmpegPath,
      ['-nostdin', '-hide_banner', '-i', wavPath, '-af', 'silencedetect=noise=-35dB:d=0.45', '-f', 'null', '-'],
      { windowsHide: true, signal, maxBuffer: 16 * 1024 * 1024 },
    );
    return parseSilenceIntervals(stderr);
  } catch (err) {
    if (signal.aborted) throw err;
    return [];
  }
}

async function runWhisperCpp(
  speech: WhisperCppSpeech,
  stage: string,
  signal: AbortSignal,
  report: Parameters<JobRunner>[1],
): Promise<string> {
  const args = [
    '-m', path.relative(stage, speech.modelPath),
    '-f', 'speech.wav',
    '-l', speech.language,
    '-osrt', '-of', 'result', '-pp',
    ...deviceArgs(speech.device),
    ...(speech.vad
      ? [
          '--vad', '-vm', path.relative(stage, speech.vadPath),
          '--vad-min-silence-duration-ms', '300',
          '--vad-max-speech-duration-s', '12',
          '--vad-speech-pad-ms', '150',
        ]
      : []),
  ];
  return new Promise<string>((resolve, reject) => {
    const child = execFile(
      speech.cli,
      args,
      { cwd: stage, windowsHide: true, signal, maxBuffer: 16 * 1024 * 1024 },
      (error, _out, stderr) => error ? reject(new Error(stderr.trim().slice(-500) || error.message)) : resolve(stderr),
    );
    child.stderr?.on('data', data => {
      const percent = /progress\s*=\s*(\d+)%/.exec(String(data));
      if (percent) report('识别对白', Math.min(99, Number(percent[1])));
    });
  });
}

export function buildWhisperXEnv(
  speech: Pick<WhisperXSpeech, 'cacheDir' | 'tools' | 'proxyUrl' | 'hfEndpoint'>,
  baseEnv: NodeJS.ProcessEnv = process.env,
): NodeJS.ProcessEnv {
  const ffmpegDir = path.dirname(speech.tools.ffmpegPath);
  const currentPath = baseEnv.PATH ?? '';
  const proxy = speech.proxyUrl?.trim() || '';
  const hfEndpoint = speech.hfEndpoint?.trim() || '';
  const env: NodeJS.ProcessEnv = {
    ...baseEnv,
    PYTHONUTF8: '1',
    PYTHONIOENCODING: 'utf-8',
    HF_HOME: speech.cacheDir,
    HF_HUB_CACHE: speech.cacheDir,
    TORCH_HOME: speech.cacheDir,
    NLTK_DATA: nltkDataDir(speech.cacheDir),
    PATH: currentPath ? `${ffmpegDir}${path.delimiter}${currentPath}` : ffmpegDir,
  };
  if (hfEndpoint) {
    env.HF_ENDPOINT = hfEndpoint;
  }
  if (proxy) {
    env.HTTP_PROXY = proxy;
    env.HTTPS_PROXY = proxy;
    env.ALL_PROXY = proxy;
    env.http_proxy = proxy;
    env.https_proxy = proxy;
    env.all_proxy = proxy;
  }
  return env;
}

async function runWhisperX(
  speech: WhisperXSpeech,
  stage: string,
  signal: AbortSignal,
  report: Parameters<JobRunner>[1],
): Promise<void> {
  await fs.mkdir(speech.cacheDir, { recursive: true });
  const args = buildWhisperXArgs({
    viaPython: speech.viaPython,
    audioFile: 'speech.wav',
    model: speech.model,
    outputDir: stage,
    cacheDir: speech.cacheDir,
    device: speech.wxDevice,
    language: speech.language,
  });
  const env = buildWhisperXEnv(speech);
  // Models are pre-downloaded by design; when everything needed is cached, go offline so a flaky
  // huggingface.co connection (revision lookups) can't fail the job.
  if (speech.language === 'ja') {
    const installed = new Set(inspectWhisperXModels(speech.cacheDir).filter(m => m.installed).map(m => m.id));
    if (installed.has(normalizeWhisperXModel(speech.model)) && installed.has('align-ja')) {
      env.HF_HUB_OFFLINE = '1';
      env.TRANSFORMERS_OFFLINE = '1';
    }
  }
  let activeStage = 'WhisperX 识别对白';
  const deviceLabel = `WhisperX · ${speech.wxDevice === 'cuda' ? 'CUDA (float16)' : 'CPU (int8)'}`;
  report(activeStage, null, undefined, deviceLabel);

  return new Promise<void>((resolve, reject) => {
    const child = execFile(
      speech.executablePath,
      args,
      { cwd: stage, windowsHide: true, signal, maxBuffer: 32 * 1024 * 1024, env, ...(needsShell(speech.executablePath) ? { shell: true } : {}) },
      (error, stdout, stderr) => {
        if (!error) return resolve();
        // stdout is full of "Progress/Transcript" lines that bury the real traceback, so keep stderr first.
        const strip = (text: string) => text.split(/\r?\n/)
          .filter(line => line.trim() && !/Progress:\s*[0-9.]+%|^\s*Transcript:\s*\[/i.test(line))
          .join('\n');
        const errText = strip(String(stderr)).slice(-900);
        const exit = error as NodeJS.ErrnoException & { code?: number | string; signal?: string };
        const exitInfo = `退出码 ${exit.code ?? '?'}${exit.signal ? `，信号 ${exit.signal}` : ''}`;
        const detail = (errText || strip(String(stdout)).slice(-400) || error.message) + `\n（${exitInfo}，阶段：${activeStage}）`;
        const hints: string[] = [];
        if (/Torch not compiled with CUDA enabled/i.test(detail)) {
          hints.push('提示：当前 WhisperX 环境中的 PyTorch 不含 CUDA 支持，请在「管理模型 → WhisperX」点击「重装 CUDA 版」，或将计算设备改为 CPU。');
        }
        if (/huggingface\.co|hf-mirror\.com|SSLEOFError|SSLError|MaxRetryError|ConnectionError/i.test(detail)) {
          hints.push('提示：无法连接模型仓库下载语音模型。请在 AI 字幕页切换「模型下载源（国内镜像 hf-mirror / 官方源）」，或在「网络与代理」中确认代理可用后重试。');
        }
        reject(new Error((detail || error.message) + (hints.length ? '\n' + hints.join('\n') : '')));
      },
    );
    const onChunk = (data: unknown) => {
      const update = parseWhisperXProgress(String(data));
      if (!update) return;
      if (update.stage) activeStage = update.stage;
      const percent = update.percent === undefined ? null : mapWhisperXStagePercent(activeStage, update.percent);
      report(activeStage, percent, undefined, deviceLabel);
    };
    child.stdout?.on('data', onChunk);
    child.stderr?.on('data', onChunk);
  });
}

export function subtitleJob(input: string, directory: string, output: SubtitleOutput, speech?: SpeechRuntimeInput, translate?: Translate) {
  if (!['original', 'chinese', 'bilingual'].includes(output) || (!speech && output === 'original')) {
    throw new Error('请选择有效的字幕输出格式');
  }
  const name = path.parse(input).name;
  const base = path.join(directory, speech ? name + (speech.preview ? '.preview' : '') : name.replace(/\.(ja|en|auto|original)$/i, ''));
  const source = speech ? base + '.' + (speech.language === 'auto' ? 'original' : speech.language) + '.srt' : input;
  const target = output === 'original' ? source : base + (output === 'bilingual' ? '.bilingual.srt' : '.zh-CN.srt');
  const execute: JobRunner = async (signal, report) => {
    if (existsSync(target) || (speech && existsSync(source))) {
      throw new Error('字幕文件已存在，请另选目录。已有原文可直接使用 AI 翻译。');
    }
    // Pass only relative ASCII filenames to the Windows Whisper CLI, even on a Chinese-named drive path.
    const stageParent = speech && speech.engine !== 'whisperx' ? path.dirname(speech.modelPath) : os.tmpdir();
    const stage = await fs.mkdtemp(path.join(stageParent, 'shelf-subs-'));
    try {
      let cues: SrtCue[];
      if (speech) {
        const engine: SpeechEngine = speech.engine ?? 'whisper.cpp';
        const started = Date.now();
        const audio = path.join(stage, 'speech.wav');
        report('提取音轨', null);
        await run(speech.tools.ffmpegPath, ['-nostdin', '-v', 'error', '-i', input, '-map', '0:a:0',
          ...(speech.preview ? ['-t', '180'] : []), '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', audio],
          { windowsHide: true, signal, ...(needsShell(speech.tools.ffmpegPath) ? { shell: true } : {}) });
        if (engine === 'whisperx' && speech.engine === 'whisperx') {
          report('启动 WhisperX', null);
          await runWhisperX(speech, stage, signal, report);
          const wxSrtPath = path.join(stage, 'speech.srt');
          if (!existsSync(wxSrtPath)) {
            throw new Error('WhisperX 运行完成但未生成 speech.srt，请检查模型或日志输出');
          }
          report('校准时间轴', 99);
          const rawCues = parseSrt(await fs.readFile(wxSrtPath, 'utf8'));
          const silences = await detectAudioSilences(speech.tools.ffmpegPath, audio, signal);
          cues = refineSubtitleTimeline(rawCues, silences);
          signal.throwIfAborted();
          const normalizedSource = path.join(stage, 'whisperx-normalized.srt');
          await fs.writeFile(normalizedSource, serializeSrt(cues), 'utf8');
          await fs.copyFile(normalizedSource, source, constants.COPYFILE_EXCL);
        } else if (speech.engine !== 'whisperx') {
          report('加载识别模型', null);
          const log = await runWhisperCpp(speech, stage, signal, report);
          report('校准时间轴', 99, undefined, verifyBackend(speech.device, log));
          const rawCues = parseSrt(await fs.readFile(path.join(stage, 'result.srt'), 'utf8'));
          const silences = await detectAudioSilences(speech.tools.ffmpegPath, audio, signal);
          cues = refineSubtitleTimeline(rawCues, silences);
          signal.throwIfAborted();
          const refinedSource = path.join(stage, 'refined.srt');
          await fs.writeFile(refinedSource, serializeSrt(cues), 'utf8');
          await fs.copyFile(refinedSource, source, constants.COPYFILE_EXCL);
        } else {
          throw new Error(`识别引擎「${engine}」配置无效`);
        }
        if (speech.preview && output === 'original') {
          const { stdout } = await run(speech.tools.ffprobePath, [
            '-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', input,
          ], { windowsHide: true, signal, timeout: 30000 });
          const seconds = Number(stdout);
          if (seconds > 180) report('生成字幕', 99, Math.ceil((Date.now() - started) / 1000 * seconds / 180));
        }
      } else {
        cues = parseSrt(await fs.readFile(input, 'utf8'));
      }
      signal.throwIfAborted();
      if (output === 'original') return;
      const results: string[] = [];
      for (let start = 0; start < cues.length; start += 25) {
        signal.throwIfAborted();
        report('翻译字幕', Math.floor(start * 100 / cues.length));
        const group = cues.slice(start, start + 25);
        const lines = await translate!(group.map(cue => cue.text), signal);
        group.forEach((cue, i) => {
          const translated = compactSubtitleRepetitions(lines[i].replace(/\s*[\r\n]+\s*/g, ' '));
          results.push([cue.id, cue.time, translated, ...(output === 'bilingual' ? [cue.text] : [])].join('\r\n'));
        });
      }
      signal.throwIfAborted();
      const temp = path.join(stage, 'translated.srt');
      await fs.writeFile(temp, results.join('\r\n\r\n') + '\r\n', 'utf8');
      await fs.copyFile(temp, target, constants.COPYFILE_EXCL);
    } finally {
      await fs.rm(stage, { recursive: true, force: true });
    }
  };
  return { target, execute };
}
