import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  ArrowLeft, BadgeCheck, Captions, CheckCircle2, ChevronRight, Clapperboard, Compass, Download, FileText, FileVideo,
  FolderOpen, HardDrive, Languages, ListVideo, Plus, Puzzle, RefreshCw, Settings2, Trash2, X,
} from 'lucide-react';
import type { InstalledPlugin, PluginIdentity, PluginAction, PluginState, VideoJob, VideoOptions } from '../../../shared/plugins';
import { formatBytes } from '../api/client';
import type { MovieFileRecord } from '../types';
import { AiPluginPanel } from './AiPluginPanel';
import { exportDefaults, modeLabels } from './PluginSettings';
import { CustomSelect } from './CustomSelect';
import { useConfirm } from './ConfirmDialog';
import '../styles/plugins.css';

const bridge = window.javShelfDesktop?.plugins;
const pluginStatuses = { enabled: '已启用', pending: '待配置', disabled: '已停用', incompatible: '接口不兼容', removing: '待清理' };
const statusLabels: Record<VideoJob['status'], string> = {
  queued: '等待中', running: '处理中', completed: '已完成', failed: '失败', cancelled: '已取消',
};

function message(error: unknown) {
  return String(error).replace(/^Error: Error invoking remote method '[^']+': Error: /, '');
}

function getPluginVisual(plugin: PluginIdentity | InstalledPlugin) {
  const pageType = 'page' in plugin ? plugin.page.type : undefined;
  if (pageType === 'ai.subtitle' || plugin.id.includes('subtitle')) {
    return { Icon: Captions, tone: 'subtitle' as const };
  }
  if (pageType === 'ai.translate' || plugin.id.includes('translate')) {
    return { Icon: Languages, tone: 'translate' as const };
  }
  if (pageType === 'media.export' || plugin.id.includes('ffmpeg')) {
    return { Icon: Clapperboard, tone: 'media' as const };
  }
  return { Icon: Puzzle, tone: 'default' as const };
}

export type PluginView = 'list' | 'discover' | 'queue' | { pluginId: string; file?: MovieFileRecord };

interface PluginCenterProps {
  view: PluginView;
  onView: (view: PluginView) => void;
  onSettings: (pluginId: string) => void;
  onNotify: (msg: string) => void;
}

