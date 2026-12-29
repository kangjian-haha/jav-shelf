import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download, RefreshCw, Search, User } from 'lucide-react';
import { api, mediaUrl } from '../api/client';
import type { ActorAvatarSyncStatus, ActorRecord } from '../types';

type ActorGenderFilter = 'female' | 'male' | 'all';

interface ActorWallProps {
  onSelectActor: (actor: { id: string; name: string; avatarPath: string | null }) => void;
  onNotify?: (msg: string) => void;
}

export function ActorWall({ onSelectActor, onNotify }: ActorWallProps) {
  const [actors, setActors] = useState<ActorRecord[]>([]);
  const [search, setSearch] = useState('');
  const [genderFilter, setGenderFilter] = useState<ActorGenderFilter>('female');
  const [loading, setLoading] = useState(true);
  const [syncStatus, setSyncStatus] = useState<ActorAvatarSyncStatus | null>(null);
  const [avatarBust, setAvatarBust] = useState(0);
  const wasRunningRef = useRef(false);

  const fetchActors = useCallback(async (q: string) => {
    setLoading(true);
    try {
      const list = await api.listActors(q);
      setActors(list);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchActors(search);
  }, [search, fetchActors]);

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
    const timer = setInterval(() => {
      api
        .getActorAvatarSyncStatus()
        .then((next) => {
          setSyncStatus(next);
          if (!next.running && wasRunningRef.current) {
            wasRunningRef.current = false;
            setAvatarBust((v) => v + 1);
            void fetchActors(search);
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
    return () => clearInterval(timer);
  }, [syncStatus?.running, search, fetchActors, onNotify]);

  const handleSyncAvatars = async (force = false) => {
    try {
      const res = await api.syncActorAvatars({ force, refreshIndex: force });
      wasRunningRef.current = true;
      setSyncStatus(res.status);
      if (res.started) {
        onNotify?.(force ? '正在从 Gfriends 强制刷新演员头像...' : '正在从 Gfriends 获取缺失的演员头像...');
      }
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : '启动演员头像同步失败');
    }
  };

  const genderCounts = useMemo(() => {
    let female = 0;
    let male = 0;
    for (const a of actors) {
      if (a.gender === 'female') female++;
      else if (a.gender === 'male') male++;
    }
    return { all: actors.length, female, male };
  }, [actors]);

  const visibleActors = useMemo(() => {
    if (genderFilter === 'all') return actors;
    return actors.filter((a) => a.gender === genderFilter);
  }, [actors, genderFilter]);

  const withAvatarCount = visibleActors.filter((a) => Boolean(a.avatarPath)).length;
  const totalWithAvatarCount = actors.filter((a) => Boolean(a.avatarPath)).length;
  const isSyncing = Boolean(syncStatus?.running);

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
          <div style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 2 }}>
            当前显示 {visibleActors.length} 位{filterLabel}（已有头像 {withAvatarCount} 位，共收录 {actors.length} 位演员），点击任意演员查看名下影片
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <button
            className="btn btn-primary btn-sm"
            disabled={isSyncing || actors.length === 0}
            onClick={() => void handleSyncAvatars(false)}
            title="从 GitHub gfriends/gfriends 开源头像库自动匹配缺失的女优头像"
          >
            {isSyncing ? <RefreshCw size={14} className="spin" /> : <Download size={14} />}
            {isSyncing
              ? syncStatus?.stage === 'loading_index'
                ? '拉取 Gfriends 索引中...'
                : `同步中 ${syncStatus?.processed ?? 0}/${syncStatus?.total ?? 0}`
              : '获取演员头像'}
          </button>

          {totalWithAvatarCount > 0 && !isSyncing && (
            <button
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
              className="input"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="搜索演员姓名或曾用名..."
            />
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
              onClick={() => setGenderFilter(tab.id)}
            >
              <span>{tab.label}</span>
              <span className="actor-gender-tab-count mono">{tab.count}</span>
            </button>
          ))}
        </div>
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
        <div style={{ color: 'var(--text-muted)', padding: 40, textAlign: 'center' }}>加载演员列表中...</div>
      ) : visibleActors.length === 0 ? (
        <div className="empty-state">
          <User size={34} color="var(--text-muted)" />
          <h2>{actors.length === 0 ? '还没有演员记录' : `当前没有匹配的${filterLabel}`}</h2>
          <p>
            {actors.length === 0
              ? '扫描影片并完成在线刮削（或导入本地 .nfo）后，演员会自动汇总到这里。'
              : `已收录的 ${actors.length} 位演员中暂无归类为「${filterLabel}」的记录，可切换到「全部演员」查看或在演员详情页调整性别分类。`}
          </p>
          {actors.length > 0 && genderFilter !== 'all' && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              style={{ marginTop: 10 }}
              onClick={() => setGenderFilter('all')}
            >
              查看全部演员 ({actors.length})
            </button>
          )}
        </div>
      ) : (
        <div className="actor-grid">
          {visibleActors.map((actor) => {
            const avatarUrl = mediaUrl(actor.avatarPath);
            const displayAvatar = avatarUrl ? (avatarBust > 0 ? `${avatarUrl}?v=${avatarBust}` : avatarUrl) : null;
            const genderClass =
              actor.gender === 'female' ? 'female' : actor.gender === 'male' ? 'male' : 'unknown';

            return (
              <div
                key={actor.id}
                className="actor-card"
                onClick={() =>
                  onSelectActor({ id: actor.id, name: actor.name, avatarPath: actor.avatarPath })
                }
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
                  <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
                    {actor.movieCount} 部作品
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
