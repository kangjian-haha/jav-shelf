import { useState } from 'react';
import { Check, Cpu, FolderOpen, Globe, Languages, Mic, Play, Plus, RefreshCw, Sparkles, X } from 'lucide-react';
import type { PluginAction, PluginState, ServiceChoice, SpeechDevice, SpeechEngine, SpeechOptions, SubtitleOutput, WhisperXMirror } from '../../../shared/plugins';
import { formatBytes } from '../api/client';
import type { MovieFileRecord } from '../types';
import { SpeechDevicePicker, useSpeechDevice } from './SpeechDevicePicker';
import { CustomSelect } from './CustomSelect';
import { aiError, defaultService, providers, ServicePicker } from './AiSettings';
import { useConfirm } from './ConfirmDialog';
import { subtitleDefaults } from './PluginSettings';

const ENGINE_STORAGE_KEY = 'shelf.javshelf.subtitle.engine';
const WX_MODEL_STORAGE_KEY = 'shelf.javshelf.subtitle.whisperx.model';
const WX_DEVICE_STORAGE_KEY = 'shelf.javshelf.subtitle.whisperx.device';
const WX_MIRROR_STORAGE_KEY = 'shelf.javshelf.subtitle.whisperx.mirror';

const WHISPERX_MODELS = [
  { value: 'large-v3-turbo', label: 'large-v3-turbo', tag: '推荐 · 速度与日语精度均衡' },
  { value: 'large-v3', label: 'large-v3', tag: '高精度 · 建议 6GB+ 显存' },
  { value: 'medium', label: 'medium', tag: '中等模型 · 4GB 显存友好' },
  { value: 'small', label: 'small', tag: '轻量模型 · 低显存/CPU 可试' },
  { value: 'base', label: 'base', tag: '快速试跑' },
  { value: 'tiny', label: 'tiny', tag: '入门测试' },
];

interface Props {
  state: PluginState;
  file?: MovieFileRecord;
  inputPaths?: string[];
  recognize: boolean;
  run: (action: PluginAction) => void;
  onQueued: () => void;
}

