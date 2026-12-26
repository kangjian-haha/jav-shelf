import { useCallback, useEffect, useState } from 'react';
import {
  CheckSquare,
  Film,
  Grid2x2,
  HardDrive,
  Heart,
  LayoutGrid,
  List,
  QrCode,
  RefreshCw,
  Search,
  Settings,
  Sparkles,
  Tag,
  Users,
  X,
} from 'lucide-react';
import { api, formatBytes, isLocalDesktopClient } from './api/client';
import type { DriveRecord, LibraryStats, MovieSummary, TagRecord } from './types';
import { MovieCard } from './components/MovieCard';
import { MovieDetail } from './components/MovieDetail';
import { ActorWall } from './components/ActorWall';
import { DrivesPanel } from './components/DrivesPanel';
import { ScrapeQueuePanel } from './components/ScrapeQueuePanel';
import { LanConnectModal } from './components/LanConnectModal';
import { SettingsPanel } from './components/SettingsPanel';

type ActiveTab = 'library' | 'actors' | 'drives' | 'scraper' | 'settings';
type ViewMode = 'poster' | 'landscape' | 'list';

export function App() {
  const [tab, setTab] = useState<ActiveTab>('library');
  const [viewMode, setViewMode] = useState<ViewMode>('poster');
  const [showLanModal, setShowLanModal] = useState(false);

  // Library state
  const [movies, setMovies] = useState<MovieSummary[]>([]);
  const [totalMovies, setTotalMovies] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);

  // Filters
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [driveId, setDriveId] = useState('');
  const [actorId, setActorId] = useState('');
  const [tagId, setTagId] = useState('');
  const [studio, setStudio] = useState('');
  const [year, setYear] = useState('');
  const [onlineOnly, setOnlineOnly] = useState(false);
  const [favoriteOnly, setFavoriteOnly] = useState(false);
  const [subtitleOnly, setSubtitleOnly] = useState(false);
  const [is4kOnly, setIs4kOnly] = useState(false);
  const [watched, setWatched] = useState<'all' | 'watched' | 'unwatched'>('all');
  const [scrapeStatus, setScrapeStatus] = useState('');
  const [sortBy, setSortBy] = useState<'added_desc' | 'release_desc' | 'rating_desc' | 'code_asc' | 'size_desc' | 'plays_desc'>('added_desc');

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
  const [activeMovie, setActiveMovie] = useState<{ movie: MovieSummary; openWebPlayer?: boolean } | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const notify = useCallback((msg: string) => {
    setToast(msg);
  }, []);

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

  const loadMovies = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getMovies({
        search: debouncedSearch,
        driveId,
        actorId,
        tagId,
        studio,
        year,
        onlineOnly,
        favoriteOnly,
        subtitleOnly,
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
      setLoading(false);
    }
  }, [
    debouncedSearch,
    driveId,
    actorId,
    tagId,
    studio,
    year,
    onlineOnly,
    favoriteOnly,
    subtitleOnly,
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

  const handleQuickPlay = async (movie: MovieSummary) => {
    if (!movie.driveOnline) {
      notify(`请接入移动硬盘：${movie.driveName}`);
      return;
    }
    if (isLocalDesktopClient()) {
      try {
        const res = await api.playMovie(movie.id);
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

  const handleMovieUpdated = (updated: MovieSummary) => {
    setMovies((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
    setActiveMovie((prev) => (prev && prev.movie.id === updated.id ? { ...prev, movie: updated } : prev));
    void loadMeta();
  };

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
    setActorId('');
    setTagId('');
    setStudio('');
    setYear('');
    setOnlineOnly(false);
    setFavoriteOnly(false);
    setSubtitleOnly(false);
    setIs4kOnly(false);
    setWatched('all');
    setScrapeStatus('');
    setPage(1);
  };

  const hasActiveFilters = Boolean(
    search || driveId || actorId || tagId || studio || year || onlineOnly || favoriteOnly || subtitleOnly || is4kOnly || watched !== 'all' || scrapeStatus,
  );

  const totalPages = Math.max(1, Math.ceil(totalMovies / 48));

  return (
    <div className="app-shell">
      {/* Desktop Sidebar */}
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark">JS</div>
          <div>
            <div className="brand-title">JAV Shelf</div>
            <div className="brand-sub">本地影库 · 局域网影院</div>
          </div>
        </div>

        <nav style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
          <button
            className={`nav-item ${tab === 'library' && !driveId ? 'active' : ''}`}
            onClick={() => {
              setDriveId('');
              setTab('library');
            }}
          >
            <Film size={17} />
            <span>全部影片</span>
            <span className="nav-badge">{stats?.totalMovies ?? 0}</span>
          </button>

          <button className={`nav-item ${tab === 'actors' ? 'active' : ''}`} onClick={() => setTab('actors')}>
            <Users size={17} />
            <span>演员墙</span>
            <span className="nav-badge">{stats?.totalActors ?? 0}</span>
          </button>

          <button className={`nav-item ${tab === 'drives' ? 'active' : ''}`} onClick={() => setTab('drives')}>
            <HardDrive size={17} />
            <span>硬盘管理</span>
            <span className="nav-badge">
              {stats?.onlineDrivesCount ?? 0}/{stats?.drivesCount ?? 0}
            </span>
          </button>

          <button className={`nav-item ${tab === 'scraper' ? 'active' : ''}`} onClick={() => setTab('scraper')}>
            <Sparkles size={17} />
            <span>刮削队列</span>
            {((stats?.pendingScrape ?? 0) + (stats?.failedScrape ?? 0)) > 0 && (
              <span className="nav-badge">{(stats?.pendingScrape ?? 0) + (stats?.failedScrape ?? 0)}</span>
            )}
          </button>

          <button className={`nav-item ${tab === 'settings' ? 'active' : ''}`} onClick={() => setTab('settings')}>
            <Settings size={17} />
            <span>设置</span>
          </button>
        </nav>

        {/* Drives Quick Switcher */}
        <div className="nav-section-label" style={{ marginTop: 14 }}>
          移动硬盘 / 目录
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          {drives.map((d) => (
            <button
              key={d.id}
              className={`nav-item ${tab === 'library' && driveId === d.id ? 'active' : ''}`}
              onClick={() => {
                setDriveId(d.id);
                setTab('library');
                setPage(1);
              }}
              title={d.rootPath}
            >
              <span className={`status-dot ${d.isOnline ? 'online' : 'offline'}`} />
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 13 }}>
                {d.name}
              </span>
              <span className="nav-badge">{d.movieCount ?? 0}</span>
            </button>
          ))}
          {drives.length === 0 && (
            <div style={{ fontSize: 12, color: 'var(--text-muted)', padding: '6px 10px' }}>尚未添加硬盘目录</div>
          )}
        </div>

        {/* Footer LAN QR & Storage summary */}
        <div style={{ marginTop: 'auto', paddingTop: 16, borderTop: '1px solid var(--border-subtle)', display: 'flex', flexDirection: 'column', gap: 10 }}>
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
          <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
            <div className="brand-mark" style={{ width: 28, height: 28, fontSize: 11 }}>
              JS
            </div>
            <span style={{ fontWeight: 700, fontSize: 15 }}>JAV Shelf</span>
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            <button className="btn btn-ghost btn-sm" onClick={() => void loadMeta()}>
              <RefreshCw size={15} />
            </button>
            <button className="btn btn-secondary btn-sm" onClick={() => setShowLanModal(true)}>
              <QrCode size={14} /> 局域网
            </button>
          </div>
        </header>

        {/* Sticky Filter Bar for Library Tab */}
        {tab === 'library' && (
          <div className="filter-bar">
            <div className="filter-row">
              <div className="search-box">
                <Search size={15} />
                <input
                  className="input"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="搜索番号、片名、演员、厂牌或标签..."
                />
              </div>

              <select
                className="select"
                value={sortBy}
                onChange={(e) => {
                  setSortBy(e.target.value as typeof sortBy);
                  setPage(1);
                }}
              >
                <option value="added_desc">最新入库</option>
                <option value="release_desc">发行日期</option>
                <option value="rating_desc">评分最高</option>
                <option value="code_asc">番号排序</option>
                <option value="size_desc">文件体积</option>
                <option value="plays_desc">常看优先</option>
              </select>

              <select
                className="select hide-mobile"
                value={tagId}
                onChange={(e) => {
                  setTagId(e.target.value);
                  setPage(1);
                }}
              >
                <option value="">全部标签</option>
                {tags.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.kind === 'custom' ? `★ ${t.name}` : t.name} ({t.movieCount ?? 0})
                  </option>
                ))}
              </select>

              <select
                className="select hide-mobile"
                value={studio}
                onChange={(e) => {
                  setStudio(e.target.value);
                  setPage(1);
                }}
              >
                <option value="">全部片商</option>
                {studios.map((s) => (
                  <option key={s.name} value={s.name}>
                    {s.name} ({s.count})
                  </option>
                ))}
              </select>

              <select
                className="select hide-mobile"
                value={year}
                onChange={(e) => {
                  setYear(e.target.value);
                  setPage(1);
                }}
              >
                <option value="">全部年份</option>
                {years.map((y) => (
                  <option key={y.year} value={String(y.year)}>
                    {y.year} ({y.count})
                  </option>
                ))}
              </select>

              <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 8 }}>
                <button
                  className={`btn btn-sm ${selectMode ? 'btn-primary' : 'btn-secondary'}`}
                  onClick={() => {
                    setSelectMode((v) => !v);
                    setSelectedIds([]);
                  }}
                >
                  <CheckSquare size={14} />
                  {selectMode ? `已选 ${selectedIds.length}` : '批量打标签'}
                </button>

                <div className="view-switcher">
                  <button
                    className={viewMode === 'poster' ? 'active' : ''}
                    onClick={() => setViewMode('poster')}
                    title="竖版海报墙"
                  >
                    <LayoutGrid size={15} />
                  </button>
                  <button
                    className={viewMode === 'landscape' ? 'active' : ''}
                    onClick={() => setViewMode('landscape')}
                    title="横版大图墙"
                  >
                    <Grid2x2 size={15} />
                  </button>
                  <button
                    className={viewMode === 'list' ? 'active' : ''}
                    onClick={() => setViewMode('list')}
                    title="详细列表"
                  >
                    <List size={15} />
                  </button>
                </div>
              </div>
            </div>

            <div className="chip-row">
              <button
                className={`chip ${onlineOnly ? 'active' : ''}`}
                onClick={() => {
                  setOnlineOnly((v) => !v);
                  setPage(1);
                }}
              >
                仅在线硬盘
              </button>
              <button
                className={`chip ${favoriteOnly ? 'active' : ''}`}
                onClick={() => {
                  setFavoriteOnly((v) => !v);
                  setPage(1);
                }}
              >
                <Heart size={12} /> 收藏
              </button>
              <button
                className={`chip ${watched === 'unwatched' ? 'active' : ''}`}
                onClick={() => {
                  setWatched((v) => (v === 'unwatched' ? 'all' : 'unwatched'));
                  setPage(1);
                }}
              >
                未看
              </button>
              <button
                className={`chip ${subtitleOnly ? 'active' : ''}`}
                onClick={() => {
                  setSubtitleOnly((v) => !v);
                  setPage(1);
                }}
              >
                中字
              </button>
              <button
                className={`chip ${is4kOnly ? 'active' : ''}`}
                onClick={() => {
                  setIs4kOnly((v) => !v);
                  setPage(1);
                }}
              >
                4K
              </button>

              {hasActiveFilters && (
                <button className="chip" style={{ color: 'var(--accent-crimson)' }} onClick={clearFilters}>
                  <X size={12} /> 清除筛选
                </button>
              )}

              <span style={{ marginLeft: 'auto', fontSize: 12, color: 'var(--text-muted)' }}>
                共 {totalMovies} 部影片
              </span>
            </div>

            {selectMode && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, paddingTop: 4, flexWrap: 'wrap' }}>
                <Tag size={15} color="var(--accent-amber)" />
                <input
                  className="input"
                  value={batchTagName}
                  onChange={(e) => setBatchTagName(e.target.value)}
                  placeholder="输入要批量添加的自定义标签名..."
                  style={{ width: 260 }}
                />
                <button
                  className="btn btn-primary btn-sm"
                  disabled={selectedIds.length === 0 || !batchTagName.trim()}
                  onClick={() => void handleBatchTag()}
                >
                  给选中的 {selectedIds.length} 部影片打标签
                </button>
                <button
                  className="btn btn-ghost btn-sm"
                  onClick={() => setSelectedIds(movies.map((m) => m.id))}
                >
                  全选本页
                </button>
              </div>
            )}
          </div>
        )}

        <main className="page-content">
          {tab === 'library' && (
            <>
              {loading ? (
                <div style={{ padding: 64, textAlign: 'center', color: 'var(--text-muted)' }}>正在加载影库...</div>
              ) : movies.length === 0 ? (
                <div className="empty-state">
                  <Film size={38} color="var(--accent-amber)" />
                  <h2>{hasActiveFilters ? '没有符合条件的影片' : '欢迎使用 JAV Shelf'}</h2>
                  <p>
                    {hasActiveFilters
                      ? '试试放宽搜索关键词或清除筛选条件。'
                      : '先去「硬盘管理」添加一个本地文件夹或移动硬盘目录，软件会严格只读扫描并自动刮削封面海报！'}
                  </p>
                  {hasActiveFilters ? (
                    <button className="btn btn-secondary" onClick={clearFilters}>
                      清除所有筛选
                    </button>
                  ) : (
                    <button className="btn btn-primary" onClick={() => setTab('drives')}>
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
                        onOpen={() => setActiveMovie({ movie })}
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

          {tab === 'actors' && (
            <ActorWall
              onSelectActor={(id) => {
                setActorId(id);
                setTab('library');
                setPage(1);
              }}
            />
          )}

          {tab === 'drives' && (
            <DrivesPanel
              drives={drives}
              onChanged={() => {
                void loadMeta();
                void loadMovies();
              }}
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

          {tab === 'settings' && <SettingsPanel onNotify={notify} />}
        </main>
      </div>

      {/* Mobile Bottom Tab Bar */}
      <nav className="mobile-nav">
        <button className={`mobile-nav-btn ${tab === 'library' ? 'active' : ''}`} onClick={() => setTab('library')}>
          <Film size={20} />
          <span>影库</span>
        </button>
        <button className={`mobile-nav-btn ${tab === 'actors' ? 'active' : ''}`} onClick={() => setTab('actors')}>
          <Users size={20} />
          <span>演员</span>
        </button>
        <button className={`mobile-nav-btn ${tab === 'drives' ? 'active' : ''}`} onClick={() => setTab('drives')}>
          <HardDrive size={20} />
          <span>硬盘</span>
        </button>
        <button className={`mobile-nav-btn ${tab === 'scraper' ? 'active' : ''}`} onClick={() => setTab('scraper')}>
          <Sparkles size={20} />
          <span>刮削</span>
        </button>
        <button className={`mobile-nav-btn ${tab === 'settings' ? 'active' : ''}`} onClick={() => setTab('settings')}>
          <Settings size={20} />
          <span>设置</span>
        </button>
      </nav>

      {/* Modals */}
      {activeMovie && (
        <MovieDetail
          movie={activeMovie.movie}
          initialOpenWebPlayer={activeMovie.openWebPlayer}
          onClose={() => setActiveMovie(null)}
          onUpdated={handleMovieUpdated}
          onFilterActor={(id) => {
            setActorId(id);
            setTab('library');
            setPage(1);
          }}
          onFilterTag={(id) => {
            setTagId(id);
            setTab('library');
            setPage(1);
          }}
          onNotify={notify}
        />
      )}

      {showLanModal && <LanConnectModal onClose={() => setShowLanModal(false)} onNotify={notify} />}

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
