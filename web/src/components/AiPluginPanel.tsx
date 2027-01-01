import { useState } from 'react';
import { Languages, Mic, Play, Plus } from 'lucide-react';
import type { PluginAction, PluginState, ServiceChoice, SpeechOptions, SubtitleOutput } from '../../../shared/plugins';
import { formatBytes } from '../api/client';
import type { MovieFileRecord } from '../types';
import { SpeechDevicePicker, useSpeechDevice } from './SpeechDevicePicker';
import { CustomSelect } from './CustomSelect';
import { aiError, defaultService, providers, ServicePicker } from './AiSettings';
import { useConfirm } from './ConfirmDialog';

interface Props {
  state: PluginState;
  file?: MovieFileRecord;
  recognize: boolean;
  run: (action: PluginAction) => void;
  onQueued: () => void;
}

export function AiPluginPanel({ state, file, recognize, run, onQueued }: Props) {
  const confirm = useConfirm();
  const ai = state.ai!;
  const [choice, setChoice] = useState<ServiceChoice | undefined>(() => defaultService(ai));
  const selection = useSpeechDevice(ai, recognize);
  const [choiceModel, setModel] = useState<string>();
  const model = choiceModel ?? ai.models.find(m => m.installed && m.id === selection.suggested)?.id ??
    ai.models.find(m => m.installed)?.id ?? selection.suggested;
  const [language, setLanguage] = useState<SpeechOptions['language']>('ja');
  const [vad, setVad] = useState(true);
  const [besideSource, setBesideSource] = useState(true);
  const [output, setOutput] = useState<SubtitleOutput>(recognize ? 'original' : 'chinese');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const selected = ai.models.find(m => m.id === model)!;
  const translation = state.installed.some(p => p.page.type === 'ai.translate' && p.enabled && !p.removing);
  const translating = output !== 'original';
  const canSubmit = !busy && !state.operation && (!translating || (translation && choice)) &&
    (!recognize || (selection.ready && ai.engine && selected.installed && state.activeRuntime));

  async function submit(preview: boolean) {
    if (translating && choice) {
      const ok = await confirm({
        title: `发送到 ${providers[choice.provider].name} 翻译字幕？`,
        message: `将仅发送字幕文本给 ${choice.model}，不会上传音视频文件。使用在线服务可能产生费用。`,
        confirmLabel: '发送并翻译',
        cancelLabel: '取消',
      });
      if (!ok) return;
    }
    setBusy(true);
    setError('');
    try {
      const queued = await window.javShelfDesktop!.plugins.run({
        type: 'subtitles', speech: recognize ? { model, device: selection.device, language, vad, preview } : undefined,
        fileId: file?.id, output, service: translating ? choice : undefined, besideSource,
      });
      if (queued) onQueued();
    } catch (err) {
      setError(aiError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel-card ai-stack">
      {recognize ? <>
        <h2 className="plugin-title"><Mic size={18} /> 本地语音识别</h2>
        <SpeechDevicePicker ai={ai} selection={selection} run={run} busy={busy || Boolean(state.operation)} />
        <div className="ai-grid">
          <div>Whisper 模型
            <CustomSelect value={model} onChange={setModel} menuMinWidth={410}
              options={ai.models.map(m => ({
                value: m.id, label: m.id, badge: formatBytes(m.size),
                tag: [selection.hint(m).split(' · ')[0], m.id === selection.suggested && '建议先试', m.installed && '已下载'].filter(Boolean).join(' · '),
              }))} />
          </div>
          <div>原声语言
            <CustomSelect<SpeechOptions['language']> value={language} onChange={setLanguage}
              options={[{ value: 'ja', label: '日语' }, { value: 'auto', label: '自动识别' }, { value: 'en', label: '英语' }, { value: 'zh', label: '中文' }]} />
          </div>
        </div>
        <div className="plugin-row ai-hardware">
          <div><strong>{selection.hint(selected)}</strong><p>模型大小 · {formatBytes(selected.size)} · 各后端共用</p></div>
          {(!ai.engine || !selected.installed) && (
            <button type="button" className="btn btn-secondary btn-sm" disabled={Boolean(state.operation)}
              onClick={() => run({ type: 'downloadModel', model })}>
              {selected.installed ? '安装识别程序' : '下载模型 · ' + formatBytes(selected.size)}
            </button>
          )}
        </div>
        <label className="ai-check"><input type="checkbox" checked={vad} onChange={e => setVad(e.target.checked)} /> 人声检测 · 跳过非语音片段</label>
        <p>试生成只处理前 3 分钟，文件名会包含 .preview。识别在本机执行，原文字幕始终保留。</p>
      </> : <>
        <h2 className="plugin-title"><Languages size={18} /> 翻译已有字幕</h2>
        <p>可选择多个 UTF-8 SRT 文件。仅翻译文本，保留原时间轴。影片标题与简介可在影片详情中翻译，批量翻译请到「全部影片」中多选。</p>
      </>}
      <div className="ai-grid">
        <div>字幕输出
          <CustomSelect<SubtitleOutput> value={output} onChange={setOutput} options={[
            ...(recognize ? [{ value: 'original' as const, label: '仅原文 SRT' }] : []),
            { value: 'chinese', label: '简体中文 SRT' }, { value: 'bilingual', label: '中外双语 SRT' },
          ]} />
        </div>
        <div>保存位置
          <CustomSelect value={besideSource ? 'beside' : 'other'} onChange={v => setBesideSource(v === 'beside')}
            options={[{ value: 'beside', label: '原文件所在目录' }, { value: 'other', label: '提交时另选目录' }]} />
        </div>
      </div>
      {translating && (translation ? <ServicePicker ai={ai} value={choice} onChange={setChoice} />
        : <p>请先在插件中心安装并启用「AI 翻译」。</p>)}
      <p>保留原视频和已有字幕。同名输出已存在时会停止并提示。</p>
      {error && <div role="alert" className="plugin-error">{error}</div>}
      <div className="plugin-actions ai-end">
        {recognize && <button className="btn btn-secondary" disabled={!canSubmit} onClick={() => void submit(true)}>
          <Play size={15} /> 试生成 3 分钟
        </button>}
        <button className="btn btn-primary" disabled={!canSubmit} onClick={() => void submit(false)}>
          <Plus size={15} /> {file ? '加入队列' : recognize ? '选择视频并加入队列' : '选择字幕并加入队列'}
        </button>
      </div>
    </section>
  );
}
