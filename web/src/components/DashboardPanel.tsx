import { useCallback, useEffect, useState } from 'react';
import {
  BarChart3,
  Building2,
  Calendar,
  CheckCircle2,
  CopyCheck,
  Film,
  HardDrive,
  Heart,
  RefreshCw,
  User,
  Users,
} from 'lucide-react';
import { api, formatBytes, mediaUrl } from '../api/client';
import type { AnalyticsResponse } from '../types';
import { StudioLogo } from './StudioLogo';

interface DashboardPanelProps {
  onOpenActor: (actorId: string) => void;
  onFilterStudio: (studio: string) => void;
  onFilterYear: (year: string) => void;
  onOpenDuplicates: () => void;
  onNotify: (msg: string) => void;
}

function formatTotalHours(sec: number): string {
  if (!sec || sec <= 0) return '0 小时';
  const hrs = sec / 3600;
  return hrs >= 10 ? `${Math.round(hrs)} 小时` : `${hrs.toFixed(1)} 小时`;
}

export function DashboardPanel({
  onOpenActor,
  onFilterStudio,
  onFilterYear,
  onOpenDuplicates,
  onNotify,
}: DashboardPanelProps) {
  const [data, setData] = useState<AnalyticsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const res = await api.getAnalytics();
      setData(res);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '加载影库统计失败';
      setLoadError(msg);
      onNotify(msg);
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading && !data) {
    return <div style={{ padding: 56, textAlign: 'center', color: 'var(--text-muted)' }}>正在生成影库数据概览…</div>;
  }
  if (!data) {
    return (
      <div className="empty-state" role="alert">
        <BarChart3 size={34} color="var(--accent-crimson)" />
        <h2>无法加载影库数据概览</h2>
        <p>{loadError || '请确认本地片库服务正常运行后重试。'}</p>
        <button type="button" className="btn btn-secondary" onClick={() => void load()}>
          重试加载
        </button>
      </div>
    );
  }

  const s = data.summary;
  const watchedPct = s.totalMovies > 0 ? Math.round((s.watchedMovies / s.totalMovies) * 100) : 0;
  const maxYearCount = Math.max(1, ...data.byYear.map((y) => y.count));
  const maxStudioCount = Math.max(1, ...data.topStudios.map((st) => st.count));
  const maxDriveBytes = Math.max(1, ...data.byDrive.map((d) => d.totalSizeBytes));

  return (
    <div className="dashboard-page">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 22, display: 'flex', alignItems: 'center', gap: 9 }}>
            <BarChart3 size={21} color="var(--accent)" />
            影库数据概览
          </h1>
          <div style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 2 }}>
            一屏掌握片库容量、观影进度、高频演员与硬盘占用分布
          </div>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void load()}>
            <RefreshCw size={13} className={loading ? 'spin' : ''} /> 刷新统计
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="dashboard-kpi-grid">
        <div className="kpi-card">
          <div className="kpi-label"><Film size={14} color="var(--accent)" /> 收录影片</div>
          <div className="kpi-value mono">{s.totalMovies}</div>
          <div className="kpi-sub">在线可用 {s.onlineMovies} 部 · 总时长 {formatTotalHours(s.totalDurationSec)}</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label"><HardDrive size={14} color="var(--accent)" /> 总占容量</div>
          <div className="kpi-value mono">{formatBytes(s.totalSizeBytes)}</div>
          <div className="kpi-sub">在线硬盘 {s.onlineDrivesCount} / {s.drivesCount} 块</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label"><CheckCircle2 size={14} color="var(--accent-emerald)" /> 观影进度</div>
          <div className="kpi-value mono">{watchedPct}%</div>
          <div className="kpi-progress-track">
            <div className="kpi-progress-fill" style={{ width: `${watchedPct}%` }} />
          </div>
          <div className="kpi-sub">已看 {s.watchedMovies} · 未看 {Math.max(0, s.totalMovies - s.watchedMovies)}</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label"><Heart size={14} color="var(--accent-crimson)" /> 收藏与规格</div>
          <div className="kpi-value mono">{s.favoriteMovies}</div>
          <div className="kpi-sub" style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <span>4K {s.count4k}</span>
            <span>· 中字 {s.countSub}</span>
            <span>· LTX {s.countLtx}</span>
            <span>· 无码 {s.countUncensored}</span>
          </div>
        </div>
      </div>

      {/* Duplicate Reclaimable Callout */}
      {s.duplicateGroupsCount > 0 && (
        <div
          className="panel-card"
          style={{
            borderColor: 'var(--border-strong)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            flexWrap: 'wrap',
            padding: '14px 18px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <CopyCheck size={18} color="var(--accent)" />
            <span style={{ fontSize: 13.5 }}>
              检测到 <strong>{s.duplicateGroupsCount}</strong> 组跨硬盘/同硬盘重复影片，手动清理后预计可释放{' '}
              <strong className="mono" style={{ color: 'var(--accent)' }}>{formatBytes(s.reclaimableBytes)}</strong> 空间
            </span>
          </div>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onOpenDuplicates}>
            前往重复核查中心
          </button>
        </div>
      )}

      {/* Bento 2-Column Charts: Left (Years + Drives) | Right (Top 10 Studios) */}
      <div className="dashboard-bento">
        <div className="dashboard-bento-col">
          {/* Year Distribution Bar Chart */}
          <div className="panel-card" style={{ display: 'flex', flexDirection: 'column', gap: 14, flex: 1 }}>
            <div style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: 8 }}>
              <Calendar size={15} color="var(--accent)" />
              按发行年份分布（点击筛选）
            </div>
            {data.byYear.length === 0 ? (
              <div style={{ fontSize: 13, color: 'var(--text-muted)', padding: '20px 0' }}>暂无年份统计</div>
            ) : (
              <div className="dash-bars">
                {data.byYear.map((y) => (
                  <button
                    key={y.year}
                    type="button"
                    className="dash-bar-row"
                    aria-label={`按 ${y.year} 年筛选，共 ${y.count} 部`}
                    onClick={() => onFilterYear(String(y.year))}
                  >
                    <span className="mono dash-bar-label">{y.year}</span>
                    <div className="dash-bar-track">
                      <div
                        className="dash-bar-fill"
                        style={{ width: `${Math.max(6, Math.round((y.count / maxYearCount) * 100))}%` }}
                      />
                    </div>
                    <span className="mono dash-bar-val">{y.count}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Drive Capacity */}
          <div className="panel-card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: 8 }}>
              <HardDrive size={15} color="var(--accent)" />
              各移动硬盘空间占比
            </div>
            <div className="dash-bars">
              {data.byDrive.map((d) => (
                <div key={d.id} className="dash-bar-row static">
                  <span className="dash-bar-label wide" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <span className={`status-dot ${d.isOnline ? 'online' : 'offline'}`} />
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{d.name}</span>
                  </span>
                  <div className="dash-bar-track">
                    <div
                      className="dash-bar-fill"
                      style={{ width: `${Math.max(6, Math.round((d.totalSizeBytes / maxDriveBytes) * 100))}%` }}
                    />
                  </div>
                  <span className="mono dash-bar-val" style={{ width: 72 }}>{formatBytes(d.totalSizeBytes)}</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Top Studios */}
        <div className="panel-card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: 8 }}>
            <Building2 size={15} color="var(--accent)" />
            主要片商 Top 10（点击进入）
          </div>
          {data.topStudios.length === 0 ? (
            <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>暂无片商数据</div>
          ) : (
            <div className="dash-bars">
              {data.topStudios.map((st) => (
                <button
                  key={st.name}
                  type="button"
                  className="dash-bar-row"
                  aria-label={`进入片商「${st.name}」详情，共 ${st.count} 部`}
                  onClick={() => onFilterStudio(st.name)}
                >
                  <span
                    className="dash-bar-label studio"
                    title={st.name}
                  >
                    <StudioLogo name={st.name} size={32} className="dash-studio-logo" />
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {st.name}
                    </span>
                  </span>
                  <div className="dash-bar-track">
                    <div
                      className="dash-bar-fill"
                      style={{ width: `${Math.max(8, Math.round((st.count / maxStudioCount) * 100))}%` }}
                    />
                  </div>
                  <span className="mono dash-bar-val">{st.count}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Top 10 Actors Showcase */}
      {data.topActors.length > 0 && (
        <div className="panel-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: 8 }}>
            <Users size={15} color="var(--accent)" />
            收录最多演员 Top {Math.min(10, data.topActors.length)}
          </div>
          <div className="dash-actors-row">
            {data.topActors.slice(0, 10).map((a) => {
              const av = mediaUrl(a.avatarPath);
              return (
                <button
                  key={a.id}
                  type="button"
                  className="dash-actor-card"
                  onClick={() => onOpenActor(a.id)}
                >
                  <div className="dash-actor-avatar">
                    {av ? (
                      <img src={av} alt={a.name} loading="lazy" />
                    ) : (
                      <User size={32} strokeWidth={1.6} color="var(--text-muted)" />
                    )}
                  </div>
                  <div className="dash-actor-meta">
                    <div className="dash-actor-name" title={a.name}>{a.name}</div>
                    <div className="dash-actor-sub mono">
                      {a.movieCount} 部 · 已看 {a.watchedCount}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
