import { useEffect, useState } from 'react';
import {
  Archive, ArrowLeft, BadgeCheck, CheckCircle2, ChevronDown, Clapperboard, Compass, Download, ExternalLink, FileVideo,
  FolderOpen, HardDrive, ListVideo, Package, Plus, Puzzle, RefreshCw, Trash2,
} from 'lucide-react';
import type { InstalledPlugin, PluginIdentity, PluginAction, PluginState, VideoJob, VideoOptions } from '../../../shared/plugins';
import { formatBytes } from '../api/client';
import type { MovieFileRecord } from '../types';
import { CustomSelect } from './CustomSelect';
import '../styles/plugins.css';

const bridge = window.javShelfDesktop?.plugins;
const pluginStatuses = { enabled: '已启用', pending: '待配置', disabled: '已停用', incompatible: '接口不兼容', removing: '待清理' };
const modeLabels: Record<VideoOptions['mode'], string> = {
  h264: 'H.264 转码', hevc: 'H.265 转码', copy: '仅转封装', audio: '提取音频 · M4A', subtitle: '提取字幕 · SRT',
};
const statusLabels: Record<VideoJob['status'], string> = {
  queued: '等待中', running: '处理中', completed: '已完成', failed: '失败', cancelled: '已取消',
};

function message(error: unknown) {
  return String(error).replace(/^Error: Error invoking remote method '[^']+': Error: /, '');
}

export type PluginView = 'list' | 'discover' | 'queue' | { pluginId: string; file?: MovieFileRecord };

interface PluginCenterProps {
  view: PluginView;
  onView: (view: PluginView) => void;
  onNotify: (msg: string) => void;
}

