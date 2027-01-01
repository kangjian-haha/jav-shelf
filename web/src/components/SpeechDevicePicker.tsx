import { useEffect, useState } from 'react';
import { Cpu, Download, Trash2 } from 'lucide-react';
import type { AiInfo, GpuBackend, PluginAction, SpeechDevice, SpeechHardware } from '../../../shared/plugins';
import { formatBytes } from '../api/client';
import { CustomSelect } from './CustomSelect';
import { aiError } from './AiSettings';
import { useConfirm } from './ConfirmDialog';

const key = 'shelf.javshelf.subtitle.device';
const labels = { auto: '自动选择', cuda: 'NVIDIA CUDA', vulkan: 'Vulkan', cpu: 'CPU' };
const backends = ['cuda', 'vulkan'] as const;

export function useSpeechDevice(ai: AiInfo, enabled = true) {
  const [device, setDevice] = useState<SpeechDevice>(() => (localStorage.getItem(key) ?? 'auto') as SpeechDevice);
  const [hardware, setHardware] = useState<SpeechHardware>();
  const [error, setError] = useState('');
  const hasModel = ai.models.some(item => item.installed);
  const { cuda, vulkan } = ai.accelerators;
  useEffect(() => {
    if (!enabled) return;
    let current = true;
    setHardware(undefined);
    setError('');
    window.javShelfDesktop!.plugins.gpuInfo().then(
      result => { if (current) setHardware(result); },
      err => { if (current) setError(aiError(err)); },
    );
    return () => { current = false; };
  }, [enabled, cuda.installed, vulkan.installed, hasModel]);

  const auto = hardware?.cuda ? 'cuda' : hardware?.vulkan ? 'vulkan' : 'cpu';
  const backend = device === 'auto' ? auto : device;
  const gpu = backend !== 'cpu' ? hardware?.[backend] : undefined;
  const card = hardware?.cards.find(c => gpu ? gpu.name.includes(c.name)
    : backend === 'cuda' ? /NVIDIA/i.test(c.name) : c.bytes > 0);
  const bytes = card?.bytes ?? 0;
  const suggested = backend === 'cpu' ? ai.suggestedModel : bytes >= 6 * 1024 ** 3 ? 'large-v3-turbo' : 'large-v3-turbo-q5_0';
  const ready = device === 'cpu' || (!!hardware && (backend === 'cpu' || !!gpu));

  const hint = (item: AiInfo['models'][number]) => {
    if (backend === 'cpu') return item.hint;
    if (item.id === 'large-v3') return '完整模型 · 显存占用较高，先试生成';
    if (item.id === 'large-v3-turbo') return 'GPU 加速 · 速度与识别效果均衡';
    if (item.id === 'large-v3-turbo-q5_0') return '量化模型 · 降低显存占用';
    if (item.id === 'small') return '小型模型 · 适合日常识别';
    return '轻量模型 · 适合快速试跑';
  };
  return { device, setDevice, hardware, error, backend, gpu, suggested, ready, hint };
}

interface Props {
  ai: AiInfo;
  selection: ReturnType<typeof useSpeechDevice>;
  settings?: boolean;
  busy: boolean;
  run: (action: PluginAction) => void;
}

