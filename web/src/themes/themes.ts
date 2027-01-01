export type BaseBgId = 'obsidian' | 'graphite' | 'velvet' | 'paper' | 'cream' | 'sage';

export interface BaseBgTheme {
  id: BaseBgId;
  name: string;
  subtitle: string;
  isLight?: boolean;
  canvasBg: string;
  railBg: string;
  surfaceBg: string;
  titlebarBg: string;
  titlebarSymbol: string;
}

export interface AccentPreset {
  id: string;
  name: string;
  hex: string;
}

export interface ThemeConfig {
  bg: BaseBgId;
  accent: string; // preset id (e.g. 'rose') or custom hex '#rrggbb'
}

export const THEME_CONFIG_STORAGE_KEY = 'jav-shelf-theme-config';
export const LAST_DARK_BG_STORAGE_KEY = 'jav-shelf-last-dark-bg';
export const LAST_LIGHT_BG_STORAGE_KEY = 'jav-shelf-last-light-bg';

export interface ThemeTransitionOrigin {
  x: number;
  y: number;
}

export const DEFAULT_THEME_CONFIG: ThemeConfig = {
  bg: 'obsidian',
  accent: 'rose',
};

export const BASE_BG_THEMES: BaseBgTheme[] = [
  {
    id: 'obsidian',
    name: '纯净曜黑',
    subtitle: '默认 · 极简纯黑 OLED 影院',
    canvasBg: '#09090b',
    railBg: '#111114',
    surfaceBg: '#18181c',
    titlebarBg: '#0d0d10',
    titlebarSymbol: '#d4d4d8',
  },
  {
    id: 'graphite',
    name: '微光碳灰',
    subtitle: 'Linear 风格中性碳灰，柔和护眼',
    canvasBg: '#131417',
    railBg: '#191a1f',
    surfaceBg: '#212329',
    titlebarBg: '#15161b',
    titlebarSymbol: '#d4d6dc',
  },
  {
    id: 'velvet',
    name: '暮色紫绒',
    subtitle: 'Rosé Pine 暮色紫绒，暗调质感',
    canvasBg: '#14121d',
    railBg: '#1b1826',
    surfaceBg: '#232032',
    titlebarBg: '#171421',
    titlebarSymbol: '#d8d2ec',
  },
  {
    id: 'paper',
    name: '极简浅白',
    subtitle: '清爽明亮日间模式',
    isLight: true,
    canvasBg: '#f3f5f9',
    railBg: '#ffffff',
    surfaceBg: '#ffffff',
    titlebarBg: '#eaeef5',
    titlebarSymbol: '#1e293b',
  },
  {
    id: 'cream',
    name: '暖米宣纸',
    subtitle: 'Flexoki 暖调宣纸，久看护眼',
    isLight: true,
    canvasBg: '#f5f2ea',
    railBg: '#fbf9f4',
    surfaceBg: '#fffdf9',
    titlebarBg: '#ece7db',
    titlebarSymbol: '#292524',
  },
  {
    id: 'sage',
    name: '青瓷雾白',
    subtitle: '北欧青瓷雾白，通透清冷',
    isLight: true,
    canvasBg: '#edf3f1',
    railBg: '#f6faf8',
    surfaceBg: '#ffffff',
    titlebarBg: '#e3ece9',
    titlebarSymbol: '#1e322e',
  },
];

export const ACCENT_PRESETS: AccentPreset[] = [
  { id: 'rose', name: '樱花玫粉', hex: '#f472b6' },
  { id: 'indigo', name: '极光靛蓝', hex: '#7c8cff' },
  { id: 'sky', name: '晴空蔚蓝', hex: '#38bdf8' },
  { id: 'teal', name: '松石青碧', hex: '#2dd4bf' },
  { id: 'emerald', name: '翡翠翠绿', hex: '#34d399' },
  { id: 'violet', name: '梦幻紫罗兰', hex: '#a78bfa' },
  { id: 'crimson', name: '影院绯红', hex: '#f43f5e' },
  { id: 'amber', name: '暖阳琥珀', hex: '#e0a458' },
];

