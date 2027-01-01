import { useCallback, useEffect, useRef, useState } from 'react';
import { Copy, Smartphone, Wifi, X } from 'lucide-react';
import { api } from '../api/client';
import type { LanInfo } from '../types';
import { useDialogA11y } from '../hooks/useDialogA11y';

interface LanConnectModalProps {
  onClose: () => void;
  onNotify: (msg: string) => void;
}

export function LanConnectModal({ onClose, onNotify }: LanConnectModalProps) {
  const [info, setInfo] = useState<LanInfo | null>(null);
  const [error, setError] = useState('');
  const dialogRef = useRef<HTMLDivElement | null>(null);

  useDialogA11y(true, dialogRef, onClose);

  const loadInfo = useCallback(() => {
    setError('');
    api
      .getLanInfo()
      .then(setInfo)
      .catch((err) => setError(err instanceof Error ? err.message : '无法获取局域网地址'));
  }, []);

  useEffect(() => {
    loadInfo();
  }, [loadInfo]);

  const copyUrl = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      onNotify('已复制局域网地址');
    } catch {
      onNotify(url);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="lan-connect-title"
        tabIndex={-1}
        className="detail-modal"
        style={{ maxWidth: 480 }}
        onClick={(e) => e.stopPropagation()}
      >
        <button type="button" className="detail-close" onClick={onClose} aria-label="关闭局域网连接弹窗">
          <X size={18} />
        </button>

        <div style={{ padding: 28, display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', gap: 16 }}>
          <h2 id="lan-connect-title" style={{ margin: 0, fontSize: 17, display: 'inline-flex', alignItems: 'center', gap: 8, color: 'var(--accent-amber)', fontWeight: 600 }}>
            <Smartphone size={20} />
            手机局域网连接观看
          </h2>

          <p style={{ margin: 0, fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.6 }}>
            确保手机与这台 Windows 电脑连接在同一个 Wi-Fi 下，用手机相机或浏览器扫码即可浏览海报墙并直接串流播放。
          </p>

          {info ? (
            <>
              <div
                style={{
                  background: '#f5f2eb',
                  padding: 12,
                  borderRadius: 14,
                  boxShadow: '0 10px 28px rgba(0,0,0,0.4)',
                }}
              >
                <img src={info.qrDataUrl} alt="局域网连接二维码" style={{ width: 210, height: 210 }} />
              </div>

              <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: 8 }}>
                {(info.addresses.length > 0 ? info.addresses : [{ interfaceName: 'Local', ip: '127.0.0.1', url: info.primaryUrl }]).map(
                  (addr) => (
                    <div
                      key={addr.url}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '9px 12px',
                        borderRadius: 10,
                        background: 'var(--bg-surface)',
                        border: '1px solid var(--border-subtle)',
                      }}
                    >
                      <div style={{ textAlign: 'left' }}>
                        <div className="mono" style={{ fontSize: 13, color: 'var(--accent-amber)', fontWeight: 600 }}>
                          {addr.url}
                        </div>
                        <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>网卡：{addr.interfaceName}</div>
                      </div>
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => void copyUrl(addr.url)}>
                        <Copy size={13} /> 复制
                      </button>
                    </div>
                  ),
                )}
              </div>

              <div
                style={{
                  width: '100%',
                  textAlign: 'left',
                  fontSize: 12,
                  color: 'var(--text-secondary)',
                  background: 'var(--bg-surface)',
                  padding: 12,
                  borderRadius: 10,
                  lineHeight: 1.65,
                }}
              >
                <div style={{ fontWeight: 600, color: 'var(--text-primary)', marginBottom: 4, display: 'flex', alignItems: 'center', gap: 6 }}>
                  <Wifi size={13} color="var(--accent-emerald)" /> 播放小贴士
                </div>
                • MP4 视频可直接在手机 Safari / Chrome 流畅拖拽播放。<br />
                • MKV / AVI / TS 视频可在影片页一键唤起手机上的 VLC / nPlayer / Infuse 零转码直出原画，或切换 FFmpeg 兼容模式。<br />
                • 若手机连不上，请在 Windows 防火墙中允许 JAV Shelf 访问专用网络（端口 {info.port}）。
              </div>
            </>
          ) : error ? (
            <div style={{ padding: 24, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
              <div role="alert" style={{ fontSize: 13, color: 'var(--accent-crimson)' }}>
                {error}。请确认局域网访问已开启后重试。
              </div>
              <button type="button" className="btn btn-secondary btn-sm" onClick={loadInfo}>
                重试获取
              </button>
            </div>
          ) : (
            <div style={{ padding: 40, color: 'var(--text-muted)' }}>正在获取局域网地址…</div>
          )}
        </div>
      </div>
    </div>
  );
}