export function SpeechDevicePicker({ ai, selection, settings, busy, run }: Props) {
  const confirm = useConfirm();
  const { device, setDevice, backend, gpu, hardware, error } = selection;
  const { cuda, vulkan } = ai.accelerators;
  const hasNvidia = hardware?.cards.some(c => /NVIDIA/i.test(c.name));
  const recommended = hasNvidia ? 'cuda' : 'vulkan';
  const showInstall = device === 'auto' && !gpu ? recommended : backend;
  const install = async (id: GpuBackend) => {
    if (id === 'vulkan') {
      const ok = await confirm({
        title: '安装社区构建的 Vulkan 运行库？',
        message: 'Vulkan 运行库由 Mark-Ohler 使用 whisper.cpp 源码构建，将从 GitHub 下载并校验可执行文件。',
        confirmLabel: '下载并安装',
        cancelLabel: '取消',
      });
      if (!ok) return;
    }
    run({ type: 'downloadModel', model: id });
  };

  return (
    <div className="ai-stack speech-device">
      <div className="plugin-row">
        <strong className="plugin-title"><Cpu size={16} /> {settings ? '默认计算设备' : '计算设备'}</strong>
        <CustomSelect<SpeechDevice> value={device} disabled={busy} menuMinWidth={265}
          options={[
            { value: 'auto', label: labels.auto, tag: '推荐' },
            ...backends.map(id => ({ value: id, label: labels[id], tag: !ai.accelerators[id].installed ? '未安装'
              : !hardware ? '检测中' : hardware[id] ? '可用' : '不可用' })),
            { value: 'cpu', label: labels.cpu },
          ]}
          onChange={next => {
            setDevice(next);
            if (settings) localStorage.setItem(key, next);
          }} />
      </div>
      <div className="ai-hardware">
        <strong>{selection.ready ? `当前选择 · ${backend === 'cuda' ? 'CUDA' : labels[backend]} · ${gpu?.name ?? ai.cpu}`
          : error || (!hardware ? '正在检测计算设备…' : `${labels[backend]} 暂不可用`)}</strong>
        {device === 'auto' && <span>自动模式按 CUDA、Vulkan、CPU 的顺序选择已安装且检测可用的设备。</span>}
        {settings && <>
          <span>处理器 · {ai.cpu} · {formatBytes(ai.ram)} 内存</span>
          {hardware?.cards.map(card => <span key={card.name}>显卡 · {card.name}{card.bytes > 0 && ' · ' + formatBytes(card.bytes) + ' 显存'}</span>)}
          {hardware?.cardError && <span>{hardware.cardError}</span>}
        </>}
        {hardware && backends.map(id => hardware.errors[id] && (settings || device === 'auto' || device === id) &&
          <span key={id}>{labels[id]} · {hardware.errors[id]}</span>)}
        {device === 'auto' && !gpu && hasNvidia && !cuda.installed && <span>检测到 NVIDIA 显卡，可按需安装 CUDA 运行库。首次启动可能需要较长时间。</span>}
        {!settings && !gpu && hardware && !hasNvidia && !vulkan.installed && device === 'auto' &&
          <span>支持 Vulkan 的显卡可安装 Vulkan 运行库。</span>}
      </div>
      {backends.map(id => {
        const asset = ai.accelerators[id];
        if (!settings && (asset.installed || id !== showInstall || !hardware)) return null;
        return (
          <div className="plugin-row" key={id}>
            <div><strong>{labels[id]}</strong>
              <p className="ai-note">{id === 'cuda' ? 'whisper.cpp 官方构建 · NVIDIA 显卡' : 'Mark-Ohler 社区构建 · 支持 Vulkan 的显卡'}</p>
            </div>
            {asset.installed ? <div className="plugin-actions">
              {hardware?.[id] && <span className="ai-success">已检测到设备</span>}
              <button type="button" className="btn btn-ghost btn-sm" disabled={busy}
                onClick={async () => {
                  const ok = await confirm({
                    title: `移除 ${labels[id]} 运行库？`,
                    message: '仅移除该 GPU 加速运行库，所有已下载的语音模型会被保留。',
                    confirmLabel: '移除运行库',
                    cancelLabel: '保留运行库',
                    tone: 'danger',
                  });
                  if (ok) run({ type: 'removeModel', model: id });
                }}>
                <Trash2 size={14} /> 移除 {id === 'cuda' ? 'CUDA' : 'Vulkan'}
              </button>
            </div> : <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => void install(id)}>
              <Download size={14} /> 安装 {id === 'cuda' ? 'CUDA' : 'Vulkan'} · {formatBytes(asset.size)}
            </button>}
          </div>
        );
      })}
    </div>
  );
}
