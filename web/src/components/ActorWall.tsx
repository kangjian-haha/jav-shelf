import { useEffect, useState } from 'react';
import { Search, User } from 'lucide-react';
import { api, mediaUrl } from '../api/client';
import type { ActorRecord } from '../types';

interface ActorWallProps {
  onSelectActor: (actorId: string) => void;
}

export function ActorWall({ onSelectActor }: ActorWallProps) {
  const [actors, setActors] = useState<ActorRecord[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    api
      .listActors(search)
      .then((list) => {
        if (alive) setActors(list);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [search]);

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 20, flexWrap: 'wrap' }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 22 }}>演员墙</h1>
          <div style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 2 }}>
            共收录 {actors.length} 位演员，点击任意演员查看名下影片
          </div>
        </div>
        <div className="search-box" style={{ maxWidth: 320 }}>
          <Search size={15} />
          <input
            className="input"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="搜索演员姓名..."
          />
        </div>
      </div>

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
            const img = mediaUrl(actor.avatarPath || actor.samplePoster);
            return (
              <div key={actor.id} className="actor-card" onClick={() => onSelectActor(actor.id)}>
                <div className="actor-thumb">
                  {img ? <img src={img} alt={actor.name} loading="lazy" /> : <User size={38} />}
                </div>
                <div style={{ padding: '10px 12px' }}>
                  <div style={{ fontWeight: 600, fontSize: 14, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {actor.name}
                  </div>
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
