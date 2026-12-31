import { execFile } from 'node:child_process';
import { constants, existsSync, promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type { MediaTools, SpeechOptions, SubtitleOutput } from '../shared/plugins';
import type { JobRunner } from './videoQueue';
import { deviceArgs, verifyBackend, type InferenceDevice } from './speechDevice';

const run = promisify(execFile);
type Translate = (texts: string[], signal: AbortSignal) => Promise<string[]>;
type Speech = Omit<SpeechOptions, 'device'> & {
  tools: MediaTools; cli: string; vadPath: string; modelPath: string; device: InferenceDevice;
};

export function parseSrt(content: string) {
  const text = content.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim();
  if (!text) throw new Error('没有识别到对白或字幕为空');
  return text.split(/\n[ \t]*\n+/).map((block, index) => {
    const [id, time, ...lines] = block.split('\n');
    if (!/^\d+$/.test(id.trim()) || !/^\d+:\d\d:\d\d[,.]\d{3}\s+-->\s+\d+:\d\d:\d\d[,.]\d{3}/.test(time) ||
        !lines.join('').trim()) throw new Error('第 ' + (index + 1) + ' 条字幕格式不正确，请使用 UTF-8 SRT');
    return { id, time, text: lines.join('\n').trim() };
  });
}

export function subtitleJob(input: string, directory: string, output: SubtitleOutput, speech?: Speech, translate?: Translate) {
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
    const stage = await fs.mkdtemp(path.join(speech ? path.dirname(speech.modelPath) : os.tmpdir(), 'shelf-subs-'));
    try {
      let original = input;
      if (speech) {
        const started = Date.now();
        const audio = path.join(stage, 'speech.wav');
        report('提取音轨', null);
        await run(speech.tools.ffmpegPath, ['-nostdin', '-v', 'error', '-i', input, '-map', '0:a:0',
          ...(speech.preview ? ['-t', '180'] : []), '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', audio],
          { windowsHide: true, signal });
        report('加载识别模型', null);
        const log = await new Promise<string>((resolve, reject) => {
          const child = execFile(speech.cli, ['-m', path.relative(stage, speech.modelPath), '-f', 'speech.wav', '-l', speech.language,
            '-osrt', '-of', 'result', '-pp', ...deviceArgs(speech.device),
            ...(speech.vad ? ['--vad', '-vm', path.relative(stage, speech.vadPath)] : [])],
            { cwd: stage, windowsHide: true, signal, maxBuffer: 16 * 1024 * 1024 },
            (error, _out, stderr) => error ? reject(new Error(stderr.trim().slice(-500) || error.message)) : resolve(stderr));
          child.stderr?.on('data', data => {
            const percent = /progress\s*=\s*(\d+)%/.exec(String(data));
            if (percent) report('识别对白', Math.min(99, Number(percent[1])));
          });
        });
        report('生成字幕', 99, undefined, verifyBackend(speech.device, log));
        original = path.join(stage, 'result.srt');
        if (speech.preview && output === 'original') {
          const { stdout } = await run(speech.tools.ffprobePath, [
            '-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', input,
          ], { windowsHide: true, signal, timeout: 30000 });
          const seconds = Number(stdout);
          if (seconds > 180) report('生成字幕', 99, Math.ceil((Date.now() - started) / 1000 * seconds / 180));
        }
      }
      const cues = parseSrt(await fs.readFile(original, 'utf8'));
      signal.throwIfAborted();
      if (speech) await fs.copyFile(original, source, constants.COPYFILE_EXCL);
      if (output === 'original') return;
      const results: string[] = [];
      for (let start = 0; start < cues.length; start += 25) {
        signal.throwIfAborted();
        report('翻译字幕', Math.floor(start * 100 / cues.length));
        const group = cues.slice(start, start + 25);
        const lines = await translate!(group.map(cue => cue.text), signal);
        group.forEach((cue, i) => {
          const translated = lines[i].replace(/\s*[\r\n]+\s*/g, ' ');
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
