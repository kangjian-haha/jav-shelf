import { useEffect, useState } from 'react';
import {
  Activity,
  ArrowDown,
  ArrowUp,
  Check,
  Copy,
  Database,
  Download,
  ExternalLink,
  FolderOpen,
  FolderSearch,
  Globe,
  KeyRound,
  LogOut,
  Moon,
  Palette,
  Pipette,
  Play,
  Puzzle,
  RefreshCw,
  RotateCcw,
  Save,
  Sun,
  Wifi,
} from 'lucide-react';
import { api, formatBytes } from '../api/client';
import {
  ACCENT_PRESETS,
  BASE_BG_THEMES,
  getBaseBgTheme,
  isHexColor,
  resolveAccentHex,
  type ThemeConfig,
  type ThemeTransitionOrigin,
} from '../themes/themes';
import type { AppSettings, JavDbSessionStatus, StorageInfo } from '../types';
import { CustomSelect } from './CustomSelect';

interface SettingsPanelProps {
  themeConfig: ThemeConfig;
  onChangeTheme: (patch: Partial<ThemeConfig>, origin?: ThemeTransitionOrigin) => void;
  onToggleDayNight: (origin?: ThemeTransitionOrigin) => void;
  onNotify: (msg: string) => void;
}

export function SettingsPanel({ themeConfig, onChangeTheme, onToggleDayNight, onNotify }: SettingsPanelProps) {
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [storage, setStorage] = useState<StorageInfo | null>(null);
  const [targetDataDir, setTargetDataDir] = useState('');
  const [migrateExisting, setMigrateExisting] = useState(true);
  const [migrating, setMigrating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [javdbSession, setJavdbSession] = useState<JavDbSessionStatus | null>(null);
  const [openingJavDb, setOpeningJavDb] = useState(false);
  const [testingProvider, setTestingProvider] = useState<string | null>(null);
  const [providerTestResults, setProviderTestResults] = useState<
    Record<string, { ok: boolean; message: string }>
  >({});
  const [downloadingScript, setDownloadingScript] = useState(false);

  const supportsJavDbLogin = Boolean(window.javShelfDesktop?.isElectron && window.javShelfDesktop?.openJavDbLogin);

  useEffect(() => {
    api.getSettings().then(setSettings).catch(() => {});
    api
      .getStorageInfo()
      .then((info) => {
        setStorage(info);
        setTargetDataDir(info.dataDir);
      })
      .catch(() => {});
    if (window.javShelfDesktop?.getJavDbSessionStatus) {
      window.javShelfDesktop
        .getJavDbSessionStatus()
        .then(setJavdbSession)
        .catch(() => {});
    }
  }, []);

  useEffect(() => {
    setSettings((prev) =>
      prev && (prev.themeBg !== themeConfig.bg || prev.themeAccent !== themeConfig.accent)
        ? { ...prev, themeBg: themeConfig.bg, themeAccent: themeConfig.accent }
        : prev,
    );
  }, [themeConfig.bg, themeConfig.accent]);

  if (!settings) {
    return <div style={{ color: 'var(--text-muted)', padding: 40 }}>正在加载设置...</div>;
  }

  const update = <K extends keyof AppSettings>(key: K, val: AppSettings[K]) => {
    setSettings((prev) => (prev ? { ...prev, [key]: val } : prev));
  };

  const handlePickDataDir = async () => {
    if (window.javShelfDesktop?.pickFolder) {
      const picked = await window.javShelfDesktop.pickFolder();
      if (picked) setTargetDataDir(picked);
    }
  };

  const handleOpenDataDir = async () => {
    try {
      await api.openStorageDir();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '无法打开目录');
    }
  };

  const handleApplyDataDir = async (resetToDefault = false) => {
    const chosen = resetToDefault ? storage?.defaultDataDir : targetDataDir.trim();
    if (!chosen) {
      onNotify('请先填写或选择目标数据目录');
      return;
    }
    setMigrating(true);
    try {
      const res = await api.changeStorageDir({
        targetDir: chosen,
        migrateExisting,
        resetToDefault,
      });
      if (window.javShelfDesktop?.relaunchApp) {
        onNotify(
          res.migrated
            ? '数据迁移完成，正在自动重启以切换到新数据目录...'
            : '数据目录已更新，正在自动重启生效...',
        );
        setTimeout(() => {
          void window.javShelfDesktop?.relaunchApp();
        }, 900);
      } else {
        onNotify(
          res.migrated
            ? `已迁移现有数据到 ${res.targetDir}，重启服务端后生效`
            : `已将新数据目录设为 ${res.targetDir}，重启服务端后生效`,
        );
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '修改数据目录失败');
    } finally {
      setMigrating(false);
    }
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

  const handleOpenJavDbLogin = async () => {
    if (!window.javShelfDesktop?.openJavDbLogin) return;
    setOpeningJavDb(true);
    try {
      // Save current proxy & JavDB URL settings first so the login window immediately uses them
      await api.updateSettings({
        proxyEnabled: settings.proxyEnabled,
        proxyUrl: settings.proxyUrl,
        javdbBaseUrl: settings.javdbBaseUrl,
      });
      const next = await window.javShelfDesktop.openJavDbLogin();
      setJavdbSession(next);
      onNotify(
        next.hasSession
          ? 'JavDB 会话已保存，后续刮削将自动复用同一会话'
          : '已关闭 JavDB 登录窗口（未检测到有效登录态）',
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '打开 JavDB 登录窗口失败');
    } finally {
      setOpeningJavDb(false);
    }
  };

  const handleToggleProvider = (id: string, enabled: boolean) => {
    const cur = settings.scraperOrder.filter((x) => x !== id);
    const next = enabled ? [...cur, id] : cur;
    update('scraperOrder', next);
  };

  const handleMoveProvider = (id: string, dir: -1 | 1) => {
    const list = [...settings.scraperOrder];
    const idx = list.indexOf(id);
    if (idx < 0) return;
    const target = idx + dir;
    if (target < 0 || target >= list.length) return;
    [list[idx], list[target]] = [list[target], list[idx]];
    update('scraperOrder', list);
  };

  const handleTestProvider = async (id: string) => {
    setTestingProvider(id);
    try {
      const baseUrl =
        id === 'javbus'
          ? settings.javbusBaseUrl
          : id === 'javdb'
            ? settings.javdbBaseUrl
            : settings.customScraperUrl;
      const cookie =
        id === 'javbus'
          ? settings.javbusCookie
          : id === 'javdb'
            ? settings.javdbCookie
            : undefined;
      const res = await api.testScraperProvider({
        provider: id,
        baseUrl,
        cookie,
        proxyEnabled: settings.proxyEnabled,
        proxyUrl: settings.proxyUrl,
      });
      setProviderTestResults((prev) => ({ ...prev, [id]: { ok: res.ok, message: res.message } }));
    } catch (err) {
      setProviderTestResults((prev) => ({
        ...prev,
        [id]: { ok: false, message: err instanceof Error ? err.message : '测试失败' },
      }));
    } finally {
      setTestingProvider(null);
    }
  };

  const handleClearJavDbSession = async () => {
    if (!window.javShelfDesktop?.clearJavDbSession) return;
    try {
      const next = await window.javShelfDesktop.clearJavDbSession();
      setJavdbSession(next);
      onNotify('已清除 JavDB 登录会话');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '清除会话失败');
    }
  };

  const handleDownloadUserscript = async () => {
    setDownloadingScript(true);
    try {
      const origin = `http://127.0.0.1:${settings.lanPort || 9821}`;
      const res = await fetch(
        `/api/integration/userscript.user.js?origin=${encodeURIComponent(origin)}`,
      );
      if (!res.ok) throw new Error(`下载失败 (HTTP ${res.status})`);
      const text = await res.text();
      const blob = new Blob([text], { type: 'text/javascript;charset=utf-8' });
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = 'jav-shelf-helper.user.js';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(blobUrl);
      onNotify('已下载 jav-shelf-helper.user.js，直接拖入油猴（Tampermonkey）管理面板即可导入');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '下载油猴脚本失败');
    } finally {
      setDownloadingScript(false);
    }
  };

  const handleOpenUserscriptInstall = () => {
    const port = settings.lanPort || 9821;
    const url = `http://127.0.0.1:${port}/api/integration/userscript.user.js`;
    if (window.javShelfDesktop?.openExternal) {
      void window.javShelfDesktop.openExternal(url);
    } else {
      window.open(url, '_blank', 'noopener,noreferrer');
    }
    onNotify('已在系统浏览器打开脚本链接，如已安装 Tampermonkey 将自动弹出安装页');
  };

  const handleCopyUserscript = async () => {
    try {
      const origin = `http://127.0.0.1:${settings.lanPort || 9821}`;
      const res = await fetch(
        `/api/integration/userscript.user.js?origin=${encodeURIComponent(origin)}`,
      );
      if (!res.ok) throw new Error(`获取脚本失败 (HTTP ${res.status})`);
      const text = await res.text();
      await navigator.clipboard.writeText(text);
      onNotify('已复制油猴脚本完整代码，在油猴里点「添加新脚本」粘贴保存即可');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '复制脚本失败');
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
    <form onSubmit={(e) => void handleSave(e)} className="settings-page">
      <div className="settings-header">
        <div>
          <h1 style={{ margin: 0, fontSize: 22 }}>系统设置</h1>
          <div style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 2 }}>
            配置外观主题、数据存储目录、PotPlayer 路径、多源刮削代理、局域网服务与 FFmpeg
          </div>
        </div>
        <button type="submit" className="btn btn-primary" disabled={saving}>
          {saving ? <Check size={15} /> : <Save size={15} />}
          {saving ? '保存中...' : '保存设置'}
        </button>
      </div>

      {/* Dual-Layer Appearance & Theme Selector (Background Base + Accent Color) */}
      <div className="panel-card" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <div style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: 8 }}>
            <Palette size={16} color="var(--accent)" />
            外观与双层主题配置
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
              背景底色与主题色独立自由搭配，支持圆形扩散无缝切换
            </span>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={(e) => {
                onToggleDayNight({ x: e.clientX, y: e.clientY });
              }}
            >
              {getBaseBgTheme(themeConfig.bg).isLight ? (
                <>
                  <Moon size={13} color="var(--accent)" />
                  切换夜间模式
                </>
              ) : (
                <>
                  <Sun size={13} color="var(--accent)" />
                  切换日间模式
                </>
              )}
            </button>
          </div>
        </div>

        {/* Layer 1: Background Base Surface */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-secondary)' }}>
            1. 背景底色（决定画布、侧边栏与桌面端顶部标题栏风格）
          </div>
          <div className="theme-grid">
            {BASE_BG_THEMES.map((b) => {
              const active = themeConfig.bg === b.id;
              const curAccent = resolveAccentHex(themeConfig.accent);
              return (
                <button
                  key={b.id}
                  type="button"
                  className={`theme-card ${active ? 'active' : ''}`}
                  onClick={(e) => {
                    onChangeTheme({ bg: b.id }, { x: e.clientX, y: e.clientY });
                    update('themeBg', b.id);
                    onNotify(`已切换背景底色：${b.name}`);
                  }}
                >
                  <div className="theme-preview" style={{ background: b.canvasBg }}>
                    <div className="theme-preview-bar" style={{ background: b.titlebarBg }}>
                      <span style={{ background: curAccent }} />
                    </div>
                    <div className="theme-preview-body">
                      <div className="theme-preview-rail" style={{ background: b.railBg }}>
                        <span style={{ background: curAccent }} />
                        <span style={{ background: b.isLight ? 'rgba(15,23,42,0.16)' : undefined }} />
                        <span style={{ background: b.isLight ? 'rgba(15,23,42,0.16)' : undefined }} />
                      </div>
                      <div className="theme-preview-cards">
                        <span style={{ background: b.surfaceBg, borderColor: curAccent }} />
                        <span
                          style={{
                            background: b.surfaceBg,
                            borderColor: b.isLight ? 'rgba(15,23,42,0.12)' : undefined,
                          }}
                        />
                        <span
                          style={{
                            background: b.surfaceBg,
                            borderColor: b.isLight ? 'rgba(15,23,42,0.12)' : undefined,
                          }}
                        />
                      </div>
                    </div>
                  </div>
                  <div className="theme-card-meta">
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600, fontSize: 13 }}>
                      <span
                        style={{
                          width: 10,
                          height: 10,
                          borderRadius: '50%',
                          background: b.canvasBg,
                          border: b.isLight ? '1.5px solid rgba(15,23,42,0.35)' : '1.5px solid rgba(255,255,255,0.28)',
                          flexShrink: 0,
                        }}
                      />
                      <span>{b.name}</span>
                      {active && <Check size={13} color="var(--accent)" style={{ marginLeft: 'auto' }} />}
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--text-muted)', textAlign: 'left' }}>{b.subtitle}</div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Layer 2: Accent Theme Color */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-secondary)' }}>
            2. 主题强调色（决定 Logo、按钮、激活态与卡片光环颜色）
          </div>
          <div className="accent-picker-row">
            {ACCENT_PRESETS.map((a) => {
              const active =
                themeConfig.accent === a.id ||
                resolveAccentHex(themeConfig.accent).toLowerCase() === a.hex.toLowerCase();
              return (
                <button
                  key={a.id}
                  type="button"
                  className={`accent-swatch-btn ${active ? 'active' : ''}`}
                  onClick={() => {
                    onChangeTheme({ accent: a.id });
                    update('themeAccent', a.id);
                    onNotify(`已切换主题色：${a.name}`);
                  }}
                >
                  <span className="accent-swatch-circle" style={{ background: a.hex }}>
                    {active && <Check size={12} color="#fff" strokeWidth={3} />}
                  </span>
                  <span>{a.name}</span>
                </button>
              );
            })}

            <label
              className={`accent-swatch-btn custom ${isHexColor(themeConfig.accent) ? 'active' : ''}`}
              title="选择任意自定义 HEX 主题色"
            >
              <span
                className="accent-swatch-circle"
                style={{
                  background: isHexColor(themeConfig.accent)
                    ? themeConfig.accent
                    : 'conic-gradient(from 0deg, #f43f5e, #e0a458, #34d399, #38bdf8, #7c8cff, #f472b6, #f43f5e)',
                }}
              >
                <Pipette size={11} color="#fff" />
              </span>
              <span>
                {isHexColor(themeConfig.accent) ? themeConfig.accent.toUpperCase() : '自定义色'}
              </span>
              <input
                type="color"
                value={resolveAccentHex(themeConfig.accent)}
                onChange={(e) => {
                  const hex = e.target.value;
                  onChangeTheme({ accent: hex });
                  update('themeAccent', hex);
                }}
                style={{ position: 'absolute', opacity: 0, width: 0, height: 0 }}
              />
            </label>
          </div>
        </div>
      </div>

      {/* Balanced 2-Column Bento Layout on Wide/Fullscreen Displays */}
      <div className="settings-bento">
        {/* Left Column: Storage + Player + LAN/FFmpeg */}
        <div className="settings-col">
          {/* Custom Data Directory */}
          {storage && (
            <div className="panel-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                <div style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Database size={16} color="var(--accent)" />
                  数据目录与封面缓存位置
                </div>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => void handleOpenDataDir()}>
                  <FolderOpen size={14} /> 打开当前目录
                </button>
              </div>

              <div className="settings-storage-stats">
                <div className="settings-storage-pill">
                  <span>总占用</span>
                  <strong className="mono">{formatBytes(storage.totalSizeBytes)}</strong>
                </div>
                <div className="settings-storage-pill">
                  <span>数据库</span>
                  <strong className="mono">{formatBytes(storage.dbSizeBytes)}</strong>
                </div>
                <div className="settings-storage-pill">
                  <span>封面缓存</span>
                  <strong className="mono">{formatBytes(storage.mediaSizeBytes)}</strong>
                </div>
              </div>

              <div style={{ fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.55 }}>
                存放 SQLite 数据库（片单、标签、评分、设置）及封面/剧照缓存，严格只读原视频文件。
              </div>

              <div className="settings-field-grid">
                <label>数据目录路径</label>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <input
                    className="input mono"
                    style={{ flex: 1, minWidth: 180 }}
                    value={targetDataDir}
                    onChange={(e) => setTargetDataDir(e.target.value)}
                    placeholder="例如 D:\JAV-Shelf-Data"
                  />
                  {window.javShelfDesktop?.isElectron && (
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => void handlePickDataDir()}>
                      选择目录
                    </button>
                  )}
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 7, cursor: 'pointer', fontSize: 12.5 }}>
                  <input
                    type="checkbox"
                    checked={migrateExisting}
                    onChange={(e) => setMigrateExisting(e.target.checked)}
                  />
                  切换时自动迁移当前数据库与全部封面缓存
                </label>

                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {storage.portableSuggestedDir && (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => setTargetDataDir(storage.portableSuggestedDir!)}
                    >
                      设为便携版同级目录
                    </button>
                  )}
                  {storage.isCustom && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      disabled={migrating}
                      onClick={() => void handleApplyDataDir(true)}
                    >
                      <RotateCcw size={13} /> 恢复默认
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={migrating || targetDataDir.trim() === storage.dataDir}
                    onClick={() => void handleApplyDataDir(false)}
                  >
                    {migrating ? '正在迁移...' : '应用并切换目录'}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Player Settings */}
          <div className="panel-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: 8 }}>
              <Play size={16} color="var(--accent)" />
              Windows 桌面端播放器（默认 PotPlayer）
            </div>

            <div className="settings-field-grid">
              <label>默认播放方式</label>
              <CustomSelect
                value={settings.playerMode}
                style={{ width: '100%' }}
                menuMinWidth={260}
                options={[
                  { value: 'potplayer', label: 'PotPlayer', tag: '推荐' },
                  { value: 'mpv', label: 'MPV' },
                  { value: 'vlc', label: 'VLC Media Player' },
                  { value: 'system', label: 'Windows 系统默认关联程序' },
                ]}
                onChange={(val) => update('playerMode', val)}
              />

              <label>PotPlayer 路径</label>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <input
                  className="input mono"
                  style={{ flex: 1, minWidth: 180 }}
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

              <label>启动附加参数</label>
              <input
                className="input mono"
                value={settings.customPlayerArgs}
                onChange={(e) => update('customPlayerArgs', e.target.value)}
                placeholder="可选，例如 /new 或留空"
              />
            </div>
          </div>

          {/* LAN & FFmpeg Settings */}
          <div className="panel-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: 8 }}>
              <Wifi size={16} color="var(--accent)" />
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

            <div className="settings-field-grid">
              <label>局域网服务端口</label>
              <input
                type="number"
                className="input mono"
                min={1024}
                max={65535}
                value={settings.lanPort}
                onChange={(e) => update('lanPort', Number(e.target.value) || 9821)}
              />

              <label>FFmpeg 路径</label>
              <input
                className="input mono"
                value={settings.ffmpegPath}
                onChange={(e) => update('ffmpegPath', e.target.value)}
                placeholder="ffmpeg 或 C:\ffmpeg\bin\ffmpeg.exe"
              />

              <label>FFprobe 路径</label>
              <input
                className="input mono"
                value={settings.ffprobePath}
                onChange={(e) => update('ffprobePath', e.target.value)}
                placeholder="ffprobe 或 C:\ffmpeg\bin\ffprobe.exe"
              />
            </div>
          </div>

          {/* Browser Userscript Integration (JavBus / JavDB Owned Badges) */}
          <div className="panel-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
              <div style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: 8 }}>
                <Puzzle size={16} color="var(--accent)" />
                浏览器油猴脚本联动（已入库提示）
              </div>
              <span className="badge badge-part mono" style={{ fontSize: 11 }}>
                http://127.0.0.1:{settings.lanPort || 9821}
              </span>
            </div>

            <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', lineHeight: 1.65 }}>
              安装到浏览器的 <strong>Tampermonkey（油猴）</strong> 或 <strong>Violentmonkey</strong> 后，
              在逛 <strong>JavBus / JavDB（含数字镜像站）/ MissAV / Jable</strong> 时，会自动检测你的本地影库：
              列表页直接亮出「✓ 已入库 · 4K / 中字 / LTX」角标并支持一键隐藏已入库；
              详情页支持直接呼起本地 PotPlayer 播放与打开文件位置。
            </div>

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={downloadingScript}
                onClick={() => void handleDownloadUserscript()}
              >
                <Download size={14} />
                {downloadingScript ? '生成中...' : '下载油猴脚本 (.user.js)'}
              </button>

              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={handleOpenUserscriptInstall}
                title="在系统默认浏览器打开脚本 URL，已装油猴会自动弹出安装确认页"
              >
                <ExternalLink size={14} />
                浏览器打开直装
              </button>

              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => void handleCopyUserscript()}
              >
                <Copy size={14} />
                复制脚本源码
              </button>
            </div>

            <div
              style={{
                fontSize: 11.5,
                color: 'var(--text-muted)',
                background: 'var(--bg-surface)',
                border: '1px solid var(--border-subtle)',
                borderRadius: 8,
                padding: '9px 12px',
                lineHeight: 1.65,
              }}
            >
              <div><strong>导入方法：</strong></div>
              <div>1. 点击「下载油猴脚本」得到 <code className="mono">jav-shelf-helper.user.js</code>，拖进油猴管理面板 → 实用工具 → 从文件导入；</div>
              <div>2. 或直接点「浏览器打开直装」，Tampermonkey 会自动拦截并弹出安装确认页；</div>
              <div>3. 使用时保持 JAV Shelf 在桌面或右下角托盘运行，浏览器即可实时联动。</div>
            </div>
          </div>
        </div>

        {/* Right Column: Scraper & Multi-Source Management */}
        <div className="settings-col">
          <div className="panel-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: 8 }}>
              <Globe size={16} color="var(--accent)" />
              联网刮削与多数据源管理
            </div>

            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 13 }}>
              <input
                type="checkbox"
                checked={settings.proxyEnabled}
                onChange={(e) => update('proxyEnabled', e.target.checked)}
              />
              刮削元数据与下载封面时使用代理（支持 HTTP / SOCKS5，如 Clash / v2ray）
            </label>

            <div className="settings-field-grid">
              <label>代理地址</label>
              <input
                className="input mono"
                value={settings.proxyUrl}
                onChange={(e) => update('proxyUrl', e.target.value)}
                placeholder="http://127.0.0.1:7890 或 socks5://127.0.0.1:7891"
              />

              <label>请求间隔 (毫秒)</label>
              <input
                type="number"
                className="input mono"
                min={300}
                max={10000}
                value={settings.scraperDelayMs}
                onChange={(e) => update('scraperDelayMs', Number(e.target.value) || 1200)}
              />
            </div>

            {/* Visual Multi-Source Scraper Management */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 4 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                <div style={{ fontSize: 13.5, fontWeight: 600 }}>刮削数据源配置与优先级</div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                  自动刮削按顺序匹配；单部重刮可自选源预览
                </div>
              </div>

          {(() => {
            const allMeta: {
              id: 'javbus' | 'javdb' | 'custom';
              name: string;
              desc: string;
              urlKey: 'javbusBaseUrl' | 'javdbBaseUrl' | 'customScraperUrl';
              urlLabel: string;
              placeholder: string;
              cookieKey?: 'javbusCookie' | 'javdbCookie';
              cookiePlaceholder?: string;
            }[] = [
              {
                id: 'javbus',
                name: 'JavBus',
                desc: '覆盖主流日系番号，高清封面与剧照完整，支持自定义防屏蔽镜像域名与可选 Cookie',
                urlKey: 'javbusBaseUrl',
                urlLabel: '站点域名',
                placeholder: 'https://www.javbus.com',
                cookieKey: 'javbusCookie',
                cookiePlaceholder: '可选，从浏览器复制的 Cookie（留空默认使用 existmag=all）',
              },
              {
                id: 'javdb',
                name: 'JavDB',
                desc: '覆盖面极广（含冷门/FC2/自制番号）；支持粘贴浏览器 Cookie 或在桌面端独立窗口登录',
                urlKey: 'javdbBaseUrl',
                urlLabel: '站点域名',
                placeholder: 'https://javdb.com',
                cookieKey: 'javdbCookie',
                cookiePlaceholder: '可选，粘贴浏览器登录后复制的 Cookie 字符串（如 _jdb_session=...; remember_user_token=...）',
              },
              {
                id: 'custom',
                name: '自定义 JSON API',
                desc: '接入你自建的元数据服务或第三方聚合 API（URL 中用 {code} 代表番号）',
                urlKey: 'customScraperUrl',
                urlLabel: '接口模板',
                placeholder: '例如 http://127.0.0.1:8080/api/scrape?code={code}',
              },
            ];

            // Order enabled providers by scraperOrder, followed by disabled ones
            const ordered = [
              ...settings.scraperOrder
                .map((id) => allMeta.find((m) => m.id === id))
                .filter((m): m is (typeof allMeta)[number] => Boolean(m)),
              ...allMeta.filter((m) => !settings.scraperOrder.includes(m.id)),
            ];

            return ordered.map((src) => {
              const orderIdx = settings.scraperOrder.indexOf(src.id);
              const enabled = orderIdx >= 0;
              const testRes = providerTestResults[src.id];

              return (
                <div key={src.id} className={`provider-card ${enabled ? 'enabled' : ''}`}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                      <label style={{ display: 'inline-flex', alignItems: 'center', gap: 7, cursor: 'pointer', fontWeight: 600, fontSize: 14 }}>
                        <input
                          type="checkbox"
                          checked={enabled}
                          onChange={(e) => handleToggleProvider(src.id, e.target.checked)}
                        />
                        {src.name}
                      </label>

                      {enabled ? (
                        <span className="badge badge-4k">优先级 #{orderIdx + 1}</span>
                      ) : (
                        <span className="badge badge-part" style={{ color: 'var(--text-muted)' }}>
                          未启用
                        </span>
                      )}

                      {src.id === 'javdb' && supportsJavDbLogin && (
                        <span
                          className="badge"
                          style={{
                            background: javdbSession?.hasSession ? 'var(--accent-emerald-soft)' : 'rgba(255,255,255,0.08)',
                            color: javdbSession?.hasSession ? 'var(--accent-emerald)' : 'var(--text-muted)',
                          }}
                        >
                          {javdbSession?.loggedIn ? '已登录' : javdbSession?.hasSession ? '已建会话' : '未登录'}
                        </span>
                      )}
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      {enabled && (
                        <>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            disabled={orderIdx === 0}
                            onClick={() => handleMoveProvider(src.id, -1)}
                            title="上移优先级"
                          >
                            <ArrowUp size={13} />
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            disabled={orderIdx === settings.scraperOrder.length - 1}
                            onClick={() => handleMoveProvider(src.id, 1)}
                            title="下移优先级"
                          >
                            <ArrowDown size={13} />
                          </button>
                        </>
                      )}

                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        disabled={testingProvider === src.id}
                        onClick={() => void handleTestProvider(src.id)}
                      >
                        {testingProvider === src.id ? (
                          <RefreshCw size={13} className="spin" />
                        ) : (
                          <Activity size={13} />
                        )}
                        测试连通
                      </button>

                      {src.id === 'javdb' && supportsJavDbLogin && (
                        <>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            disabled={openingJavDb}
                            onClick={() => void handleOpenJavDbLogin()}
                          >
                            <KeyRound size={13} />
                            {openingJavDb ? '等待关闭...' : '登录窗口'}
                          </button>
                          {javdbSession && javdbSession.cookieCount > 0 && (
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              disabled={openingJavDb}
                              onClick={() => void handleClearJavDbSession()}
                              title="清除 JavDB 登录会话"
                            >
                              <LogOut size={13} />
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </div>

                  <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{src.desc}</div>

                  <div style={{ display: 'grid', gridTemplateColumns: '76px 1fr', gap: 10, alignItems: 'center' }}>
                    <label style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{src.urlLabel}</label>
                    <input
                      className="input mono"
                      value={settings[src.urlKey] ?? ''}
                      onChange={(e) => update(src.urlKey, e.target.value)}
                      placeholder={src.placeholder}
                    />
                    {src.cookieKey && (
                      <>
                        <label style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Cookie</label>
                        <input
                          type="password"
                          className="input mono"
                          value={settings[src.cookieKey] ?? ''}
                          onChange={(e) => update(src.cookieKey!, e.target.value)}
                          placeholder={src.cookiePlaceholder}
                        />
                      </>
                    )}
                  </div>

                  {testRes && (
                    <div
                      style={{
                        fontSize: 12,
                        color: testRes.ok ? 'var(--accent-emerald)' : 'var(--accent-crimson)',
                      }}
                    >
                      连通测试：{testRes.message}
                    </div>
                  )}
                </div>
              );
            });
          })()}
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
        </div>
      </div>
    </form>
  );
}
