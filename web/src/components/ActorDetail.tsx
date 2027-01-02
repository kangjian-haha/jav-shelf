import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence } from 'motion/react';
import {
  ArrowLeft,
  ArrowUpDown,
  Camera,
  Check,
  Edit3,
  Film,
  GitMerge,
  Grid2x2,
  Heart,
  LayoutGrid,
  Library,
  List,
  Plus,
  RefreshCw,
  Sparkles,
  User,
  X,
} from 'lucide-react';
import { api, formatBytes, mediaUrl, openExternalUrl } from '../api/client';
import type { ActorDetailResponse, ActorGender, ActorRecord, MovieSummary } from '../types';
import { ActorAvatarPickerModal } from './ActorAvatarPickerModal';
import { ActorFavoriteButton } from './ActorFavoriteButton';
import { ActorMergeModal } from './ActorMergeModal';
import { CustomSelect } from './CustomSelect';
import { BookshelfView } from './BookshelfView';
import { MovieCard } from './MovieCard';
import { JavDbWordmarkSvg, SiteLogo } from './SiteLogo';
import javbusLogoUrl from '../assets/javbus-logo.png';

interface ActorDetailProps {
  actorId: string;
  initialViewMode: 'poster' | 'landscape' | 'shelf' | 'list';
  onBack: () => void;
  onOpenMovie: (movie: MovieSummary, originRect?: DOMRect) => void;
  onQuickPlay: (movie: MovieSummary) => void;
  onNotify: (msg: string) => void;
  onActorsChanged?: () => void;
  movieRefreshTick?: number;
}

function calculateAge(birthday?: string | null): number | null {
  if (!birthday) return null;
  const m = birthday.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]) - 1;
  const d = Number(m[3]);
  const now = new Date();
  let age = now.getFullYear() - y;
  if (now.getMonth() < mo || (now.getMonth() === mo && now.getDate() < d)) {
    age--;
  }
  return age > 10 && age < 99 ? age : null;
}

