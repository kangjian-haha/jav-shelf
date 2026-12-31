import fs, { promises as files } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { GpuBackend, SpeechDevice, SpeechHardware } from '../shared/plugins';
import { detectCuda, detectVulkan, selectDevice } from './speechDevice';
import catalog from './speech-models.json';

const exec = promisify(execFile);
type Asset = typeof catalog.cli;

async function graphicsCards(): Promise<SpeechHardware['cards']> {
  const script = String.raw`[Console]::OutputEncoding = [Text.Encoding]::UTF8
$base = 'HKLM:\SYSTEM\CurrentControlSet\Control\Class\{4d36e968-e325-11ce-bfc1-08002be10318}'
Get-ItemProperty -Path "$base\????" | Where-Object { $_.MatchingDeviceId -like 'pci\*' } | ForEach-Object {
  [PSCustomObject]@{name=$_.DriverDesc; bytes=[long]$_.'HardwareInformation.qwMemorySize'} | ConvertTo-Json -Compress
}`;
  const powershell = path.join(process.env.SystemRoot!, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const { stdout } = await exec(powershell, ['-NoProfile', '-NonInteractive', '-Command', script],
    { windowsHide: true, timeout: 10000 });
  return stdout.split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line));
}

export class SpeechModels {
  private detected?: Promise<SpeechHardware>;
  private engineDir: string;
  private executable: string;
  private vad: string;

  constructor(private root: string, private request: (url: string, signal: AbortSignal) => Promise<Response>) {
    this.engineDir = path.join(root, catalog.cli.name);
    this.executable = path.join(this.engineDir, 'Release', 'whisper-cli.exe');
    this.vad = path.join(this.engineDir, 'silero.bin');
  }

  private entry(id: string) {
    const model = catalog.models.find(m => m.name === id);
    if (!model) throw new Error('未知的语音模型');
    return { model, file: path.join(this.root, model.name + '.bin') };
  }

  private gpuCli(backend: GpuBackend) {
    return path.join(this.root, catalog[backend].name, backend === 'cuda' ? 'Release' : '', 'whisper-cli.exe');
  }

  info() {
    return {
      accelerators: {
        cuda: { installed: fs.existsSync(this.gpuCli('cuda')), size: catalog.cuda.size },
        vulkan: { installed: fs.existsSync(this.gpuCli('vulkan')), size: catalog.vulkan.size },
      },
      engine: fs.existsSync(this.executable) && fs.existsSync(this.vad),
      models: catalog.models.map(({ name: id, size, hint }) => ({
        id, size, hint, installed: fs.existsSync(this.entry(id).file),
      })),
    };
  }

  hardware() {
    return this.detected ??= this.detectHardware();
  }

  async waitForDetection() {
    await this.detected;
  }

  private async detectHardware(): Promise<SpeechHardware> {
    const { accelerators, models } = this.info();
    const first = models.find(m => m.installed);
    const info: SpeechHardware = { cards: [], errors: {} };
    await Promise.all([
      graphicsCards().then(cards => { info.cards = cards; }, () => { info.cardError = '无法读取显卡型号和显存'; }),
      ...(['cuda', 'vulkan'] as const).map(async backend => {
        if (!accelerators[backend].installed) return;
        try {
          if (backend === 'cuda') info.cuda = await detectCuda(this.gpuCli(backend));
          else if (first) info.vulkan = await detectVulkan(this.gpuCli(backend), this.entry(first.id).file);
          else info.errors.vulkan = '下载任一语音模型后即可检测 Vulkan 设备';
        } catch (error) {
          info.errors[backend] = (error as Error).message;
        }
      }),
    ]);
    return info;
  }

  async resolve(id: string, requested: SpeechDevice) {
    const { file } = this.entry(id);
    if (!this.info().engine || !fs.existsSync(file)) throw new Error('请先下载所选模型和语音运行库');
    const device = requested === 'cpu' ? { backend: 'cpu' as const } : selectDevice(requested, await this.hardware());
    const cli = device.backend === 'cpu' ? this.executable : this.gpuCli(device.backend);
    return { modelPath: file, cli, vadPath: this.vad, device };
  }

  async remove(id: string) {
    if (id === 'engine' || id === 'cuda' || id === 'vulkan') {
      const dir = id === 'engine' ? this.engineDir : path.join(this.root, catalog[id].name);
      await files.rm(dir, { recursive: true });
    } else {
      await files.unlink(this.entry(id).file);
    }
    this.detected = undefined;
  }

  async install(id: string, signal: AbortSignal, progress: (text: string, percent: number) => void) {
    const gpu = id === 'cuda' || id === 'vulkan' ? id : null;
    const entry = gpu ? null : this.entry(id);
    await files.mkdir(this.root, { recursive: true });
    const stage = await files.mkdtemp(path.join(this.root, '.download-'));
    const download = async (asset: Asset, dest: string) => {
      const label = '正在下载 ' + asset.name;
      progress(label, 0);
      const response = await this.request(asset.url, AbortSignal.any([signal, AbortSignal.timeout(3600000)]));
      if (!response.ok || !response.body) throw new Error(`${asset.name} 下载失败（HTTP ${response.status}）`);
      let total = 0;
      let lastPercent = 0;
      const hash = createHash('sha256');
      const handle = await files.open(dest, 'wx');
      try {
        const reader = response.body.getReader();
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          total += value.length;
          if (total > asset.size) throw new Error('下载超出文件标注大小');
          hash.update(value);
          await handle.writeFile(value);
          const percent = Math.floor(total * 100 / asset.size);
          if (percent !== lastPercent) {
            lastPercent = percent;
            progress(label, percent);
          }
        }
      } finally {
        await handle.close();
      }
      if (total !== asset.size || hash.digest('hex') !== asset.sha256) throw new Error(asset.name + ' 校验失败');
    };
    try {
      if (gpu || !this.info().engine) {
        const asset = gpu ? catalog[gpu] : catalog.cli;
        const zip = path.join(stage, 'whisper.zip');
        const engine = path.join(stage, 'engine');
        const cli = gpu === 'vulkan' ? 'whisper-cli.exe' : 'Release/whisper-cli.exe';
        const filesToExtract = gpu === 'vulkan' ? [cli, 'LICENSE-whisper.cpp.txt', 'BUILD.txt'] : [cli, 'Release/*.dll'];
        await files.mkdir(engine);
        await download(asset, zip);
        if (!gpu) await download(catalog.vad, path.join(engine, 'silero.bin'));
        progress('解压并检测 ' + asset.name, 100);
        await exec(path.join(process.env.SystemRoot!, 'System32', 'tar.exe'), [
          '-xf', zip, '-C', engine, ...filesToExtract,
        ], { windowsHide: true, timeout: 120000, signal });
        await exec(path.join(engine, cli), ['--help'], { windowsHide: true, timeout: 30000, signal });
        signal.throwIfAborted();
        await files.rename(engine, path.join(this.root, asset.name));
      }
      if (!entry) return;
      const { model, file } = entry;
      if (!fs.existsSync(file)) {
        const temp = path.join(stage, 'model.bin');
        await download(model, temp);
        signal.throwIfAborted();
        await files.rename(temp, file);
      }
    } finally {
      this.detected = undefined;
      await files.rm(stage, { recursive: true, force: true });
    }
  }
}
