import { useCallback, useEffect, useRef, useState } from 'react';
import { Download, Heart, RefreshCw, Search, User, X } from 'lucide-react';
import { api, mediaUrl } from '../api/client';
import type { ActorAvatarSyncStatus, ActorRecord } from '../types';
import { ActorFavoriteButton } from './ActorFavoriteButton';
import { PageControls } from './PageControls';

const PAGE_SIZE = 48;

export interface ActorWallFilters {
  query: string;
  genderFilter: 'female' | 'male' | 'all';
  favoriteOnly: boolean;
  page: number;
}

interface ActorWallProps {
  filters: ActorWallFilters;
  setFilters: (filters: ActorWallFilters) => void;
  onSelectActor: (actor: { id: string; name: string; avatarPath: string | null }) => void;
  onNotify: (msg: string) => void;
}

export function ActorWall({ filters, setFilters, onSelectActor, onNotify }: ActorWallProps) {
  const { query, genderFilter, favoriteOnly, page } = filters;
  const [result, setResult] = useState<Awaited<ReturnType<typeof api.getActorPage>>>();
  const [search, setSearch] = useState(query);
  const [favoriteRefresh, setFavoriteRefresh] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [syncStatus, setSyncStatus] = useState<ActorAvatarSyncStatus | null>(null);
  const [avatarBust, setAvatarBust] = useState(0);
  const wasRunningRef = useRef(false);
  const fetchReqIdRef = useRef(0);

  const fetchActors = useCallback(() => {
    const reqId = ++fetchReqIdRef.current;
    setLoading(true);
    setLoadError('');
    return api
      .getActorPage(query, genderFilter, page, PAGE_SIZE, favoriteOnly)
      .then((data) => {
        if (reqId !== fetchReqIdRef.current) return;
        const lastPage = Math.max(1, Math.ceil(data.genderCounts[genderFilter] / PAGE_SIZE));
        if (page > lastPage) setFilters({ ...filters, page: lastPage });
        else setResult(data);
      })
      .catch((err) => {
        if (reqId !== fetchReqIdRef.current) return;
        const msg = err instanceof Error ? err.message : '无法读取演员列表';
        setLoadError(msg);
        onNotify(msg);
      })
      .finally(() => {
        if (reqId === fetchReqIdRef.current) setLoading(false);
      });
  }, [query, genderFilter, page, favoriteOnly, filters, setFilters, onNotify]);

  useEffect(() => {
    if (search.trim() === filters.query) return;
    const timer = setTimeout(() => {
      setFilters({ ...filters, query: search.trim(), page: 1 });
    }, 240);
    return () => clearTimeout(timer);
  }, [search, filters, setFilters]);

  useEffect(() => {
    void fetchActors();
  }, [fetchActors, favoriteRefresh, avatarBust]);

  // Check initial sync status on mount
  useEffect(() => {
    let alive = true;
    api
      .getActorAvatarSyncStatus()
      .then((s) => {
        if (!alive) return;
        setSyncStatus(s);
        if (s.running) wasRunningRef.current = true;
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  // Poll while sync is running
  useEffect(() => {
    if (!syncStatus?.running) return;
    let alive = true;
    const timer = setInterval(() => {
      api
        .getActorAvatarSyncStatus()
        .then((next) => {
          if (!alive) return;
          setSyncStatus(next);
          if (!next.running && wasRunningRef.current) {
            wasRunningRef.current = false;
            setAvatarBust((v) => v + 1);
            if (next.lastError) {
              onNotify?.(`获取演员头像失败：${next.lastError}`);
            } else {
              onNotify?.(
                `演员头像同步完成：更新 ${next.updated} 位（共匹配 ${next.matched}/${next.total} 位）`,
              );
            }
          }
        })
        .catch(() => {});
    }, 800);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [syncStatus?.running, onNotify]);

  const handleSyncAvatars = async (force = false) => {
    try {
      const res = await api.syncActorAvatars({ force, refreshIndex: force });
      wasRunningRef.current = true;
      setSyncStatus(res.status);
      if (res.started) {
        onNotify?.(force ? '正在从 Gfriends 强制刷新演员头像…' : '正在从 Gfriends 获取缺失的演员头像…');
      }
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : '启动演员头像同步失败');
    }
  };

  if (!result) {
    if (loading) {
      return <div style={{ padding: 56, textAlign: 'center', color: 'var(--text-muted)' }}>正在加载演员列表…</div>;
    }
    return (
      <div className="empty-state" role="alert">
        <User size={34} color="var(--accent-crimson)" />
        <h2>无法加载演员列表</h2>
        <p>{loadError || '请确认本地片库服务正常运行后重试。'}</p>
        <button type="button" className="btn btn-secondary" onClick={() => void fetchActors()}>
          重试加载
        </button>
      </div>
    );
  }
  const { items, genderCounts, favoriteCount, withAvatarCount, totalWithAvatarCount } = result;
  const isSyncing = Boolean(syncStatus?.running);

  const handleFavorite = (updated: ActorRecord) => {
    if (favoriteOnly) {
      if (items.length === 1 && page > 1) setFilters({ ...filters, page: page - 1 });
      else setFavoriteRefresh((n) => n + 1);
      return;
    }
    setResult((prev) => prev && {
      ...prev,
      favoriteCount: prev.favoriteCount + (updated.isFavorite ? 1 : -1),
      items: prev.items.map((a) => (a.id === updated.id ? updated : a)),
    });
  };

  const filterLabel =
    genderFilter === 'female' ? '女演员' : genderFilter === 'male' ? '男演员' : '全部演员';

  return (
    <div>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          marginBottom: 16,
          flexWrap: 'wrap',
        }}
      >
        <div>
          <h1 style={{ margin: 0, fontSize: 22 }}>演员墙</h1>
          <div style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 2, fontVariantNumeric: 'tabular-nums' }}>
            {favoriteOnly ? '已收藏 ' : '共 '}{genderCounts[genderFilter]} 位{genderFilter === 'all' ? '演员' : filterLabel}，其中 {withAvatarCount} 位已有头像
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={isSyncing || genderCounts.all === 0}
            onClick={() => void handleSyncAvatars(false)}
            title="从 GitHub gfriends/gfriends 开源头像库自动匹配缺失的女优头像"
          >
            {isSyncing ? <RefreshCw size={14} className="spin" /> : <Download size={14} />}
            {isSyncing
              ? syncStatus?.stage === 'loading_index'
                ? '拉取 Gfriends 索引中…'
                : `同步中 ${syncStatus?.processed ?? 0}/${syncStatus?.total ?? 0}`
              : '获取演员头像'}
          </button>

          {totalWithAvatarCount > 0 && !isSyncing && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => void handleSyncAvatars(true)}
              title="重新拉取 Gfriends 最新索引并刷新所有女优头像"
            >
              <RefreshCw size={14} />
              刷新全部头像
            </button>
          )}

          <div className="search-box" style={{ maxWidth: 280 }}>
            <Search size={15} />
            <input
              type="search"
              className="input"
              aria-label="搜索演员"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="搜索演员姓名或曾用名…"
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
        </div>
      </div>

      {/* Gender Filter Segmented Control */}
      <div className="actor-gender-bar">
        <div className="actor-gender-tabs" role="tablist" aria-label="按性别筛选演员">
          {(
            [
              { id: 'female', label: '女演员', count: genderCounts.female },
              { id: 'male', label: '男演员', count: genderCounts.male },
              { id: 'all', label: '全部演员', count: genderCounts.all },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={genderFilter === tab.id}
              className={`actor-gender-tab ${genderFilter === tab.id ? 'active' : ''}`}
              onClick={() => setFilters({ ...filters, genderFilter: tab.id, page: 1 })}
            >
              <span>{tab.label}</span>
              <span className="actor-gender-tab-count mono">{tab.count}</span>
            </button>
          ))}
        </div>
        <button
          type="button"
          className="actor-wall-fav-toggle"
          aria-pressed={favoriteOnly}
          onClick={() => setFilters({ ...filters, favoriteOnly: !favoriteOnly, page: 1 })}
        >
          <Heart className="actor-wall-fav-heart" size={15} fill={favoriteOnly ? 'currentColor' : 'none'} />
          <span>我的收藏</span>
          <span className="actor-wall-fav-count mono">{favoriteCount}</span>
        </button>
      </div>

      {syncStatus?.lastError && !isSyncing && (
        <div
          style={{
            marginBottom: 16,
            padding: '10px 14px',
            borderRadius: 8,
            background: 'var(--accent-crimson-soft)',
            color: 'var(--accent-crimson)',
            fontSize: 13,
          }}
        >
          头像同步提示：{syncStatus.lastError}
        </div>
      )}

      {loading ? (
        <div style={{ color: 'var(--text-muted)', padding: 40, textAlign: 'center' }}>正在加载演员列表…</div>
      ) : favoriteOnly && items.length === 0 ? (
        <div className="empty-state">
          <Heart size={34} color="var(--accent)" />
          <h2>当前筛选下没有收藏的演员</h2>
          <p>点击演员头像左上角的爱心即可收藏。</p>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setFilters({ ...filters, favoriteOnly: false, page: 1 })}>
            关闭收藏筛选
          </button>
        </div>
      ) : items.length === 0 ? (
        <div className="empty-state">
          <User size={34} color="var(--text-muted)" />
          <h2>{genderCounts.all === 0 ? '还没有演员记录' : `当前没有匹配的${filterLabel}`}</h2>
          <p>
            {genderCounts.all === 0
              ? '扫描影片并完成在线刮削（或导入本地 .nfo）后，演员会自动汇总到这里。'
              : `已收录的 ${genderCounts.all} 位演员中暂无归类为「${filterLabel}」的记录，可切换到「全部演员」查看或在演员详情页调整性别分类。`}
          </p>
          {genderCounts.all > 0 && genderFilter !== 'all' && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              style={{ marginTop: 10 }}
              onClick={() => setFilters({ ...filters, genderFilter: 'all', page: 1 })}
            >
              查看全部演员 ({genderCounts.all})
            </button>
          )}
        </div>
      ) : (
        <>
        <div className="actor-grid">
          {items.map((actor) => {
            const avatarUrl = mediaUrl(actor.avatarPath);
            const displayAvatar = avatarUrl ? (avatarBust > 0 ? `${avatarUrl}?v=${avatarBust}` : avatarUrl) : null;
            const genderClass =
              actor.gender === 'female' ? 'female' : actor.gender === 'male' ? 'male' : 'unknown';

            return (
              <div
                key={actor.id}
                role="button"
                tabIndex={0}
                aria-label={`查看演员「${actor.name}」详情，共 ${actor.movieCount} 部作品`}
                className="actor-card"
                onClick={() =>
                  onSelectActor({ id: actor.id, name: actor.name, avatarPath: actor.avatarPath })
                }
                onKeyDown={(e) => {
                  if (e.target !== e.currentTarget) return;
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectActor({ id: actor.id, name: actor.name, avatarPath: actor.avatarPath });
                  }
                }}
              >
                <div className="actor-thumb">
                  {displayAvatar ? (
                    <img
                      src={displayAvatar}
                      alt={actor.name}
                      loading="lazy"
                      style={{ objectFit: 'cover', objectPosition: 'center 20%' }}
                    />
                  ) : (
                    <div className={`actor-avatar-placeholder ${genderClass}`} aria-hidden="true">
                      <User size={44} strokeWidth={1.6} />
                    </div>
                  )}

                  <ActorFavoriteButton actor={actor} compact onUpdated={handleFavorite} onNotify={onNotify} />
                  {genderFilter === 'all' && actor.gender !== 'unknown' && (
                    <span
                      className={`actor-gender-badge ${genderClass}`}
                      title={actor.gender === 'female' ? '女演员' : '男演员'}
                    >
                      {actor.gender === 'female' ? '♀' : '♂'}
                    </span>
                  )}
                </div>
                <div style={{ padding: '10px 12px' }}>
                  <div
                    style={{
                      fontWeight: 600,
                      fontSize: 14,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {actor.name}
                  </div>
                  {actor.aliases.length > 0 && (
                    <div
                      style={{
                        fontSize: 11.5,
                        color: 'var(--accent)',
                        opacity: 0.85,
                        marginTop: 1,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                      title={`曾用名 / 别名：${actor.aliases.join(' / ')}`}
                    >
                      又名：{actor.aliases.join(' / ')}
                    </div>
                  )}
                  <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2, fontVariantNumeric: 'tabular-nums' }}>
                    {actor.movieCount} 部作品
                  </div>
                </div>
              </div>
            );
          })}
        </div>
        {genderCounts[genderFilter] > PAGE_SIZE && (
          <div className="actor-wall-pagination">
            <PageControls
              page={page}
              total={genderCounts[genderFilter]}
              pageSize={PAGE_SIZE}
              onChange={(nextPage) => {
                setFilters({ ...filters, page: nextPage });
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
            />
          </div>
        )}
        </>
      )}
    </div>
  );
}