export function ActorDetail({
  actorId,
  initialViewMode,
  onBack,
  onOpenMovie,
  onQuickPlay,
  onNotify,
  onActorsChanged,
  movieRefreshTick = 0,
}: ActorDetailProps) {
  const [detail, setDetail] = useState<ActorDetailResponse | null>(null);
  const [movies, setMovies] = useState<MovieSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [fetchingProfile, setFetchingProfile] = useState(false);
  const [showAvatarPicker, setShowAvatarPicker] = useState(false);
  const [showMergeModal, setShowMergeModal] = useState(false);
  const [mergePreselectIds, setMergePreselectIds] = useState<string[]>([]);
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState('');
  const [keepOldAsAlias, setKeepOldAsAlias] = useState(true);
  const [addingAlias, setAddingAlias] = useState(false);
  const [aliasDraft, setAliasDraft] = useState('');
  const [conflictPrompt, setConflictPrompt] = useState<{
    message: string;
    actors: ActorRecord[];
  } | null>(null);

  const [viewMode, setViewMode] = useState<'poster' | 'landscape' | 'shelf' | 'list'>(initialViewMode);
  const [sortBy, setSortBy] = useState<
    'release_desc' | 'added_desc' | 'community_rating_desc' | 'rating_desc' | 'size_desc'
  >('release_desc');
  const [favoriteOnly, setFavoriteOnly] = useState(false);
  const [subtitleOnly, setSubtitleOnly] = useState(false);
  const [ltxOnly, setLtxOnly] = useState(false);
  const [uncensoredOnly, setUncensoredOnly] = useState(false);
  const [is4kOnly, setIs4kOnly] = useState(false);

  const autoFetchedRef = useRef<string | null>(null);
  const detailReqIdRef = useRef(0);
  const moviesReqIdRef = useRef(0);

  const loadDetail = useCallback(async () => {
    const reqId = ++detailReqIdRef.current;
    setLoading(true);
    try {
      const d = await api.getActorDetail(actorId);
      if (reqId !== detailReqIdRef.current) return;
      setDetail(d);
    } catch (err) {
      if (reqId !== detailReqIdRef.current) return;
      onNotify(err instanceof Error ? err.message : '加载演员详情失败');
    } finally {
      if (reqId === detailReqIdRef.current) setLoading(false);
    }
  }, [actorId, onNotify]);

  const loadMovies = useCallback(async () => {
    const reqId = ++moviesReqIdRef.current;
    try {
      const m = await api.getMovies({
        actorId,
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
      setMovies(m.items);
    } catch (err) {
      if (reqId !== moviesReqIdRef.current) return;
      onNotify(err instanceof Error ? err.message : '加载演员作品失败');
    }
  }, [actorId, sortBy, favoriteOnly, subtitleOnly, ltxOnly, uncensoredOnly, is4kOnly, onNotify]);

  const loadDetailAndMovies = useCallback(async () => {
    await Promise.all([loadDetail(), loadMovies()]);
  }, [loadDetail, loadMovies]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail, movieRefreshTick]);

  useEffect(() => {
    void loadMovies();
  }, [loadMovies, movieRefreshTick]);

  const handleFetchProfile = useCallback(
    async (silent = false) => {
      setFetchingProfile(true);
      try {
        const res = await api.fetchActorProfile(actorId);
        if (res.actor) {
          setDetail((prev) =>
            prev
              ? {
                  ...prev,
                  actor: res.actor!,
                  externalLinks: res.externalLinks,
                }
              : prev,
          );
          if (!silent) {
            onNotify(
              res.ok
                ? `已更新演员资料（来源：${res.sources.join(' / ')}）`
                : '暂未获取到更多在线资料，可点击外部主页查看',
            );
          }
        }
      } catch (err) {
        if (!silent) {
          onNotify(err instanceof Error ? err.message : '拉取演员资料失败');
        }
      } finally {
        setFetchingProfile(false);
      }
    },
    [actorId, onNotify],
  );

  // Auto-fetch profile once on first visit if not fetched yet
  useEffect(() => {
    if (!detail?.actor) return;
    if (!detail.actor.profileUpdatedAt && autoFetchedRef.current !== detail.actor.id) {
      autoFetchedRef.current = detail.actor.id;
      void handleFetchProfile(true);
    }
  }, [detail?.actor, handleFetchProfile]);

  const actor = detail?.actor;
  const stats = detail?.stats;
  const links = detail?.externalLinks;

  const handleSaveName = async () => {
    if (!actor) return;
    const trimmed = nameDraft.trim();
    if (!trimmed || trimmed === actor.name) {
      setEditingName(false);
      return;
    }
    try {
      const nextAliases = keepOldAsAlias
        ? Array.from(new Set([...actor.aliases, actor.name])).filter((a) => a !== trimmed)
        : actor.aliases.filter((a) => a !== trimmed);
      const res = await api.updateActor(actor.id, { name: trimmed, aliases: nextAliases });
      if (!res.ok) {
        setConflictPrompt({ message: res.error, actors: res.conflictActors });
        return;
      }
      setDetail((prev) => (prev ? { ...prev, actor: res.actor } : prev));
      setEditingName(false);
      setConflictPrompt(null);
      onActorsChanged?.();
      onNotify(`已将演员主名修改为「${res.actor.name}」`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '修改姓名失败');
    }
  };

  const handleAddAliases = async () => {
    if (!actor) return;
    const additions = aliasDraft
      .split(/[、，,\n;；]+/)
      .map((s) => s.trim())
      .filter((s) => s && s !== actor.name);
    if (additions.length === 0) {
      setAddingAlias(false);
      setAliasDraft('');
      return;
    }
    try {
      const merged = Array.from(new Set([...actor.aliases, ...additions]));
      const res = await api.updateActor(actor.id, { aliases: merged });
      if (!res.ok) {
        setConflictPrompt({ message: res.error, actors: res.conflictActors });
        return;
      }
      setDetail((prev) => (prev ? { ...prev, actor: res.actor } : prev));
      setAliasDraft('');
      setAddingAlias(false);
      setConflictPrompt(null);
      onActorsChanged?.();
      onNotify('已保存曾用名 / 别名（后续刮削这些名字将自动归入当前演员）');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '添加别名失败');
    }
  };

  const handleRemoveAlias = async (targetAlias: string) => {
    if (!actor) return;
    try {
      const nextAliases = actor.aliases.filter((a) => a !== targetAlias);
      const res = await api.updateActor(actor.id, { aliases: nextAliases });
      if (res.ok) {
        setDetail((prev) => (prev ? { ...prev, actor: res.actor } : prev));
        onActorsChanged?.();
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '移除别名失败');
    }
  };

  const handleQuickMergeConflicts = async (conflictActors: ActorRecord[]) => {
    if (!actor || conflictActors.length === 0) return;
    try {
      const res = await api.mergeActors(
        actor.id,
        conflictActors.map((c) => c.id),
      );
      setConflictPrompt(null);
      setAddingAlias(false);
      setAliasDraft('');
      setEditingName(false);
      setDetail((prev) => (prev ? { ...prev, actor: res.target } : prev));
      onActorsChanged?.();
      void loadDetailAndMovies();
      onNotify(`已自动合并 ${res.mergedCount} 位同名/曾用名演员至「${res.target.name}」`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '合并失败');
    }
  };

  const handleCycleGender = async () => {
    if (!actor) return;
    const order: ActorGender[] = ['female', 'male', 'unknown'];
    const nextGender = order[(order.indexOf(actor.gender) + 1) % order.length];
    try {
      const res = await api.updateActor(actor.id, { gender: nextGender });
      if (res.ok) {
        setDetail((prev) => (prev ? { ...prev, actor: res.actor } : prev));
        onActorsChanged?.();
        const label = nextGender === 'female' ? '女演员' : nextGender === 'male' ? '男演员' : '未分类';
        onNotify(`已将「${actor.name}」性别标记为：${label}`);
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '更新演员性别失败');
    }
  };

  const heroBgUrl = useMemo(() => {
    const firstFanart = movies.find((m) => m.fanartPath)?.fanartPath;
    return mediaUrl(firstFanart || actor?.samplePoster || actor?.avatarPath);
  }, [movies, actor]);

  const avatarUrl = mediaUrl(actor?.avatarPath);
  const age = calculateAge(actor?.birthday);

  if (loading && !detail) {
    return (
      <div style={{ padding: 64, textAlign: 'center', color: 'var(--text-muted)' }}>
        正在加载演员详情与作品…
      </div>
    );
  }

  if (!actor || !stats || !links) {
    return (
      <div className="empty-state">
        <User size={36} color="var(--text-muted)" />
        <h2>未找到该演员</h2>
        <button type="button" className="btn btn-secondary" onClick={onBack}>
          <ArrowLeft size={14} /> 返回演员墙
        </button>
      </div>
    );
  }

  const profileFacts: { label: string; value: string }[] = [];
  if (actor.birthday) {
    profileFacts.push({
      label: '生日 / 年龄',
      value: age ? `${actor.birthday} (${age}岁)` : actor.birthday,
    });
  }
  if (actor.heightCm) profileFacts.push({ label: '身高', value: `${actor.heightCm} cm` });
  if (actor.cup) profileFacts.push({ label: '罩杯', value: `${actor.cup} 罩杯` });
  if (actor.measurements) profileFacts.push({ label: '三围', value: actor.measurements });
  if (actor.birthplace) profileFacts.push({ label: '出生地', value: actor.birthplace });
  if (actor.bloodType) profileFacts.push({ label: '血型', value: actor.bloodType });
  if (actor.debutYear) profileFacts.push({ label: '出道', value: actor.debutYear });
  if (actor.hobbies) profileFacts.push({ label: '爱好', value: actor.hobbies });

  return (
    <div className="actor-detail-page">
      {/* Top Action Bar */}
      <div className="actor-detail-topbar">
        <button type="button" className="btn btn-secondary btn-sm" onClick={onBack}>
          <ArrowLeft size={14} />
          返回演员墙
        </button>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => {
              setMergePreselectIds([]);
              setShowMergeModal(true);
            }}
          >
            <GitMerge size={13} color="var(--accent)" />
            合并重复演员
          </button>

          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => setShowAvatarPicker(true)}
          >
            <Camera size={13} color="var(--accent)" />
            更换头像
          </button>

          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={fetchingProfile}
            onClick={() => void handleFetchProfile(false)}
          >
            <RefreshCw size={13} className={fetchingProfile ? 'spin' : ''} />
            {fetchingProfile ? '获取资料中…' : '刷新演员资料'}
          </button>
        </div>
      </div>

      {/* Cinematic Actor Profile Hero */}
      <section className="actor-hero">
        {heroBgUrl && (
          <div className="actor-hero-bg" style={{ backgroundImage: `url(${heroBgUrl})` }} />
        )}
        <div className="actor-hero-content">
          <button
            type="button"
            className="actor-hero-portrait clickable"
            onClick={() => setShowAvatarPicker(true)}
            title="点击切换候选头像或上传本地图片"
            aria-label={`更换「${actor.name}」的头像`}
          >
            {avatarUrl ? (
              <img
                src={avatarUrl}
                alt={actor.name}
                style={{ width: '100%', height: '100%', objectFit: 'cover', objectPosition: 'center 20%' }}
              />
            ) : (
              <div className={`actor-avatar-placeholder ${actor.gender}`} aria-hidden="true">
                <User size={46} strokeWidth={1.6} />
              </div>
            )}
            <div className="actor-portrait-edit-badge">
              <Camera size={13} />
              <span>更换头像</span>
            </div>
          </button>

          <div className="actor-hero-info">
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              {editingName ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleSaveName();
                  }}
                  style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}
                >
                  <input
                    className="input"
                    value={nameDraft}
                    onChange={(e) => setNameDraft(e.target.value)}
                    style={{ fontSize: 18, fontWeight: 700, padding: '4px 10px', width: 200 }}
                    autoFocus
                  />
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12, color: 'var(--text-secondary)' }}>
                    <input
                      type="checkbox"
                      checked={keepOldAsAlias}
                      onChange={(e) => setKeepOldAsAlias(e.target.checked)}
                    />
                    旧名记入别名
                  </label>
                  <button type="submit" className="btn btn-primary btn-sm">
                    <Check size={13} /> 保存
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => {
                      setEditingName(false);
                      setConflictPrompt(null);
                    }}
                  >
                    取消
                  </button>
                </form>
              ) : (
                <>
                  <h1 style={{ margin: 0, fontSize: 28, fontWeight: 700, letterSpacing: '0.01em' }}>
                    {actor.name}
                  </h1>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    aria-label="修改演员主名"
                    title="修改主名（可将旧名自动保留为别名）"
                    onClick={() => {
                      setNameDraft(actor.name);
                      setKeepOldAsAlias(true);
                      setEditingName(true);
                    }}
                    style={{ padding: '4px 6px' }}
                  >
                    <Edit3 size={14} />
                  </button>
                </>
              )}
              <button
                type="button"
                className={`actor-detail-gender-btn ${actor.gender}`}
                onClick={() => void handleCycleGender()}
                title="点击切换演员性别分类（女演员 / 男演员 / 未分类）"
              >
                {actor.gender === 'female' ? '♀ 女演员' : actor.gender === 'male' ? '♂ 男演员' : '未分类性别'}
              </button>
              <ActorFavoriteButton
                actor={actor}
                onUpdated={(updated) => setDetail((prev) => prev && { ...prev, actor: updated })}
                onNotify={onNotify}
              />
              {actor.cup && <span className="badge badge-4k">{actor.cup} Cup</span>}
            </div>

            {/* Aliases / Former Names Bar */}
            <div className="actor-aliases-row">
              <span className="actor-aliases-label">曾用名 / 别名</span>
              {actor.aliases.map((alias) => (
                <span key={alias} className="actor-alias-chip">
                  <span>{alias}</span>
                  <button
                    type="button"
                    aria-label={`移除别名：${alias}`}
                    title={`移除别名「${alias}」`}
                    onClick={() => void handleRemoveAlias(alias)}
                  >
                    <X size={11} />
                  </button>
                </span>
              ))}
              {addingAlias ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleAddAliases();
                  }}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
                >
                  <input
                    className="input"
                    aria-label="输入曾用名"
                    value={aliasDraft}
                    onChange={(e) => setAliasDraft(e.target.value)}
                    placeholder="输入曾用名，多个用逗号隔开…"
                    style={{ padding: '3px 9px', fontSize: 12, width: 200 }}
                    autoFocus
                  />
                  <button type="submit" className="btn btn-primary btn-sm" style={{ padding: '3px 9px' }}>
                    添加
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    aria-label="取消添加曾用名"
                    style={{ padding: '3px 6px' }}
                    onClick={() => {
                      setAddingAlias(false);
                      setAliasDraft('');
                      setConflictPrompt(null);
                    }}
                  >
                    <X size={13} />
                  </button>
                </form>
              ) : (
                <button
                  type="button"
                  className="actor-alias-add-btn"
                  onClick={() => setAddingAlias(true)}
                  title="添加曾用名或艺名，以后刮削该名字将自动归并到当前演员"
                >
                  <Plus size={12} />
                  添加曾用名
                </button>
              )}
            </div>

            {conflictPrompt && (
              <div className="actor-conflict-banner">
                <div style={{ fontSize: 12.5 }}>
                  <strong>发现片库中已存在重复演员：</strong>
                  {conflictPrompt.actors.map((c) => `${c.name}（${c.movieCount}部作品）`).join('、')}
                  。是否直接合并到当前演员名下？
                </div>
                <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => void handleQuickMergeConflicts(conflictPrompt.actors)}
                  >
                    <GitMerge size={12} />
                    直接合并
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setConflictPrompt(null)}
                  >
                    取消
                  </button>
                </div>
              </div>
            )}

            {actor.bio ? (
              <p className="actor-bio">{actor.bio}</p>
            ) : (
              <p className="actor-bio" style={{ color: 'var(--text-muted)' }}>
                {fetchingProfile
                  ? '正在从公开资料库拉取该演员的个人简介与档案…'
                  : '暂未拉取到详细简介，可点击上方「刷新演员资料」或直接跳转 JavBus 演员主页查看。'}
              </p>
            )}

            {/* Structured Profile Facts */}
            {profileFacts.length > 0 && (
              <div className="actor-facts-grid">
                {profileFacts.map((f) => (
                  <div key={f.label} className="actor-fact-item">
                    <span>{f.label}</span>
                    <strong>{f.value}</strong>
                  </div>
                ))}
              </div>
            )}

            {/* Unified Local Library Summary Strip */}
            <div className="actor-stats-bar">
              <div className="actor-stat-cell">
                <Film size={13} color="var(--accent)" />
                <span>收录</span>
                <strong className="mono">{stats.totalMovies}</strong>
                <span>部</span>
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
                <Heart size={12} color="var(--accent-crimson)" />
                <span>收藏影片</span>
                <strong className="mono">{stats.favoriteMovies}</strong>
              </div>
              <span className="actor-stat-sep" />
              <div className="actor-stat-cell">
                <span>体积</span>
                <strong className="mono">{formatBytes(stats.totalSizeBytes)}</strong>
              </div>
              {stats.topStudios.length > 0 && (
                <>
                  <span className="actor-stat-sep" />
                  <div className="actor-stat-cell actor-stat-studios">
                    <Sparkles size={12} color="var(--accent)" />
                    <span>主要片商：{stats.topStudios.map((s) => s.name).join(' / ')}</span>
                  </div>
                </>
              )}
            </div>

            {/* Uniform Branded External Profile Buttons Row */}
            <div className="actor-external-links">
              <button
                type="button"
                className="actor-brand-btn brand-javbus"
                onClick={() => openExternalUrl(links.javbusUrl)}
                title={`${actor.javbusUrl ? '直达 JavBus 演员主页' : '前往 JavBus 搜索'}：${links.javbusUrl}`}
                aria-label="打开 JavBus"
              >
                <img src={javbusLogoUrl} alt="JavBus" />
              </button>

              <button
                type="button"
                className="actor-brand-btn brand-javdb"
                onClick={() => openExternalUrl(links.javdbUrl)}
                title={`${actor.javdbUrl ? '直达 JavDB 演员主页' : '前往 JavDB 搜索'}：${links.javdbUrl}`}
                aria-label="打开 JavDB"
              >
                <JavDbWordmarkSvg height={21} />
              </button>

              {links.wikiUrl && (
                <button
                  type="button"
                  className="actor-brand-btn brand-wiki"
                  onClick={() => openExternalUrl(links.wikiUrl!)}
                  title={`前往 Wikipedia：${links.wikiUrl}`}
                  aria-label="打开 Wikipedia"
                >
                  <SiteLogo site="wikipedia" height={16} />
                  <span>Wikipedia</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Filmography Toolbar */}
      <div className="actor-works-bar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <h2 style={{ margin: 0, fontSize: 17, fontWeight: 700 }}>
            名下作品 <span style={{ color: 'var(--text-muted)', fontWeight: 500, fontSize: 14, fontVariantNumeric: 'tabular-nums' }}>({movies.length})</span>
          </h2>

          <div className="chip-row" role="group" aria-label="名下作品筛选">
            <button
              type="button"
              aria-pressed={favoriteOnly}
              className={`chip ${favoriteOnly ? 'active' : ''}`}
              onClick={() => setFavoriteOnly((v) => !v)}
            >
              <Heart size={12} /> 收藏影片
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

      {/* Filmography Grid */}
      {movies.length === 0 ? (
        <div className="empty-state">
          <Film size={32} color="var(--text-muted)" />
          <h3>当前筛选条件下暂无作品</h3>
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

      <AnimatePresence>
        {showAvatarPicker && (
          <ActorAvatarPickerModal
            actor={actor}
            onClose={() => setShowAvatarPicker(false)}
            onApplied={(updated) => {
              setDetail((prev) => (prev ? { ...prev, actor: updated } : prev));
              onActorsChanged?.();
            }}
            onNotify={onNotify}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showMergeModal && (
          <ActorMergeModal
            targetActor={actor}
            initialSelectedIds={mergePreselectIds}
            onClose={() => setShowMergeModal(false)}
            onMerged={(target) => {
              setDetail((prev) => (prev ? { ...prev, actor: target } : prev));
              onActorsChanged?.();
              void loadDetailAndMovies();
            }}
            onNotify={onNotify}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