export function isValidBaseBgId(val: unknown): val is BaseBgId {
  return typeof val === 'string' && BASE_BG_THEMES.some((t) => t.id === val);
}

export function isHexColor(val: string): boolean {
  return /^#[0-9a-fA-F]{6}$/.test(val.trim());
}

export function resolveAccentHex(accent: string | null | undefined): string {
  const defaultHex = ACCENT_PRESETS.find((p) => p.id === DEFAULT_THEME_CONFIG.accent)?.hex ?? '#f472b6';
  if (!accent) return defaultHex;
  const trimmed = accent.trim();
  const preset = ACCENT_PRESETS.find((p) => p.id === trimmed);
  if (preset) return preset.hex;
  if (isHexColor(trimmed)) return trimmed.toLowerCase();
  return defaultHex;
}

export function resolveAccentName(accent: string): string {
  const preset = ACCENT_PRESETS.find((p) => p.id === accent);
  return preset ? preset.name : accent.toUpperCase();
}

export function getBaseBgTheme(id?: string | null): BaseBgTheme {
  return BASE_BG_THEMES.find((t) => t.id === id) ?? BASE_BG_THEMES[0];
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  return [
    Number.parseInt(clean.slice(0, 2), 16),
    Number.parseInt(clean.slice(2, 4), 16),
    Number.parseInt(clean.slice(4, 6), 16),
  ];
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return `#${[clamp(r), clamp(g), clamp(b)].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

function mixHex(hexA: string, hexB: string, ratioB: number): string {
  const [r1, g1, b1] = hexToRgb(hexA);
  const [r2, g2, b2] = hexToRgb(hexB);
  return rgbToHex(r1 + (r2 - r1) * ratioB, g1 + (g2 - g1) * ratioB, b1 + (b2 - b1) * ratioB);
}

function pickContrastText(hex: string): string {
  const [r, g, b] = hexToRgb(hex);
  // Relative perceptual luminance
  const luma = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luma > 0.62 ? '#0e1118' : '#ffffff';
}

export function getStoredThemeConfig(): ThemeConfig {
  try {
    const raw = localStorage.getItem(THEME_CONFIG_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<ThemeConfig>;
      return {
        bg: isValidBaseBgId(parsed.bg) ? parsed.bg : DEFAULT_THEME_CONFIG.bg,
        accent:
          typeof parsed.accent === 'string' &&
          (ACCENT_PRESETS.some((p) => p.id === parsed.accent) || isHexColor(parsed.accent))
            ? parsed.accent
            : DEFAULT_THEME_CONFIG.accent,
      };
    }
  } catch {
    // ignore storage errors
  }
  return { ...DEFAULT_THEME_CONFIG };
}

export function getLastDarkBg(): BaseBgId {
  try {
    const raw = localStorage.getItem(LAST_DARK_BG_STORAGE_KEY);
    if (isValidBaseBgId(raw) && !getBaseBgTheme(raw).isLight) {
      return raw;
    }
  } catch {
    // ignore
  }
  return 'obsidian';
}

export function saveLastDarkBg(bg: BaseBgId): void {
  if (getBaseBgTheme(bg).isLight) return;
  try {
    localStorage.setItem(LAST_DARK_BG_STORAGE_KEY, bg);
  } catch {
    // ignore
  }
}

export function getLastLightBg(): BaseBgId {
  try {
    const raw = localStorage.getItem(LAST_LIGHT_BG_STORAGE_KEY);
    if (isValidBaseBgId(raw) && Boolean(getBaseBgTheme(raw).isLight)) {
      return raw;
    }
  } catch {
    // ignore
  }
  return 'paper';
}

export function saveLastLightBg(bg: BaseBgId): void {
  if (!getBaseBgTheme(bg).isLight) return;
  try {
    localStorage.setItem(LAST_LIGHT_BG_STORAGE_KEY, bg);
  } catch {
    // ignore
  }
}

export function runCircularThemeTransition(options: {
  origin?: ThemeTransitionOrigin;
  isShrinking: boolean;
  apply: () => void;
}): void {
  const { origin, isShrinking, apply } = options;

  if (typeof document === 'undefined' || typeof window === 'undefined') {
    apply();
    return;
  }

  const prefersReduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const docWithVT = document as Document & {
    startViewTransition?: (cb: () => void) => { ready: Promise<void>; finished: Promise<void> };
  };

  if (prefersReduced || typeof docWithVT.startViewTransition !== 'function') {
    apply();
    return;
  }

  const x = origin?.x ?? window.innerWidth - 180;
  const y = origin?.y ?? 20;
  const endRadius = Math.hypot(
    Math.max(x, window.innerWidth - x),
    Math.max(y, window.innerHeight - y),
  );

  const root = document.documentElement;
  root.setAttribute('data-theme-transition', isShrinking ? 'shrink' : 'expand');

  const transition = docWithVT.startViewTransition(() => {
    apply();
  });

  transition.ready
    .then(() => {
      const clipPath = [
        `circle(0px at ${x}px ${y}px)`,
        `circle(${endRadius}px at ${x}px ${y}px)`,
      ];
      root.animate(
        {
          clipPath: isShrinking ? [...clipPath].reverse() : clipPath,
        },
        {
          duration: 520,
          easing: 'cubic-bezier(0.4, 0, 0.2, 1)',
          fill: 'both',
          pseudoElement: isShrinking
            ? '::view-transition-old(root)'
            : '::view-transition-new(root)',
        },
      );
    })
    .catch(() => {});

  transition.finished
    .finally(() => {
      root.removeAttribute('data-theme-transition');
    })
    .catch(() => {});
}

export function applyThemeConfig(config: ThemeConfig): void {
  const bgTheme = getBaseBgTheme(config.bg);
  const accentHex = resolveAccentHex(config.accent);
  const [r, g, b] = hexToRgb(accentHex);
  const hoverHex = bgTheme.isLight ? mixHex(accentHex, '#000000', 0.12) : mixHex(accentHex, '#ffffff', 0.18);
  const deepHex = mixHex(accentHex, '#000000', 0.28);
  const contrast = pickContrastText(accentHex);

  if (typeof document !== 'undefined') {
    const root = document.documentElement;
    root.setAttribute('data-bg', bgTheme.id);
    root.setAttribute('data-mode', bgTheme.isLight ? 'light' : 'dark');
    root.style.setProperty('--accent', accentHex);
    root.style.setProperty('--accent-hover', hoverHex);
    root.style.setProperty('--accent-deep', deepHex);
    root.style.setProperty('--accent-soft', `rgba(${r}, ${g}, ${b}, ${bgTheme.isLight ? 0.13 : 0.15})`);
    root.style.setProperty('--accent-ring', `rgba(${r}, ${g}, ${b}, ${bgTheme.isLight ? 0.28 : 0.34})`);
    root.style.setProperty('--border-strong', `rgba(${r}, ${g}, ${b}, ${bgTheme.isLight ? 0.42 : 0.38})`);
    root.style.setProperty('--accent-contrast', contrast);
    root.style.setProperty('--accent-glow-1', `rgba(${r}, ${g}, ${b}, ${bgTheme.isLight ? 0.08 : 0.11})`);
    root.style.setProperty('--accent-glow-2', `rgba(${r}, ${g}, ${b}, ${bgTheme.isLight ? 0.04 : 0.05})`);

    if (window.javShelfDesktop?.isElectron) {
      root.classList.add('electron-app');
    }
  }

  try {
    localStorage.setItem(THEME_CONFIG_STORAGE_KEY, JSON.stringify({ bg: bgTheme.id, accent: config.accent }));
  } catch {
    // ignore
  }

  if (typeof window !== 'undefined' && window.javShelfDesktop?.setTitleBarTheme) {
    void window.javShelfDesktop
      .setTitleBarTheme({
        color: bgTheme.titlebarBg,
        symbolColor: bgTheme.titlebarSymbol,
        backgroundColor: bgTheme.canvasBg,
      })
      .catch(() => {});
  }
}
