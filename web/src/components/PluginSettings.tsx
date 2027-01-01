import { useEffect, useState } from 'react';
import { Check, ChevronDown, Clapperboard, Cpu, Download, FolderOpen, Globe, HardDrive, Languages, Mic, RefreshCw, Sparkles, Trash2 } from 'lucide-react';
import type { InstalledPlugin, PluginAction, PluginState, SpeechEngine, SpeechOptions, SubtitleOutput, VideoOptions, WhisperXMirror } from '../../../shared/plugins';
import { formatBytes } from '../api/client';
import { CustomSelect } from './CustomSelect';
import { aiError } from './AiSettings';
import { useConfirm } from './ConfirmDialog';
import { OperationProgress } from './OperationProgress';
import { SpeechDevicePicker, useSpeechDevice } from './SpeechDevicePicker';

const ENGINE_STORAGE_KEY = 'shelf.javshelf.subtitle.engine';
const WX_MIRROR_STORAGE_KEY = 'shelf.javshelf.subtitle.whisperx.mirror';
const SUBTITLE_LANG_KEY = 'shelf.javshelf.subtitle.language';
const SUBTITLE_OUTPUT_KEY = 'shelf.javshelf.subtitle.output';
const SUBTITLE_BESIDE_KEY = 'shelf.javshelf.subtitle.besideSource';

export function subtitleDefaults(): {
  language: SpeechOptions['language'];
  output: SubtitleOutput;
  besideSource: boolean;
} {
  const lang = localStorage.getItem(SUBTITLE_LANG_KEY);
  const out = localStorage.getItem(SUBTITLE_OUTPUT_KEY);
  return {
    language: lang === 'ja' || lang === 'auto' || lang === 'en' || lang === 'zh' ? lang : 'ja',
    output: out === 'original' || out === 'chinese' || out === 'bilingual' ? out : 'original',
    besideSource: localStorage.getItem(SUBTITLE_BESIDE_KEY) !== 'other',
  };
}

export const modeLabels: Record<VideoOptions['mode'], string> = {
  h264: 'H.264 转码', hevc: 'H.265 转码', copy: '仅转封装', audio: '提取音频 · M4A', subtitle: '提取字幕 · SRT',
};