export function AiPluginPanel({ state, file, inputPaths, recognize, run, onQueued }: Props) {
  const confirm = useConfirm();
  const ai = state.ai!;
  const [choice, setChoice] = useState<ServiceChoice | undefined>(() => defaultService(ai));
  const [engine, setEngine] = useState<SpeechEngine>(() => {
    const saved = localStorage.getItem(ENGINE_STORAGE_KEY);
    if (saved === 'whisperx' || saved === 'whisper.cpp') return saved;
    return 'whisper.cpp';
  });
  const isWhisperX = engine === 'whisperx';
  const selection = useSpeechDevice(ai, recognize && !isWhisperX);
  const [choiceModel, setModel] = useState<string>();
  const model = choiceModel ?? ai.models.find(m => m.installed && m.id === selection.suggested)?.id ??
    ai.models.find(m => m.installed)?.id ?? selection.suggested;
  const [wxModel, setWxModel] = useState<string>(() => localStorage.getItem(WX_MODEL_STORAGE_KEY) || 'large-v3-turbo');
  const [wxDevice, setWxDevice] = useState<SpeechDevice>(() => {
    const saved = localStorage.getItem(WX_DEVICE_STORAGE_KEY);
    return saved === 'cuda' || saved === 'cpu' ? saved : 'auto';
  });
  const [wxMirror, setWxMirror] = useState<WhisperXMirror>(() => (
    localStorage.getItem(WX_MIRROR_STORAGE_KEY) === 'official' ? 'official' : 'mirror'
  ));
  const savedDefaults = subtitleDefaults();
  const [language, setLanguage] = useState<SpeechOptions['language']>(() => savedDefaults.language);
  const [vad, setVad] = useState(true);
  const [besideSource, setBesideSource] = useState(() => savedDefaults.besideSource);
  const [outputDir, setOutputDir] = useState('');
  const [output, setOutput] = useState<SubtitleOutput>(() => (
    recognize ? savedDefaults.output : (savedDefaults.output === 'original' ? 'chinese' : savedDefaults.output)
  ));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const selected = ai.models.find(m => m.id === model)!;
  const wx = ai.whisperx;
  const translation = state.installed.some(p => p.page.type === 'ai.translate' && p.enabled && !p.removing);
  const translating = output !== 'original';
  const engineReady = isWhisperX
    ? Boolean(wx?.available)
    : Boolean(selection.ready && ai.engine && selected.installed);
  const canSubmit = !busy && !state.operation && (!translating || (translation && choice)) &&
    (!recognize || (engineReady && state.activeRuntime));

  const switchEngine = (next: SpeechEngine) => {
    setEngine(next);
    localStorage.setItem(ENGINE_STORAGE_KEY, next);
    setError('');
  };

  async function submit(preview: boolean) {
    if (translating && choice) {
      const free = Boolean(providers[choice.provider]?.free);
      const ok = await confirm({
        title: `发送到 ${providers[choice.provider].name} 翻译字幕？`,
        message: free
          ? '将仅发送字幕文本至免费在线翻译服务，不会上传音视频文件，不产生调用费用。'
          : `将仅发送字幕文本给 ${choice.model}，不会上传音视频文件。使用在线服务可能产生费用。`,
        confirmLabel: '发送并翻译',
        cancelLabel: '取消',
      });
      if (!ok) return;
    }
    setBusy(true);
    setError('');
    try {
      const cleanedOutputDir = outputDir.trim().replace(/^["']|["']$/g, '');
      const speechPayload: SpeechOptions | undefined = recognize
        ? isWhisperX
          ? { engine: 'whisperx', model: wxModel, device: wxDevice, language, vad: true, preview, mirror: wxMirror }
          : { engine: 'whisper.cpp', model, device: selection.device, language, vad, preview }
        : undefined;
      const queued = await window.javShelfDesktop!.plugins.run({
        type: 'subtitles',
        speech: speechPayload,
        fileId: file?.id,
        inputPaths: file ? undefined : inputPaths,
        output,
        service: translating ? choice : undefined,
        besideSource,
        outputDir: besideSource ? undefined : cleanedOutputDir || undefined,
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
        <div className="plugin-row">
          <h2 className="plugin-title"><Mic size={18} /> 本地语音识别</h2>
          <CustomSelect<SpeechEngine>
            value={engine}
            disabled={busy || Boolean(state.operation)}
            menuMinWidth={300}
            onChange={switchEngine}
            options={[
              {
                value: 'whisper.cpp',
                label: 'whisper.cpp',
                tag: ai.engine ? '内置 · 已就绪' : '内置 · 需下载模型',
              },
              {
                value: 'whisperx',
                label: 'WhisperX',
                tag: wx?.available ? '逐词对齐 · 已就绪' : '逐词对齐 · 需配置',
              },
            ]}
          />
        </div>

        {isWhisperX ? (
          <>
            <div className="plugin-row ai-hardware">
              <div>
                <strong className="plugin-title">
                  <Sparkles size={15} />
                  {wx?.available
                    ? `WhisperX 已就绪（${
                        wx.source === 'managed'
                          ? `托管 · ${wx.variant === 'cuda' ? 'CUDA 版' : 'CPU 版'}`
                          : wx.viaPython ? 'python -m whisperx' : 'CLI'
                      }）`
                    : '未安装 WhisperX 运行环境'}
                </strong>
                <p className="mono" title={wx?.executablePath || wx?.cacheDir}>
                  {wx?.available
                    ? wx.executablePath
                    : wx?.error || '无需预先安装 Python，可直接点击右侧一键下载托管环境（自动隔离在插件目录内）。'}
                </p>
              </div>
              <div className="plugin-actions">
                {wx?.available ? (
                  <>
                    <span className="ai-success"><Check size={14} /> 可用</span>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={busy || Boolean(state.operation)}
                      onClick={() => run({ type: 'pickWhisperXPath' })}
                    >
                      <FolderOpen size={14} /> 更换程序
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      disabled={busy || Boolean(state.operation)}
                      onClick={() => run({ type: 'detectWhisperX' })}
                    >
                      <RefreshCw size={14} /> 检测
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={busy || Boolean(state.operation)}
                      onClick={() => run({ type: 'installWhisperX', variant: 'cuda', mirror: wxMirror })}
                    >
                      一键安装（CUDA 版）
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={busy || Boolean(state.operation)}
                      onClick={() => run({ type: 'installWhisperX', variant: 'cpu', mirror: wxMirror })}
                    >
                      一键安装（CPU 版）
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      disabled={busy || Boolean(state.operation)}
                      onClick={() => run({ type: 'pickWhisperXPath' })}
                    >
                      <FolderOpen size={14} /> 已有程序
                    </button>
                  </>
                )}
              </div>
            </div>

            <div className="plugin-row wx-mirror-row">
              <span className="plugin-title"><Globe size={15} /> {wx?.available ? '模型下载源' : '安装与模型下载源'}</span>
              <div className="plugin-actions">
                {!wx?.available && Boolean(wx?.cachedBytes && wx.cachedBytes > 0) && (
                  <span className="ai-note">已有缓存 {formatBytes(wx!.cachedBytes!)}（重试可续传）</span>
                )}
                <CustomSelect<WhisperXMirror>
                  value={wxMirror}
                  disabled={busy || Boolean(state.operation)}
                  menuMinWidth={310}
                  onChange={(next) => {
                    setWxMirror(next);
                    localStorage.setItem(WX_MIRROR_STORAGE_KEY, next);
                  }}
                  options={[
                    { value: 'mirror', label: '国内镜像（阿里云 / 清华 / hf-mirror）', tag: '直连推荐' },
                    { value: 'official', label: '官方源（PyTorch / HuggingFace）', tag: '代理 / 海外' },
                  ]}
                />
              </div>
            </div>

            <div className="plugin-row">
              <strong className="plugin-title"><Cpu size={16} /> 计算设备</strong>
              <CustomSelect<SpeechDevice>
                value={wxDevice}
                disabled={busy || Boolean(state.operation)}
                menuMinWidth={265}
                onChange={(next) => {
                  setWxDevice(next);
                  localStorage.setItem(WX_DEVICE_STORAGE_KEY, next);
                }}
                options={[
                  { value: 'auto', label: '自动选择（优先 CUDA）', tag: '推荐' },
                  { value: 'cuda', label: 'NVIDIA CUDA', tag: 'float16' },
                  { value: 'cpu', label: 'CPU', tag: 'int8' },
                ]}
              />
            </div>

            <div className="ai-grid">
              <div>WhisperX 模型
                <CustomSelect
                  value={wxModel}
                  onChange={(next) => {
                    setWxModel(next);
                    localStorage.setItem(WX_MODEL_STORAGE_KEY, next);
                  }}
                  menuMinWidth={380}
                  options={WHISPERX_MODELS.map(item => {
                    const info = wx?.models?.find(m => m.id === item.value);
                    return {
                      value: item.value,
                      label: item.label,
                      badge: info ? formatBytes(info.installed && info.diskBytes > 0 ? info.diskBytes : info.size) : undefined,
                      tag: [item.tag, info?.installed && '已下载'].filter(Boolean).join(' · '),
                    };
                  })}
                />
              </div>
              <div>原声语言
                <CustomSelect<SpeechOptions['language']> value={language} onChange={setLanguage}
                  options={[{ value: 'ja', label: '日语' }, { value: 'auto', label: '自动识别' }, { value: 'en', label: '英语' }, { value: 'zh', label: '中文' }]} />
              </div>
            </div>
            {(() => {
              const selectedAsr = wx?.models?.find(m => m.id === wxModel);
              const alignJa = wx?.models?.find(m => m.id === 'align-ja');
              const needAsr = Boolean(selectedAsr && !selectedAsr.installed);
              const needAlignJa = Boolean(language === 'ja' && alignJa && !alignJa.installed);
              return (
                <div className="plugin-row ai-hardware">
                  <div>
                    <strong>
                      {selectedAsr?.installed
                        ? `WhisperX ${wxModel} 已下载`
                        : `WhisperX ${wxModel} 未下载`}
                      {language === 'ja' && alignJa
                        ? ` · 日语对齐模型${alignJa.installed ? '已下载' : '未下载'}`
                        : ''}
                    </strong>
                    <p>
                      {!needAsr && !needAlignJa
                        ? '所需模型均已缓存到本地，可直接离线识别与对齐。'
                        : '可先点击右侧按钮提前下载模型（实时显示网速与进度），也可直接加入队列自动下载。'}
                    </p>
                  </div>
                  {wx?.available && (needAsr || needAlignJa) && (
                    <div className="plugin-actions">
                      {needAsr && selectedAsr && (
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          disabled={busy || Boolean(state.operation)}
                          onClick={() => run({ type: 'downloadWhisperXModel', model: wxModel, mirror: wxMirror })}
                        >
                          下载模型 · {formatBytes(selectedAsr.size)}
                        </button>
                      )}
                      {needAlignJa && alignJa && (
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          disabled={busy || Boolean(state.operation)}
                          onClick={() => run({ type: 'downloadWhisperXModel', model: 'align-ja', mirror: wxMirror })}
                        >
                          下载日语对齐模型 · {formatBytes(alignJa.size)}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })()}
            <p className="ai-note">
              WhisperX 与 whisper.cpp 模型不共用，使用 faster-whisper + wav2vec2 逐词强制对齐（日语自动使用 wav2vec2-large-xlsr-53-japanese），语音结束即收尾，无需 HuggingFace Token。
            </p>
          </>
        ) : (
          <>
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
            <label className="ai-check"><input type="checkbox" checked={vad} onChange={e => setVad(e.target.checked)} /> 人声检测 · 跳过非语音片段并自动裁剪静音尾段</label>
          </>
        )}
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
            options={[{ value: 'beside', label: '原文件所在目录' }, { value: 'other', label: '指定输出目录' }]} />
        </div>
      </div>
      {!besideSource && (
        <div className="plugin-input-bar">
          <input
            type="text"
            className="input"
            aria-label="输出文件夹路径"
            value={outputDir}
            onChange={(e) => setOutputDir(e.target.value)}
            placeholder="输入或粘贴输出文件夹路径（留空则提交时选择）"
          />
          {outputDir.trim() && (
            <button type="button" className="btn btn-ghost btn-sm" aria-label="清空输出目录" onClick={() => setOutputDir('')}>
              <X size={14} />
            </button>
          )}
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={busy || Boolean(state.operation)}
            onClick={async () => {
              const picked = await window.javShelfDesktop?.pickFolder();
              if (picked) setOutputDir(picked);
            }}
          >
            <FolderOpen size={14} /> 选择文件夹
          </button>
        </div>
      )}
      {translating && (translation ? <ServicePicker ai={ai} value={choice} onChange={setChoice} />
        : <p>请先在插件中心安装并启用「AI 翻译」。</p>)}
      <p>保留原视频和已有字幕。同名输出已存在时会停止并提示。</p>
      {error && <div role="alert" className="plugin-error">{error}</div>}
      <div className="plugin-actions ai-end">
        {recognize && <button className="btn btn-secondary" disabled={!canSubmit} onClick={() => void submit(true)}>
          <Play size={15} /> 试生成 3 分钟
        </button>}
        <button className="btn btn-primary" disabled={!canSubmit} onClick={() => void submit(false)}>
          <Plus size={15} /> {file
            ? '加入队列'
            : inputPaths && inputPaths.length > 0
              ? `加入队列${inputPaths.length > 1 ? `（${inputPaths.length} 个文件）` : ''}`
              : recognize ? '选择视频并加入队列' : '选择字幕并加入队列'}
        </button>
      </div>
    </section>
  );
}