export function PluginCenterPanel({ view, onView, onNotify }: PluginCenterProps) {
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
      plugin.id === view.pluginId && plugin.enabled && !plugin.removing && plugin.apiVersion === 1)) {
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
  const locked = Boolean(operation || active);
  const ready = Boolean(state.runtime?.enabled && !state.runtimeError);
  const statusOf = (item: InstalledPlugin) => {
    if (item.removing) return 'removing';
    if (item.apiVersion !== 1) return 'incompatible';
    if (!item.enabled) return 'disabled';
    return ready ? 'enabled' : 'pending';
  };
  const run = async (action: PluginAction) => {
    setError('');
    try {
      const done = await bridge.run(action);
      if (!done) return;
      if (action.type === 'check') {
        const result = await bridge.state();
        const updates = result.installed.filter(item => item.update).length + Number(result.runtimeUpdateAvailable);
        onNotify(updates ? `有 ${updates} 个可用更新` : '已检查插件和运行库，暂无可用更新');
      }
      if (action.type === 'installPlugin' || action.type === 'importPlugin') {
        onView('list');
        onNotify('插件安装完成');
      }
      if (action.type === 'uninstallPlugin') onNotify('已卸载插件，保留共享运行库');
      if (['installRuntime', 'importRuntime', 'linkRuntime'].includes(action.type)) onNotify('已检测到 FFmpeg 和 FFprobe');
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
              <button className="btn btn-ghost btn-sm" onClick={() => void run({ type: 'cancelInstall' })}>取消下载</button>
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
    if (!plugin || !plugin.enabled || plugin.removing || plugin.apiVersion !== 1) return null;
    return (
      <div className="plugins-page">
        <header className="plugin-row">
          <div className="plugin-title">
            <button className="btn btn-ghost btn-sm" aria-label="返回我的插件" onClick={() => onView('list')}>
              <ArrowLeft size={18} />
            </button>
            <Clapperboard size={22} color="var(--accent-emerald)" />
            <h1>{plugin.name}</h1>
          </div>
          <button className="btn btn-secondary btn-sm" onClick={() => onView('queue')}>
            <ListVideo size={16} /> 任务队列 {jobs.length}
          </button>
        </header>
        <section className="panel-card video-input">
          <h2>输入文件</h2>
          {file ? (
            <div className="plugin-id">
              <FileVideo size={22} />
              <div>
                <strong>{file.fileName}</strong>
                <p>{file.driveName} · {file.relativePath} · {formatBytes(file.sizeBytes)}</p>
              </div>
            </div>
          ) : <p>设置好参数后，可一次选择多个本地视频。</p>}
          {!ready && <RuntimeControls state={state} locked={locked} run={run} />}
          {feedback}
        </section>
        <VideoOptionsForm key={plugin.id} plugin={plugin} file={file} disabled={!ready || Boolean(operation)} onQueued={() => onView('queue')} />
      </div>
    );
  }

  const showQueue = view === 'queue';
  const tabs = [
    { key: 'list', label: '我的插件', icon: Puzzle, count: installed.length },
    { key: 'discover', label: '发现插件', icon: Compass, count: catalog.length },
    { key: 'queue', label: '任务队列', icon: ListVideo, count: jobs.length },
  ] as const;
  const open = (pluginId: string) => onView({ pluginId });
  const enabled = installed.filter(item => item.enabled && item.apiVersion === 1 && !item.removing);
  const runtime = <RuntimeControls state={state} locked={locked} run={run} />;
  return (
    <div className="plugins-page">
      <header className="plugin-row">
        <div>
          <h1>插件中心</h1>
          <p>管理本机插件、共享运行库和处理任务。</p>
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
              const busy = jobs.some(job => job.pluginId === item.id && ['running', 'queued'].includes(job.status));
              const managing = busy || Boolean(operation);
              return (
                <section className="panel-card plugin-package" key={item.id}>
                  <div className="plugin-row">
                    <PluginTitle plugin={item} official={item.source === 'official'} />
                    <span className={`plugin-status ${status}`}>{pluginStatuses[status]}</span>
                  </div>
                  <p>{item.page.modes.map(mode => modeLabels[mode]).join(' · ')}</p>
                  {busy && <p>请先取消任务或等待完成，再管理此插件。</p>}
                  <div className="plugin-row plugin-source">
                    <div className="plugin-actions">
                      {status !== 'incompatible' && status !== 'removing' && (
                        <button className="btn btn-secondary btn-sm" disabled={managing}
                          onClick={() => void run({ type: 'enablePlugin', pluginId: item.id, enabled: !item.enabled })}>
                          {item.enabled ? '停用' : '启用'}
                        </button>
                      )}
                      <button className="btn btn-ghost btn-sm" disabled={managing} onClick={() => {
                        if (window.confirm(`卸载「${item.name}」将移除插件和快捷入口，保留原视频、导出文件和运行库。确认卸载？`)) {
                          void run({ type: 'uninstallPlugin', pluginId: item.id });
                        }
                      }}>
                        <Trash2 size={14} /> {item.removing ? '重试卸载' : '卸载插件'}
                      </button>
                    </div>
                    <div className="plugin-actions">
                      {item.update && !item.removing && (
                        <button className="btn btn-secondary btn-sm" disabled={managing}
                          onClick={() => void run({ type: 'installPlugin', pluginId: item.id })}>更新至 {item.update}</button>
                      )}
                      {(status === 'enabled' || status === 'pending') && (
                        <button className="btn btn-primary btn-sm" onClick={() => open(item.id)}>打开插件</button>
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
            return (
              <section className="panel-card plugin-package" key={item.id}>
                <div className="plugin-row">
                  <PluginTitle plugin={item} official />
                  {item.apiVersion !== 1 ? <span className="plugin-status">需要接口 v{item.apiVersion}</span>
                    : current && !current.update ? <span className="plugin-status completed">已安装</span>
                    : <button className="btn btn-primary btn-sm" disabled={Boolean(operation)}
                        onClick={() => void run({ type: 'installPlugin', pluginId: item.id })}>
                        <Download size={15} /> {current ? '更新插件' : '安装插件'}
                      </button>}
                </div>
                <p>{item.description} · 插件包 {formatBytes(item.size)}</p>
              </section>
            );
          })}
        </div>
      )}
      {!showQueue && <section className="panel-card plugin-package plugin-shared">
        <h2>共享运行库</h2>
        {runtime}
      </section>}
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
                    {job.status === 'running' && <progress max="100" value={job.progress ?? undefined} />}
                    {job.error && <div className="plugin-error">{job.error}</div>}
                  </div>
                  <span className={`plugin-status ${job.status}`}>
                    {statusLabels[job.status]} {job.status === 'running' && job.progress !== null && `${job.progress}%`}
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


function PluginTitle({ plugin, official }: { plugin: PluginIdentity; official: boolean }) {
  return (
    <div className="plugin-id">
      <span className="plugin-logo"><Puzzle size={24} /></span>
      <div>
        <div className="plugin-title">
          <h2>{plugin.name}</h2>
          <span className="plugin-official">{official ? <><BadgeCheck size={14} /> 官方</> : '本地导入'}</span>
        </div>
        <p>v{plugin.version} · {plugin.id}</p>
      </div>
    </div>
  );
}

interface RuntimeControlsProps {
  state: PluginState;
  locked: boolean;
  run: (action: PluginAction) => Promise<void>;
}

function RuntimeControls({ state, locked, run }: RuntimeControlsProps) {
  const [expanded, setExpanded] = useState(false);
  const { runtimePackage: catalog, runtime: installed, runtimeUpdateAvailable: updateAvailable, runtimeError } = state;
  const source = !installed ? '未安装' : runtimeError ? '不可用' : !installed.enabled ? '未启用' : installed.managed ? '已安装' : '已关联本机';

  return (
    <>
      {runtimeError && <div role="alert" className="plugin-error">{runtimeError}</div>}
      <div className="plugin-row plugin-runtime">
        <span><Package size={15} /> FFmpeg + FFprobe · {source} · {installed ? installed.version : formatBytes(catalog.size)}</span>
        <div className="plugin-actions">
          {updateAvailable && (
            <button className="btn btn-secondary btn-sm" disabled={locked} onClick={() => void run({ type: 'installRuntime' })}>
              <Download size={14} /> 更新至 {catalog.version}
            </button>
          )}
          {!installed ? (
            <button className="btn btn-primary btn-sm" disabled={locked} onClick={() => void run({ type: 'installRuntime' })}>
              <Download size={15} /> 安装运行库
            </button>
          ) : (!installed.enabled || runtimeError) && (
            <button className="btn btn-primary btn-sm" disabled={locked} onClick={() => void run({ type: 'enableRuntime' })}>
              {runtimeError ? '重新检测' : '启用运行库'}
            </button>
          )}
          <button className="btn btn-secondary btn-sm" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
            管理 <ChevronDown size={14} />
          </button>
        </div>
      </div>
      {expanded && (
        <div className="plugin-settings">
          {installed ? (
            <>
              <div className="plugin-path mono">{installed.ffmpegPath}</div>
              <div className="plugin-actions">
                {runtimeError && !installed.managed && (
                  <button className="btn btn-secondary btn-sm" disabled={locked} onClick={() => void run({ type: 'linkRuntime' })}>
                    重新关联
                  </button>
                )}
                <button className="btn btn-ghost btn-sm" disabled={locked} onClick={() => {
                  const prompt = installed.managed ? '移除 FFmpeg 和 FFprobe 后，依赖该运行库的插件将需要重新配置。不会删除插件、影片或导出文件。' : '解除关联后，依赖该运行库的插件将需要重新配置。原程序将保留。';
                  if (window.confirm(prompt)) void run({ type: 'removeRuntime' });
                }}>
                  <Trash2 size={14} /> {installed.managed ? '移除托管运行库' : '解除关联'}
                </button>
              </div>
            </>
          ) : (
            <div className="plugin-actions">
              <button className="btn btn-secondary btn-sm" disabled={locked} onClick={() => void run({ type: 'importRuntime' })}>
                <Archive size={14} /> 导入离线 ZIP
              </button>
              <button className="btn btn-secondary btn-sm" disabled={locked} onClick={() => void run({ type: 'linkRuntime' })}>
                <FolderOpen size={14} /> 关联本机 FFmpeg
              </button>
            </div>
          )}
          <div className="plugin-row plugin-source">
            <span>更新源 · {state.localCatalog ? '本地插件仓库' : 'GitHub / jav-shelf-plugins'}</span>
            <button className="btn btn-ghost btn-sm" title={catalog.url}
              onClick={() => void window.javShelfDesktop!.openExternal!(catalog.url)}>
              下载指定 ZIP · {catalog.version} · Windows x64 <ExternalLink size={12} />
            </button>
          </div>
        </div>
      )}
    </>
  );
}

interface VideoOptionsFormProps {
  plugin: InstalledPlugin;
  file?: MovieFileRecord;
  disabled: boolean;
  onQueued: () => void;
}

function VideoOptionsForm({ plugin, file, disabled, onQueued }: VideoOptionsFormProps) {
  const [options, setOptions] = useState<VideoOptions>({
    mode: plugin.page.defaultMode, container: 'mp4', height: 0, fps: 0, quality: 23, hardware: 'cpu',
  });
  const [besideSource, setBesideSource] = useState(true);
  const [choosing, setChoosing] = useState(false);
  const [error, setError] = useState('');
  const encode = options.mode === 'h264' || options.mode === 'hevc';

  const submit = async () => {
    setChoosing(true);
    setError('');
    try {
      const queued = await bridge!.run({ type: 'convert', pluginId: plugin.id, options, fileId: file?.id, besideSource });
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
            options={plugin.page.modes.map(value => ({ value, label: modeLabels[value] }))} />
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
        <label><input type="radio" name="output" checked={!besideSource} onChange={() => setBesideSource(false)} /> 另选目录</label>
      </div>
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
          {file && besideSource ? <Plus size={15} /> : <FolderOpen size={15} />} {besideSource
            ? (file ? '加入队列' : '选择视频并加入队列')
            : (file ? '选择输出目录并加入队列' : '选择视频和输出目录')}
        </button>
      </div>
    </section>
  );
}
