import { execFile, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, promises as fs } from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { promisify } from 'node:util';
import type { MediaTools, PluginIdentity, VideoJob, VideoOptions } from '../shared/plugins';

const run = promisify(execFile);

export function conversion(options: VideoOptions) {
  const { mode, container, height, fps, quality, hardware } = options;
  if (mode === 'audio') return { suffix: 'audio.m4a', args: ['-map', '0:a:0', '-c:a', 'aac', '-b:a', '192k'] };
  if (mode === 'subtitle') return { suffix: 'sub.srt', args: ['-map', '0:s:0', '-c:s', 'srt'] };
  if (!['mp4', 'mkv'].includes(container)) throw new Error('不支持的输出格式');
  const args = ['-map', '0:v:0', '-map', '0:a:0?'];
  if (mode === 'copy') return { suffix: `remux.${container}`, args: [...args, '-c', 'copy'] };
  if (!['h264', 'hevc'].includes(mode) || !['cpu', 'nvenc', 'qsv', 'amf'].includes(hardware)
    || ![0, 2160, 1080, 720, 480].includes(height) || ![18, 23, 28].includes(quality)
    || ![0, 15, 23.976, 24, 25, 29.97, 30, 48, 50, 59.94, 60, 120].includes(fps)) {
    throw new Error('不支持的转码参数');
  }
  const filters: string[] = [];
  if (height === 2160) {
    // Fit landscape and portrait UHD without enlarging smaller sources.
    filters.push("scale=w='min(iw,if(gte(iw,ih),3840,2160))':h='min(ih,if(gte(iw,ih),2160,3840))':force_original_aspect_ratio=decrease:force_divisible_by=2");
  } else if (height) {
    filters.push(`scale=-2:min(ih\\,${height})`);
  }
  if (fps) {
    const ntsc: Record<number, string> = { 23.976: '24000/1001', 29.97: '30000/1001', 59.94: '60000/1001' };
    filters.push(`fps=${ntsc[fps] ?? fps}`);
  }
  if (filters.length) args.push('-vf', filters.join(','));
  if (hardware === 'cpu') {
    args.push('-c:v', mode === 'h264' ? 'libx264' : 'libx265', '-crf', String(quality), '-preset', 'fast');
  } else {
    args.push('-c:v', `${mode}_${hardware}`);
    if (hardware === 'nvenc') args.push('-rc', 'vbr', '-cq', String(quality), '-b:v', '0');
    if (hardware === 'qsv') args.push('-global_quality', String(quality));
    if (hardware === 'amf') args.push('-rc', 'cqp', '-qp_i', String(quality), '-qp_p', String(quality));
  }
  args.push('-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '160k');
  if (mode === 'hevc' && container === 'mp4') {
    args.push('-tag:v', 'hvc1', '-profile:v', 'main', '-profile:a', 'aac_low', '-ac', '2', '-ar', '48000');
  }
  if (container === 'mp4') args.push('-movflags', '+faststart');
  const size = height === 2160 ? '-max2160p' : height ? `-${height}p` : '';
  return { suffix: `${mode}${size}${fps ? `-${fps}fps` : ''}.${container}`, args };
}

export type JobRunner = (signal: AbortSignal, report: (stage: string, percent: number | null, estimateSec?: number, device?: string) => void) => Promise<void>;
type Task = VideoJob & { execute: JobRunner };
type Owner = Pick<PluginIdentity, 'id' | 'name'>;

export class VideoQueue {
  private tasks: Task[] = [];
  private worker?: Promise<void>;
  private current?: AbortController;

  constructor(private readonly changed: () => void) {}

  get jobs(): VideoJob[] {
    return this.tasks.map(({ execute, ...job }) => job);
  }

  get busy() {
    return this.tasks.some((t) => t.status === 'running' || t.status === 'queued');
  }

  enqueue(owner: Owner, tools: MediaTools, inputs: string[], directory: string | null, options: VideoOptions) {
    const { args, suffix } = conversion(options);
    for (const input of inputs) {
      const output = path.join(directory ?? path.dirname(input), `${path.parse(input).name}.${suffix}`);
      this.add(owner, input, output, (signal, report) => this.convert(tools, input, output, args, signal, report));
    }
  }

  add(owner: Owner, input: string, output: string, execute: JobRunner, requires: string[] = []) {
    this.tasks.push({ id: randomUUID(), pluginId: owner.id, pluginName: owner.name, input,
      output, status: 'queued', progress: null, execute, requires });
    this.changed();
    if (!this.worker) this.worker = this.process();
  }

  cancel(id: string) {
    const task = this.tasks.find((item) => item.id === id);
    if (task?.status === 'running') this.current!.abort();
    if (task?.status === 'queued') task.status = 'cancelled';
    this.changed();
  }

  clear() {
    this.tasks = this.tasks.filter((task) => task.status === 'queued' || task.status === 'running');
    this.changed();
  }

  async stop() {
    for (const task of this.tasks) if (task.status === 'queued') task.status = 'cancelled';
    this.current?.abort();
    await this.worker;
  }

  private async process() {
    while (true) {
      const task = this.tasks.find((t) => t.status === 'queued');
      if (!task) break;
      this.current = new AbortController();
      const { signal } = this.current;
      task.status = 'running';
      this.changed();
      try {
        const started = Date.now();
        await task.execute(signal, (stage, progress, estimateSec, device) => {
          task.stage = stage;
          task.progress = progress;
          task.estimateSec = estimateSec;
          if (device) task.device = device;
          this.changed();
        });
        task.elapsedSec = Math.max(1, Math.round((Date.now() - started) / 1000));
        task.status = 'completed';
        task.progress = 100;
      } catch (error) {
        task.status = signal.aborted ? 'cancelled' : 'failed';
        if (!signal.aborted) {
          task.error = (error as Error).message;
        }
      }
      task.stage = undefined;
      this.changed();
    }
    this.current = undefined;
    this.worker = undefined;
  }

  private async convert(tools: MediaTools, input: string, target: string, args: string[], signal: AbortSignal, report: Parameters<JobRunner>[1]) {
    const conflict = '目标文件已存在，请选择其他目录或移走已有文件。';
    if (existsSync(target)) throw new Error(conflict);
    const { stdout } = await run(tools.ffprobePath, [
      '-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', input,
    ], { windowsHide: true, timeout: 30000, signal });
    const duration = Number(stdout.trim());
    // Keep incomplete files outside the scanner's view. Publish only after a successful exit.
    const stage = await fs.mkdtemp(path.join(path.dirname(target), '.jav-shelf-'));
    const output = path.join(stage, path.basename(target));
    try {
      signal.throwIfAborted();
      await new Promise<void>((resolve, reject) => {
        const child = spawn(tools.ffmpegPath, [
          '-nostdin', '-hide_banner', '-loglevel', 'error', '-n', '-progress', 'pipe:1', '-nostats',
          '-i', input, ...args, output,
        ], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
        const kill = () => child.kill();
        signal.addEventListener('abort', kill, { once: true });
        let stderr = '';
        child.stderr.setEncoding('utf8').on('data', (text) => { stderr = (stderr + text).slice(-1500); });
        createInterface({ input: child.stdout }).on('line', (line) => {
          if (!line.startsWith('out_time_us=') || !(duration > 0)) return;
          const elapsed = Number(line.slice(12));
          if (!Number.isFinite(elapsed)) return;
          report('处理中', Math.max(0, Math.min(99, Math.floor(elapsed / (duration * 10000)))));
        });
        child.on('error', reject);
        child.on('close', (code) => {
          signal.removeEventListener('abort', kill);
          if (code === 0) resolve();
          else if (stderr.includes('matches no streams') && args.includes('0:s:0')) reject(new Error('视频中没有可提取的内嵌字幕。'));
          else if (stderr.includes('matches no streams') && args.includes('0:a:0')) reject(new Error('视频中没有可提取的音频。'));
          else reject(new Error(stderr.trim() || `FFmpeg 已退出（${code}）`));
        });
      });
      signal.throwIfAborted();
      // Exclusive creation reserves the name even when two jobs target the same folder.
      const reservation = await fs.open(target, 'wx').catch((err) => {
        if (err.code === 'EEXIST') throw new Error(conflict);
        throw err;
      });
      await reservation.close();
      try {
        await fs.rename(output, target);
      } catch (error) {
        await fs.unlink(target);
        throw error;
      }
    } finally {
      await fs.rm(stage, { recursive: true, force: true });
    }
  }
}