export function PluginCenterPanel({ view, onView, onSettings, onNotify }: PluginCenterProps) {
  const confirm = useConfirm();
  const [state, setState] = useState<PluginState>();
  const [error, setError] = useState('');
  useEffect(() => {
    if (!bridge) return;
    const unsubscribe = bridge.subscribe(setState);
    bridge.state().then(setState).catch((err) => setError(message(err)));
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (state && typeof view === 'object' && !state.installed.some(plugin =>
      plugin.id === view.pluginId && plugin.enabled && !plugin.removing && [1, 2].includes(plugin.apiVersion))) {
      onView('list');
    }
  }, [state, view, onView]);

  if (!bridge) return (
    <div className="empty-state">
      <HardDrive size={32} color="var(--accent)" />
      <h2>请在桌面客户端管理插件</h2>
      <p>安装工具和转码由本机执行，局域网浏览器无法操作本地程序。</p>
    </div>
  );
  if (!state) return <div role="status">{error || '正在读取插件清单…'}</div>;

  const { catalog, installed, jobs, operation } = state;
  const active = jobs.filter((job) => job.status === 'running' || job.status === 'queued').length;
  const ready = Boolean(state.activeRuntime);
  const statusOf = (item: InstalledPlugin) => {
    if (item.removing) return 'removing';
    if (![1, 2].includes(item.apiVersion)) return 'incompatible';
    if (!item.enabled) return 'disabled';
    if (item.page.type === 'ai.translate') return state.ai?.providers.length ? 'enabled' : 'pending';
    const hasWhisperCpp = Boolean(state.ai?.engine && state.ai.models.some(m => m.installed));
    const hasWhisperX = Boolean(state.ai?.whisperx?.available);
    if (item.page.type === 'ai.subtitle' && !hasWhisperCpp && !hasWhisperX) return 'pending';
    return ready ? 'enabled' : 'pending';
  };
  const pendingHintOf = (item: InstalledPlugin): { label: string; target: string } | null => {
    if (statusOf(item) !== 'pending') return null;
    if (item.page.type === 'ai.translate') return { label: '需配置 AI 服务', target: item.id };
    if (item.page.type === 'ai.subtitle') {
      if (!ready) return { label: '需配置 FFmpeg', target: 'player' };
      return { label: '需下载语音模型', target: item.id };
    }
    return { label: '需配置 FFmpeg', target: 'player' };
  };
  const run = async (action: PluginAction) => {
    setError('');
    try {
      const done = await bridge.run(action);
      if (!done) return;
      if (action.type === 'check') {
        const result = await bridge.state();
        const updates = result.installed.filter(item => item.update).length;
        onNotify(updates ? `有 ${updates} 个可用更新` : '已检查插件，暂无可用更新');
      }
      if (action.type === 'installPlugin' || action.type === 'importPlugin') {
        onView('list');
        onNotify('插件安装完成');
      }
      if (action.type === 'uninstallPlugin') {
        localStorage.removeItem(`shelf.${action.pluginId}.device`);
        localStorage.removeItem(`shelf.${action.pluginId}.mode`);
        localStorage.removeItem(`shelf.${action.pluginId}.output`);
        onNotify('已卸载插件，保留共享运行库');
      }
    } catch (err) {
      setError(message(err));
    }
  };

  const feedback = (
    <>
      {operation && (
        <div className="plugin-operation" role="status">
          <div className="plugin-row">
            <span>{operation.label} {operation.progress !== null && `${operation.progress}%`}</span>
            {operation.progress !== null && (
              <button className="btn btn-ghost btn-sm" onClick={() => void run({ type: 'cancelInstall' })}>{operation.moving ? '取消迁移' : '取消下载'}</button>
            )}
          </div>
          <progress max="100" value={operation.progress ?? undefined} />
        </div>
      )}
      {error && <div role="alert" className="plugin-error">{error}</div>}
    </>
  );

  if (typeof view === 'object') {
    const { file, pluginId } = view;
    const plugin = installed.find(item => item.id === pluginId);
    if (!plugin || !plugin.enabled || plugin.removing || ![1, 2].includes(plugin.apiVersion)) return null;
    return (
      <PluginDetailPage
        key={plugin.id}
        plugin={plugin}
        state={state}
        file={file}
        ready={ready}
        jobsCount={jobs.length}
        feedback={feedback}
        run={run}
        onView={onView}
        onSettings={onSettings}
      />
    );
  }

  const showQueue = view === 'queue';
  const tabs = [
    { key: 'list', label: '我的插件', icon: Puzzle, count: installed.length },
    { key: 'discover', label: '发现插件', icon: Compass, count: catalog.length },
    { key: 'queue', label: '任务队列', icon: ListVideo, count: jobs.length },
  ] as const;
  const open = (pluginId: string) => onView({ pluginId });
  const enabled = installed.filter(item => item.enabled && [1, 2].includes(item.apiVersion) && !item.removing);
  return (
    <div className="plugins-page">
      <header className="plugin-row">
        <div>
          <h1>插件中心</h1>
          <p>管理本机插件和后台任务，点击已启用插件卡片即可直接进入。</p>
        </div>
        <div className="plugin-actions">
          <button className="btn btn-secondary btn-sm" disabled={Boolean(operation)} onClick={() => void run({ type: 'importPlugin' })}>
            <FolderOpen size={14} /> 导入插件
          </button>
          <button className="btn btn-secondary btn-sm" disabled={Boolean(operation)} onClick={() => void run({ type: 'check' })}>
            <RefreshCw size={14} /> 检查更新
          </button>
        </div>
      </header>
      <div className="plugin-row">
        <div className="taxonomy-tabs" role="group" aria-label="插件中心视图">
          {tabs.map(({ key, label, icon: Icon, count }) => (
            <button key={key} className={`taxonomy-tab ${view === key ? 'active' : ''}`}
              aria-pressed={view === key} onClick={() => onView(key)}>
              <Icon size={15} /> {label} <span>{count}</span>
            </button>
          ))}
        </div>
        {view === 'list' && installed.length > 0 && (
          <div className="plugin-summary">
            {Object.entries(pluginStatuses).map(([key, label]) => {
              const count = installed.filter(item => statusOf(item) === key).length;
              return count > 0 && <span key={key} className={key}>{label} {count}</span>;
            })}
          </div>
        )}
        {view === 'discover' && <span className="plugin-official">{state.localCatalog ? '本地插件仓库' : 'GitHub / jav-shelf-plugins'}</span>}
      </div>
      {feedback}
      {state.pluginErrors.map(msg => <div role="alert" key={msg} className="plugin-error">{msg}</div>)}
      {view === 'list' && (
        installed.length === 0 ? (
          <section className="panel-card plugin-empty">
            <span className="plugin-logo"><Puzzle size={26} /></span>
            <strong>还没有安装插件</strong>
            <span>{state.migratedRuntime && ready
              ? '已检测到 FFmpeg 运行库，安装视频工具即可使用。'
              : '在「发现插件」中选择需要的工具，也可以导入本地插件包。'}</span>
            <button className="btn btn-primary btn-sm" onClick={() => onView('discover')}><Compass size={15} /> 浏览插件</button>
          </section>
        ) : (
          <div className="plugin-grid">
            {installed.map(item => {
              const status = statusOf(item);
              const pendingHint = pendingHintOf(item);
              const canOpen = status === 'enabled' || status === 'pending';
              const busy = jobs.some(job => job.pluginId === item.id && ['running', 'queued'].includes(job.status));
              const managing = busy || Boolean(operation);
              return (
                <section
                  className={`panel-card plugin-package ${canOpen ? 'is-clickable' : 'is-muted'}`}
                  key={item.id}
                  role={canOpen ? 'button' : undefined}
                  tabIndex={canOpen ? 0 : undefined}
                  aria-label={canOpen ? `打开 ${item.name}` : undefined}
                  onClick={canOpen ? () => open(item.id) : undefined}
                  onKeyDown={canOpen ? (e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      open(item.id);
                    }
                  } : undefined}
                >
                  <div className="plugin-row plugin-card-head">
                    <PluginTitle plugin={item} official={item.source === 'official'} />
                    {pendingHint ? (
                      <button
                        type="button"
                        className="plugin-status pending is-action"
                        title={`点击前往配置（${pendingHint.label}）`}
                        onClick={(e) => {
                          e.stopPropagation();
                          onSettings(pendingHint.target);
                        }}
                      >
                        {pendingHint.label}
                        <ChevronRight size={13} />
                      </button>
                    ) : (
                      <span className={`plugin-status ${status}`}>{pluginStatuses[status]}</span>
                    )}
                  </div>
                  <p className="plugin-desc">{item.page.type === 'media.export' ? item.page.modes.map(mode => modeLabels[mode]).join(' · ')
                    : item.page.type === 'ai.subtitle' ? '本机识别对白 · 三分钟试生成 · 外挂字幕' : '影片标题与简介 · 批量翻译 · 双语字幕'}</p>
                  {busy && <p className="plugin-busy-note">任务进行中，请先取消任务或等待完成后再管理此插件。</p>}
                  <div
                    className="plugin-row plugin-source"
                    onClick={(e) => e.stopPropagation()}
                    onKeyDown={(e) => e.stopPropagation()}
                  >
                    <div className="plugin-actions">
                      {status !== 'incompatible' && status !== 'removing' && (
                        <button className="btn btn-secondary btn-sm" disabled={managing}
                          onClick={() => void run({ type: 'enablePlugin', pluginId: item.id, enabled: !item.enabled })}>
                          {item.enabled ? '停用' : '启用'}
                        </button>
                      )}
                      {canOpen && (
                        <button className="btn btn-ghost btn-sm" title="插件设置" onClick={() => onSettings(item.id)}>
                          <Settings2 size={14} /> 设置
                        </button>
                      )}
                      <button className="btn btn-ghost btn-sm plugin-uninstall-btn" disabled={managing} onClick={async () => {
                        const ok = await confirm({
                          title: `卸载「${item.name}」？`,
                          message: '将移除插件及快捷入口，保留原视频、导出文件和已安装的运行库。',
                          confirmLabel: '卸载插件',
                          cancelLabel: '保留插件',
                          tone: 'danger',
                        });
                        if (ok) void run({ type: 'uninstallPlugin', pluginId: item.id });
                      }}>
                        <Trash2 size={14} /> {item.removing ? '重试卸载' : '卸载'}
                      </button>
                    </div>
                    <div className="plugin-actions">
                      {item.update && !item.removing && (
                        <button className="btn btn-secondary btn-sm" disabled={managing}
                          onClick={() => void run({ type: 'installPlugin', pluginId: item.id })}>更新至 {item.update}</button>
                      )}
                      {canOpen && (
                        <button
                          type="button"
                          className="plugin-enter-cta"
                          onClick={() => open(item.id)}
                        >
                          打开 <ChevronRight size={15} />
                        </button>
                      )}
                    </div>
                  </div>
                </section>
              );
            })}
          </div>
        )
      )}
      {view === 'discover' && (
        <div className="plugin-grid">
          {catalog.length === 0 && <p>目录中暂无可安装的插件。</p>}
          {catalog.map(item => {
            const current = installed.find(plugin => plugin.id === item.id);
            const canOpenInstalled = Boolean(
              current && current.enabled && !current.removing && [1, 2].includes(current.apiVersion),
            );
            return (
              <section
                className={`panel-card plugin-package ${canOpenInstalled ? 'is-clickable' : ''}`}
                key={item.id}
                role={canOpenInstalled ? 'button' : undefined}
                tabIndex={canOpenInstalled ? 0 : undefined}
                onClick={canOpenInstalled ? () => open(item.id) : undefined}
                onKeyDown={canOpenInstalled ? (e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    open(item.id);
                  }
                } : undefined}
              >
                <div className="plugin-row plugin-card-head">
                  <PluginTitle plugin={item} official />
                  <div onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
                    {![1, 2].includes(item.apiVersion) ? <span className="plugin-status">需要接口 v{item.apiVersion}</span>
                      : current && !current.update ? (
                        canOpenInstalled ? (
                          <button type="button" className="plugin-enter-cta" onClick={() => open(item.id)}>
                            已安装 · 打开 <ChevronRight size={14} />
                          </button>
                        ) : <span className="plugin-status completed">已安装</span>
                      ) : <button className="btn btn-primary btn-sm" disabled={Boolean(operation)}
                          onClick={() => void run({ type: 'installPlugin', pluginId: item.id })}>
                          <Download size={15} /> {current ? '更新插件' : '安装插件'}
                        </button>}
                  </div>
                </div>
                <p className="plugin-desc">{item.description} · 插件包 {formatBytes(item.size)}</p>
              </section>
            );
          })}
        </div>
      )}
      {showQueue && (
        <section className="panel-card">
          <div className="plugin-row">
            <div className="plugin-title"><ListVideo size={19} /><h2>任务队列</h2>{active > 0 && <span>{active} 个进行中</span>}</div>
            <div className="plugin-actions">
              {jobs.length > active && (
                <button className="btn btn-ghost btn-sm" onClick={() => void run({ type: 'clear' })}>清除已结束记录</button>
              )}
              {enabled.length === 1 && (
                <button className="btn btn-primary btn-sm" disabled={Boolean(operation)} onClick={() => open(enabled[0].id)}>
                  <Plus size={15} /> 添加任务
                </button>
              )}
              {enabled.length > 1 && (
                <CustomSelect value="" placeholder="添加任务" onChange={open} menuMinWidth={220}
                  options={enabled.map(item => ({ value: item.id, label: item.name }))} />
              )}
            </div>
          </div>
          {jobs.length === 0 ? (
            <div className="plugin-empty">
              <FileVideo size={30} />
              <strong>暂无任务</strong>
              <span>{enabled.length > 0 ? '添加视频后将按顺序处理，切换页面不会中断。' : '安装并启用插件后即可添加任务。'}</span>
            </div>
          ) : (
            <>
              <p>任务按顺序执行。完全退出软件会停止未完成任务并清空本次记录。</p>
              {jobs.map((job) => (
                <div className="plugin-job" key={job.id}>
                  <div className="plugin-job-info">
                    <strong title={job.input}>{job.input.split(/[\\/]/).pop()}</strong>
                    <p title={job.output}>{job.pluginName} · {job.output}</p>
                    {job.device && <p>识别设备 · {job.device}</p>}
                    {job.status === 'completed' && job.estimateSec && (
                      <p>按前 3 分钟试算，全片识别约需 {Math.ceil(job.estimateSec / 60)} 分钟。实际耗时随对白密度变化。</p>
                    )}
                    {job.status === 'running' && <progress max="100" value={job.progress ?? undefined} />}
                    {job.error && <div className="plugin-error">{job.error}</div>}
                  </div>
                  <span className={`plugin-status ${job.status}`}>
                    {job.stage || statusLabels[job.status]}{job.elapsedSec && ` · ${job.elapsedSec} 秒`} {job.status === 'running' && job.progress !== null && `${job.progress}%`}
                  </span>
                  {job.status === 'completed' && (
                    <button className="btn btn-secondary btn-sm" onClick={() => void run({ type: 'reveal', id: job.id })}>打开位置</button>
                  )}
                  {(job.status === 'queued' || job.status === 'running') && (
                    <button className="btn btn-ghost btn-sm" onClick={() => void run({ type: 'cancel', id: job.id })}>取消</button>
                  )}
                </div>
              ))}
            </>
          )}
        </section>
      )}
    </div>
  );
}


