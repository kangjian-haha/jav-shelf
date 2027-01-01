import { useState } from 'react';
import { Check, Clapperboard, Download, Languages, Mic, Trash2 } from 'lucide-react';
import type { InstalledPlugin, PluginAction, PluginState, VideoOptions } from '../../../shared/plugins';
import { formatBytes } from '../api/client';
import { CustomSelect } from './CustomSelect';
import { aiError } from './AiSettings';
import { useConfirm } from './ConfirmDialog';
import { SpeechDevicePicker, useSpeechDevice } from './SpeechDevicePicker';

export const modeLabels: Record<VideoOptions['mode'], string> = {
  h264: 'H.264 转码', hevc: 'H.265 转码', copy: '仅转封装', audio: '提取音频 · M4A', subtitle: '提取字幕 · SRT',
};

export const pluginSettings = {
  'ai.subtitle': { icon: Mic, keywords: '语音识别 Whisper Silero 本地语音模型 下载 人声检测 CPU GPU CUDA Vulkan 计算设备 显卡 显存 硬件' },
  'ai.translate': { icon: Languages, keywords: '翻译 中文 译文 双语 原文 标题 简介 显示' },
  'media.export': { icon: Clapperboard, keywords: '转码 默认处理方式 保存位置 输出目录 格式' },
};

type ExportPage = Extract<InstalledPlugin['page'], { type: 'media.export' }>;

export function exportDefaults(id: string, page: ExportPage) {
  const selected = localStorage.getItem(`shelf.${id}.mode`);
  return {
    mode: page.modes.find(mode => mode === selected) ?? page.defaultMode,
    besideSource: localStorage.getItem(`shelf.${id}.output`) !== 'other',
  };
}

function ExportSettings({ id, page }: { id: string; page: ExportPage }) {
  const [defaults, setDefaults] = useState(() => exportDefaults(id, page));
  return (
    <section className="panel-card ai-stack">
      <h3>新建任务的默认值</h3>
      <div className="ai-grid">
        <div>处理方式
          <CustomSelect value={defaults.mode} options={page.modes.map(mode => ({ value: mode, label: modeLabels[mode] }))}
            onChange={mode => {
              localStorage.setItem(`shelf.${id}.mode`, mode);
              setDefaults({ ...defaults, mode });
            }} />
        </div>
        <div>保存位置
          <CustomSelect value={defaults.besideSource ? 'beside' : 'other'}
            options={[{ value: 'beside', label: '原视频所在目录' }, { value: 'other', label: '提交时另选目录' }]}
            onChange={value => {
              localStorage.setItem(`shelf.${id}.output`, value);
              setDefaults({ ...defaults, besideSource: value === 'beside' });
            }} />
        </div>
      </div>
      <p className="ai-note">更改后自动保存。下次打开该插件时生效，单次任务仍可单独调整。</p>
    </section>
  );
}

function TranslationSettings({ onServices }: { onServices: () => void }) {
  const [display, setDisplay] = useState(() => localStorage.getItem('shelf.translationDisplay') || 'zh');
  return (
    <section className="panel-card ai-stack">
      <div className="plugin-row">
        <h3>已翻译影片的默认显示方式</h3>
        <CustomSelect value={display} onChange={v => { setDisplay(v); localStorage.setItem('shelf.translationDisplay', v); }}
          options={[{ value: 'zh', label: '中文优先' }, { value: 'original', label: '原文优先' }, { value: 'both', label: '双语显示' }]} />
      </div>
      <p className="ai-note">自动保存到本机，适用于首页、影片列表和详情页。影片原文和已保存的译文都会保留。</p>
      <div className="plugin-row ai-model">
        <span>翻译服务与 API Key 由主程序统一管理。</span>
        <button type="button" className="btn btn-secondary btn-sm" onClick={onServices}>配置 AI 服务</button>
      </div>
    </section>
  );
}

function SubtitleSettings({ state, onNotify }: { state: PluginState; onNotify: (msg: string) => void }) {
  const confirm = useConfirm();
  const bridge = window.javShelfDesktop!.plugins;
  const selection = useSpeechDevice(state.ai!);
  const run = (action: PluginAction) => void bridge.run(action).catch(err => onNotify(aiError(err)));
  const ai = state.ai!;
  const busy = !!state.operation || state.jobs.some(j => j.pluginId === 'javshelf.subtitle' && ['queued', 'running'].includes(j.status));
  return (
    <section className="panel-card ai-stack">
      <div className="plugin-row">
        <h3>本地语音模型</h3>
        <span className="ai-note">{ai.models.filter(m => m.installed).length} / {ai.models.length} 已下载</span>
      </div>
      {state.operation && <div className="plugin-row" role="status">
        <span>{state.operation.label} {state.operation.progress !== null && state.operation.progress + '%'}</span>
        {state.operation.progress !== null && <button type="button" className="btn btn-ghost btn-sm" onClick={() => run({ type: 'cancelInstall' })}>{state.operation.moving ? '取消迁移' : '取消下载'}</button>}
      </div>}
      <SpeechDevicePicker ai={ai} selection={selection} run={run} settings busy={busy} />
      <p className="ai-note">各计算设备共用已下载的模型。首次下载模型另含约 4.6 MB 的 CPU 基础程序和人声检测组件。建议先用 3 分钟片段测试。</p>
      {ai.models.map(item => (
        <div className="plugin-row ai-model" key={item.id}>
          <div><strong>Whisper {item.id}</strong> · {formatBytes(item.size)} {item.id === selection.suggested && <span className="plugin-status completed">建议先试</span>}<p className="ai-note">{selection.hint(item)}</p></div>
          <div className="plugin-actions">
            {item.installed && <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={async () => {
              const ok = await confirm({
                title: `移除本地模型「Whisper ${item.id}」？`,
                message: '已生成的字幕文件会保留，之后可随时重新下载该模型。',
                confirmLabel: '移除模型',
                cancelLabel: '保留模型',
                tone: 'danger',
              });
              if (ok) run({ type: 'removeModel', model: item.id });
            }}><Trash2 size={14} /> 移除模型</button>}
            {item.installed && ai.engine ? <span className="ai-success"><Check size={14} /> 已就绪</span> :
              <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => run({ type: 'downloadModel', model: item.id })}>
                <Download size={14} /> {item.installed ? '安装识别程序' : '下载模型'}
              </button>}
          </div>
        </div>
      ))}
      {ai.engine && <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={async () => {
        const ok = await confirm({
          title: '移除基础语音识别程序？',
          message: '移除基础程序和人声检测组件后，所有设备都需要重新安装基础程序才能识别。已下载的模型和字幕会保留。',
          confirmLabel: '移除程序',
          cancelLabel: '保留程序',
          tone: 'danger',
        });
        if (ok) run({ type: 'removeModel', model: 'engine' });
      }}>移除基础识别程序</button>}
    </section>
  );
}

export function PluginSettings({ plugin, state, onServices, onNotify }: {
  plugin: InstalledPlugin;
  state: PluginState;
  onServices: () => void;
  onNotify: (msg: string) => void;
}) {
  switch (plugin.page.type) {
    case 'ai.subtitle': return <SubtitleSettings state={state} onNotify={onNotify} />;
    case 'ai.translate': return <TranslationSettings onServices={onServices} />;
    case 'media.export': return <ExportSettings id={plugin.id} page={plugin.page} />;
  }
}
