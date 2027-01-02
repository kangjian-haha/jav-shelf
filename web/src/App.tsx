import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { AnimatePresence, motion, Reorder } from 'motion/react';
import {
  ArrowLeft,
  ArrowUpDown,
  BarChart3,
  Building2,
  Calendar,
  CheckSquare,
  Film,
  FolderTree,
  Grid2x2,
  GripVertical,
  HardDrive,
  Heart,
  Home,
  Layers,
  LayoutGrid,
  List,
  Moon,
  Puzzle,
  QrCode,
  RefreshCw,
  Search,
  Settings,
  Sparkles,
  Sun,
  Tag,
  Users,
  X,
} from 'lucide-react';
import { api, formatBytes, isLocalDesktopClient, mediaUrl } from './api/client';
import {
  applyThemeConfig,
  getBaseBgTheme,
  getLastDarkBg,
  getLastLightBg,
  getStoredThemeConfig,
  isHexColor,
  isValidBaseBgId,
  runCircularThemeTransition,
  saveLastDarkBg,
  saveLastLightBg,
  ACCENT_PRESETS,
  type ThemeConfig,
  type ThemeTransitionOrigin,
} from './themes/themes';
import type { DriveRecord, LibraryStats, MovieSummary, ScanProgress, TagRecord } from './types';
import { AppLogo } from './components/AppLogo';
import { TitleBar } from './components/TitleBar';
import { MovieCard } from './components/MovieCard';
import { MovieDetail, type OriginRect } from './components/MovieDetail';
import { ActorWall, type ActorWallFilters } from './components/ActorWall';
import { ActorDetail } from './components/ActorDetail';
import { DrivesPanel } from './components/DrivesPanel';
import { ScrapeQueuePanel } from './components/ScrapeQueuePanel';
import { LanConnectModal } from './components/LanConnectModal';
import { SettingsPanel } from './components/SettingsPanel';
import { TranslationDialog } from './components/TranslationDialog';
import { CustomSelect } from './components/CustomSelect';
import { FolderBrowser } from './components/FolderBrowser';
import { TaxonomyPanel } from './components/TaxonomyPanel';
import { StudiosPanel } from './components/StudiosPanel';
import { StudioDetail } from './components/StudioDetail';
import { DashboardPanel } from './components/DashboardPanel';
import { HomePanel } from './components/HomePanel';
import { PluginCenterPanel, type PluginView } from './components/PluginCenterPanel';
import type { FileAction, PluginState } from '../../shared/plugins';
import type { UpdaterState } from '../../shared/updater';

type ActiveTab = 'home' | 'library' | 'dashboard' | 'actors' | 'studios' | 'taxonomy' | 'drives' | 'scraper' | 'plugins' | 'settings';
type ViewMode = 'poster' | 'landscape' | 'list' | 'folder';

const DEFAULT_SIDEBAR_MENU_ORDER: ActiveTab[] = [
  'home',
  'library',
  'actors',
  'studios',
  'taxonomy',
  'dashboard',
  'scraper',
  'drives',
  'plugins',
  'settings',
];

const SIDEBAR_MENU_STORAGE_KEY = 'jav_shelf_sidebar_menu_order';
const SIDEBAR_DRIVE_STORAGE_KEY = 'jav_shelf_sidebar_drive_order';

function normalizeSidebarMenuOrder(raw: unknown): ActiveTab[] {
  const valid = new Set<string>(DEFAULT_SIDEBAR_MENU_ORDER);
  const out: ActiveTab[] = [];
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (typeof item === 'string' && valid.has(item) && !out.includes(item as ActiveTab)) {
        out.push(item as ActiveTab);
      }
    }
  }
  for (const fallback of DEFAULT_SIDEBAR_MENU_ORDER) {
    if (out.includes(fallback)) continue;
    if (fallback === 'plugins' && out.includes('settings')) out.splice(out.indexOf('settings'), 0, fallback);
    else out.push(fallback);
  }
  return out;
}

function readStoredStringArray(key: string): string[] | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : null;
  } catch {
    return null;
  }
}

function getDefaultViewMode(): ViewMode {
  if (typeof window === 'undefined') return 'landscape';
  const isMobileUa = /Android|iPhone|iPod|Mobile/i.test(navigator.userAgent);
  const isNarrowScreen = window.matchMedia('(max-width: 900px)').matches;
  return isMobileUa || isNarrowScreen ? 'poster' : 'landscape';
}

