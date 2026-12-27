import { useCallback, useEffect, useRef, useState } from 'react';
import { Download, RefreshCw, Search, User } from 'lucide-react';
import { api, mediaUrl } from '../api/client';
import type { ActorAvatarSyncStatus, ActorRecord } from '../types';
import { PosterImage } from './PosterImage';

interface ActorWallProps {
  onSelectActor: (actor: { id: string; name: string; avatarPath: string | null }) => void;
  onNotify?: (msg: string) => void;
}

export function ActorWall({ onSelectActor, onNotify }: ActorWallProps) {
  const [actors, setActors] = useState<ActorRecord[]>([]);
  const [search, setSearch] = useState('');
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

  const withAvatarCount = actors.filter((a) => Boolean(a.avatarPath)).length;
  const isSyncing = Boolean(syncStatus?.running);

  return (
    <div>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          marginBottom: 20,
          flexWrap: 'wrap',
        }}
      >
        <div>
          <h1 style={{ margin: 0, fontSize: 22 }}>演员墙</h1>
          <div style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 2 }}>
            共收录 {actors.length} 位演员（已有高清头像 {withAvatarCount} 位），点击任意演员查看名下影片
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <button
            className="btn btn-primary btn-sm"
            disabled={isSyncing || actors.length === 0}
            onClick={() => void handleSyncAvatars(false)}
            title="从 GitHub gfriends/gfriends 开源头像库自动匹配缺失的演员头像"
          >
            {isSyncing ? <RefreshCw size={14} className="spin" /> : <Download size={14} />}
            {isSyncing
              ? syncStatus?.stage === 'loading_index'
                ? '拉取 Gfriends 索引中...'
                : `同步中 ${syncStatus?.processed ?? 0}/${syncStatus?.total ?? 0}`
              : '获取演员头像'}
          </button>

          {withAvatarCount > 0 && !isSyncing && (
            <button
              className="btn btn-secondary btn-sm"
              onClick={() => void handleSyncAvatars(true)}
              title="重新拉取 Gfriends 最新索引并刷新所有演员头像"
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
      ) : actors.length === 0 ? (
        <div className="empty-state">
          <User size={34} color="var(--text-muted)" />
          <h2>还没有演员记录</h2>
          <p>扫描影片并完成在线刮削（或导入本地 .nfo）后，演员会自动汇总到这里。</p>
        </div>
      ) : (
        <div className="actor-grid">
          {actors.map((actor) => {
            const avatarUrl = mediaUrl(actor.avatarPath);
            const fallbackUrl = mediaUrl(actor.samplePoster);
            const displayAvatar = avatarUrl ? (avatarBust > 0 ? `${avatarUrl}?v=${avatarBust}` : avatarUrl) : null;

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
                  ) : fallbackUrl ? (
                    <PosterImage src={fallbackUrl} alt={actor.name} framing="portrait" loading="lazy" />
                  ) : (
                    <User size={38} />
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
