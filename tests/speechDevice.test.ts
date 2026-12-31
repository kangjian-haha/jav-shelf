import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { SpeechHardware } from '../shared/plugins';
import { deviceArgs, selectDevice, verifyBackend } from '../electron/speechDevice.js';
import { SpeechModels } from '../electron/speechModels.js';

const cpuOnly: SpeechHardware = { cards: [], errors: {} };
const vulkan = { index: 1, name: 'Discrete GPU' };
const cuda = { index: 0, name: 'NVIDIA GPU' };

describe('Whisper backend selection', () => {
  it('prioritizes available accelerators and keeps CPU mode explicit', () => {
    const both = { ...cpuOnly, cuda, vulkan };
    expect(selectDevice('auto', both)).toEqual({ backend: 'cuda', gpu: cuda });
    expect(selectDevice('auto', { ...cpuOnly, vulkan })).toEqual({ backend: 'vulkan', gpu: vulkan });
    expect(selectDevice('auto', cpuOnly)).toEqual({ backend: 'cpu' });
    expect(deviceArgs(selectDevice('cpu', both))).toEqual(['-ng']);
    expect(deviceArgs(selectDevice('cuda', both))).toEqual([]);
    expect(deviceArgs(selectDevice('vulkan', both))).toEqual(['-dev', '1']);
  });

  it('rejects unavailable and unknown devices instead of silently changing a manual choice', () => {
    expect(() => selectDevice('vulkan', { ...cpuOnly, cuda })).toThrow('安装');
    expect(() => selectDevice('cuda', { ...cpuOnly, errors: { cuda: '驱动异常' } })).toThrow('驱动异常');
    expect(() => selectDevice('other' as never, cpuOnly)).toThrow('未知');
  });

  it('verifies the model backend separately from the voice detector', () => {
    const log = 'whisper_backend_init_gpu: using Vulkan1 backend\r\nwhisper_backend_init_gpu: no GPU found';
    const choice = selectDevice('vulkan', { ...cpuOnly, vulkan });
    expect(verifyBackend(choice, log)).toBe('Vulkan · Discrete GPU');
    expect(() => verifyBackend(choice, log.replace('Vulkan1', 'Vulkan0'))).toThrow('未按预期启用');
    expect(() => verifyBackend(choice, 'use gpu = 1\nwhisper_model_load: CPU total size')).toThrow();
    const nvidia = selectDevice('cuda', { ...cpuOnly, cuda });
    expect(verifyBackend(nvidia, 'whisper_backend_init_gpu: using CUDA0 backend')).toContain('NVIDIA GPU');
  });

  it('verifies each on-demand runtime before extraction, leaving existing model files untouched', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'shelf-accelerator-'));
    try {
      fs.writeFileSync(path.join(root, 'small.bin'), 'existing');
      const speech = new SpeechModels(root, async () => new Response('bad archive'));
      for (const id of ['cuda', 'vulkan'] as const) {
        await expect(speech.install(id, new AbortController().signal, () => {})).rejects.toThrow('校验失败');
        expect(speech.info().accelerators[id].installed).toBe(false);
      }
      expect(fs.readdirSync(root)).toEqual(['small.bin']);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
