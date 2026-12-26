import { useEffect, useState } from 'react';
import { Check, FolderSearch, Globe, Play, Save, Wifi } from 'lucide-react';
import { api } from '../api/client';
import type { AppSettings } from '../types';

interface SettingsPanelProps {
  onNotify: (msg: string) => void;
}

export function SettingsPanel({ onNotify }: SettingsPanelProps) {
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api.getSettings().then(setSettings).catch(() => {});
  }, []);

  if (!settings) {
    return <div style={{ color: 'var(--text-muted)', padding: 40 }}>正在加载设置...</div>;
  }

  const update = <K extends keyof AppSettings>(key: K, val: AppSettings[K]) => {
    setSettings((prev) => (prev ? { ...prev, [key]: val } : prev));
  };

  const handleDetectPlayers = async () => {
    const detected = await api.detectPlayers();
    if (detected.potplayer) {
      update('potplayerPath', detected.potplayer);
      update('playerMode', 'potplayer');
      onNotify(`已自动检测到 PotPlayer: ${detected.potplayer}`);
    } else if (detected.mpv) {
      update('customPlayerPath', detected.mpv);
      onNotify(`未检测到默认路径的 PotPlayer，发现 MPV: ${detected.mpv}`);
    } else if (detected.vlc) {
      update('customPlayerPath', detected.vlc);
      onNotify(`未检测到默认路径的 PotPlayer，发现 VLC: ${detected.vlc}`);
    } else {
      onNotify('未在常见目录检测到 PotPlayer，可手动填写或浏览选择 PotPlayerMini64.exe');
    }
  };

  const handlePickExe = async (target: 'potplayerPath' | 'customPlayerPath') => {
    if (window.javShelfDesktop?.pickExecutable) {
      const picked = await window.javShelfDesktop.pickExecutable();
      if (picked) update(target, picked);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const updated = await api.updateSettings(settings);
      setSettings(updated);
      onNotify('设置已保存（修改局域网端口后重启软件生效）');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={(e) => void handleSave(e)} style={{ display: 'flex', flexDirection: 'column', gap: 20, maxWidth: 820 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 22 }}>系统设置</h1>
          <div style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 2 }}>
            配置 PotPlayer 路径、刮削代理、局域网串流端口与 FFmpeg
          </div>
        </div>
        <button type="submit" className="btn btn-primary" disabled={saving}>
          {saving ? <Check size={15} /> : <Save size={15} />}
          {saving ? '保存中...' : '保存设置'}
        </button>
      </div>

      {/* Player Settings */}
      <div className="panel-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: 8 }}>
          <Play size={16} color="var(--accent-amber)" />
          Windows 桌面端播放器（默认 PotPlayer）
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '160px 1fr', gap: 12, alignItems: 'center' }}>
          <label style={{ fontSize: 13, color: 'var(--text-secondary)' }}>默认播放方式</label>
          <select
            className="select"
            value={settings.playerMode}
            onChange={(e) => update('playerMode', e.target.value as AppSettings['playerMode'])}
          >
            <option value="potplayer">PotPlayer（推荐）</option>
            <option value="mpv">MPV</option>
            <option value="vlc">VLC Media Player</option>
            <option value="system">Windows 系统默认关联程序</option>
          </select>

          <label style={{ fontSize: 13, color: 'var(--text-secondary)' }}>PotPlayer 路径</label>
          <div style={{ display: 'flex', gap: 8 }}>
            <input
              className="input mono"
              style={{ flex: 1 }}
              value={settings.potplayerPath}
              onChange={(e) => update('potplayerPath', e.target.value)}
              placeholder="C:\Program Files\DAUM\PotPlayer\PotPlayerMini64.exe"
            />
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void handleDetectPlayers()}>
              <FolderSearch size={14} /> 自动检测
            </button>
            {window.javShelfDesktop?.isElectron && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => void handlePickExe('potplayerPath')}
              >
                浏览
              </button>
            )}
          </div>

          <label style={{ fontSize: 13, color: 'var(--text-secondary)' }}>启动附加参数</label>
          <input
            className="input mono"
            value={settings.customPlayerArgs}
            onChange={(e) => update('customPlayerArgs', e.target.value)}
            placeholder="可选，例如 /new 或留空"
          />
        </div>
      </div>

      {/* Scraper & Proxy Settings */}
      <div className="panel-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: 8 }}>
          <Globe size={16} color="var(--accent-amber)" />
          联网刮削与网络代理
        </div>

        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 13 }}>
          <input
            type="checkbox"
            checked={settings.proxyEnabled}
            onChange={(e) => update('proxyEnabled', e.target.checked)}
          />
          刮削元数据与下载封面时使用代理（支持 HTTP / SOCKS5，例如 Clash / v2ray）
        </label>

        <div style={{ display: 'grid', gridTemplateColumns: '160px 1fr', gap: 12, alignItems: 'center' }}>
          <label style={{ fontSize: 13, color: 'var(--text-secondary)' }}>代理地址</label>
          <input
            className="input mono"
            value={settings.proxyUrl}
            onChange={(e) => update('proxyUrl', e.target.value)}
            placeholder="http://127.0.0.1:7890 或 socks5://127.0.0.1:7891"
          />

          <label style={{ fontSize: 13, color: 'var(--text-secondary)' }}>数据源优先级</label>
          <input
            className="input mono"
            value={settings.scraperOrder.join(', ')}
            onChange={(e) =>
              update(
                'scraperOrder',
                e.target.value
                  .split(',')
                  .map((s) => s.trim())
                  .filter(Boolean),
              )
            }
            placeholder="javbus, javdb, custom"
          />

          <label style={{ fontSize: 13, color: 'var(--text-secondary)' }}>请求间隔 (毫秒)</label>
          <input
            type="number"
            className="input mono"
            min={300}
            max={10000}
            value={settings.scraperDelayMs}
            onChange={(e) => update('scraperDelayMs', Number(e.target.value) || 1200)}
          />

          <label style={{ fontSize: 13, color: 'var(--text-secondary)' }}>自定义 JSON 刮削 API</label>
          <input
            className="input mono"
            value={settings.customScraperUrl}
            onChange={(e) => update('customScraperUrl', e.target.value)}
            placeholder="可选，例如 http://127.0.0.1:8080/api/scrape?code={code}"
          />
        </div>

        <div style={{ display: 'flex', gap: 20, flexWrap: 'wrap', fontSize: 13 }}>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={settings.autoScrapeOnScan}
              onChange={(e) => update('autoScrapeOnScan', e.target.checked)}
            />
            扫描发现新影片后自动开始刮削
          </label>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={settings.autoThumbnailFallback}
              onChange={(e) => update('autoThumbnailFallback', e.target.checked)}
            />
            刮削失败时用 FFmpeg 自动截取视频帧作为封面
          </label>
        </div>
      </div>

      {/* LAN & FFmpeg Settings */}
      <div className="panel-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: 8 }}>
          <Wifi size={16} color="var(--accent-amber)" />
          局域网手机服务与 FFmpeg
        </div>

        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 13 }}>
          <input
            type="checkbox"
            checked={settings.lanEnabled}
            onChange={(e) => update('lanEnabled', e.target.checked)}
          />
          开启局域网访问（允许同一 Wi-Fi 下的手机扫码浏览并播放影片）
        </label>

        <div style={{ display: 'grid', gridTemplateColumns: '160px 1fr', gap: 12, alignItems: 'center' }}>
          <label style={{ fontSize: 13, color: 'var(--text-secondary)' }}>局域网服务端口</label>
          <input
            type="number"
            className="input mono"
            min={1024}
            max={65535}
            value={settings.lanPort}
            onChange={(e) => update('lanPort', Number(e.target.value) || 9821)}
          />

          <label style={{ fontSize: 13, color: 'var(--text-secondary)' }}>FFmpeg 路径</label>
          <input
            className="input mono"
            value={settings.ffmpegPath}
            onChange={(e) => update('ffmpegPath', e.target.value)}
            placeholder="ffmpeg 或 C:\ffmpeg\bin\ffmpeg.exe"
          />

          <label style={{ fontSize: 13, color: 'var(--text-secondary)' }}>FFprobe 路径</label>
          <input
            className="input mono"
            value={settings.ffprobePath}
            onChange={(e) => update('ffprobePath', e.target.value)}
            placeholder="ffprobe 或 C:\ffmpeg\bin\ffprobe.exe"
          />
        </div>
      </div>
    </form>
  );
}
