import { AlertTriangle, Terminal } from 'lucide-react';
import type { PluginOperation } from '../../../shared/plugins';
import { formatBytes } from '../api/client';

interface OperationProgressProps {
  operation: PluginOperation;
  onCancel?: () => void;
}

function formatSpeed(bps: number): string {
  if (bps <= 0) return '0 B/s';
  return `${formatBytes(bps)}/s`;
}

export function OperationProgress({ operation, onCancel }: OperationProgressProps) {
  const hasSpeed = typeof operation.speedBps === 'number';
  const hasDownloaded = typeof operation.downloadedBytes === 'number' && operation.downloadedBytes > 0;
  const hasTotal = typeof operation.totalBytes === 'number' && operation.totalBytes > 0;
  const logs = operation.logs ?? [];

  return (
    <div className="plugin-operation plugin-op-card" role="status">
      <div className="plugin-row">
        <div className="plugin-op-title">
          <strong>{operation.label}</strong>
          {operation.progress !== null && (
            <span className="plugin-op-pct">{operation.progress}%</span>
          )}
        </div>
        <div className="plugin-actions">
          {(hasSpeed || hasDownloaded) && (
            <span className="plugin-op-metrics mono">
              {hasSpeed && <span>{formatSpeed(operation.speedBps!)}</span>}
              {hasDownloaded && (
                <span>
                  {formatBytes(operation.downloadedBytes!)}
                  {hasTotal ? ` / 约 ${formatBytes(operation.totalBytes!)}` : ''}
                </span>
              )}
            </span>
          )}
          {onCancel && operation.progress !== null && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={onCancel}>
              {operation.moving ? '取消迁移' : '取消下载'}
            </button>
          )}
        </div>
      </div>

      <progress max="100" value={operation.progress ?? undefined} />

      {operation.detail && (
        <p className="plugin-op-detail">{operation.detail}</p>
      )}

      {operation.stalled && (
        <div className="plugin-op-stall" role="alert">
          <AlertTriangle size={15} />
          <span>
            下载速度已连续 20 秒为 0 B/s，可能被当前网络或节点限速。可先点击「取消下载」（已下载缓存会自动保留，重试可续传），切换「国内镜像 / 官方源」或在「网络与代理」中开启代理后重试。
          </span>
        </div>
      )}

      {logs.length > 0 && (
        <details className="plugin-op-logs">
          <summary>
            <Terminal size={13} /> 查看详细日志（最近 {logs.length} 行）
          </summary>
          <pre className="mono">{logs.join('\n')}</pre>
        </details>
      )}
    </div>
  );
}
