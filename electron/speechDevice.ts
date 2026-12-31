import { execFile, spawn } from 'node:child_process';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { promisify } from 'node:util';
import type { GpuBackend, GpuDevice, SpeechDevice, SpeechHardware } from '../shared/plugins';

export type InferenceDevice = { backend: 'cpu' } | { backend: GpuBackend; gpu: GpuDevice };

export function selectDevice(request: SpeechDevice, hardware: SpeechHardware): InferenceDevice {
  const backend = request === 'auto' ? (hardware.cuda ? 'cuda' : hardware.vulkan ? 'vulkan' : 'cpu') : request;
  if (backend === 'cpu') return { backend };
  if (backend !== 'cuda' && backend !== 'vulkan') throw new Error('未知的语音识别设备');
  const gpu = hardware[backend];
  if (!gpu) throw new Error(hardware.errors[backend] || '请先在 AI 字幕设置中安装所选 GPU 运行库');
  return { backend, gpu };
}

export async function detectCuda(cli: string): Promise<GpuDevice> {
  const { stderr } = await promisify(execFile)(cli, ['--help'], { windowsHide: true, timeout: 20000 });
  const device = /Device 0: (.+?), compute capability/.exec(stderr);
  if (!device) throw new Error('未检测到可用的 NVIDIA CUDA 设备，请检查驱动。');
  return { index: 0, name: device[1] };
}

// The Vulkan CLI lists adapters before loading the model. Stop the probe once the list is complete.
export function detectVulkan(cli: string, model: string): Promise<GpuDevice> {
  return new Promise((resolve, reject) => {
    const child = spawn(cli, ['-m', path.basename(model), '-f', '-'], {
      cwd: path.dirname(model), windowsHide: true, timeout: 20000,
    });
    const lines = createInterface({ input: child.stderr });
    let count = 0;
    const devices: (GpuDevice & { shared: boolean })[] = [];
    lines.on('line', line => {
      const found = /ggml_vulkan: Found (\d+) Vulkan devices/.exec(line);
      if (found) count = Number(found[1]);
      const entry = /ggml_vulkan: (\d+) = (.+?) \| uma: ([01])/.exec(line);
      if (entry) devices.push({ index: Number(entry[1]), name: entry[2], shared: entry[3] === '1' });
      if ((count && devices.length === count) || line.includes('whisper_model_load:')) {
        lines.close();
        child.kill();
      }
    });
    child.on('error', reject);
    child.on('close', () => {
      const gpu = devices.find(d => !d.shared) ?? devices[0];
      if (!gpu || devices.length !== count) {
        reject(new Error('未检测到可用的 Vulkan 设备，请检查显卡驱动。'));
        return;
      }
      resolve({ index: gpu.index, name: gpu.name });
    });
  });
}

export function deviceArgs(device: InferenceDevice): string[] {
  if (device.backend === 'cpu') return ['-ng'];
  if (device.backend === 'vulkan') return ['-dev', String(device.gpu.index)];
  return [];
}

export function verifyBackend(device: InferenceDevice, log: string) {
  if (device.backend === 'cpu') return 'CPU';
  const name = device.backend === 'cuda' ? 'CUDA' : 'Vulkan';
  const actual = /whisper_backend_init_gpu: using (\w+) backend/.exec(log)?.[1];
  if (actual !== name + device.gpu.index) {
    throw new Error(name + ' 未按预期启用。请检查驱动或手动选择 CPU。');
  }
  return name + ' · ' + device.gpu.name;
}
