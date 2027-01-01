import { useEffect, useState } from 'react';
import { FolderOpen, HardDrive, RefreshCw, RotateCcw } from 'lucide-react';
import type { PluginState, PluginStorageInfo } from '../../../shared/plugins';
import { formatBytes } from '../api/client';
import { aiError } from './AiSettings';
import { useConfirm } from './ConfirmDialog';

export function PluginStoragePanel({ active, plugins, migrating, onNotify }: {
  active: boolean;
  plugins: PluginState;
  migrating: boolean;
  onNotify: (message: string) => void;
}) {
  const confirm = useConfirm();
  const desktop = window.javShelfDesktop!;
  const bridge = desktop.plugins;
  const [info, setInfo] = useState<PluginStorageInfo>();
  const [target, setTarget] = useState<string>();
  const [statsError, setStatsError] = useState('');
  const [error, setError] = useState('');
  const [warning, setWarning] = useState('');
  const [starting, setStarting] = useState(false);
  const operation = plugins.operation;
  const moving = operation?.moving;
  const busy = Boolean(operation);
  const processing = plugins.jobs.some(job => job.status === 'queued' || job.status === 'running');
  const locked = starting || migrating || busy || processing;

  async function refresh() {
    try {
      setInfo(await bridge.storageInfo());
      setStatsError('');
    } catch (err) {
      setStatsError(aiError(err));
    }
  }

  useEffect(() => {
    if (active && !busy) void refresh();
  }, [active, busy]);

  async function pick() {
    const folder = await desktop.pickFolder();
    if (folder) {
      setTarget(folder);
      setError('');
    }
  }

  async function move(destination: string | null) {
    if (!info) return;
    const next = destination ?? info.defaultDirectory;
    const ok = await confirm({
      title: destination === null ? '恢复插件默认存储目录？' : '迁移插件与模型存储目录？',
      message: `将插件、托管运行库和模型（${formatBytes(info.totalBytes)}）迁移至：\n${next}\n\n校验通过后自动切换目录并清理旧副本。不会移动影片、片库数据库或关联的外部程序。`,
      confirmLabel: destination === null ? '恢复并迁移' : '开始迁移',
      cancelLabel: '暂不迁移',
    });
    if (!ok) return;
    setStarting(true);
    setError('');
    setWarning('');
    try {
      const result = await bridge.moveStorage(destination);
      setTarget(undefined);
      if (result.warning) setWarning(result.warning);
      onNotify(result.warning || '插件与模型已迁移，新目录已生效');
    } catch (err) {
      setError(aiError(err));
    } finally {
      setStarting(false);
    }
  }

  const next = target ?? info?.directory ?? '';
  return (
    <div className="panel-card settings-card plugin-storage">
      <div className="plugin-row">
        <h3 className="plugin-title"><HardDrive size={16} color="var(--accent)" /> 插件与模型存储目录</h3>
        <div className="plugin-actions">
          <button type="button" className="btn btn-ghost btn-sm" disabled={busy}
            onClick={() => void refresh()}><RefreshCw size={14} /> 刷新占用</button>
          <button type="button" className="btn btn-secondary btn-sm" disabled={Boolean(moving)}
            onClick={() => void bridge.run({ type: 'openPluginStorage' }).catch(err => setError(aiError(err)))}>
            <FolderOpen size={14} /> 打开目录
          </button>
        </div>
      </div>
      {info && <>
        <div className="settings-storage-stats">
          {([
            ['总占用', info.totalBytes], ['插件与配置', info.pluginBytes],
            ['运行库', info.runtimeBytes], ['语音模型', info.modelBytes],
          ] as const).map(([label, bytes]) => (
            <div key={label} className="settings-storage-pill">
              <span>{label}</span><strong className="mono">{formatBytes(bytes)}</strong>
            </div>
          ))}
        </div>
        <p>包含已安装的插件、托管 FFmpeg、Whisper、CUDA 和 Vulkan，不含外部关联程序与影片。切换后新下载也会保存在这里。</p>
        <div className="settings-field-grid">
          <label htmlFor="plugin-storage-dir">存储目录</label>
          <div className="plugin-actions">
            <input id="plugin-storage-dir" className="input mono" value={next} disabled={Boolean(moving)}
              onChange={e => { setTarget(e.target.value); setError(''); }} onKeyDown={e => { if (e.key === 'Enter') e.preventDefault(); }}
              placeholder="输入新目录或选择空文件夹" />
            <button type="button" className="btn btn-secondary btn-sm" disabled={Boolean(moving)}
              onClick={() => void pick().catch(err => setError(aiError(err)))}>选择目录</button>
          </div>
        </div>
        {next.trim() !== info.directory && <p className="plugin-storage-current">当前目录 · {info.directory}</p>}
      </>}
      {statsError && <div role="alert" className="plugin-error">{statsError}</div>}
      {error && <div role="alert" className="plugin-error">{error}</div>}
      {warning && <div role="alert" className="plugin-error">{warning}</div>}
      {moving ? <div className="plugin-operation" role="status">
        <div className="plugin-row">
          <span>{operation.label} {operation.progress !== null && operation.progress + '%'}</span>
          {operation.progress !== null && <button type="button" className="btn btn-ghost btn-sm"
            onClick={() => void bridge.run({ type: 'cancelInstall' }).catch(err => setError(aiError(err)))}>取消迁移</button>}
        </div>
        <progress max={100} value={operation.progress ?? undefined} />
      </div> : info && (
        <div className="plugin-row">
          <span className="ai-note">{processing || busy ? '等待当前任务结束后即可迁移。' : '请选择新建或空白的专用目录。'}</span>
          <div className="plugin-actions">
            {info.directory !== info.defaultDirectory && (
              <button type="button" className="btn btn-ghost btn-sm" disabled={locked} onClick={() => void move(null)}>
                <RotateCcw size={14} /> 恢复默认
              </button>
            )}
            <button type="button" className="btn btn-primary btn-sm" disabled={locked || !next.trim() || next.trim() === info.directory}
              onClick={() => void move(next.trim())}>迁移并切换目录</button>
          </div>
        </div>
      )}
    </div>
  );
}