export const pluginSettings = {
  'ai.subtitle': { icon: Mic, keywords: '语音识别 Whisper WhisperX Silero wav2vec2 本地语音模型 下载 人声检测 CPU GPU CUDA Vulkan 计算设备 显卡 显存 硬件' },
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
  const wx = ai.whisperx;
  const [activeEngine, setActiveEngine] = useState<SpeechEngine>(() => {
    const saved = localStorage.getItem(ENGINE_STORAGE_KEY);
    if (saved === 'whisperx' || saved === 'whisper.cpp') return saved;
    return wx?.available ? 'whisperx' : 'whisper.cpp';
  });
  const [wxDraft, setWxDraft] = useState(() => wx?.customPath || '');
  const [wxMirror, setWxMirror] = useState<WhisperXMirror>(() => (
    localStorage.getItem(WX_MIRROR_STORAGE_KEY) === 'official' ? 'official' : 'mirror'
  ));
  const [defaults, setDefaults] = useState(() => subtitleDefaults());
  const [wxBusy, setWxBusy] = useState(false);
  useEffect(() => {
    setWxDraft(wx?.customPath || '');
  }, [wx?.customPath]);

  const busy = !!state.operation || state.jobs.some(j => j.pluginId === 'javshelf.subtitle' && ['queued', 'running'].includes(j.status));
  const runWxAction = async (action: PluginAction, successMsg?: string) => {
    setWxBusy(true);
    try {
      const ok = await bridge.run(action);
      if (ok && successMsg) onNotify(successMsg);
    } catch (err) {
      onNotify(aiError(err));
    } finally {
      setWxBusy(false);
    }
  };

  const handleEngineChange = (next: SpeechEngine) => {
    setActiveEngine(next);
    localStorage.setItem(ENGINE_STORAGE_KEY, next);
  };

  const handleMirrorChange = (next: WhisperXMirror) => {
    setWxMirror(next);
    localStorage.setItem(WX_MIRROR_STORAGE_KEY, next);
  };

  const hasNvidia = Boolean(selection.hardware?.cards.some(c => /NVIDIA/i.test(c.name)));
  const wxInstalledModels = wx?.models?.filter(m => m.installed) ?? [];
  const wxDiskTotal = wxInstalledModels.reduce((sum, m) => sum + (m.diskBytes > 0 ? m.diskBytes : m.size), 0);
  const cppInstalledModels = ai.models.filter(m => m.installed);
  const cppDiskTotal = cppInstalledModels.reduce((sum, m) => sum + m.size, 0);
  const missingJaBundle = ['large-v3-turbo', 'align-ja']
    .map(id => wx?.models?.find(m => m.id === id))
    .filter((m): m is NonNullable<typeof m> => Boolean(m && !m.installed));
  const missingJaBytes = missingJaBundle.reduce((sum, m) => sum + m.size, 0);

  const downloadJaBundle = async () => {
    if (missingJaBundle.length === 0) return;
    setWxBusy(true);
    try {
      for (const item of missingJaBundle) {
        const ok = await bridge.run({ type: 'downloadWhisperXModel', model: item.id, mirror: wxMirror });
        if (!ok) return;
      }
      onNotify('日语推荐模型组合下载完成');
    } catch (err) {
      onNotify(aiError(err));
    } finally {
      setWxBusy(false);
    }
  };

  return (
    <>
      {state.operation && (
        <section className="panel-card">
          <OperationProgress operation={state.operation} onCancel={() => run({ type: 'cancelInstall' })} />
        </section>
      )}

      <section className="panel-card ai-stack">
        <div className="plugin-row">
          <h3 className="plugin-title"><Mic size={16} /> 识别引擎与共用设置</h3>
          <span className="ai-note">切换后同步作为「AI 字幕」默认引擎</span>
        </div>

        <div className="subtitle-engine-tabs" role="tablist" aria-label="语音识别引擎设置切换">
          <button
            type="button"
            role="tab"
            aria-selected={activeEngine === 'whisperx'}
            className={`subtitle-engine-tab${activeEngine === 'whisperx' ? ' is-active' : ''}`}
            onClick={() => handleEngineChange('whisperx')}
          >
            <div className="subtitle-engine-tab-head">
              <strong><Sparkles size={15} /> WhisperX 精准对齐</strong>
              <span className={`plugin-status ${wx?.available ? 'completed' : ''}`}>
                {wx?.available
                  ? (wx.source === 'managed' ? `已就绪 · ${wx.variant === 'cuda' ? 'CUDA' : 'CPU'}` : '已就绪')
                  : '未安装'}
              </span>
            </div>
            <span className="subtitle-engine-tab-desc">
              faster-whisper + wav2vec2 逐词对齐，解决语音结束后字幕滞留问题，推荐 NVIDIA 显卡。
            </span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeEngine === 'whisper.cpp'}
            className={`subtitle-engine-tab${activeEngine === 'whisper.cpp' ? ' is-active' : ''}`}
            onClick={() => handleEngineChange('whisper.cpp')}
          >
            <div className="subtitle-engine-tab-head">
              <strong><Mic size={15} /> whisper.cpp 内置轻量</strong>
              <span className={`plugin-status ${ai.engine && cppInstalledModels.length > 0 ? 'completed' : ''}`}>
                {cppInstalledModels.length > 0 ? `已下载 ${cppInstalledModels.length} 个模型` : '未下载模型'}
              </span>
            </div>
            <span className="subtitle-engine-tab-desc">
              免配置单文件引擎，支持 CUDA / Vulkan / CPU，体积小、上手快。
            </span>
          </button>
        </div>

        <div className="subtitle-hardware-strip">
          <span><Cpu size={14} /> {ai.cpu} · {formatBytes(ai.ram)} 内存</span>
          {selection.hardware?.cards.map(card => (
            <span key={card.name}>
              <HardDrive size={14} /> {card.name}{card.bytes > 0 ? ` · ${formatBytes(card.bytes)} 显存` : ''}
            </span>
          ))}
          {!selection.hardware && !selection.error && <span>正在检测显卡信息…</span>}
          {selection.hardware?.cardError && <span>{selection.hardware.cardError}</span>}
        </div>

        <div className="ai-grid subtitle-defaults-grid">
          <div>默认原声语言
            <CustomSelect<SpeechOptions['language']>
              value={defaults.language}
              onChange={language => {
                localStorage.setItem(SUBTITLE_LANG_KEY, language);
                setDefaults({ ...defaults, language });
              }}
              options={[
                { value: 'ja', label: '日语' },
                { value: 'auto', label: '自动识别' },
                { value: 'en', label: '英语' },
                { value: 'zh', label: '中文' },
              ]}
            />
          </div>
          <div>默认字幕输出
            <CustomSelect<SubtitleOutput>
              value={defaults.output}
              onChange={output => {
                localStorage.setItem(SUBTITLE_OUTPUT_KEY, output);
                setDefaults({ ...defaults, output });
              }}
              options={[
                { value: 'original', label: '仅原文 SRT' },
                { value: 'chinese', label: '简体中文 SRT' },
                { value: 'bilingual', label: '中外双语 SRT' },
              ]}
            />
          </div>
          <div>默认保存位置
            <CustomSelect
              value={defaults.besideSource ? 'beside' : 'other'}
              onChange={value => {
                localStorage.setItem(SUBTITLE_BESIDE_KEY, value);
                setDefaults({ ...defaults, besideSource: value === 'beside' });
              }}
              options={[
                { value: 'beside', label: '原视频所在目录' },
                { value: 'other', label: '提交时另选目录' },
              ]}
            />
          </div>
        </div>
      </section>

      {activeEngine === 'whisperx' ? (
        <>
          <section className="panel-card ai-stack">
            <div className="plugin-row">
              <h3 className="plugin-title"><Sparkles size={16} /> WhisperX 运行环境</h3>
              {wx?.available
                ? <span className="ai-success"><Check size={14} /> 已就绪（{
                    wx.source === 'managed'
                      ? `托管 · ${wx.variant === 'cuda' ? 'CUDA 版' : 'CPU 版'}`
                      : wx.source === 'custom' ? '自定义路径' : '系统 PATH'
                  }）</span>
                : <span className="ai-note">未安装</span>}
            </div>

            <div className="plugin-row wx-mirror-row">
              <span className="plugin-title"><Globe size={15} /> 环境与模型下载源</span>
              <CustomSelect<WhisperXMirror>
                value={wxMirror}
                disabled={busy || wxBusy}
                menuMinWidth={300}
                onChange={handleMirrorChange}
                options={[
                  { value: 'mirror', label: '国内镜像（阿里云 + 清华源 + hf-mirror）', tag: '直连推荐' },
                  { value: 'official', label: '官方源（PyTorch / PyPI / HuggingFace）', tag: '代理 / 海外' },
                ]}
              />
            </div>

            <div className="plugin-row ai-hardware">
              <div>
                <strong>
                  {wx?.managed
                    ? `已安装托管环境（${wx.variant === 'cuda' ? 'NVIDIA CUDA 版' : 'CPU 版'}）`
                    : '一键下载并安装托管环境（内置独立 Python 3.11）'}
                </strong>
                <p className="ai-note">
                  {wx?.managed
                    ? '运行环境隔离在插件目录内，不污染系统 Python，自动复用软件代理设置。'
                    : 'CUDA 版约 2.5–3 GB（推荐 NVIDIA 显卡），CPU 版约 1 GB。取消后已下载缓存会自动保留续传。'}
                </p>
              </div>
              <div className="plugin-actions">
                {wx?.managed ? (
                  <>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={busy || wxBusy}
                      onClick={() => void runWxAction(
                        { type: 'installWhisperX', variant: wx.variant === 'cpu' ? 'cpu' : 'cuda', mirror: wxMirror },
                        wx.variant === 'cpu' ? '已重新安装 CPU 版 WhisperX' : '已重新安装 CUDA 版 WhisperX',
                      )}
                    >
                      <RefreshCw size={14} /> 重装 {wx.variant === 'cpu' ? 'CPU 版' : 'CUDA 版'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={busy || wxBusy}
                      onClick={() => void runWxAction(
                        { type: 'installWhisperX', variant: wx.variant === 'cuda' ? 'cpu' : 'cuda', mirror: wxMirror },
                        wx.variant === 'cuda' ? '已切换安装 CPU 版 WhisperX' : '已切换安装 CUDA 版 WhisperX',
                      )}
                    >
                      <Download size={14} /> 切换为 {wx.variant === 'cuda' ? 'CPU 版' : 'CUDA 版'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      disabled={busy || wxBusy}
                      onClick={async () => {
                        const ok = await confirm({
                          title: '卸载托管 WhisperX 运行环境？',
                          message: '将移除插件目录内的独立 Python 与 WhisperX 环境，已下载的模型缓存和已生成的字幕会保留。',
                          confirmLabel: '卸载环境',
                          cancelLabel: '保留环境',
                          tone: 'danger',
                        });
                        if (ok) void runWxAction({ type: 'removeWhisperX' }, '已移除托管 WhisperX 环境');
                      }}
                    >
                      <Trash2 size={14} /> 卸载环境
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      className={hasNvidia ? 'btn btn-primary btn-sm' : 'btn btn-secondary btn-sm'}
                      disabled={busy || wxBusy}
                      onClick={() => void runWxAction({ type: 'installWhisperX', variant: 'cuda', mirror: wxMirror }, 'WhisperX（CUDA 版）安装完成')}
                    >
                      <Download size={14} /> 一键安装 CUDA 版
                    </button>
                    <button
                      type="button"
                      className={hasNvidia ? 'btn btn-secondary btn-sm' : 'btn btn-primary btn-sm'}
                      disabled={busy || wxBusy}
                      onClick={() => void runWxAction({ type: 'installWhisperX', variant: 'cpu', mirror: wxMirror }, 'WhisperX（CPU 版）安装完成')}
                    >
                      <Download size={14} /> 一键安装 CPU 版
                    </button>
                  </>
                )}
              </div>
            </div>

            {Boolean(wx?.cachedBytes && wx.cachedBytes > 0) && (
              <div className="plugin-row wx-cache-bar">
                <span className="ai-note">
                  检测到已保留的安装包缓存（<strong>{formatBytes(wx!.cachedBytes!)}</strong>），重试安装将自动复用断点续传。
                </span>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  disabled={busy || wxBusy}
                  onClick={() => void runWxAction({ type: 'clearWhisperXCache' }, '已清理 WhisperX 临时下载缓存')}
                >
                  <Trash2 size={13} /> 清理缓存
                </button>
              </div>
            )}

            <details className="subtitle-advanced" open={Boolean(wx?.customPath || wx?.error)}>
              <summary>
                <span>高级设置：自定义本机路径与环境诊断</span>
                <ChevronDown size={15} />
              </summary>
              <div className="subtitle-advanced-body">
                <div className="plugin-input-bar">
                  <input
                    type="text"
                    className="input"
                    aria-label="WhisperX 或 Python 可执行文件路径"
                    value={wxDraft}
                    onChange={(e) => setWxDraft(e.target.value)}
                    placeholder="留空使用托管/自动检测；或粘贴已有 whisperx.exe / python.exe 路径"
                  />
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={busy || wxBusy}
                    onClick={() => void runWxAction({ type: 'pickWhisperXPath' }, '已保存并验证 WhisperX 路径')}
                  >
                    <FolderOpen size={14} /> 选择程序
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={busy || wxBusy}
                    onClick={() => void runWxAction(
                      { type: 'setWhisperXPath', path: wxDraft.trim() || null },
                      wxDraft.trim() ? '已保存并验证 WhisperX 路径' : '已切换为自动检测',
                    )}
                  >
                    保存并检测
                  </button>
                </div>

                <div className="plugin-row ai-hardware">
                  <div>
                    <strong>
                      {wx?.available
                        ? `${wx.source === 'managed' ? '托管环境运行中' : wx.viaPython ? 'Python 模块模式（python -m whisperx）' : 'WhisperX CLI 模式'}`
                        : '当前未激活 WhisperX'}
                    </strong>
                    <p className="mono">{wx?.available ? wx.executablePath : (wx?.error || '点击上方「一键安装」即可自动配置')}</p>
                    {wx?.cacheDir && <p className="ai-note">模型缓存目录：<span className="mono">{wx.cacheDir}</span></p>}
                  </div>
                  <div className="plugin-actions">
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      disabled={busy || wxBusy}
                      onClick={() => void runWxAction({ type: 'detectWhisperX' }, '已完成 WhisperX 检测')}
                    >
                      <RefreshCw size={14} /> 重新检测
                    </button>
                    {wx?.customPath && (
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        disabled={busy || wxBusy}
                        onClick={() => void runWxAction({ type: 'setWhisperXPath', path: null }, '已恢复托管/自动检测')}
                      >
                        恢复自动
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </details>
          </section>

          {wx?.models && wx.models.length > 0 && (
            <section className="panel-card ai-stack">
              <div className="plugin-row">
                <h3>WhisperX 语音与对齐模型</h3>
                <div className="plugin-actions">
                  <span className="ai-note">
                    {wxInstalledModels.length} / {wx.models.length} 已下载
                    {wxDiskTotal > 0 ? ` · 已占用 ${formatBytes(wxDiskTotal)}` : ''}
                  </span>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => run({ type: 'openSpeechModelDir', engine: 'whisperx' })}
                  >
                    <FolderOpen size={14} /> 打开目录
                  </button>
                </div>
              </div>
              <p className="ai-note">
                使用 faster-whisper + wav2vec2 模型（与 whisper.cpp 的 GGML 模型不共用）。提前下载后转字幕即可直接离线运行，下载走上方选定的下载源并支持断点续传。
              </p>
              {wx.available && missingJaBundle.length > 0 && (
                <div className="plugin-row wx-cache-bar">
                  <span className="ai-note">
                    日语识别推荐组合：<strong>large-v3-turbo</strong> + <strong>日语对齐模型</strong>（还需下载 {missingJaBundle.length} 项 · 约 {formatBytes(missingJaBytes)}）
                  </span>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={busy || wxBusy}
                    onClick={() => void downloadJaBundle()}
                  >
                    <Download size={14} /> 一键下载日语推荐组合
                  </button>
                </div>
              )}
              {wx.models.map(item => (
                <div className="plugin-row ai-model" key={item.id}>
                  <div>
                    <strong>{item.kind === 'align' ? item.label : `WhisperX ${item.label}`}</strong>
                    {' · '}
                    {formatBytes(item.installed && item.diskBytes > 0 ? item.diskBytes : item.size)}{' '}
                    {item.id === 'large-v3-turbo' && <span className="plugin-status completed">推荐</span>}
                    {item.kind === 'align' && <span className="plugin-status pending">日语对齐</span>}
                    <p className="ai-note">{item.hint}</p>
                  </div>
                  <div className="plugin-actions">
                    {item.installed ? (
                      <>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          disabled={busy || wxBusy}
                          onClick={async () => {
                            const ok = await confirm({
                              title: `移除 WhisperX 模型「${item.label}」？`,
                              message: '已生成的字幕文件会保留，之后可随时重新下载该模型。',
                              confirmLabel: '移除模型',
                              cancelLabel: '保留模型',
                              tone: 'danger',
                            });
                            if (ok) void runWxAction({ type: 'removeWhisperXModel', model: item.id }, `已移除 ${item.label}`);
                          }}
                        >
                          <Trash2 size={14} /> 移除模型
                        </button>
                        <span className="ai-success"><Check size={14} /> 已就绪</span>
                      </>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        disabled={!wx.available || busy || wxBusy}
                        title={!wx.available ? '请先在上方一键安装或配置 WhisperX 运行环境' : undefined}
                        onClick={() => void runWxAction(
                          { type: 'downloadWhisperXModel', model: item.id, mirror: wxMirror },
                          `${item.label} 下载完成`,
                        )}
                      >
                        <Download size={14} /> 下载模型
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </section>
          )}
        </>
      ) : (
        <>
          <section className="panel-card ai-stack">
            <div className="plugin-row">
              <h3>whisper.cpp 计算设备与加速库</h3>
              <span className="ai-note">支持 CUDA / Vulkan / CPU</span>
            </div>
            <SpeechDevicePicker ai={ai} selection={selection} run={run} settings busy={busy} />
          </section>

          <section className="panel-card ai-stack">
            <div className="plugin-row">
              <h3>whisper.cpp 语音模型</h3>
              <div className="plugin-actions">
                <span className="ai-note">
                  {cppInstalledModels.length} / {ai.models.length} 已下载
                  {cppDiskTotal > 0 ? ` · 已占用 ${formatBytes(cppDiskTotal)}` : ''}
                </span>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => run({ type: 'openSpeechModelDir', engine: 'whisper.cpp' })}
                >
                  <FolderOpen size={14} /> 打开目录
                </button>
              </div>
            </div>
            <p className="ai-note">各计算设备共用已下载的 GGML 模型。首次下载模型另含约 4.6 MB 的 CPU 基础程序和人声检测组件，建议先用 3 分钟片段测试。</p>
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
        </>
      )}
    </>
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