export function App() {
  const [tab, setTab] = useState<ActiveTab>('home');
  const [drivesSubTab, setDrivesSubTab] = useState<'drives' | 'duplicates'>('drives');
  const [scanProgress, setScanProgress] = useState<ScanProgress | null>(null);
  const [viewingActorId, setViewingActorId] = useState<string | null>(null);
  const [actorWallFilters, setActorWallFilters] = useState<ActorWallFilters>({
    query: '', genderFilter: 'female', favoriteOnly: false, page: 1,
  });
  const [viewingStudioName, setViewingStudioName] = useState<string | null>(null);
  const [movieRefreshTick, setMovieRefreshTick] = useState(0);
  const [viewMode, setViewMode] = useState<ViewMode>(getDefaultViewMode);
  const [themeConfig, setThemeConfig] = useState<ThemeConfig>(getStoredThemeConfig);
  const [showLanModal, setShowLanModal] = useState(false);
  const [sidebarMenuOrder, setSidebarMenuOrder] = useState<ActiveTab[]>(() =>
    normalizeSidebarMenuOrder(readStoredStringArray(SIDEBAR_MENU_STORAGE_KEY)),
  );
  const [sidebarDriveOrder, setSidebarDriveOrder] = useState<string[]>(
    () => readStoredStringArray(SIDEBAR_DRIVE_STORAGE_KEY) ?? [],
  );
  const [draggingNavKey, setDraggingNavKey] = useState<string | null>(null);
  const suppressNavClickRef = useRef(false);
  const menuOrderRef = useRef<ActiveTab[]>(sidebarMenuOrder);
  menuOrderRef.current = sidebarMenuOrder;
  const driveOrderRef = useRef<string[]>(sidebarDriveOrder);
  driveOrderRef.current = sidebarDriveOrder;

  // Library state
  const [movies, setMovies] = useState<MovieSummary[]>([]);
  const [totalMovies, setTotalMovies] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);

  // Filters
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [driveId, setDriveId] = useState('');
  const [selectedActor, setSelectedActor] = useState<{ id: string; name: string; avatarPath: string | null } | null>(null);
  const actorId = selectedActor?.id ?? '';
  const [tagId, setTagId] = useState('');
  const [studio, setStudio] = useState('');
  const [series, setSeries] = useState('');
  const [year, setYear] = useState('');
  const [onlineOnly, setOnlineOnly] = useState(false);
  const [favoriteOnly, setFavoriteOnly] = useState(false);
  const [subtitleOnly, setSubtitleOnly] = useState(false);
  const [ltxOnly, setLtxOnly] = useState(false);
  const [uncensoredOnly, setUncensoredOnly] = useState(false);
  const [is4kOnly, setIs4kOnly] = useState(false);
  const [watched, setWatched] = useState<'all' | 'watched' | 'unwatched'>('all');
  const [scrapeStatus, setScrapeStatus] = useState('');
  const [sortBy, setSortBy] = useState<
    'release_desc' | 'added_desc' | 'community_rating_desc' | 'rating_desc' | 'code_asc' | 'size_desc' | 'plays_desc'
  >('release_desc');

  // Batch tagging
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [batchTagName, setBatchTagName] = useState('');

  // Facets & stats
  const [stats, setStats] = useState<LibraryStats | null>(null);
  const [drives, setDrives] = useState<DriveRecord[]>([]);
  const [tags, setTags] = useState<TagRecord[]>([]);
  const [studios, setStudios] = useState<{ name: string; count: number }[]>([]);
  const [years, setYears] = useState<{ year: number; count: number }[]>([]);

  // Active detail modal
  const [activeMovie, setActiveMovie] = useState<{
    movie: MovieSummary;
    openWebPlayer?: boolean;
    originRect?: OriginRect | null;
  } | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [fileActions, setFileActions] = useState<FileAction[]>([]);
  const [translatePluginId, setTranslatePluginId] = useState<string>();
  const canTranslate = Boolean(translatePluginId);
  const [translateIds, setTranslateIds] = useState<string[]>([]);
  const [jobCount, setJobCount] = useState(0);
  const [pluginView, setPluginView] = useState<PluginView>('list');
  const [settingsSection, setSettingsSection] = useState<string>();
  const [updateState, setUpdateState] = useState<UpdaterState | null>(null);
  const [updateBannerDismissed, setUpdateBannerDismissed] = useState(false);
  const themeConfigRef = useRef<ThemeConfig>(themeConfig);
  themeConfigRef.current = themeConfig;

  const notify = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    const updater = window.javShelfDesktop?.updater;
    if (!updater) return;
    const sync = (next: UpdaterState) => {
      setUpdateState((prev) => {
        if (prev?.status !== next.status && (next.status === 'available' || next.status === 'downloaded')) {
          setUpdateBannerDismissed(false);
        }
        return next;
      });
    };
    const unsubscribe = updater.subscribe(sync);
    updater.state().then(sync).catch(() => {});
    return unsubscribe;
  }, []);

  useEffect(() => {
    const bridge = window.javShelfDesktop?.plugins;
    if (!bridge) return;
    const sync = (state: PluginState) => {
      const translatePlugin = state.installed.find(item => item.page.type === 'ai.translate' && item.enabled && !item.removing);
      setTranslatePluginId(translatePlugin?.id);
      setFileActions(previous => JSON.stringify(previous) === JSON.stringify(state.fileActions) ? previous : state.fileActions);
      setJobCount(state.jobs.filter((j) => j.status === 'queued' || j.status === 'running').length);
    };
    const unsubscribe = bridge.subscribe(sync);
    bridge.state().then(sync).catch((error) => notify(error.message));
    return unsubscribe;
  }, [notify]);

  const openMovieWithRect = useCallback((movie: MovieSummary, rect?: DOMRect) => {
    const originRect: OriginRect | null = rect
      ? { left: rect.left, top: rect.top, width: rect.width, height: rect.height }
      : null;
    setActiveMovie({ movie, originRect });
  }, []);

  const handleChangeTheme = useCallback((patch: Partial<ThemeConfig>, origin?: ThemeTransitionOrigin) => {
    const prev = themeConfigRef.current;
    const next: ThemeConfig = {
      bg: patch.bg ?? prev.bg,
      accent: patch.accent ?? prev.accent,
    };

    if (getBaseBgTheme(next.bg).isLight) {
      saveLastLightBg(next.bg);
    } else {
      saveLastDarkBg(next.bg);
    }

    const bgChanged = patch.bg !== undefined && patch.bg !== prev.bg;
    const commit = () => {
      flushSync(() => {
        setThemeConfig(next);
      });
      applyThemeConfig(next);
    };

    if (bgChanged && origin) {
      const wasLight = Boolean(getBaseBgTheme(prev.bg).isLight);
      const willBeLight = Boolean(getBaseBgTheme(next.bg).isLight);
      runCircularThemeTransition({
        origin,
        isShrinking: wasLight && !willBeLight,
        apply: commit,
      });
    } else {
      setThemeConfig(next);
      applyThemeConfig(next);
    }

    void api.updateSettings({ themeBg: next.bg, themeAccent: next.accent }).catch(() => {});
  }, []);

  const handleToggleDayNight = useCallback(
    (origin?: ThemeTransitionOrigin) => {
      const current = themeConfigRef.current;
      const isLight = Boolean(getBaseBgTheme(current.bg).isLight);
      if (isLight) {
        saveLastLightBg(current.bg);
        handleChangeTheme({ bg: getLastDarkBg() }, origin);
      } else {
        saveLastDarkBg(current.bg);
        handleChangeTheme({ bg: getLastLightBg() }, origin);
      }
    },
    [handleChangeTheme],
  );

  useEffect(() => {
    applyThemeConfig(themeConfig);
  }, [themeConfig]);

  useEffect(() => {
    api
      .getSettings()
      .then((s) => {
        const nextBg = isValidBaseBgId(s.themeBg) ? s.themeBg : undefined;
        const nextAccent =
          typeof s.themeAccent === 'string' &&
          (ACCENT_PRESETS.some((p) => p.id === s.themeAccent) || isHexColor(s.themeAccent))
            ? s.themeAccent
            : undefined;
        if (nextBg || nextAccent) {
          setThemeConfig((prev) => {
            const merged = { bg: nextBg ?? prev.bg, accent: nextAccent ?? prev.accent };
            applyThemeConfig(merged);
            return merged;
          });
        }
        if (Array.isArray(s.sidebarMenuOrder) && s.sidebarMenuOrder.length > 0) {
          const normalized = normalizeSidebarMenuOrder(s.sidebarMenuOrder);
          setSidebarMenuOrder(normalized);
          try {
            localStorage.setItem(SIDEBAR_MENU_STORAGE_KEY, JSON.stringify(normalized));
          } catch {
            // ignore
          }
        }
        if (Array.isArray(s.sidebarDriveOrder)) {
          setSidebarDriveOrder(s.sidebarDriveOrder);
          try {
            localStorage.setItem(SIDEBAR_DRIVE_STORAGE_KEY, JSON.stringify(s.sidebarDriveOrder));
          } catch {
            // ignore
          }
        }
      })
      .catch(() => {});
  }, []);

  const orderedDrives = useMemo(() => {
    if (drives.length <= 1 || sidebarDriveOrder.length === 0) return drives;
    const rank = new Map<string, number>();
    sidebarDriveOrder.forEach((id, idx) => rank.set(id, idx));
    return [...drives].sort((a, b) => {
      const ra = rank.has(a.id) ? rank.get(a.id)! : Number.MAX_SAFE_INTEGER;
      const rb = rank.has(b.id) ? rank.get(b.id)! : Number.MAX_SAFE_INTEGER;
      return ra - rb;
    });
  }, [drives, sidebarDriveOrder]);

  const orderedDriveIds = useMemo(() => orderedDrives.map((d) => d.id), [orderedDrives]);

  const handleReorderMenu = useCallback((nextOrder: ActiveTab[]) => {
    setSidebarMenuOrder(nextOrder);
    menuOrderRef.current = nextOrder;
  }, []);

  const commitMenuOrder = useCallback(() => {
    const latest = menuOrderRef.current;
    try {
      localStorage.setItem(SIDEBAR_MENU_STORAGE_KEY, JSON.stringify(latest));
    } catch {
      // ignore
    }
    void api.updateSettings({ sidebarMenuOrder: latest }).catch(() => {});
  }, []);

  const handleReorderDrives = useCallback((nextIds: string[]) => {
    setSidebarDriveOrder(nextIds);
    driveOrderRef.current = nextIds;
  }, []);

  const commitDriveOrder = useCallback(() => {
    const latest = driveOrderRef.current;
    try {
      localStorage.setItem(SIDEBAR_DRIVE_STORAGE_KEY, JSON.stringify(latest));
    } catch {
      // ignore
    }
    void api.updateSettings({ sidebarDriveOrder: latest }).catch(() => {});
  }, []);

  const handleResetSidebarOrder = useCallback(() => {
    setSidebarMenuOrder(DEFAULT_SIDEBAR_MENU_ORDER);
    menuOrderRef.current = DEFAULT_SIDEBAR_MENU_ORDER;
    setSidebarDriveOrder([]);
    driveOrderRef.current = [];
    try {
      localStorage.removeItem(SIDEBAR_MENU_STORAGE_KEY);
      localStorage.removeItem(SIDEBAR_DRIVE_STORAGE_KEY);
    } catch {
      // ignore
    }
    void api
      .updateSettings({
        sidebarMenuOrder: DEFAULT_SIDEBAR_MENU_ORDER,
        sidebarDriveOrder: [],
      })
      .catch(() => {});
    notify('已恢复默认侧边栏菜单与硬盘顺序');
  }, [notify]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(search);
      setPage(1);
    }, 240);
    return () => clearTimeout(t);
  }, [search]);

  const loadMeta = useCallback(async () => {
    try {
      const [s, f] = await Promise.all([api.getStats(), api.getFacets()]);
      setStats(s);
      setDrives(f.drives);
      setTags(f.tags);
      setStudios(f.studios);
      setYears(f.years);
    } catch {
      // ignore
    }
  }, []);

  const loadMovies = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await api.getMovies({
        search: debouncedSearch,
        driveId,
        actorId,
        tagId,
        studio,
        series,
        year,
        onlineOnly,
        favoriteOnly,
        subtitleOnly,
        ltxOnly,
        uncensoredOnly,
        is4kOnly,
        watched: watched === 'all' ? undefined : watched,
        scrapeStatus,
        sortBy,
        page,
        pageSize: 48,
      });
      setMovies(res.items);
      setTotalMovies(res.total);
    } catch (err) {
      notify(err instanceof Error ? err.message : '加载影片失败');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [
    debouncedSearch,
    driveId,
    actorId,
    tagId,
    studio,
    series,
    year,
    onlineOnly,
    favoriteOnly,
    subtitleOnly,
    ltxOnly,
    uncensoredOnly,
    is4kOnly,
    watched,
    scrapeStatus,
    sortBy,
    page,
    notify,
  ]);

  useEffect(() => {
    void loadMeta();
  }, [loadMeta]);

  useEffect(() => {
    if (tab === 'library') {
      void loadMovies();
    }
  }, [tab, loadMovies]);

  const handleScanProgress = useEffectEvent((next: ScanProgress) => {
    setScanProgress(next);
    if (next.lastFinishedAt && next.lastFinishedAt !== scanProgress?.lastFinishedAt) {
      void loadMeta();
      if (tab === 'library' && scanProgress?.running) void loadMovies(true);
    }
  });

  useEffect(() => {
    if (tab !== 'drives' && tab !== 'library') return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const next = await api.getScanProgress();
        if (!active) return;
        handleScanProgress(next);
        if (tab === 'drives' || next.running) timer = setTimeout(poll, 2000);
      } catch (err) {
        if (active) notify(err instanceof Error ? err.message : '获取扫描进度失败');
      }
    };
    void poll();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [tab, notify]);

  const handleQuickPlay = async (movie: MovieSummary) => {
    if (!movie.driveOnline) {
      notify(`请接入移动硬盘：${movie.driveName}`);
      return;
    }
    if (isLocalDesktopClient()) {
      try {
        const res = await api.playMovie(movie.id, movie.files[0]?.id);
        setMovies((prev) => prev.map((m) => (m.id === movie.id ? res.movie : m)));
        notify(`已用外部播放器打开 ${movie.code}`);
      } catch (err) {
        notify(err instanceof Error ? err.message : '启动播放器失败');
      }
    } else {
      // Mobile / LAN browser opens detail with inline streaming player ready
      setActiveMovie({ movie, openWebPlayer: true });
    }
  };

  const handleMovieUpdated = useCallback((updated: MovieSummary, progressOnly = false) => {
    setMovies((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
    setActiveMovie((prev) => (prev && prev.movie.id === updated.id ? { ...prev, movie: updated } : prev));
    if (progressOnly) return;
    setMovieRefreshTick((v) => v + 1);
    void loadMeta();
  }, [loadMeta]);

  const handleBatchTag = async () => {
    if (selectedIds.length === 0 || !batchTagName.trim()) return;
    try {
      const res = await api.batchAddTag(selectedIds, batchTagName.trim());
      notify(`已为 ${res.count} 部影片打上标签「${res.tag.name}」`);
      setBatchTagName('');
      setSelectedIds([]);
      setSelectMode(false);
      void loadMovies();
      void loadMeta();
    } catch (err) {
      notify(err instanceof Error ? err.message : '批量打标签失败');
    }
  };

  const clearFilters = () => {
    setSearch('');
    setDriveId('');
    setSelectedActor(null);
    setTagId('');
    setStudio('');
    setSeries('');
    setYear('');
    setOnlineOnly(false);
    setFavoriteOnly(false);
    setSubtitleOnly(false);
    setLtxOnly(false);
    setUncensoredOnly(false);
    setIs4kOnly(false);
    setWatched('all');
    setScrapeStatus('');
    setPage(1);
  };

  const hasActiveFilters = Boolean(
    search || driveId || actorId || tagId || studio || series || year || onlineOnly || favoriteOnly || subtitleOnly || ltxOnly || uncensoredOnly || is4kOnly || watched !== 'all' || scrapeStatus,
  );

  const goHomeLibrary = useCallback(() => {
    setDriveId('');
    setSelectedActor(null);
    setViewingActorId(null);
    setViewingStudioName(null);
    setActiveMovie(null);
    setTab('home');
    setPage(1);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const totalPages = Math.max(1, Math.ceil(totalMovies / 48));
  const isLightMode = Boolean(getBaseBgTheme(themeConfig.bg).isLight);
  const pageKey =
    tab === 'actors' && viewingActorId
      ? `actor-detail:${viewingActorId}`
      : tab === 'studios' && viewingStudioName
        ? `studio-detail:${viewingStudioName}`
        : tab === 'library'
          ? `library:${driveId || 'all'}`
          : tab;

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pageKey]);

  const renderNavBar = () => (
    <motion.span
      layoutId="sidebar-active-bar"
      className="nav-active-bar"
      transition={{ type: 'spring', stiffness: 420, damping: 32 }}
    />
  );

  return (
    <div className="app-frame">
      <TitleBar
        themeConfig={themeConfig}
        updateState={updateState}
        onChangeTheme={handleChangeTheme}
        onToggleDayNight={handleToggleDayNight}
        onGoHome={goHomeLibrary}
        onOpenUpdate={() => {
          setSettingsSection('update');
          setTab('settings');
          setUpdateBannerDismissed(true);
        }}
      />
      <div className="app-shell">
        {/* Desktop Sidebar */}
        <aside className="sidebar">
          <div className="brand-wrap">
            <button type="button" className="brand brand-clickable" onClick={goHomeLibrary} title="返回首页">
              <AppLogo size={38} className="brand-logo" />
              <div style={{ textAlign: 'left', minWidth: 0 }}>
                <div className="brand-title-row">
                  <div className="brand-title">JAV Shelf</div>
                  {!window.javShelfDesktop?.isElectron && (
                    <span className="brand-version mono">v{__APP_VERSION__}</span>
                  )}
                </div>
                <div className="brand-sub">本地影库 · 局域网影院</div>
              </div>
            </button>
          </div>

        <Reorder.Group
          as="nav"
          axis="y"
          values={sidebarMenuOrder}
          onReorder={handleReorderMenu}
          style={{ display: 'flex', flexDirection: 'column', gap: 3 }}
        >
          {sidebarMenuOrder.map((menuId) => {
            const pendingCount = (stats?.pendingScrape ?? 0) + (stats?.failedScrape ?? 0);
            const itemMeta: Record<
              ActiveTab,
              {
                label: string;
                icon: React.ReactNode;
                badge?: React.ReactNode;
                active: boolean;
                onSelect: () => void;
              }
            > = {
              home: {
                label: '首页',
                icon: <Home size={17} />,
                active: tab === 'home',
                onSelect: () => {
                  setViewingActorId(null);
                  setViewingStudioName(null);
                  setTab('home');
                },
              },
              library: {
                label: '全部影片',
                icon: <Film size={17} />,
                badge: stats?.totalMovies ?? 0,
                active: tab === 'library' && !driveId && !selectedActor,
                onSelect: () => {
                  setDriveId('');
                  setSelectedActor(null);
                  setTab('library');
                  setPage(1);
                },
              },
              actors: {
                label: '演员墙',
                icon: <Users size={17} />,
                badge: stats?.totalActors ?? 0,
                active: tab === 'actors',
                onSelect: () => {
                  setViewingActorId(null);
                  setTab('actors');
                },
              },
              studios: {
                label: '片商墙',
                icon: <Building2 size={17} />,
                badge: studios.length > 0 ? studios.length : undefined,
                active: tab === 'studios',
                onSelect: () => {
                  setViewingStudioName(null);
                  setTab('studios');
                },
              },
              taxonomy: {
                label: '分类管理',
                icon: <Layers size={17} />,
                active: tab === 'taxonomy',
                onSelect: () => setTab('taxonomy'),
              },
              drives: {
                label: '硬盘管理',
                icon: <HardDrive size={17} />,
                badge: `${stats?.onlineDrivesCount ?? 0}/${stats?.drivesCount ?? 0}`,
                active: tab === 'drives',
                onSelect: () => {
                  setDrivesSubTab('drives');
                  setTab('drives');
                },
              },
              dashboard: {
                label: '数据概览',
                icon: <BarChart3 size={17} />,
                active: tab === 'dashboard',
                onSelect: () => setTab('dashboard'),
              },
              scraper: {
                label: '刮削队列',
                icon: <Sparkles size={17} />,
                badge: pendingCount > 0 ? pendingCount : undefined,
                active: tab === 'scraper',
                onSelect: () => setTab('scraper'),
              },
              plugins: {
                label: '插件中心',
                icon: <Puzzle size={17} />,
                badge: jobCount || undefined,
                active: tab === 'plugins',
                onSelect: () => {
                  setPluginView('list');
                  setTab('plugins');
                },
              },
              settings: {
                label: '设置',
                icon: <Settings size={17} />,
                badge:
                  updateState?.status === 'downloaded'
                    ? '可安装'
                    : updateState?.status === 'available'
                      ? '新版本'
                      : undefined,
                active: tab === 'settings',
                onSelect: () => {
                  setSettingsSection(undefined);
                  setTab('settings');
                },
              },
            };

            const item = itemMeta[menuId];
            const dragKey = `menu:${menuId}`;

            return (
              <Reorder.Item
                key={menuId}
                as="div"
                value={menuId}
                role="button"
                tabIndex={0}
                className={`nav-item nav-draggable ${item.active ? 'active' : ''} ${
                  draggingNavKey === dragKey ? 'is-dragging' : ''
                }`}
                whileDrag={{ scale: 1.02, zIndex: 25 }}
                transition={{ layout: { type: 'spring', stiffness: 520, damping: 38 } }}
                onDragStart={() => {
                  suppressNavClickRef.current = true;
                  setDraggingNavKey(dragKey);
                }}
                onDragEnd={() => {
                  setDraggingNavKey(null);
                  commitMenuOrder();
                  setTimeout(() => {
                    suppressNavClickRef.current = false;
                  }, 120);
                }}
                onClick={() => {
                  if (suppressNavClickRef.current) return;
                  item.onSelect();
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    item.onSelect();
                  }
                }}
                title="点击切换页面，按住上下拖动可调整顺序"
              >
                {item.active && renderNavBar()}
                {item.icon}
                <span>{item.label}</span>
                {item.badge !== undefined && <span className="nav-badge">{item.badge}</span>}
                <GripVertical
                  size={13}
                  className={`nav-drag-handle ${item.badge === undefined ? 'push-right' : ''}`}
                />
              </Reorder.Item>
            );
          })}
        </Reorder.Group>

        {/* Drives Quick Switcher */}
        <div className="nav-section-label" style={{ marginTop: 14 }}>
          移动硬盘 / 目录
        </div>
        {orderedDrives.length > 0 ? (
          <Reorder.Group
            as="div"
            axis="y"
            values={orderedDriveIds}
            onReorder={handleReorderDrives}
            style={{ display: 'flex', flexDirection: 'column', gap: 2 }}
          >
            {orderedDrives.map((d) => {
              const active = tab === 'library' && driveId === d.id;
              const dragKey = `drive:${d.id}`;
              return (
                <Reorder.Item
                  key={d.id}
                  as="div"
                  value={d.id}
                  role="button"
                  tabIndex={0}
                  className={`nav-item nav-draggable ${active ? 'active' : ''} ${
                    draggingNavKey === dragKey ? 'is-dragging' : ''
                  }`}
                  whileDrag={{ scale: 1.02, zIndex: 25 }}
                  transition={{ layout: { type: 'spring', stiffness: 520, damping: 38 } }}
                  onDragStart={() => {
                    suppressNavClickRef.current = true;
                    setDraggingNavKey(dragKey);
                  }}
                  onDragEnd={() => {
                    setDraggingNavKey(null);
                    commitDriveOrder();
                    setTimeout(() => {
                      suppressNavClickRef.current = false;
                    }, 120);
                  }}
                  onClick={() => {
                    if (suppressNavClickRef.current) return;
                    setDriveId(d.id);
                    setTab('library');
                    setPage(1);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setDriveId(d.id);
                      setTab('library');
                      setPage(1);
                    }
                  }}
                  title={`${d.rootPath}（按住上下拖动可调整顺序）`}
                >
                  {active && renderNavBar()}
                  <span className={`status-dot ${d.isOnline ? 'online' : 'offline'}`} />
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 13 }}>
                    {d.name}
                  </span>
                  <span className="nav-badge">{d.movieCount ?? 0}</span>
                  <GripVertical size={13} className="nav-drag-handle" />
                </Reorder.Item>
              );
            })}
          </Reorder.Group>
        ) : (
          <div style={{ fontSize: 12, color: 'var(--text-muted)', padding: '6px 10px' }}>尚未添加硬盘目录</div>
        )}

        {/* Footer LAN QR & Day/Night Switch & Storage summary */}
        <div style={{ marginTop: 'auto', paddingTop: 16, borderTop: '1px solid var(--border-subtle)', display: 'flex', flexDirection: 'column', gap: 8 }}>
          <button
            type="button"
            className="btn btn-secondary"
            style={{ width: '100%' }}
            onClick={(e) => handleToggleDayNight({ x: e.clientX, y: e.clientY })}
            title={isLightMode ? '切换至夜间模式' : '切换至日间模式'}
          >
            {isLightMode ? <Moon size={15} color="var(--accent)" /> : <Sun size={15} color="var(--accent)" />}
            {isLightMode ? '切换夜间模式' : '切换日间模式'}
          </button>
          <button className="btn btn-secondary" style={{ width: '100%' }} onClick={() => setShowLanModal(true)}>
            <QrCode size={15} color="var(--accent-amber)" />
            手机扫码观看
          </button>
          <div style={{ fontSize: 11.5, color: 'var(--text-muted)', display: 'flex', justifyContent: 'space-between', padding: '0 4px' }}>
            <span>总容量</span>
            <span className="mono">{formatBytes(stats?.totalSizeBytes ?? 0)}</span>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="main-area">
        {/* Mobile Header */}
        <header className="mobile-header">
          <button
            type="button"
            onClick={goHomeLibrary}
            title="返回全部影片"
            style={{ display: 'flex', alignItems: 'center', gap: 9 }}
          >
            <AppLogo size={28} />
            <span style={{ fontWeight: 700, fontSize: 15 }}>JAV Shelf</span>
            <span className="brand-version mono">v{__APP_VERSION__}</span>
          </button>
          <div style={{ display: 'flex', gap: 6 }}>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={(e) => handleToggleDayNight({ x: e.clientX, y: e.clientY })}
              title={isLightMode ? '切换至夜间模式' : '切换至日间模式'}
            >
              {isLightMode ? <Moon size={15} color="var(--accent)" /> : <Sun size={15} color="var(--accent)" />}
            </button>
            <button className="btn btn-ghost btn-sm" onClick={() => void loadMeta()}>
              <RefreshCw size={15} />
            </button>
            <button className="btn btn-secondary btn-sm" onClick={() => setShowLanModal(true)}>
              <QrCode size={14} /> 局域网
            </button>
          </div>
        </header>

        {/* Sticky Filter Bar for Library Tab */}
        <AnimatePresence initial={false}>
          {tab === 'library' && (
            <motion.div
              key="library-filter-bar"
              className="filter-bar"
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            >
            <div className="filter-row">
              <div className="search-box">
                <Search size={15} />
                <input
                  type="search"
                  className="input"
                  aria-label="搜索影片"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="搜索番号、片名、演员、片商或标签…"
                />
                {search && (
                  <button
                    type="button"
                    className="search-clear-btn"
                    aria-label="清空搜索"
                    onClick={() => setSearch('')}
                  >
                    <X size={13} />
                  </button>
                )}
              </div>

              <CustomSelect
                value={sortBy}
                icon={<ArrowUpDown size={13} />}
                menuMinWidth={160}
                options={[
                  { value: 'release_desc', label: '发行日期' },
                  { value: 'added_desc', label: '最新入库' },
                  { value: 'community_rating_desc', label: 'JavDB 评分' },
                  { value: 'rating_desc', label: '我的评分' },
                  { value: 'code_asc', label: '番号排序' },
                  { value: 'size_desc', label: '文件体积' },
                  { value: 'plays_desc', label: '常看优先' },
                ]}
                onChange={(val) => {
                  setSortBy(val);
                  setPage(1);
                }}
              />

              <CustomSelect
                className="hide-mobile"
                value={tagId}
                icon={<Tag size={13} />}
                highlightWhenSet
                menuMinWidth={230}
                searchPlaceholder="搜索标签…"
                style={{ minWidth: 132, maxWidth: 200 }}
                options={[
                  { value: '', label: '全部标签' },
                  ...tags.map((t) => ({
                    value: t.id,
                    label: t.name,
                    tag: t.kind === 'custom' ? '自定义' : undefined,
                    badge: t.movieCount ?? 0,
                  })),
                ]}
                onChange={(val) => {
                  setTagId(val);
                  setPage(1);
                }}
              />

              <CustomSelect
                className="hide-mobile"
                value={studio}
                icon={<Building2 size={13} />}
                highlightWhenSet
                menuMinWidth={230}
                searchPlaceholder="搜索片商…"
                style={{ minWidth: 132, maxWidth: 210 }}
                options={[
                  { value: '', label: '全部片商' },
                  ...studios.map((s) => ({
                    value: s.name,
                    label: s.name,
                    badge: s.count,
                  })),
                ]}
                onChange={(val) => {
                  setStudio(val);
                  setPage(1);
                }}
              />

              <CustomSelect
                className="hide-mobile"
                value={year}
                icon={<Calendar size={13} />}
                highlightWhenSet
                menuMinWidth={150}
                searchPlaceholder="搜索年份…"
                style={{ minWidth: 112 }}
                options={[
                  { value: '', label: '全部年份' },
                  ...years.map((y) => ({
                    value: String(y.year),
                    label: `${y.year} 年`,
                    badge: y.count,
                  })),
                ]}
                onChange={(val) => {
                  setYear(val);
                  setPage(1);
                }}
              />

              <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 8 }}>
                {viewMode !== 'folder' && (
                  <button
                    type="button"
                    className={`btn btn-sm ${selectMode ? 'btn-primary' : 'btn-secondary'}`}
                    aria-pressed={selectMode}
                    onClick={() => {
                      setSelectMode((v) => !v);
                      setSelectedIds([]);
                    }}
                  >
                    <CheckSquare size={14} />
                    {selectMode ? `已选 ${selectedIds.length}` : canTranslate ? '批量操作' : '批量打标签'}
                  </button>
                )}

                <div className="view-switcher" role="group" aria-label="视图切换">
                  <button
                    type="button"
                    className={viewMode === 'poster' ? 'active' : ''}
                    aria-pressed={viewMode === 'poster'}
                    aria-label="竖版海报墙"
                    onClick={() => setViewMode('poster')}
                    title="竖版海报墙"
                  >
                    <LayoutGrid size={15} />
                  </button>
                  <button
                    type="button"
                    className={viewMode === 'landscape' ? 'active' : ''}
                    aria-pressed={viewMode === 'landscape'}
                    aria-label="横版大图墙"
                    onClick={() => setViewMode('landscape')}
                    title="横版大图墙"
                  >
                    <Grid2x2 size={15} />
                  </button>
                  <button
                    type="button"
                    className={viewMode === 'list' ? 'active' : ''}
                    aria-pressed={viewMode === 'list'}
                    aria-label="详细列表"
                    onClick={() => setViewMode('list')}
                    title="详细列表"
                  >
                    <List size={15} />
                  </button>
                  <button
                    type="button"
                    className={viewMode === 'folder' ? 'active' : ''}
                    aria-pressed={viewMode === 'folder'}
                    aria-label="按硬盘目录浏览"
                    onClick={() => {
                      setSelectMode(false);
                      setViewMode('folder');
                    }}
                    title="按硬盘文件夹目录浏览"
                  >
                    <FolderTree size={15} />
                  </button>
                </div>
              </div>
            </div>

            <div className="chip-row" role="group" aria-label="快捷筛选">
              <button
                type="button"
                className={`chip ${onlineOnly ? 'active' : ''}`}
                aria-pressed={onlineOnly}
                onClick={() => {
                  setOnlineOnly((v) => !v);
                  setPage(1);
                }}
              >
                仅在线硬盘
              </button>
              <button
                type="button"
                className={`chip ${favoriteOnly ? 'active' : ''}`}
                aria-pressed={favoriteOnly}
                onClick={() => {
                  setFavoriteOnly((v) => !v);
                  setPage(1);
                }}
              >
                <Heart size={12} /> 收藏
              </button>
              <button
                type="button"
                className={`chip ${watched === 'unwatched' ? 'active' : ''}`}
                aria-pressed={watched === 'unwatched'}
                onClick={() => {
                  setWatched((v) => (v === 'unwatched' ? 'all' : 'unwatched'));
                  setPage(1);
                }}
              >
                未看
              </button>
              <button
                type="button"
                className={`chip ${subtitleOnly ? 'active' : ''}`}
                aria-pressed={subtitleOnly}
                onClick={() => {
                  setSubtitleOnly((v) => !v);
                  setPage(1);
                }}
              >
                中字
              </button>
              <button
                type="button"
                className={`chip ${ltxOnly ? 'active' : ''}`}
                aria-pressed={ltxOnly}
                onClick={() => {
                  setLtxOnly((v) => !v);
                  setPage(1);
                }}
              >
                LTX
              </button>
              <button
                type="button"
                className={`chip ${uncensoredOnly ? 'active' : ''}`}
                aria-pressed={uncensoredOnly}
                onClick={() => {
                  setUncensoredOnly((v) => !v);
                  setPage(1);
                }}
              >
                无码/破解
              </button>
              <button
                type="button"
                className={`chip ${is4kOnly ? 'active' : ''}`}
                aria-pressed={is4kOnly}
                onClick={() => {
                  setIs4kOnly((v) => !v);
                  setPage(1);
                }}
              >
                4K
              </button>

              {selectedActor && (
                <button
                  type="button"
                  className="chip active"
                  onClick={() => {
                    setSelectedActor(null);
                    setPage(1);
                  }}
                  title="点击取消该演员筛选"
                >
                  <Users size={12} />
                  演员：{selectedActor.name}
                  <X size={12} />
                </button>
              )}

              {series && (
                <button
                  type="button"
                  className="chip active"
                  onClick={() => {
                    setSeries('');
                    setPage(1);
                  }}
                  title="点击取消该系列筛选"
                >
                  <Layers size={12} />
                  系列：{series}
                  <X size={12} />
                </button>
              )}

              {hasActiveFilters && (
                <button type="button" className="chip" style={{ color: 'var(--accent-crimson)' }} onClick={clearFilters}>
                  <X size={12} /> 清除筛选
                </button>
              )}

              <span style={{ marginLeft: 'auto', fontSize: 12, color: 'var(--text-muted)', fontVariantNumeric: 'tabular-nums' }}>
                共 {totalMovies} 部影片
              </span>
            </div>

            {selectMode && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, paddingTop: 4, flexWrap: 'wrap' }}>
                <Tag size={15} color="var(--accent-amber)" />
                <input
                  className="input"
                  aria-label="批量自定义标签名"
                  value={batchTagName}
                  onChange={(e) => setBatchTagName(e.target.value)}
                  placeholder="输入要批量添加的自定义标签名…"
                  style={{ width: 260 }}
                />
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={selectedIds.length === 0 || !batchTagName.trim()}
                  onClick={() => void handleBatchTag()}
                >
                  给选中的 {selectedIds.length} 部影片打标签
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() =>
                    setSelectedIds(
                      selectedIds.length === movies.length && movies.length > 0 ? [] : movies.map((m) => m.id),
                    )
                  }
                >
                  {selectedIds.length === movies.length && movies.length > 0 ? '取消全选' : '全选本页'}
                </button>
                {canTranslate && (
                  <button type="button" className="btn btn-secondary btn-sm" disabled={!selectedIds.length} onClick={() => setTranslateIds(selectedIds)}>
                    批量翻译
                  </button>
                )}
              </div>
            )}
            </motion.div>
          )}
        </AnimatePresence>

        <main className="page-content">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={pageKey}
              initial={{ opacity: 0, y: 14, scale: 0.992 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -10, scale: 0.992 }}
              transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            >
          {tab === 'home' && (
            <HomePanel
              onOpenMovie={(m, rect) => openMovieWithRect(m, rect)}
              onQuickPlay={(m) => void handleQuickPlay(m)}
              onOpenActor={(id) => {
                setViewingActorId(id);
                setTab('actors');
              }}
              onBrowseActors={(favoriteOnly) => {
                setActorWallFilters({ query: '', genderFilter: 'all', favoriteOnly, page: 1 });
                setViewingActorId(null);
                setTab('actors');
              }}
              onBrowseRecent={() => {
                clearFilters();
                setDebouncedSearch('');
                setSortBy('added_desc');
                if (viewMode === 'folder') setViewMode(getDefaultViewMode());
                setTab('library');
              }}
              onOpenDrives={() => {
                setDrivesSubTab('drives');
                setTab('drives');
              }}
              onNotify={notify}
              updatedMovie={activeMovie?.movie}
            />
          )}

          {tab === 'library' && (
            <>
              {selectedActor && (
                <div className="actor-filter-banner">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 14, minWidth: 0 }}>
                    <div className="actor-filter-avatar">
                      {mediaUrl(selectedActor.avatarPath) ? (
                        <img
                          src={mediaUrl(selectedActor.avatarPath)!}
                          alt={selectedActor.name}
                          style={{ width: '100%', height: '100%', objectFit: 'cover', objectPosition: 'center 20%' }}
                        />
                      ) : (
                        <Users size={20} color="var(--accent-amber)" />
                      )}
                    </div>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>当前按演员筛选</div>
                      <div style={{ fontSize: 18, fontWeight: 700, display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
                        <span>{selectedActor.name}</span>
                        <span style={{ fontSize: 13, fontWeight: 400, color: 'var(--text-secondary)' }}>
                          共 {totalMovies} 部影片
                        </span>
                      </div>
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <button className="btn btn-secondary btn-sm" onClick={() => setTab('actors')}>
                      <ArrowLeft size={14} />
                      返回演员墙
                    </button>
                    <button
                      className="btn btn-ghost btn-sm"
                      onClick={() => {
                        setSelectedActor(null);
                        setPage(1);
                      }}
                    >
                      <X size={14} />
                      查看全部影片
                    </button>
                  </div>
                </div>
              )}

              {viewMode === 'folder' ? (
                <FolderBrowser
                  initialDriveId={driveId}
                  onOpenMovie={(m, rect) => openMovieWithRect(m, rect)}
                  onQuickPlay={(m) => void handleQuickPlay(m)}
                  onNotify={notify}
                />
              ) : loading ? (
                <div style={{ padding: 64, textAlign: 'center', color: 'var(--text-muted)' }}>正在加载影库…</div>
              ) : movies.length === 0 ? (
                <div className="empty-state">
                  <Film size={38} color="var(--accent-amber)" />
                  <h2>{hasActiveFilters ? '没有符合条件的影片' : '欢迎使用 JAV Shelf'}</h2>
                  <p>
                    {hasActiveFilters
                      ? '试试放宽搜索关键词或清除筛选条件。'
                      : '先去「硬盘管理」添加一个本地文件夹或移动硬盘目录，软件会严格只读扫描并自动刮削封面海报。'}
                  </p>
                  {hasActiveFilters ? (
                    <button type="button" className="btn btn-secondary" onClick={clearFilters}>
                      清除所有筛选
                    </button>
                  ) : (
                    <button type="button" className="btn btn-primary" onClick={() => setTab('drives')}>
                      <HardDrive size={15} /> 添加第一个影片目录
                    </button>
                  )}
                </div>
              ) : (
                <>
                  <div
                    className={
                      viewMode === 'poster'
                        ? 'movie-grid-poster'
                        : viewMode === 'landscape'
                          ? 'movie-grid-landscape'
                          : 'movie-list'
                    }
                  >
                    {movies.map((movie) => (
                      <MovieCard
                        key={movie.id}
                        movie={movie}
                        viewMode={viewMode}
                        selectMode={selectMode}
                        selected={selectedIds.includes(movie.id)}
                        onSelect={() =>
                          setSelectedIds((prev) =>
                            prev.includes(movie.id) ? prev.filter((id) => id !== movie.id) : [...prev, movie.id],
                          )
                        }
                        onOpen={(rect) => openMovieWithRect(movie, rect)}
                        onQuickPlay={() => void handleQuickPlay(movie)}
                      />
                    ))}
                  </div>

                  {totalPages > 1 && (
                    <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 12, marginTop: 28 }}>
                      <button
                        className="btn btn-secondary btn-sm"
                        disabled={page <= 1}
                        onClick={() => setPage((p) => Math.max(1, p - 1))}
                      >
                        上一页
                      </button>
                      <span className="mono" style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
                        {page} / {totalPages}
                      </span>
                      <button
                        className="btn btn-secondary btn-sm"
                        disabled={page >= totalPages}
                        onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                      >
                        下一页
                      </button>
                    </div>
                  )}
                </>
              )}
            </>
          )}

          {tab === 'dashboard' && (
            <DashboardPanel
              onOpenActor={(id) => {
                setViewingActorId(id);
                setTab('actors');
              }}
              onFilterStudio={(st) => {
                setViewingStudioName(st);
                setTab('studios');
              }}
              onFilterYear={(yr) => {
                clearFilters();
                setYear(yr);
                setTab('library');
              }}
              onOpenDuplicates={() => {
                setDrivesSubTab('duplicates');
                setTab('drives');
              }}
              onNotify={notify}
            />
          )}

          {tab === 'studios' &&
            (viewingStudioName ? (
              <StudioDetail
                studioName={viewingStudioName}
                initialViewMode={viewMode === 'folder' ? 'landscape' : viewMode}
                onBack={() => setViewingStudioName(null)}
                onOpenMovie={(m, rect) => openMovieWithRect(m, rect)}
                onQuickPlay={(m) => void handleQuickPlay(m)}
                onOpenActor={(id) => {
                  setViewingActorId(id);
                  setTab('actors');
                }}
                onNotify={notify}
                movieRefreshTick={movieRefreshTick}
              />
            ) : (
              <StudiosPanel
                onSelectStudio={(name) => {
                  setViewingStudioName(name);
                  setTab('studios');
                }}
                onChanged={() => {
                  void loadMeta();
                  void loadMovies();
                }}
                onNotify={notify}
              />
            ))}

          {tab === 'taxonomy' && (
            <TaxonomyPanel
              onFilterSeries={(se) => {
                clearFilters();
                setSeries(se);
                setTab('library');
              }}
              onFilterTag={(id) => {
                clearFilters();
                setTagId(id);
                setTab('library');
              }}
              onChanged={() => {
                void loadMeta();
                void loadMovies();
              }}
              onNotify={notify}
            />
          )}

          {tab === 'actors' &&
            (viewingActorId ? (
              <ActorDetail
                actorId={viewingActorId}
                initialViewMode={viewMode === 'folder' ? 'landscape' : viewMode}
                onBack={() => setViewingActorId(null)}
                onOpenMovie={(m, rect) => openMovieWithRect(m, rect)}
                onQuickPlay={(m) => void handleQuickPlay(m)}
                onNotify={notify}
                onActorsChanged={() => {
                  void loadMeta();
                  void loadMovies();
                }}
                movieRefreshTick={movieRefreshTick}
              />
            ) : (
              <ActorWall
                filters={actorWallFilters}
                setFilters={setActorWallFilters}
                onSelectActor={(actor) => {
                  setViewingActorId(actor.id);
                  setTab('actors');
                }}
                onNotify={notify}
              />
            ))}

          {tab === 'drives' && (
            <DrivesPanel
              drives={orderedDrives}
              progress={scanProgress}
              initialSubTab={drivesSubTab}
              onOpenMovie={(m, rect) => openMovieWithRect(m, rect)}
              onQuickPlay={(m) => void handleQuickPlay(m)}
              onChanged={loadMeta}
              onNotify={notify}
            />
          )}

          {tab === 'scraper' && (
            <ScrapeQueuePanel
              stats={stats}
              onViewFailed={() => {
                setScrapeStatus('failed');
                setTab('library');
                setPage(1);
              }}
              onChanged={() => {
                void loadMeta();
                void loadMovies();
              }}
              onNotify={notify}
            />
          )}

          {tab === 'plugins' && (
            <PluginCenterPanel view={pluginView} onView={setPluginView} onNotify={notify}
              onSettings={id => { setSettingsSection(id); setTab('settings'); }} />
          )}

          {tab === 'settings' && (
            <SettingsPanel
              initialSection={settingsSection}
              onPlugins={() => {
                if (!settingsSection) setPluginView('list');
                setTab('plugins');
              }}
              themeConfig={themeConfig}
              onChangeTheme={handleChangeTheme}
              onToggleDayNight={handleToggleDayNight}
              onResetSidebarOrder={handleResetSidebarOrder}
              onNotify={notify}
            />
          )}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>

      {/* Mobile Bottom Tab Bar */}
      <nav className="mobile-nav">
        <button className={`mobile-nav-btn ${tab === 'home' ? 'active' : ''}`} onClick={() => setTab('home')}>
          <Home size={20} />
          <span>首页</span>
        </button>
        <button className={`mobile-nav-btn ${tab === 'library' ? 'active' : ''}`} onClick={() => setTab('library')}>
          <Film size={20} />
          <span>影库</span>
        </button>
        <button
          className={`mobile-nav-btn ${tab === 'actors' ? 'active' : ''}`}
          onClick={() => {
            setViewingActorId(null);
            setTab('actors');
          }}
        >
          <Users size={20} />
          <span>演员</span>
        </button>
        <button className={`mobile-nav-btn ${tab === 'drives' ? 'active' : ''}`} onClick={() => setTab('drives')}>
          <HardDrive size={20} />
          <span>硬盘</span>
        </button>
        <button className={`mobile-nav-btn ${tab === 'settings' ? 'active' : ''}`} onClick={() => { setSettingsSection(undefined); setTab('settings'); }}>
          <Settings size={20} />
          <span>设置</span>
        </button>
      </nav>

      {/* Modals */}
      <AnimatePresence>
        {activeMovie && (
          <MovieDetail
            key={activeMovie.movie.id}
            movie={activeMovie.movie}
            originRect={activeMovie.originRect}
            initialOpenWebPlayer={activeMovie.openWebPlayer}
            fileActions={fileActions}
            onTranslate={canTranslate ? () => setTranslateIds([activeMovie.movie.id]) : undefined}
            onTranslateSubtitle={translatePluginId ? async (file, track) => {
              const pluginsBridge = window.javShelfDesktop?.plugins;
              if (!pluginsBridge) return;
              try {
                const subtitlePath = await pluginsBridge.resolveSubtitlePath(file.id, track.fileName);
                setActiveMovie(null);
                setPluginView({ pluginId: translatePluginId, inputPaths: [subtitlePath] });
                setTab('plugins');
              } catch (err) {
                const text = String(err).replace(/^Error: Error invoking remote method '[^']+': Error: /, '');
                notify(text);
              }
            } : undefined}
            onOpenPlugin={(pluginId, file) => {
              setActiveMovie(null);
              setPluginView({ pluginId, file });
              setTab('plugins');
            }}
            onClose={() => setActiveMovie(null)}
            onUpdated={handleMovieUpdated}
            onFilterActor={(actor) => {
              setViewingActorId(actor.id);
              setTab('actors');
            }}
            onFilterStudio={(st) => {
              setViewingStudioName(st);
              setTab('studios');
            }}
            onFilterTag={(id) => {
              setTagId(id);
              setTab('library');
              setPage(1);
            }}
            onNotify={notify}
          />
        )}
      </AnimatePresence>

      {canTranslate && translateIds.length > 0 && (
        <TranslationDialog ids={translateIds} onClose={() => setTranslateIds([])} onSaved={count => {
          setTranslateIds([]);
          notify(`已保存 ${count} 部影片的译文`);
          if (activeMovie) {
            void api.getMovie(activeMovie.movie.id).then(movie => handleMovieUpdated(movie)).catch(err => notify(err.message));
          } else {
            void loadMovies();
          }
        }} />
      )}
      {showLanModal && <LanConnectModal onClose={() => setShowLanModal(false)} onNotify={notify} />}

      {!updateBannerDismissed && updateState && (updateState.status === 'available' || updateState.status === 'downloaded') && (
        <div className="update-floating-banner" role="status">
          <Sparkles size={16} color="var(--accent)" style={{ flexShrink: 0 }} />
          <div className="update-floating-text">
            <strong>
              {updateState.status === 'downloaded'
                ? `v${updateState.availableVersion ?? ''} 已下载就绪`
                : `发现新版本 v${updateState.availableVersion ?? ''}`}
            </strong>
            <span>
              {updateState.status === 'downloaded'
                ? '重启应用即可自动完成安装'
                : '可前往「设置 → 软件更新」下载并安装'}
            </span>
          </div>
          {updateState.status === 'downloaded' ? (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => {
                notify('正在关闭本地服务并启动更新安装程序…');
                void window.javShelfDesktop?.updater?.install();
              }}
            >
              重启安装
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => {
                setSettingsSection('update');
                setTab('settings');
                setUpdateBannerDismissed(true);
              }}
            >
              查看更新
            </button>
          )}
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            aria-label="关闭更新提示"
            onClick={() => setUpdateBannerDismissed(true)}
          >
            <X size={14} />
          </button>
        </div>
      )}
      {toast && <div className="toast">{toast}</div>}
      </div>
    </div>
  );
}
