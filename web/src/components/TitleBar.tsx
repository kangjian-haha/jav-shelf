import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowUpCircle, Check, Moon, Palette, Pipette, Sun } from 'lucide-react';
import type { UpdaterState } from '../../../shared/updater';
import {
  ACCENT_PRESETS,
  BASE_BG_THEMES,
  getBaseBgTheme,
  resolveAccentHex,
  resolveAccentName,
  type ThemeConfig,
  type ThemeTransitionOrigin,
} from '../themes/themes';
import { AppLogo } from './AppLogo';

interface TitleBarProps {
  themeConfig: ThemeConfig;
  updateState: UpdaterState | null;
  onChangeTheme: (patch: Partial<ThemeConfig>, origin?: ThemeTransitionOrigin) => void;
  onToggleDayNight: (origin?: ThemeTransitionOrigin) => void;
  onGoHome: () => void;
  onOpenUpdate: () => void;
}

export function TitleBar({
  themeConfig,
  updateState,
  onChangeTheme,
  onToggleDayNight,
  onGoHome,
  onOpenUpdate,
}: TitleBarProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onDocClick);
    return () => window.removeEventListener('mousedown', onDocClick);
  }, [menuOpen]);

  if (typeof window === 'undefined' || !window.javShelfDesktop?.isElectron) {
    return null;
  }

  const activeBg = getBaseBgTheme(themeConfig.bg);
  const activeAccentHex = resolveAccentHex(themeConfig.accent);
  const activeAccentName = resolveAccentName(themeConfig.accent);
  const updateStatus = updateState?.status;
  const hasUpdateNotice =
    updateStatus === 'available' || updateStatus === 'downloading' || updateStatus === 'downloaded';
  const updatePct = updateState?.progress ? Math.round(updateState.progress.percent) : 0;
  const updateLabel =
    updateStatus === 'downloaded'
      ? `v${updateState?.availableVersion ?? ''} 待安装`
      : updateStatus === 'downloading'
        ? `更新中 ${updatePct}%`
        : `新版本 v${updateState?.availableVersion ?? ''}`;

  return (
    <header className="electron-titlebar">
      <div className="electron-titlebar-left">
        <button
          type="button"
          className="electron-titlebar-brand"
          onClick={onGoHome}
          title="返回首页"
        >
          <AppLogo size={18} />
          <span className="electron-titlebar-title">JAV Shelf</span>
        </button>
        <button
          type="button"
          className="electron-titlebar-version mono"
          onClick={onOpenUpdate}
          title="查看应用更新"
        >
          v{__APP_VERSION__}
        </button>
        {hasUpdateNotice && (
          <button
            type="button"
            className={`electron-titlebar-update-btn ${updateStatus === 'downloaded' ? 'is-ready' : ''}`}
            onClick={onOpenUpdate}
            title="点击前往「设置 → 应用更新」查看详情并更新"
          >
            <ArrowUpCircle size={12} />
            <span className="mono">{updateLabel}</span>
          </button>
        )}
        <span className="electron-titlebar-pill">本地影库 · 局域网影院</span>
      </div>

      <div className="electron-titlebar-actions" ref={menuRef}>
        <button
          type="button"
          className="titlebar-mode-btn"
          onClick={(e) => onToggleDayNight({ x: e.clientX, y: e.clientY })}
          title={activeBg.isLight ? '切换至夜间模式' : '切换至日间模式'}
        >
          <AnimatePresence mode="wait" initial={false}>
            <motion.span
              key={activeBg.isLight ? 'sun' : 'moon'}
              initial={{ rotate: -60, scale: 0.6, opacity: 0 }}
              animate={{ rotate: 0, scale: 1, opacity: 1 }}
              exit={{ rotate: 60, scale: 0.6, opacity: 0 }}
              transition={{ duration: 0.22 }}
              style={{ display: 'inline-flex', alignItems: 'center' }}
            >
              {activeBg.isLight ? <Sun size={13} color="var(--accent)" /> : <Moon size={13} color="var(--accent)" />}
            </motion.span>
          </AnimatePresence>
          <span>{activeBg.isLight ? '日间' : '夜间'}</span>
        </button>

        <button
          type="button"
          className="titlebar-theme-btn"
          onClick={() => setMenuOpen((v) => !v)}
          title="快捷切换背景底色与主题色"
        >
          <span
            className="titlebar-theme-dot"
            style={{ background: activeAccentHex }}
          />
          <Palette size={13} />
          <span>
            {activeBg.name} · {activeAccentName}
          </span>
        </button>

        {menuOpen && (
          <div className="titlebar-theme-menu">
            <div className="titlebar-theme-menu-header">背景底色</div>
            <div className="titlebar-bg-grid">
              {BASE_BG_THEMES.map((b) => {
                const selected = b.id === themeConfig.bg;
                return (
                  <button
                    key={b.id}
                    type="button"
                    className={`titlebar-bg-pill ${selected ? 'active' : ''}`}
                    onClick={(e) => onChangeTheme({ bg: b.id }, { x: e.clientX, y: e.clientY })}
                  >
                    <span
                      className="titlebar-bg-chip"
                      style={{
                        background: b.canvasBg,
                        borderColor: b.isLight ? 'rgba(15,23,42,0.22)' : 'rgba(255,255,255,0.2)',
                      }}
                    />
                    <span>{b.name}</span>
                  </button>
                );
              })}
            </div>

            <div className="titlebar-theme-menu-header" style={{ marginTop: 8 }}>
              主题强调色
            </div>
            <div className="titlebar-accent-grid">
              {ACCENT_PRESETS.map((a) => {
                const selected = themeConfig.accent === a.id || activeAccentHex === a.hex.toLowerCase();
                return (
                  <button
                    key={a.id}
                    type="button"
                    className={`titlebar-accent-dot ${selected ? 'active' : ''}`}
                    style={{ background: a.hex }}
                    title={a.name}
                    onClick={() => onChangeTheme({ accent: a.id })}
                  >
                    {selected && <Check size={11} color="#fff" strokeWidth={3} />}
                  </button>
                );
              })}
              <label className="titlebar-accent-dot custom" title="自定义任意主题色">
                <Pipette size={11} />
                <input
                  type="color"
                  value={activeAccentHex}
                  onChange={(e) => onChangeTheme({ accent: e.target.value })}
                  style={{ position: 'absolute', opacity: 0, width: 0, height: 0 }}
                />
              </label>
            </div>
          </div>
        )}
      </div>
    </header>
  );
}
