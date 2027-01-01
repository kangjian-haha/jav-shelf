import { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  ExternalLink,
  RefreshCw,
  RotateCw,
  Sparkles,
} from 'lucide-react';
import type { UpdaterState } from '../../../shared/updater';
import { formatBytes } from '../api/client';

const RELEASES_URL = 'https://github.com/kangjian-haha/jav-shelf/releases';

interface UpdateSettingsProps {
  onNotify: (msg: string) => void;
}

function formatCheckedAt(iso: string | null): string | null {
  if (!iso) return null;
  try {
    return new Date(iso).toLocaleString('zh-CN', {
      hour12: false,
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return null;
  }
}

export function UpdateSettings({ onNotify }: UpdateSettingsProps) {
  const updaterBridge = window.javShelfDesktop?.updater;
  const [state, setState] = useState<UpdaterState>({
    status: updaterBridge ? 'idle' : 'unsupported',
    currentVersion: __APP_VERSION__,
    availableVersion: null,
    releaseDate: null,
    releaseNotes: null,
    progress: null,
    error: null,
    checkedAt: null,
    canAutoUpdate: false,
    releasesUrl: RELEASES_URL,
  });

  useEffect(() => {
    if (!updaterBridge) return;
    const unsubscribe = updaterBridge.subscribe(setState);
    updaterBridge
      .state()
      .then(setState)
      .catch((err) => onNotify(err instanceof Error ? err.message : '读取更新状态失败'));
    return unsubscribe;
  }, [updaterBridge, onNotify]);

  const openReleases = () => {
    const url = state.releasesUrl || RELEASES_URL;
    if (window.javShelfDesktop?.openExternal) {
      void window.javShelfDesktop.openExternal(url);
    } else {
      window.open(url, '_blank', 'noopener,noreferrer');
    }
  };

  const handleCheck = async () => {
    if (!updaterBridge) return;
    try {
      const next = await updaterBridge.check();
      setState(next);
      if (next.status === 'not-available') {
        onNotify(`当前已是最新版本 v${next.currentVersion}`);
      } else if (next.status === 'available' && next.availableVersion) {
        onNotify(`发现新版本 v${next.availableVersion}`);
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '检查更新失败');
    }
  };

  const handleDownload = async () => {
    if (!updaterBridge) return;
    try {
      const next = await updaterBridge.download();
      setState(next);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '下载更新失败');
    }
  };

  const handleInstall = async () => {
    if (!updaterBridge) return;
    try {
      onNotify('正在关闭本地服务并启动更新安装程序…');
      await updaterBridge.install();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '启动安装程序失败');
    }
  };

  const checkedText = formatCheckedAt(state.checkedAt);
  const pct = state.progress ? Math.round(state.progress.percent) : 0;

  return (
    <div className="panel-card settings-card">
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <div style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: 8 }}>
            <Sparkles size={16} color="var(--accent)" />
            应用更新
          </div>
          <span className="badge badge-part mono" style={{ fontSize: 12 }}>
            当前版本 v{state.currentVersion}
          </span>
          {state.status === 'available' && state.availableVersion && (
            <span className="badge badge-4k mono" style={{ fontSize: 12 }}>
              发现新版本 v{state.availableVersion}
            </span>
          )}
          {state.status === 'downloaded' && state.availableVersion && (
            <span className="badge badge-4k mono" style={{ fontSize: 12 }}>
              v{state.availableVersion} 已下载就绪
            </span>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          {state.canAutoUpdate && state.status !== 'downloading' && state.status !== 'downloaded' && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={state.status === 'checking'}
              onClick={() => void handleCheck()}
            >
              <RefreshCw size={14} className={state.status === 'checking' ? 'spin' : undefined} />
              {state.status === 'checking' ? '正在检查…' : '检查更新'}
            </button>
          )}
          <button type="button" className="btn btn-ghost btn-sm" onClick={openReleases}>
            <ExternalLink size={14} />
            GitHub Releases
          </button>
        </div>
      </div>

      {state.status === 'not-available' && (
        <div className="updater-status-row is-ok">
          <CheckCircle2 size={15} />
          <span>当前已是最新版本{checkedText ? `（上次检查：${checkedText}）` : ''}</span>
        </div>
      )}

      {state.status === 'available' && state.availableVersion && (
        <div className="updater-callout">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
            <div>
              <div style={{ fontWeight: 600, fontSize: 14 }}>
                新版本 v{state.availableVersion} 已发布
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
                下载完成后可一键重启并自动覆盖安装，本地数据库、封面缓存与配置将完整保留。
              </div>
            </div>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => void handleDownload()}>
              <Download size={14} />
              下载更新
            </button>
          </div>
          {state.releaseNotes && (
            <pre className="updater-notes">{state.releaseNotes}</pre>
          )}
        </div>
      )}

      {state.status === 'downloading' && (
        <div className="updater-callout">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, fontSize: 13 }}>
            <span style={{ fontWeight: 600 }}>
              正在下载 v{state.availableVersion ?? ''}…
            </span>
            <span className="mono" style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
              {pct}%
              {state.progress && state.progress.total > 0
                ? ` · ${formatBytes(state.progress.transferred)} / ${formatBytes(state.progress.total)}`
                : ''}
              {state.progress && state.progress.bytesPerSecond > 0
                ? ` · ${formatBytes(state.progress.bytesPerSecond)}/s`
                : ''}
            </span>
          </div>
          <div className="updater-progress-track" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
            <div className="updater-progress-fill" style={{ width: `${pct}%` }} />
          </div>
        </div>
      )}

      {state.status === 'downloaded' && (
        <div className="updater-callout">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
            <div>
              <div style={{ fontWeight: 600, fontSize: 14, color: 'var(--accent-emerald)' }}>
                新版本 v{state.availableVersion ?? ''} 已下载完成
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
                点击「立即重启并安装」将安全停止本地服务并启动安装程序；若稍后手动退出应用，也会在退出时自动安装。
              </div>
            </div>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => void handleInstall()}>
              <RotateCw size={14} />
              立即重启并安装
            </button>
          </div>
          {state.releaseNotes && (
            <pre className="updater-notes">{state.releaseNotes}</pre>
          )}
        </div>
      )}

      {state.status === 'error' && state.error && (
        <div className="updater-status-row is-error">
          <AlertCircle size={15} style={{ flexShrink: 0 }} />
          <span>{state.error}</span>
        </div>
      )}

      {state.status === 'unsupported' && (
        <div style={{ fontSize: 12.5, color: 'var(--text-muted)', lineHeight: 1.6 }}>
          当前运行环境（网页端、开发模式或非 Windows 安装版）不支持应用内自动更新。
          Windows 安装版（NSIS）会在启动后静默检查 GitHub Releases 并在本页支持一键下载与安装。
        </div>
      )}

      <div style={{ fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.6 }}>
        更新检查与下载会自动复用「刮削与数据源」中的代理设置；若国内直连 GitHub 较慢，请开启代理后再检查更新。
      </div>
    </div>
  );
}
