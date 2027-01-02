import { useEffect, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  ArrowUpRight,
  Search,
  Server,
  X,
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
import { api, formatBytes, isLocalDesktopClient, openExternalUrl } from '../api/client';
import { AiSettings, aiError } from './AiSettings';
import { UpdateSettings } from './UpdateSettings';
import { RuntimeSettings } from './RuntimeSettings';
import { PluginStoragePanel } from './PluginStoragePanel';
import { PluginSettings, pluginSettings } from './PluginSettings';
import type { PluginState } from '../../../shared/plugins';
import {
  ACCENT_PRESETS,
  BASE_BG_THEMES,
  getBaseBgTheme,
  isHexColor,
  resolveAccentHex,
  type ThemeConfig,
  type ThemeTransitionOrigin,
} from '../themes/themes';
import type { AppSettings, StorageInfo } from '../types';
import { CustomSelect } from './CustomSelect';
import { SourceLogoIcon } from './SiteLogo';
import { Switch } from './Switch';

const bridge = window.javShelfDesktop?.plugins;
const generalSections = [
  { id: 'appearance', name: '外观与布局', icon: Palette, keywords: '主题 背景 颜色 强调色 侧边栏 菜单 顺序 日间 夜间' },
  { id: 'player', name: '播放与媒体', icon: Play, keywords: '播放器 PotPlayer MPV VLC 参数 FFmpeg FFprobe 运行库 托管 关联 离线 ZIP 路径 截帧' },
  { id: 'storage', name: '存储与扫描', icon: Database, keywords: '数据库 数据目录 迁移 缓存 便携 自动刮削 封面 插件与模型存储目录 下载 占用空间 运行库 CUDA Whisper' },
  { id: 'network', name: '局域网', icon: Wifi, keywords: '手机 网络 端口 访问 Wi-Fi LAN 服务' },
  { id: 'scrapers', name: '刮削与数据源', icon: Globe, keywords: 'JavBus JavDB 自定义 JSON API Cookie 代理 优先级 请求间隔 域名' },
  { id: 'userscript', name: '浏览器联动', icon: Puzzle, keywords: '油猴 脚本 Tampermonkey 监听 域名 剪藏' },
  { id: 'ai', name: 'AI 服务', icon: Server, keywords: 'DeepSeek OpenAI Ollama API Key 连接 默认模型 密钥' },
  { id: 'update', name: '软件更新', icon: Download, keywords: '更新 版本 升级 自动更新 GitHub Release 安装包' },
];

interface SettingsPanelProps {
  initialSection?: string;
  onPlugins: () => void;
  themeConfig: ThemeConfig;
  onChangeTheme: (patch: Partial<ThemeConfig>, origin?: ThemeTransitionOrigin) => void;
  onToggleDayNight: (origin?: ThemeTransitionOrigin) => void;
  onResetSidebarOrder?: () => void;
  onNotify: (msg: string) => void;
}

export function SettingsPanel({
  initialSection,
  onPlugins,
  themeConfig,
  onChangeTheme,
  onToggleDayNight,
  onResetSidebarOrder,
  onNotify,
}: SettingsPanelProps) {
  const [section, setSection] = useState(initialSection ?? 'appearance');
  const [query, setQuery] = useState('');
  const [plugins, setPlugins] = useState<PluginState>();
  const [saved, setSaved] = useState<AppSettings | null>(null);
  const [draft, setDraft] = useState<Partial<AppSettings>>({});
  const [loadError, setLoadError] = useState('');
  const [storageError, setStorageError] = useState('');
  const [storage, setStorage] = useState<StorageInfo | null>(null);
  const [targetDataDir, setTargetDataDir] = useState('');
  const [migrateExisting, setMigrateExisting] = useState(true);
  const [migrating, setMigrating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testingProvider, setTestingProvider] = useState<string | null>(null);
  const [providerTestResults, setProviderTestResults] = useState<
    Record<string, { ok: boolean; message: string }>
  >({});
  const [downloadingScript, setDownloadingScript] = useState(false);

  const activePlugins = plugins?.installed.filter(item => item.enabled && !item.removing && [1, 2].includes(item.apiVersion)) ?? [];
  const general = generalSections.filter(item => item.id !== 'ai' || bridge);
  const extensions = activePlugins.map(item => ({
    id: item.id, name: item.name, icon: pluginSettings[item.page.type].icon,
    keywords: '插件设置 ' + pluginSettings[item.page.type].keywords,
  }));
  const words = query.trim().toLowerCase().split(/\s+/);
  const matches = (item: typeof general[number]) => {
    const terms = (item.name + ' ' + item.id + ' ' + item.keywords).toLowerCase();
    return words.every(word => terms.includes(word));
  };
  const groups = [
    { name: '主程序', items: general.filter(matches) },
    { name: '插件设置', items: extensions.filter(matches) },
  ];
  const results = groups.flatMap(group => group.items);
  const active = results.find(item => item.id === section) ?? results[0];
  const plugin = activePlugins.find(item => item.id === active?.id);

  const loadSettings = () => {
    setLoadError('');
    api.getSettings().then(setSaved).catch((err) => setLoadError(err instanceof Error ? err.message : '无法加载设置'));
  };

  useEffect(() => {
    if (initialSection) setSection(initialSection);
  }, [initialSection]);

  useEffect(() => {
    loadSettings();
  }, []);

  useEffect(() => {
    if (active?.id !== 'storage' || storage) return;
    setStorageError('');
    api
      .getStorageInfo()
      .then((info) => {
        setStorage(info);
        setTargetDataDir(info.dataDir);
      })
      .catch(err => setStorageError(err.message));
  }, [active?.id, storage]);

  useEffect(() => {
    if (!bridge) return;
    const unsubscribe = bridge.subscribe(setPlugins);
    bridge.state().then(setPlugins).catch(err => onNotify(aiError(err)));
    return unsubscribe;
  }, [onNotify]);

  if (!saved) {
    if (loadError) {
      return (
        <div className="empty-state" role="alert">
          <h2>无法加载系统设置</h2>
          <p>{loadError}。请确认本地片库服务正常运行后重试。</p>
          <button type="button" className="btn btn-secondary" onClick={loadSettings}>
            重试加载
          </button>
        </div>
      );
    }
    return <div role="status" className="settings-loading">正在加载设置…</div>;
  }

  const settings = { ...saved, ...draft };
  const dirty = Object.keys(draft).length > 0;
  const update = <K extends keyof AppSettings>(key: K, val: AppSettings[K]) => {
    setDraft(prev => {
      const next = { ...prev, [key]: val };
      if (val === saved[key]) delete next[key];
      return next;
    });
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
            ? '数据迁移完成，正在自动重启以切换到新数据目录…'
            : '数据目录已更新，正在自动重启生效…',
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

  const buildUserscriptQuery = (forExternal = false) => {
    const port = settings.lanPort || 9821;
    const origin = `http://127.0.0.1:${port}`;
    const qs = new URLSearchParams();
    if (!forExternal) qs.set('origin', origin);
    const combinedDomains = [
      settings.javdbBaseUrl,
      settings.javbusBaseUrl,
      settings.userscriptExtraDomains || '',
    ]
      .filter((s) => s && s.trim())
      .join(',');
    if (combinedDomains) qs.set('domains', combinedDomains);
    const queryStr = qs.toString();
    return forExternal
      ? `${origin}/api/integration/userscript.user.js${queryStr ? `?${queryStr}` : ''}`
      : `/api/integration/userscript.user.js${queryStr ? `?${queryStr}` : ''}`;
  };

  const persistUserscriptDomains = async () => {
    try {
      await api.updateSettings({
        userscriptExtraDomains: settings.userscriptExtraDomains ?? '',
      });
    } catch {
      // Non-fatal: query param still carries domains for immediate generation
    }
  };

  const handleDownloadUserscript = async () => {
    setDownloadingScript(true);
    try {
      await persistUserscriptDomains();
      const res = await fetch(buildUserscriptQuery(false));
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
      onNotify('已重新生成并下载 jav-shelf-helper.user.js，拖入油猴管理面板覆盖安装即可生效');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '下载油猴脚本失败');
    } finally {
      setDownloadingScript(false);
    }
  };

  const handleOpenUserscriptInstall = async () => {
    await persistUserscriptDomains();
    openExternalUrl(buildUserscriptQuery(true));
    onNotify('已在系统浏览器打开脚本链接，Tampermonkey 将弹出安装 / 覆盖更新确认页');
  };

  const handleCopyUserscript = async () => {
    try {
      await persistUserscriptDomains();
      const res = await fetch(buildUserscriptQuery(false));
      if (!res.ok) throw new Error(`获取脚本失败 (HTTP ${res.status})`);
      const text = await res.text();
      await navigator.clipboard.writeText(text);
      onNotify('已复制最新油猴脚本完整代码，在油猴里覆盖粘贴保存即可');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '复制脚本失败');
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dirty || saving) return;
    setSaving(true);
    try {
      const updated = await api.updateSettings(draft);
      setSaved(updated);
      setDraft({});
      onNotify('lanPort' in draft ? '设置已保存，重启软件后端口生效' : '设置已保存');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSaving(false);
    }
  };

  const select = (id: string) => {
    setSection(id);
    window.scrollTo(0, 0);
  };

  return (
    <div className="settings-page">
      <header className="settings-header">
        <h1>系统设置</h1>
        <div className="settings-search">
          <Search size={16} />
          <input type="search" aria-label="搜索设置" placeholder="搜索设置或插件…" value={query}
            onChange={e => { setQuery(e.target.value); window.scrollTo(0, 0); }} />
          {query && <button type="button" aria-label="清空搜索" onClick={() => setQuery('')}><X size={15} /></button>}
        </div>
        {dirty && (
          <button type="submit" form="general-settings" className="btn btn-primary" disabled={saving}>
            <Save size={15} /> {saving ? '保存中…' : plugin || active?.id === 'ai' ? '保存主程序设置' : '保存设置'}
          </button>
        )}
      </header>
      <div className="settings-layout">
        <nav className="settings-nav" aria-label="设置分类">
          {groups.map(group => group.items.length > 0 && (
            <div className="settings-group" key={group.name}>
              <div className="settings-group-label">{group.name}</div>
              {group.items.map(({ id, name, icon: Icon }) => (
                <button type="button" key={id} aria-current={active?.id === id ? 'page' : undefined}
                  onClick={() => select(id)}>
                  <Icon size={16} /> <span>{name}</span>
                </button>
              ))}
            </div>
          ))}
          {bridge && (
            <button type="button" className="settings-plugin-link" onClick={onPlugins}>
              {initialSection ? <><ArrowLeft size={15} /> 返回插件</> : <><Puzzle size={15} /> 管理插件 <ArrowUpRight size={13} /></>}
            </button>
          )}
        </nav>
        <div className="settings-content">
          {active ? (
            <div className="settings-heading">
              <h2>{active.name}</h2>
              {plugin && <span>{plugin.source === 'official' ? '官方插件' : '本地插件'} · v{plugin.version}</span>}
              {active.id === 'appearance' && <span>更改即时生效</span>}
            </div>
          ) : (
            <div className="panel-card settings-empty" role="status">
              <Search size={24} />
              没有匹配的设置
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setQuery('')}>清空搜索</button>
            </div>
          )}
          <form id="general-settings" onSubmit={handleSave}>
            <fieldset disabled={saving}>
              <section className="settings-section" hidden={active?.id !== 'appearance'}>
                <div className="panel-card settings-card">
                  <div className="plugin-row">
                    <h3>背景底色</h3>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                      {onResetSidebarOrder && (
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={onResetSidebarOrder}
                          title="将左侧主菜单与硬盘列表恢复为默认顺序"
                        >
                          <RotateCcw size={13} />
                          恢复默认菜单顺序
                        </button>
                      )}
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
                  <div className="theme-grid">
                    {BASE_BG_THEMES.map((b) => {
                      const active = themeConfig.bg === b.id;
                      const curAccent = resolveAccentHex(themeConfig.accent);
                      return (
                        <button
                          key={b.id}
                          type="button"
                          aria-pressed={active}
                          className={`theme-card ${active ? 'active' : ''}`}
                          onClick={(e) => {
                            onChangeTheme({ bg: b.id }, { x: e.clientX, y: e.clientY });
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
                  <div className="settings-accent">
                    <h3>主题强调色</h3>
                    <div className="accent-picker-row">
                      {ACCENT_PRESETS.map((a) => {
                        const active =
                          themeConfig.accent === a.id ||
                          resolveAccentHex(themeConfig.accent).toLowerCase() === a.hex.toLowerCase();
                        return (
                          <button
                            key={a.id}
                            type="button"
                            aria-pressed={active}
                            className={`accent-swatch-btn ${active ? 'active' : ''}`}
                            onClick={() => {
                              onChangeTheme({ accent: a.id });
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
                          }}
                          style={{ position: 'absolute', opacity: 0, width: 0, height: 0 }}
                        />
                      </label>
                    </div>
                  </div>
                </div>
              </section>
              <section className="settings-section" data-runtime-first={initialSection === 'player'} hidden={active?.id !== 'player'}>
                <div className="panel-card settings-card">
                  <div style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: 8 }}>
                    <Play size={16} color="var(--accent)" />
                    桌面播放器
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
                {bridge ? plugins && <RuntimeSettings state={plugins} onNotify={onNotify} />
                  : settings.desktopMedia ? <p className="ai-note">请在桌面客户端「播放与媒体」中管理 FFmpeg 运行库。</p> : (
                  <div className="panel-card settings-card">
                    <h3>FFmpeg 运行库</h3>
                    <p>独立服务使用以下路径执行扫描、截帧和兼容播放。</p>
                    <div className="settings-field-grid">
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
                )}
              </section>
              <section className="settings-section" hidden={active?.id !== 'storage'}>
                {!storage && <div role="status" className="ai-note">{storageError || '正在统计数据库与封面缓存占用…'}</div>}
                {storage && (
                  <div className="panel-card settings-card">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                      <div style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: 8 }}>
                        <Database size={16} color="var(--accent)" />
                        数据目录与封面缓存位置
                      </div>
                      {isLocalDesktopClient() && (
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => void handleOpenDataDir()}>
                          <FolderOpen size={14} /> 打开当前目录
                        </button>
                      )}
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

                    {isLocalDesktopClient() ? (
                      <>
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
                          <Switch
                            checked={migrateExisting}
                            onChange={setMigrateExisting}
                            label="切换时自动迁移当前数据库与全部封面缓存"
                          />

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
                                disabled={migrating || plugins?.operation?.moving}
                                onClick={() => void handleApplyDataDir(true)}
                              >
                                <RotateCcw size={13} /> 恢复默认
                              </button>
                            )}
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              disabled={migrating || plugins?.operation?.moving || targetDataDir.trim() === storage.dataDir}
                              onClick={() => void handleApplyDataDir(false)}
                            >
                              {migrating ? '正在迁移…' : '应用并切换目录'}
                            </button>
                          </div>
                        </div>
                      </>
                    ) : (
                      <div className="ai-note">数据目录切换与迁移仅支持在桌面客户端上操作。</div>
                    )}
                  </div>
                )}
                {plugins && <PluginStoragePanel active={active?.id === 'storage'} plugins={plugins}
                  migrating={migrating} onNotify={onNotify} />}
                <div className="panel-card settings-card">
                  <h3>扫描与封面</h3>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 12, fontSize: 13 }}>
                    <Switch
                      checked={settings.autoScrapeOnScan}
                      onChange={(checked) => update('autoScrapeOnScan', checked)}
                      label="扫描发现新影片后自动开始刮削"
                    />
                    <Switch
                      checked={settings.autoThumbnailFallback}
                      onChange={(checked) => update('autoThumbnailFallback', checked)}
                      label="刮削失败时用 FFmpeg 自动截取视频帧作为封面"
                    />
                  </div>
                </div>
              </section>
              <section className="settings-section" hidden={active?.id !== 'network'} onInvalid={() => { setQuery(''); select('network'); }}>
                <div className="panel-card settings-card">
                  <div style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: 8 }}>
                    <Wifi size={16} color="var(--accent)" />
                    局域网访问
                  </div>

                  <Switch
                    checked={settings.lanEnabled}
                    onChange={(checked) => update('lanEnabled', checked)}
                    label="开启局域网访问（允许同一 Wi-Fi 下的手机扫码浏览并播放影片）"
                  />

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
                  </div>
                  <p>修改端口后，需要重启客户端才能生效。</p>
                </div>
              </section>
              <section className="settings-section" hidden={active?.id !== 'scrapers'} onInvalid={() => { setQuery(''); select('scrapers'); }}>
                <div className="panel-card settings-card">
                  <div style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: 8 }}>
                    <Globe size={16} color="var(--accent)" />
                    代理与请求间隔
                  </div>

                  <Switch
                    checked={settings.proxyEnabled}
                    onChange={(checked) => update('proxyEnabled', checked)}
                    label="刮削元数据与下载封面时使用代理（支持 HTTP / SOCKS5，如 Clash / v2ray）"
                  />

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
                        自动刮削按顺序匹配，单部重刮可自选源预览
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
                          desc: '覆盖面极广（含冷门/FC2/自制番号）；统一由 Node 发起请求，支持自定义镜像域名与填写浏览器 Cookie',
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
                                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 9, fontWeight: 600, fontSize: 14 }}>
                                  <Switch
                                    ariaLabel={`启用 ${src.name} 数据源`}
                                    checked={enabled}
                                    onChange={(checked) => handleToggleProvider(src.id, checked)}
                                  />
                                  <SourceLogoIcon source={src.id} size={src.id === 'javdb' ? 21 : src.id === 'javbus' ? 19 : 16} />
                                  {src.id === 'custom' && <span>{src.name}</span>}
                                </div>

                                {enabled ? (
                                  <span className="badge badge-4k">优先级 #{orderIdx + 1}</span>
                                ) : (
                                  <span className="badge badge-part" style={{ color: 'var(--text-muted)' }}>
                                    未启用
                                  </span>
                                )}
                              </div>

                              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                {enabled && (
                                  <>
                                    <button
                                      type="button"
                                      className="btn btn-ghost btn-sm"
                                      aria-label={`上移 ${src.name} 优先级`}
                                      disabled={orderIdx === 0}
                                      onClick={() => handleMoveProvider(src.id, -1)}
                                      title="上移优先级"
                                    >
                                      <ArrowUp size={13} />
                                    </button>
                                    <button
                                      type="button"
                                      className="btn btn-ghost btn-sm"
                                      aria-label={`下移 ${src.name} 优先级`}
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
                </div>
              </section>
              <section className="settings-section" hidden={active?.id !== 'userscript'}>
                <div className="panel-card settings-card">
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                    <div style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: 8 }}>
                      <Puzzle size={16} color="var(--accent)" />
                      油猴脚本
                    </div>
                    <span className="badge badge-part mono" style={{ fontSize: 11 }}>
                      v1.2.5 · http://127.0.0.1:{settings.lanPort || 9821}
                    </span>
                  </div>

                  <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', lineHeight: 1.65 }}>
                    安装到浏览器的 <strong>Tampermonkey（油猴）</strong> 或 <strong>Violentmonkey</strong> 后，
                    在逛 <strong>JavBus / JavDB（支持自定义镜像域名）/ MissAV / Jable</strong> 时，会自动检测你的本地影库：
                    列表页直接亮出「✓ 已入库 · 4K / 中字 / LTX」角标并支持一键隐藏已入库；
                    详情页支持直连 PotPlayer 播放、打开文件位置，并新增<strong>「📥 同步此页资料」</strong>按钮——
                    直接把你浏览器里已打开页面的标题、演员、标签、高清封面与预览剧照一键推送到本地影库（无需服务端爬取，也支持手动指定本地影片注入）。
                  </div>

                  <div className="settings-field-grid">
                    <label>自定义监听域名</label>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <input
                        className="input mono"
                        value={settings.userscriptExtraDomains ?? ''}
                        onChange={(e) => update('userscriptExtraDomains', e.target.value)}
                        placeholder="例如 javdb584.com, myjavdb.xyz, busfan.cfd（多个用逗号分隔，支持直接粘贴网址）"
                      />
                      <div style={{ fontSize: 11.5, color: 'var(--text-muted)', lineHeight: 1.5 }}>
                        会自动合并「刮削与数据源」中填写的 JavDB / JavBus 域名；填入新镜像域名后，点击下方任意按钮即会重新生成带精确 <code className="mono">@match</code> 规则的脚本。
                      </div>
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={downloadingScript}
                      onClick={() => void handleDownloadUserscript()}
                    >
                      <Download size={14} />
                      {downloadingScript ? '生成中…' : '重新生成并下载脚本 (.user.js)'}
                    </button>

                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => void handleOpenUserscriptInstall()}
                      title="在系统默认浏览器打开脚本 URL，已装油猴会自动弹出安装或覆盖更新确认页"
                    >
                      <ExternalLink size={14} />
                      浏览器打开直装 / 更新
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
                    <div><strong>导入 / 换域名重装方法：</strong></div>
                    <div>1. 在上方填入你要访问的 JavDB / JavBus 镜像站域名（可直接粘贴完整网址），点「浏览器打开直装 / 更新」，Tampermonkey 会弹出确认页，点「重新安装 / 更新」即可；</div>
                    <div>2. 或点「重新生成并下载脚本」得到 <code className="mono">jav-shelf-helper.user.js</code>，拖进油猴管理面板覆盖导入；</div>
                    <div>3. 在浏览器打开镜像站影片详情页，点击横幅上的「📥 同步此页资料」即可将当前页元数据与封面写入本地影库。</div>
                  </div>
                </div>
              </section>
            </fieldset>
          </form>
          {plugins?.ai && (
            <div hidden={active?.id !== 'ai'}>
              <AiSettings ai={plugins.ai} />
            </div>
          )}
          <div hidden={active?.id !== 'update'}>
            <UpdateSettings onNotify={onNotify} />
          </div>
          {plugins && plugin && (
            <PluginSettings key={plugin.id} plugin={plugin} state={plugins} onNotify={onNotify}
              onServices={() => { setQuery(''); select('ai'); }} />
          )}
        </div>
      </div>
    </div>
  );
}
