import { useState } from 'react';
import { Archive, ChevronDown, Download, ExternalLink, FolderOpen, Package, RefreshCw, Trash2 } from 'lucide-react';
import type { MediaTools, PluginAction, PluginState } from '../../../shared/plugins';
import { formatBytes } from '../api/client';
import { useConfirm } from './ConfirmDialog';
import '../styles/plugins.css';

const sourceLabels = { managed: '应用托管', linked: '关联本机', custom: '自定义路径', system: '系统 PATH' };
const emptyPaths = { ffmpegPath: '', ffprobePath: '' };

export function RuntimeSettings({ state, onNotify }: { state: PluginState; onNotify: (message: string) => void }) {
  const confirm = useConfirm();
  const { runtimePackage: pkg, runtime, activeRuntime: active, customPaths, runtimeError, operation } = state;
  const bridge = window.javShelfDesktop!.plugins;
  const [draft, setDraft] = useState<MediaTools | null>(null);
  const [error, setError] = useState('');
  const paths = draft ?? customPaths ?? emptyPaths;
  const busy = state.jobs.some(job => job.status === 'running' || job.status === 'queued');
  const locked = Boolean(operation || busy);
  const users = state.installed.filter(p => p.enabled && !p.removing && [1, 2].includes(p.apiVersion) && p.page.type !== 'ai.translate').map(p => p.name);
  const source = active?.source ?? (customPaths ? 'custom' : runtime?.managed ? 'managed' : 'linked');

  async function run(action: PluginAction) {
    setError('');
    try {
      if (!await bridge.run(action)) return;
      if (action.type === 'checkRuntime') {
        const next = await bridge.state();
        onNotify(next.runtimeUpdateAvailable ? `可更新至 ${next.runtimePackage.version}` :
          next.runtime?.managed ? '托管运行库已是最新版本' : `可下载托管版本 ${next.runtimePackage.version}`);
      } else if (action.type === 'setRuntimePaths') {
        setDraft(null);
        onNotify(action.paths ? '已验证并应用自定义路径' : '已恢复自动选择');
      } else if (action.type === 'enableRuntime') {
        const next = await bridge.state();
        onNotify(next.activeRuntime ? '已验证 FFmpeg 和 FFprobe' : '系统 PATH 中未找到完整的 FFmpeg 和 FFprobe');
      }
    } catch (err) {
      setError(String(err).replace(/^Error: Error invoking remote method '[^']+': Error: /, ''));
    }
  }

  const remove = async () => {
    const ok = runtime?.managed
      ? await confirm({
          title: '移除托管的 FFmpeg 运行库？',
          message: '移除后，依赖它的截帧、兼容播放或视频插件可能暂时不可用。插件本体、原视频及导出结果会被保留。',
          confirmLabel: '移除运行库',
          cancelLabel: '保留运行库',
          tone: 'danger',
        })
      : await confirm({
          title: '解除 FFmpeg 关联？',
          message: '仅解除软件内的路径关联，不会删除本机程序。',
          confirmLabel: '解除关联',
          cancelLabel: '保持关联',
          tone: 'danger',
        });
    if (ok) void run({ type: 'removeRuntime' });
  };

  return (
    <div className="panel-card settings-card runtime-settings">
      <div className="plugin-row">
        <div className="plugin-title">
          <Package size={17} color="var(--accent)" />
          <h3>FFmpeg 运行库</h3>
          <span className={`plugin-status ${active ? 'completed' : runtimeError ? 'failed' : ''}`}>
            {active ? '已就绪' : runtimeError ? '不可用' : runtime ? '未启用' : '未配置'}
          </span>
        </div>
        {(!customPaths && (!runtime || runtime.managed)) && (
          <button type="button" className="btn btn-ghost btn-sm" disabled={Boolean(operation)}
            onClick={() => void run({ type: 'checkRuntime' })}><RefreshCw size={14} /> 检查更新</button>
        )}
      </div>
      <p>扫描、封面截帧、网页兼容播放和视频处理插件共用同一套 FFmpeg 与 FFprobe。</p>
      {runtimeError && <div role="alert" className="plugin-error">{runtimeError}</div>}
      {error && error !== runtimeError && <div role="alert" className="plugin-error">{error}</div>}
      <div className="runtime-summary">
        {active || customPaths || runtime ? (
          <span>{sourceLabels[source]}{active && <strong> · {active.version}</strong>}
            {active?.source === 'managed' && active.version === pkg.version && ` · 下载包 ${formatBytes(pkg.size)}`}
          </span>
        ) : <span>Windows x64 · {pkg.version} · 下载包 {formatBytes(pkg.size)}</span>}
        {users.length > 0 && <span>依赖此运行库的插件 · {users.join('、')}</span>}
      </div>
      {operation ? (
        <div className="plugin-operation" role="status">
          <div className="plugin-row">
            <span>{operation.label} {operation.progress !== null && operation.progress + '%'}</span>
            {operation.progress !== null && <button type="button" className="btn btn-ghost btn-sm"
              onClick={() => void run({ type: 'cancelInstall' })}>{operation.moving ? '取消迁移' : '取消下载'}</button>}
          </div>
          <progress max={100} value={operation.progress ?? undefined} />
        </div>
      ) : (
        <div className="plugin-actions">
          {!runtime && !customPaths && (
            <>
              <button type="button" className="btn btn-primary btn-sm" disabled={locked} onClick={() => void run({ type: 'installRuntime' })}>
                <Download size={14} /> {active ? '改用托管版本' : '下载并安装'}
              </button>
              <button type="button" className="btn btn-secondary btn-sm" disabled={locked} onClick={() => void run({ type: 'linkRuntime' })}>
                <FolderOpen size={14} /> 关联本机程序
              </button>
              <button type="button" className="btn btn-secondary btn-sm" disabled={locked} onClick={() => void run({ type: 'importRuntime' })}>
                <Archive size={14} /> 导入离线 ZIP
              </button>
            </>
          )}
          {!customPaths && state.runtimeUpdateAvailable && (
            <button type="button" className="btn btn-primary btn-sm" disabled={locked}
              onClick={() => void run({ type: 'installRuntime' })}>更新至 {pkg.version}</button>
          )}
          {active && <button type="button" className="btn btn-secondary btn-sm" onClick={() => void run({ type: 'openRuntime' })}>
            <FolderOpen size={14} /> 打开目录
          </button>}
          {runtime && !customPaths && (
            <button type="button" className="btn btn-ghost btn-sm" disabled={locked} onClick={() => void remove()}>
              <Trash2 size={14} /> {runtime.managed ? '移除托管运行库' : '解除关联'}
            </button>
          )}
          <button type="button" className="btn btn-ghost btn-sm" disabled={locked} onClick={() => void run({ type: 'enableRuntime' })}>
            <RefreshCw size={14} /> {runtime && !runtime.enabled && !customPaths ? '启用运行库' : '重新检测'}
          </button>
        </div>
      )}
      {busy && <p>请等待队列任务结束或取消任务后，再更改运行库。</p>}
      <details className="runtime-advanced">
        <summary>高级设置 <ChevronDown size={14} /></summary>
        <div className="settings-card">
          <p>自定义路径优先。只填一项时会在同目录查找另一项。两项均验证通过后立即生效。</p>
          <div className="settings-field-grid">
            {(['ffmpegPath', 'ffprobePath'] as const).map(key => {
              const tool = key === 'ffmpegPath' ? 'FFmpeg' : 'FFprobe';
              return (
                <label className="runtime-field" key={key}>
                  <span>{tool} 路径</span>
                  <input className="input mono" value={paths[key]} disabled={locked}
                    placeholder={active?.[key] ?? `指定 ${tool.toLowerCase()}.exe 的完整路径`}
                    title={active?.[key]} onChange={e => setDraft({ ...paths, [key]: e.target.value })}
                    onKeyDown={e => { if (e.key === 'Enter') e.preventDefault(); }} />
                </label>
              );
            })}
          </div>
          <div className="plugin-row">
            <div className="plugin-actions">
              <button type="button" className="btn btn-secondary btn-sm" disabled={locked || (!paths.ffmpegPath.trim() && !paths.ffprobePath.trim())}
                onClick={() => void run({ type: 'setRuntimePaths', paths })}>验证并应用</button>
              {customPaths && <button type="button" className="btn btn-ghost btn-sm" disabled={locked}
                onClick={() => void run({ type: 'setRuntimePaths', paths: null })}>恢复自动选择</button>}
            </div>
            <button type="button" className="btn btn-ghost btn-sm" title={pkg.url}
              onClick={() => void window.javShelfDesktop!.openExternal!(pkg.url)}>
              下载指定 ZIP <ExternalLink size={12} />
            </button>
          </div>
        </div>
      </details>
    </div>
  );
}
