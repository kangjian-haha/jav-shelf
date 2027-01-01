import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  CopyCheck,
  FolderOpen,
  HardDrive,
  Info,
  Play,
  RefreshCw,
  ShieldCheck,
  Unplug,
} from 'lucide-react';
import { api, formatBytes, mediaUrl } from '../api/client';
import type { DuplicateGroupsResponse, MovieSummary } from '../types';
import { PosterImage } from './PosterImage';
import { PageControls } from './PageControls';

const PAGE_SIZE = 24;

interface DuplicatesPanelProps {
  onOpenMovie: (movie: MovieSummary, originRect?: DOMRect) => void;
  onQuickPlay: (movie: MovieSummary) => void;
  onNotify: (msg: string) => void;
}

export function DuplicatesPanel({ onOpenMovie, onQuickPlay, onNotify }: DuplicatesPanelProps) {
  const [data, setData] = useState<DuplicateGroupsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);

  const load = useCallback(async (nextPage: number) => {
    setLoading(true);
    try {
      const res = await api.getDuplicateMovies(nextPage, PAGE_SIZE);
      setData(res);
      setPage(nextPage);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '加载重复影片检测失败');
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void load(1);
  }, [load]);

  const handleReveal = async (movie: MovieSummary) => {
    try {
      await api.revealMovie(movie.id, movie.files[0].id);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '打开原文件目录失败');
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="panel-card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <CopyCheck size={20} color="var(--accent)" />
          <div>
            <div style={{ fontWeight: 700, fontSize: 16 }}>
              跨硬盘重复影片核查（只读安全模式）
            </div>
            <div style={{ fontSize: 12.5, color: 'var(--text-muted)', marginTop: 2 }}>
              自动按标准化番号聚合多块硬盘或同硬盘内的重复副本；本软件严格只读不删原文件，点「打开位置」即可手动清理冗余版本
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          {data && data.totalGroups > 0 && (
            <span className="badge badge-4k" style={{ padding: '5px 11px', fontSize: 12, fontVariantNumeric: 'tabular-nums' }}>
              发现 {data.totalGroups} 组重复 · 预计可释放 {formatBytes(data.reclaimableBytes)}
            </span>
          )}
          {!loading && data && (
            <PageControls page={page} total={data.totalGroups} pageSize={PAGE_SIZE} onChange={load} />
          )}
          <button type="button" className="btn btn-secondary btn-sm" disabled={loading} onClick={() => void load(1)}>
            <RefreshCw size={13} className={loading ? 'spin' : ''} />
            重新检测
          </button>
        </div>
      </div>

      {loading ? (
        <div style={{ padding: 48, textAlign: 'center', color: 'var(--text-muted)' }}>正在比对全库番号…</div>
      ) : !data || data.groups.length === 0 ? (
        <div className="empty-state">
          <ShieldCheck size={40} color="var(--accent-emerald)" />
          <h2>片库很干净，暂未发现重复影片</h2>
          <p>跨硬盘或同硬盘内如果存在同一番号的多份副本，会自动聚合展示在这里方便对比清理。</p>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {data.groups.map((group) => (
            <div key={group.normalizedCode} className="panel-card dup-group-card">
              <div className="dup-group-header">
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  <span className="mono detail-code-pill">{group.displayCode}</span>
                  <span style={{ fontSize: 13, fontWeight: 600 }}>
                    共 {group.movies.length} 份副本
                  </span>
                </div>
                <span style={{ fontSize: 12.5, color: 'var(--accent)', fontWeight: 600 }}>
                  清理冗余约可释放 {formatBytes(group.reclaimableBytes)}
                </span>
              </div>

              <div className="dup-copies-grid">
                {group.movies.map((m, index) => {
                  const isRecommended = index === 0;
                  const cover = mediaUrl(m.fanartPath || m.posterPath);
                  const firstFile = m.files[0];

                  return (
                    <div
                      key={firstFile.id}
                      className={`dup-copy-card ${isRecommended ? 'recommended' : ''}`}
                    >
                      <div className="dup-copy-top">
                        <div className="dup-copy-thumb">
                          {cover ? (
                            <PosterImage src={cover} alt={m.code} framing="landscape" loading="lazy" />
                          ) : (
                            <div className="poster-fallback" style={{ fontSize: 11 }}>{m.code}</div>
                          )}
                        </div>
                        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                            {isRecommended && (
                              <span
                                className="badge"
                                style={{
                                  background: 'var(--accent-emerald-soft)',
                                  color: 'var(--accent-emerald)',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: 4,
                                }}
                              >
                                <CheckCircle2 size={11} /> 推荐保留
                              </span>
                            )}
                            <span
                              className="badge"
                              style={{
                                background: m.driveOnline ? 'var(--bg-elevated)' : 'var(--accent-crimson-soft)',
                                color: m.driveOnline ? 'var(--text-primary)' : 'var(--accent-crimson)',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 4,
                              }}
                            >
                              {m.driveOnline ? <HardDrive size={10} /> : <Unplug size={10} />}
                              {m.driveName}
                            </span>
                            {m.is4k && <span className="badge badge-4k">4K</span>}
                            {m.hasSubtitle && <span className="badge badge-sub">中字</span>}
                            {m.isLtx && <span className="badge badge-ltx">LTX</span>}
                            {m.isUncensored && <span className="badge badge-uncensored">无码</span>}
                            {m.isLeaked && <span className="badge badge-leaked">流出</span>}
                          </div>

                          <div className="mono" style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-primary)' }}>
                            {formatBytes(m.totalSizeBytes)} · {m.resolution || '未知分辨率'} · {m.files.length} 个文件
                          </div>

                          <div
                            className="mono"
                            style={{
                              fontSize: 11,
                              color: 'var(--text-muted)',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                            title={firstFile ? `${m.driveRootPath}\\${firstFile.relativePath}` : ''}
                          >
                            {firstFile?.relativePath || '--'}
                          </div>
                        </div>
                      </div>

                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', paddingTop: 4 }}>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          disabled={!m.driveOnline}
                          onClick={() => void handleReveal(m)}
                        >
                          <FolderOpen size={12} /> 打开位置
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          disabled={!m.driveOnline}
                          onClick={() => onQuickPlay(m)}
                        >
                          <Play size={12} /> 播放核对
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={(e) => onOpenMovie(m, e.currentTarget.getBoundingClientRect())}
                        >
                          <Info size={12} /> 查看详情
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
