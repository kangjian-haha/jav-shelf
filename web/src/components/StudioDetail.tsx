import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpDown,
  Building2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ExternalLink,
  Film,
  Grid2x2,
  Heart,
  LayoutGrid,
  Library,
  List,
  Star,
  User,
  Users,
  X,
} from 'lucide-react';
import { api, formatBytes, mediaUrl } from '../api/client';
import type { MovieSummary, StudioDetailResponse } from '../types';
import { CustomSelect } from './CustomSelect';
import { BookshelfView } from './BookshelfView';
import { MovieCard } from './MovieCard';
import { resolveBundledStudioLogo } from './studioAssets';

interface StudioDetailProps {
  studioName: string;
  initialViewMode: 'poster' | 'landscape' | 'shelf' | 'list';
  onBack: () => void;
  onOpenMovie: (movie: MovieSummary, originRect?: DOMRect) => void;
  onQuickPlay: (movie: MovieSummary) => void;
  onOpenActor: (actorId: string) => void;
  onNotify: (msg: string) => void;
  movieRefreshTick?: number;
}

export function StudioDetail({
  studioName,
  initialViewMode,
  onBack,
  onOpenMovie,
  onQuickPlay,
  onOpenActor,
  onNotify,
  movieRefreshTick = 0,
}: StudioDetailProps) {
  const [detail, setDetail] = useState<StudioDetailResponse | null>(null);
  const [movies, setMovies] = useState<MovieSummary[]>([]);
  const [loadingDetail, setLoadingDetail] = useState(true);
  const [loadingMovies, setLoadingMovies] = useState(true);

  const [selectedActorId, setSelectedActorId] = useState<string | null>(null);
  const [actorsExpanded, setActorsExpanded] = useState(false);
  const [viewMode, setViewMode] = useState<'poster' | 'landscape' | 'shelf' | 'list'>(initialViewMode);
  const [sortBy, setSortBy] = useState<
    'release_desc' | 'added_desc' | 'community_rating_desc' | 'rating_desc' | 'size_desc'
  >('release_desc');
  const [favoriteOnly, setFavoriteOnly] = useState(false);
  const [subtitleOnly, setSubtitleOnly] = useState(false);
  const [ltxOnly, setLtxOnly] = useState(false);
  const [uncensoredOnly, setUncensoredOnly] = useState(false);
  const [is4kOnly, setIs4kOnly] = useState(false);

  const actorRowRef = useRef<HTMLDivElement | null>(null);
  const detailReqIdRef = useRef(0);
  const moviesReqIdRef = useRef(0);

  const loadDetail = useCallback(async () => {
    const reqId = ++detailReqIdRef.current;
    setLoadingDetail(true);
    try {
      const res = await api.getStudioDetail(studioName);
      if (reqId !== detailReqIdRef.current) return;
      setDetail(res);
    } catch (err) {
      if (reqId !== detailReqIdRef.current) return;
      onNotify(err instanceof Error ? err.message : '加载片商详情失败');
      setDetail(null);
    } finally {
      if (reqId === detailReqIdRef.current) setLoadingDetail(false);
    }
  }, [studioName, onNotify]);

  const loadMovies = useCallback(async () => {
    const reqId = ++moviesReqIdRef.current;
    setLoadingMovies(true);
    try {
      const res = await api.getMovies({
        studio: studioName,
        actorId: selectedActorId || undefined,
        sortBy,
        favoriteOnly,
        subtitleOnly,
        ltxOnly,
        uncensoredOnly,
        is4kOnly,
        page: 1,
        pageSize: 200,
      });
      if (reqId !== moviesReqIdRef.current) return;
      setMovies(res.items);
    } catch (err) {
      if (reqId !== moviesReqIdRef.current) return;
      onNotify(err instanceof Error ? err.message : '加载片商作品失败');
    } finally {
      if (reqId === moviesReqIdRef.current) setLoadingMovies(false);
    }
  }, [
    studioName,
    selectedActorId,
    sortBy,
    favoriteOnly,
    subtitleOnly,
    ltxOnly,
    uncensoredOnly,
    is4kOnly,
    onNotify,
  ]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail, movieRefreshTick]);

  useEffect(() => {
    void loadMovies();
  }, [loadMovies, movieRefreshTick]);

  const bundledLogo = useMemo(() => resolveBundledStudioLogo(studioName), [studioName]);

  const selectedActor = useMemo(
    () => (selectedActorId ? detail?.actors.find((a) => a.id === selectedActorId) ?? null : null),
    [detail?.actors, selectedActorId],
  );

  const heroBgUrl = useMemo(() => {
    const art = detail?.studio.sampleFanart || movies.find((m) => m.fanartPath)?.fanartPath;
    return mediaUrl(art);
  }, [detail?.studio.sampleFanart, movies]);

  useEffect(() => {
    if (!actorsExpanded) return;
    const el = actorRowRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (el.scrollWidth <= el.clientWidth + 1) return;
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        e.preventDefault();
        el.scrollLeft += e.deltaY;
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [actorsExpanded, detail?.actors.length]);

  const scrollActorRow = (direction: 'left' | 'right') => {
    const el = actorRowRef.current;
    if (!el) return;
    const step = Math.max(260, Math.round(el.clientWidth * 0.72));
    el.scrollBy({ left: direction === 'left' ? -step : step, behavior: 'smooth' });
  };

  if (loadingDetail && !detail) {
    return (
      <div style={{ padding: 64, textAlign: 'center', color: 'var(--text-muted)' }}>
        正在加载片商详情与旗下作品…
      </div>
    );
  }

  if (!detail) {
    return (
      <div className="empty-state">
        <Building2 size={36} color="var(--text-muted)" />
        <h2>未找到该片商</h2>
        <button type="button" className="btn btn-secondary" onClick={onBack}>
          <ArrowLeft size={14} /> 返回片商墙
        </button>
      </div>
    );
  }

  const { stats, actors } = detail;

  return (
    <div className="studio-detail-page">
      {/* Top Action Bar */}
      <div className="actor-detail-topbar">
        <button type="button" className="btn btn-secondary btn-sm" onClick={onBack}>
          <ArrowLeft size={14} />
          返回片商墙
        </button>

        {selectedActor && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => onOpenActor(selectedActor.id)}
            >
              <ExternalLink size={13} color="var(--accent)" />
              进入「{selectedActor.name}」演员主页
            </button>
          </div>
        )}
      </div>

      {/* Unified Studio Brand Hero (Logo + Stats + Integrated JAV Shelf Actor Strip) */}
      <section className="studio-hero">
        {heroBgUrl && (
          <div className="actor-hero-bg" style={{ backgroundImage: `url(${heroBgUrl})` }} />
        )}
        <div className="studio-hero-inner">
          <div className="studio-hero-content">
            <div
              className={`studio-hero-logo-box ${
                bundledLogo ? `plate-${bundledLogo.plate}` : 'plate-custom'
              }`}
            >
              {bundledLogo ? (
                <img src={bundledLogo.url} alt={detail.studio.name} />
              ) : (
                <span className="studio-hero-logo-text">{detail.studio.name}</span>
              )}
            </div>

            <div className="studio-hero-info">
              <h1 style={{ margin: 0, fontSize: 28, fontWeight: 700, letterSpacing: '0.01em' }}>
                {detail.studio.name}
              </h1>

              <div className="actor-stats-bar">
                <div className="actor-stat-cell">
                  <Film size={13} color="var(--accent)" />
                  <span>收录</span>
                  <strong className="mono">{stats.totalMovies}</strong>
                  <span>部</span>
                </div>
                <span className="actor-stat-sep" />
                <div className="actor-stat-cell">
                  <Users size={13} color="var(--accent)" />
                  <span>演员</span>
                  <strong className="mono">{stats.totalActors}</strong>
                  <span>位</span>
                </div>
                <span className="actor-stat-sep" />
                <div className="actor-stat-cell">
                  <span>在线</span>
                  <strong className="mono">{stats.onlineMovies}</strong>
                </div>
                <span className="actor-stat-sep" />
                <div className="actor-stat-cell">
                  <span>已看</span>
                  <strong className="mono">{stats.watchedMovies}</strong>
                </div>
                <span className="actor-stat-sep" />
                <div className="actor-stat-cell">
                  <Heart size={12} color="var(--accent)" />
                  <span>收藏</span>
                  <strong className="mono">{stats.favoriteMovies}</strong>
                </div>
                <span className="actor-stat-sep" />
                <div className="actor-stat-cell">
                  <span>总体积</span>
                  <strong className="mono">{formatBytes(stats.totalSizeBytes)}</strong>
                </div>
                {stats.avgCommunityRating != null && (
                  <>
                    <span className="actor-stat-sep" />
                    <div className="actor-stat-cell">
                      <Star size={12} color="#60a5fa" fill="#60a5fa" />
                      <span>JavDB 均分</span>
                      <strong className="mono">{stats.avgCommunityRating.toFixed(2)}</strong>
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* Integrated Horizontal Actor Portrait Strip inside the Hero Card (collapsed by default) */}
          {actors.length > 0 && (
            <div className={`studio-hero-actors ${actorsExpanded ? '' : 'is-collapsed'}`}>
              <div className="studio-actors-header">
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="studio-actors-toggle-title"
                    aria-expanded={actorsExpanded}
                    onClick={() => setActorsExpanded((v) => !v)}
                  >
                    <Users size={14} color="var(--accent)" />
                    <span>出演演员</span>
                    <span style={{ color: 'var(--text-muted)', fontWeight: 500, fontSize: 12.5 }}>
                      ({actors.length})
                    </span>
                  </button>

                  {selectedActor && (
                    <span className="studio-actor-filter-pill">
                      <span>已筛选：{selectedActor.name}</span>
                      <button
                        type="button"
                        aria-label={`清除演员「${selectedActor.name}」筛选`}
                        onClick={() => setSelectedActorId(null)}
                      >
                        <X size={12} />
                      </button>
                    </span>
                  )}
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  {actorsExpanded && (
                    <>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm studio-row-scroll-btn"
                        aria-label="向左滚动演员列表"
                        onClick={() => scrollActorRow('left')}
                      >
                        <ChevronLeft size={14} />
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm studio-row-scroll-btn"
                        aria-label="向右滚动演员列表"
                        onClick={() => scrollActorRow('right')}
                      >
                        <ChevronRight size={14} />
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    aria-expanded={actorsExpanded}
                    onClick={() => setActorsExpanded((v) => !v)}
                  >
                    {actorsExpanded ? (
                      <>
                        收起 <ChevronUp size={14} />
                      </>
                    ) : (
                      <>
                        展开演员列表 <ChevronDown size={14} />
                      </>
                    )}
                  </button>
                </div>
              </div>

              {actorsExpanded && (
                <div className="studio-actors-row" ref={actorRowRef} role="group" aria-label="按出演演员筛选">
                  {/* "All Actors" Portrait Card */}
                  <button
                    type="button"
                    aria-pressed={selectedActorId === null}
                    className={`studio-actor-card ${selectedActorId === null ? 'active' : ''}`}
                    onClick={() => setSelectedActorId(null)}
                  >
                    <div className="studio-actor-thumb studio-actor-all-thumb">
                      <Users size={30} />
                    </div>
                    <div className="studio-actor-meta">
                      <div className="studio-actor-name">全部演员</div>
                      <div className="studio-actor-count mono">{stats.totalMovies} 部</div>
                    </div>
                  </button>

                  {actors.map((actor) => {
                    const active = selectedActorId === actor.id;
                    const avatarUrl = mediaUrl(actor.avatarPath);

                    return (
                      <button
                        key={actor.id}
                        type="button"
                        aria-pressed={active}
                        className={`studio-actor-card ${active ? 'active' : ''}`}
                        onClick={() => setSelectedActorId((prev) => (prev === actor.id ? null : actor.id))}
                        title={`筛选「${actor.name}」在 ${detail.studio.name} 的 ${actor.movieCount} 部作品`}
                      >
                        <div className="studio-actor-thumb">
                          {avatarUrl ? (
                            <img
                              src={avatarUrl}
                              alt={actor.name}
                              loading="lazy"
                              style={{ width: '100%', height: '100%', objectFit: 'cover', objectPosition: 'center 20%' }}
                            />
                          ) : (
                            <User size={28} strokeWidth={1.6} color="var(--text-muted)" />
                          )}
                        </div>
                        <div className="studio-actor-meta">
                          <div className="studio-actor-name" title={actor.name}>
                            {actor.name}
                          </div>
                          <div className="studio-actor-count mono">{actor.movieCount} 部</div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Filmography Toolbar */}
      <div className="actor-works-bar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <h2 style={{ margin: 0, fontSize: 17, fontWeight: 700 }}>
            {selectedActor ? `${selectedActor.name} · 本片商作品` : '收录作品'}{' '}
            <span style={{ color: 'var(--text-muted)', fontWeight: 500, fontSize: 14, fontVariantNumeric: 'tabular-nums' }}>
              ({movies.length})
            </span>
          </h2>

          <div className="chip-row" role="group" aria-label="片商作品筛选">
            <button
              type="button"
              aria-pressed={favoriteOnly}
              className={`chip ${favoriteOnly ? 'active' : ''}`}
              onClick={() => setFavoriteOnly((v) => !v)}
            >
              <Heart size={12} /> 收藏
            </button>
            <button
              type="button"
              aria-pressed={subtitleOnly}
              className={`chip ${subtitleOnly ? 'active' : ''}`}
              onClick={() => setSubtitleOnly((v) => !v)}
            >
              中字
            </button>
            <button
              type="button"
              aria-pressed={ltxOnly}
              className={`chip ${ltxOnly ? 'active' : ''}`}
              onClick={() => setLtxOnly((v) => !v)}
            >
              LTX
            </button>
            <button
              type="button"
              aria-pressed={uncensoredOnly}
              className={`chip ${uncensoredOnly ? 'active' : ''}`}
              onClick={() => setUncensoredOnly((v) => !v)}
            >
              无码/破解
            </button>
            <button
              type="button"
              aria-pressed={is4kOnly}
              className={`chip ${is4kOnly ? 'active' : ''}`}
              onClick={() => setIs4kOnly((v) => !v)}
            >
              4K
            </button>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <CustomSelect
            value={sortBy}
            icon={<ArrowUpDown size={13} />}
            menuMinWidth={160}
            options={[
              { value: 'release_desc', label: '按发行日期' },
              { value: 'added_desc', label: '按最新入库' },
              { value: 'community_rating_desc', label: '按 JavDB 评分' },
              { value: 'rating_desc', label: '按我的评分' },
              { value: 'size_desc', label: '按文件体积' },
            ]}
            onChange={(val) => setSortBy(val)}
          />

          <div className="view-switcher" role="group" aria-label="视图切换">
            <button
              type="button"
              aria-pressed={viewMode === 'poster'}
              aria-label="竖版海报墙"
              className={viewMode === 'poster' ? 'active' : ''}
              onClick={() => setViewMode('poster')}
              title="竖版海报墙"
            >
              <LayoutGrid size={15} />
            </button>
            <button
              type="button"
              aria-pressed={viewMode === 'landscape'}
              aria-label="横版大图墙"
              className={viewMode === 'landscape' ? 'active' : ''}
              onClick={() => setViewMode('landscape')}
              title="横版大图墙"
            >
              <Grid2x2 size={15} />
            </button>
            <button
              type="button"
              aria-pressed={viewMode === 'shelf'}
              aria-label="实体书架视图"
              className={viewMode === 'shelf' ? 'active' : ''}
              onClick={() => setViewMode('shelf')}
              title="实体书架视图（盒脊书架 + 3D 展台）"
            >
              <Library size={15} />
            </button>
            <button
              type="button"
              aria-pressed={viewMode === 'list'}
              aria-label="详细列表"
              className={viewMode === 'list' ? 'active' : ''}
              onClick={() => setViewMode('list')}
              title="详细列表"
            >
              <List size={15} />
            </button>
          </div>
        </div>
      </div>

      {/* Movies Grid */}
      {loadingMovies && movies.length === 0 ? (
        <div style={{ padding: 48, textAlign: 'center', color: 'var(--text-muted)' }}>
          正在加载作品…
        </div>
      ) : movies.length === 0 ? (
        <div className="empty-state">
          <Film size={32} color="var(--text-muted)" />
          <h3>当前筛选条件下暂无作品</h3>
          {selectedActor && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setSelectedActorId(null)}
            >
              查看该片商全部作品
            </button>
          )}
        </div>
      ) : viewMode === 'shelf' ? (
        <BookshelfView
          movies={movies}
          onOpenMovie={(movie, rect) => onOpenMovie(movie, rect)}
          onQuickPlay={(movie) => onQuickPlay(movie)}
        />
      ) : (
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
              selectMode={false}
              selected={false}
              onSelect={() => {}}
              onOpen={(rect) => onOpenMovie(movie, rect)}
              onQuickPlay={() => onQuickPlay(movie)}
            />
          ))}
        </div>
      )}
    </div>
  );
}