function PluginTitle({ plugin, official }: { plugin: PluginIdentity | InstalledPlugin; official: boolean }) {
  const { Icon, tone } = getPluginVisual(plugin);
  return (
    <div className="plugin-id">
      <span className={`plugin-logo tone-${tone}`}><Icon size={23} /></span>
      <div>
        <div className="plugin-title">
          <h2>{plugin.name}</h2>
          <span className="plugin-official">{official ? <><BadgeCheck size={14} /> 官方</> : '本地导入'}</span>
        </div>
        <p className="mono">v{plugin.version} · {plugin.id}</p>
      </div>
    </div>
  );
}

interface PluginDetailPageProps {
  plugin: InstalledPlugin;
  state: PluginState;
  file?: MovieFileRecord;
  ready: boolean;
  jobsCount: number;
  feedback: ReactNode;
  run: (action: PluginAction) => void;
  onView: (view: PluginView) => void;
  onSettings: (pluginId: string) => void;
}

function normalizeInputPath(raw: string) {
  return raw.trim().replace(/^["']|["']$/g, '');
}

function PluginDetailPage({
  plugin, state, file, ready, jobsCount, feedback, run, onView, onSettings,
}: PluginDetailPageProps) {
  const { Icon: DetailIcon, tone: detailTone } = getPluginVisual(plugin);
  const isTranslate = plugin.page.type === 'ai.translate';
  const kind: 'video' | 'subtitle' = isTranslate ? 'subtitle' : 'video';
  const [useLibraryFile, setUseLibraryFile] = useState(Boolean(file && !isTranslate));
  const [customPaths, setCustomPaths] = useState<string[]>([]);
  const [draftPath, setDraftPath] = useState('');
  const [picking, setPicking] = useState(false);
  const [pickError, setPickError] = useState('');

  const activeFile = useLibraryFile ? file : undefined;
  const resolvedInputPaths = useMemo(() => {
    if (activeFile) return undefined;
    const draft = normalizeInputPath(draftPath);
    const merged = draft ? [...customPaths, draft] : customPaths;
    return Array.from(new Set(merged));
  }, [activeFile, customPaths, draftPath]);

  const addDraftPath = () => {
    const next = normalizeInputPath(draftPath);
    if (!next) return;
    setCustomPaths((prev) => (prev.includes(next) ? prev : [...prev, next]));
    setDraftPath('');
    setPickError('');
  };

  const pickLocalFiles = async () => {
    if (!bridge) return;
    setPicking(true);
    setPickError('');
    try {
      const picked = await bridge.pickFiles(kind);
      if (picked.length > 0) {
        setCustomPaths((prev) => Array.from(new Set([...prev, ...picked])));
      }
    } catch (err) {
      setPickError(message(err));
    } finally {
      setPicking(false);
    }
  };

  return (
    <div className="plugins-page">
      <header className="plugin-row">
        <div className="plugin-title">
          <button className="btn btn-ghost btn-sm" aria-label="返回我的插件" onClick={() => onView('list')}>
            <ArrowLeft size={18} />
          </button>
          <span className={`plugin-logo plugin-logo-sm tone-${detailTone}`}><DetailIcon size={18} /></span>
          <h1>{plugin.name}</h1>
        </div>
        <div className="plugin-actions">
          <button className="btn btn-secondary btn-sm" onClick={() => onSettings(plugin.id)}>
            <Settings2 size={15} /> {plugin.page.type === 'ai.subtitle' ? '管理模型' : '插件设置'}
          </button>
          <button className="btn btn-secondary btn-sm" onClick={() => onView('queue')}>
            <ListVideo size={16} /> 任务队列 {jobsCount}
          </button>
        </div>
      </header>
      <section className="panel-card video-input">
        <div className="plugin-row">
          <h2>输入文件</h2>
          {activeFile ? (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setUseLibraryFile(false)}>
              改选其他本地文件
            </button>
          ) : customPaths.length > 0 ? (
            <div className="plugin-actions">
              <span className="plugin-input-count">已选 {customPaths.length} 个文件</span>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setCustomPaths([])}>
                清空
              </button>
            </div>
          ) : null}
        </div>
        {activeFile ? (
          <div className="plugin-id">
            <FileVideo size={22} />
            <div>
              <strong>{activeFile.fileName}</strong>
              <p>{activeFile.driveName} · {activeFile.relativePath} · {formatBytes(activeFile.sizeBytes)}</p>
            </div>
          </div>
        ) : (
          <>
            <div className="plugin-input-bar">
              <input
                type="text"
                className="input"
                aria-label={isTranslate ? '输入本地字幕路径' : '输入本地视频路径'}
                value={draftPath}
                onChange={(e) => setDraftPath(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addDraftPath();
                  }
                }}
                placeholder={isTranslate
                  ? '输入或粘贴本地 .srt 字幕路径（支持非片库文件），按回车添加'
                  : '输入或粘贴本地视频文件路径（支持非片库文件），按回车添加'}
              />
              {draftPath.trim() && (
                <button type="button" className="btn btn-secondary btn-sm" onClick={addDraftPath}>
                  <Plus size={14} /> 添加
                </button>
              )}
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={picking || Boolean(state.operation)}
                onClick={() => void pickLocalFiles()}
              >
                <FolderOpen size={14} /> {isTranslate ? '选择本地字幕' : '选择本地视频'}
              </button>
            </div>
            {customPaths.length > 0 ? (
              <div className="plugin-file-list">
                {customPaths.map((filePath) => (
                  <div className="plugin-file-item" key={filePath}>
                    {isTranslate ? <FileText size={16} /> : <FileVideo size={16} />}
                    <div className="plugin-file-meta">
                      <strong title={filePath}>{filePath.split(/[\\/]/).pop() || filePath}</strong>
                      <span className="mono" title={filePath}>{filePath}</span>
                    </div>
                    <button
                      type="button"
                      className="plugin-file-remove"
                      aria-label={`移除 ${filePath}`}
                      onClick={() => setCustomPaths((prev) => prev.filter((p) => p !== filePath))}
                    >
                      <X size={14} />
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <p className="plugin-input-hint">
                {isTranslate
                  ? '支持任意本机 UTF-8 SRT 文件，不限于片库已收录目录；也可留空，点击下方按钮时再选择。'
                  : '支持任意本机视频文件，不限于片库已收录目录；也可留空，点击下方按钮时再选择。'}
              </p>
            )}
            {pickError && <div role="alert" className="plugin-error">{pickError}</div>}
          </>
        )}
        {!isTranslate && !ready && (
          <div className="plugin-row plugin-runtime">
            <span>此插件需要 FFmpeg 运行库，请在「播放与媒体」中配置。</span>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => onSettings('player')}>
              <Settings2 size={14} /> 前往配置
            </button>
          </div>
        )}
        {feedback}
      </section>
      {plugin.page.type === 'media.export' ? (
        <VideoOptionsForm
          page={plugin.page}
          file={activeFile}
          inputPaths={resolvedInputPaths}
          pluginId={plugin.id}
          disabled={!ready || Boolean(state.operation)}
          onQueued={() => onView('queue')}
        />
      ) : (
        <AiPluginPanel
          state={state}
          file={activeFile}
          inputPaths={resolvedInputPaths}
          run={run}
          recognize={plugin.page.type === 'ai.subtitle'}
          onQueued={() => onView('queue')}
        />
      )}
    </div>
  );
}

interface VideoOptionsFormProps {
  pluginId: string;
  page: Extract<InstalledPlugin['page'], { type: 'media.export' }>;
  file?: MovieFileRecord;
  inputPaths?: string[];
  disabled: boolean;
  onQueued: () => void;
}

function VideoOptionsForm({ pluginId, page, file, inputPaths, disabled, onQueued }: VideoOptionsFormProps) {
  const [defaults] = useState(() => exportDefaults(pluginId, page));
  const [options, setOptions] = useState<VideoOptions>({
    mode: defaults.mode, container: 'mp4', height: 0, fps: 0, quality: 23, hardware: 'cpu',
  });
  const [besideSource, setBesideSource] = useState(defaults.besideSource);
  const [outputDir, setOutputDir] = useState('');
  const [choosing, setChoosing] = useState(false);
  const [error, setError] = useState('');
  const encode = options.mode === 'h264' || options.mode === 'hevc';
  const cleanedOutputDir = normalizeInputPath(outputDir);
  const hasInputs = Boolean(file || (inputPaths && inputPaths.length > 0));
  const needsOutputDialog = !besideSource && !cleanedOutputDir;

  const submit = async () => {
    setChoosing(true);
    setError('');
    try {
      const queued = await bridge!.run({
        type: 'convert',
        pluginId,
        options,
        fileId: file?.id,
        inputPaths: file ? undefined : inputPaths,
        besideSource,
        outputDir: besideSource ? undefined : cleanedOutputDir || undefined,
      });
      if (queued) onQueued();
    } catch (err) {
      setError(message(err));
    } finally {
      setChoosing(false);
    }
  };

  return (
    <section className="panel-card video-options">
      <h2>处理设置</h2>
      <div className="video-fields">
        <div>处理方式
          <CustomSelect<VideoOptions['mode']> value={options.mode}
            onChange={(mode) => setOptions({ ...options, mode, container: mode === 'hevc' ? 'mp4' : options.container })}
            options={page.modes.map(value => ({ value, label: modeLabels[value] }))} />
        </div>
        {(encode || options.mode === 'copy') && (
          <div>输出格式
            <CustomSelect<VideoOptions['container']> value={options.container}
              onChange={(container) => setOptions({ ...options, container })}
              options={[{ value: 'mp4', label: options.mode === 'hevc' ? 'MP4 · iPhone 兼容' : 'MP4' }, { value: 'mkv', label: 'MKV' }]} />
          </div>
        )}
        {encode && (
          <>
            <div>分辨率上限
              <CustomSelect value={String(options.height)}
                onChange={(height) => setOptions({ ...options, height: Number(height) as VideoOptions['height'] })}
                options={[
                  { value: '0', label: '原始分辨率' }, { value: '2160', label: '4K UHD · 2160p' },
                  ...[1080, 720, 480].map((h) => ({ value: String(h), label: h + 'p' })),
                ]} />
            </div>
            <div>帧率
              <CustomSelect value={String(options.fps)} searchable={false}
                onChange={(fps) => setOptions({ ...options, fps: Number(fps) as VideoOptions['fps'] })}
                options={[
                  { value: '0', label: '跟随原视频' },
                  ...[15, 23.976, 24, 25, 29.97, 30, 48, 50, 59.94, 60, 120].map((fps) => ({ value: String(fps), label: fps + ' fps' })),
                ]} />
            </div>
            <div>画质
              <CustomSelect value={String(options.quality)}
                onChange={(quality) => setOptions({ ...options, quality: Number(quality) as VideoOptions['quality'] })}
                options={[{ value: '18', label: '高画质' }, { value: '23', label: '均衡' }, { value: '28', label: '小体积' }]} />
            </div>
            <div>编码器
              <CustomSelect<VideoOptions['hardware']> value={options.hardware} onChange={(hardware) => setOptions({ ...options, hardware })}
                options={[
                  { value: 'cpu', label: 'CPU 软件编码' }, { value: 'nvenc', label: 'NVIDIA NVENC' },
                  { value: 'qsv', label: 'Intel QSV' }, { value: 'amf', label: 'AMD AMF' },
                ]} />
            </div>
          </>
        )}
      </div>
      <div className="video-output">
        <strong>输出位置</strong>
        <label><input type="radio" name="output" checked={besideSource} onChange={() => setBesideSource(true)} /> 原视频所在目录</label>
        <label><input type="radio" name="output" checked={!besideSource} onChange={() => setBesideSource(false)} /> 指定输出目录</label>
      </div>
      {!besideSource && (
        <div className="plugin-input-bar" style={{ marginBottom: 12 }}>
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
            disabled={disabled || choosing}
            onClick={async () => {
              const picked = await window.javShelfDesktop?.pickFolder();
              if (picked) setOutputDir(picked);
            }}
          >
            <FolderOpen size={14} /> 选择文件夹
          </button>
        </div>
      )}
      {options.mode === 'hevc' && (
        <p>{options.container === 'mp4'
          ? '使用 hvc1、8 位 HEVC 和 AAC 立体声。较旧的 iPhone 建议选 1080p、30 fps。'
          : '如需在 iPhone 上直接播放，请选择 MP4。'}</p>
      )}
      <p>{options.mode === 'subtitle' ? '提取第一条内嵌文字字幕，不支持图片字幕。'
        : options.mode === 'audio' ? '将第一条音轨导出为 AAC 音频。'
        : '保留第一条视频和音频轨道，不包含字幕。'}</p>
      {encode && options.hardware !== 'cpu' && <p>硬件编码需要对应显卡、驱动和 FFmpeg 编码器支持。</p>}
      <p className="video-safe"><CheckCircle2 size={15} /> 保留原文件，输出目录中已有同名文件会提示失败。</p>
      {(encode || options.mode === 'copy') && <p>输出到开启自动监听的片库目录，符合扫描条件的视频会自动入库。</p>}
      {error && <div role="alert" className="plugin-error">{error}</div>}
      <div className="plugin-actions">
        <button className="btn btn-primary" disabled={disabled || choosing} onClick={() => void submit()}>
          {hasInputs && !needsOutputDialog ? <Plus size={15} /> : <FolderOpen size={15} />}{' '}
          {hasInputs
            ? (needsOutputDialog
                ? `选择输出目录并加入队列${inputPaths && inputPaths.length > 1 ? `（${inputPaths.length} 个文件）` : ''}`
                : `加入队列${inputPaths && inputPaths.length > 1 ? `（${inputPaths.length} 个文件）` : ''}`)
            : (needsOutputDialog ? '选择视频和输出目录' : '选择视频并加入队列')}
        </button>
      </div>
    </section>
  );
}
