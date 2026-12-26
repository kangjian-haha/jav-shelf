import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  ExternalLink,
  FolderOpen,
  HardDrive,
  Unplug,
  Heart,
  Play,
  Plus,
  RefreshCw,
  Smartphone,
  Star,
  Tag as TagIcon,
  Tv,
  X,
} from 'lucide-react';
import { api, formatBytes, formatDuration, isLocalDesktopClient, mediaUrl } from '../api/client';
import type { MovieSummary } from '../types';

interface MovieDetailProps {
  movie: MovieSummary;
  initialOpenWebPlayer?: boolean;
  onClose: () => void;
  onUpdated: (movie: MovieSummary) => void;
  onFilterActor: (actorId: string) => void;
  onFilterTag: (tagId: string) => void;
  onNotify: (msg: string) => void;
}

export function MovieDetail({
  movie,
  initialOpenWebPlayer = false,
  onClose,
  onUpdated,
  onFilterActor,
  onFilterTag,
  onNotify,
}: MovieDetailProps) {
  const [selectedFileId, setSelectedFileId] = useState<string>(movie.files[0]?.id ?? '');
  const [showWebPlayer, setShowWebPlayer] = useState(initialOpenWebPlayer);
  const [useRemux, setUseRemux] = useState(false);
  const [newTag, setNewTag] = useState('');
  const [manualCode, setManualCode] = useState(movie.code);
  const [showRescrapeBox, setShowRescrapeBox] = useState(movie.scrapeStatus === 'failed');
  const [rescraping, setRescraping] = useState(false);
  const [notes, setNotes] = useState(movie.notes || '');
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);

  const isDesktop = isLocalDesktopClient();
  const activeFile = movie.files.find((f) => f.id === selectedFileId) ?? movie.files[0];

  const coverUrl = mediaUrl(movie.posterPath || movie.fanartPath);
  const fanartUrl = mediaUrl(movie.fanartPath || movie.posterPath);

  const streamRelativeUrl = activeFile
    ? useRemux
      ? `/api/stream/${activeFile.id}/remux`
      : `/api/stream/${activeFile.id}`
    : '';

  const absoluteStreamUrl = useMemo(() => {
    if (!activeFile || typeof window === 'undefined') return '';
    return `${window.location.origin}/api/stream/${activeFile.id}`;
  }, [activeFile]);

  const handleDesktopPlay = async () => {
    if (!movie.driveOnline) {
      onNotify(`请先接入移动硬盘：${movie.driveName}`);
      return;
    }
    try {
      const res = await api.playMovie(movie.id, activeFile?.id);
      onUpdated(res.movie);
      onNotify('已调用外部播放器打开影片');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '启动播放器失败');
    }
  };

  const handleRevealFolder = async () => {
    try {
      await api.revealMovie(movie.id, activeFile?.id);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '打开目录失败');
    }
  };

  const handleOpenWebPlayer = async () => {
    if (!movie.driveOnline) {
      onNotify(`请先接入移动硬盘：${movie.driveName}`);
      return;
    }
    setShowWebPlayer(true);
    try {
      const res = await api.playMovie(movie.id, activeFile?.id, true);
      onUpdated(res.movie);
    } catch {
      // ignore play count error
    }
  };

  const handleToggleFavorite = async () => {
    const updated = await api.updateMovie(movie.id, { isFavorite: !movie.isFavorite });
    onUpdated(updated);
  };

  const handleToggleWatched = async () => {
    const updated = await api.updateMovie(movie.id, { isWatched: !movie.isWatched });
    onUpdated(updated);
  };

  const handleRating = async (val: number) => {
    const next = movie.rating === val ? 0 : val;
    const updated = await api.updateMovie(movie.id, { rating: next });
    onUpdated(updated);
  };

  const handleAddTag = async () => {
    const name = newTag.trim();
    if (!name) return;
    try {
      const res = await api.addMovieTag(movie.id, name);
      onUpdated(res.movie);
      setNewTag('');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '添加标签失败');
    }
  };

  const handleRemoveTag = async (tagId: string) => {
    const res = await api.removeMovieTag(movie.id, tagId);
    onUpdated(res.movie);
  };

  const handleRescrape = async () => {
    setRescraping(true);
    try {
      const res = await api.rescrapeMovie(movie.id, manualCode);
      onUpdated(res.movie);
      if (res.ok) {
        onNotify(`已成功刮削 ${res.movie.code}`);
        setShowRescrapeBox(false);
      } else {
        onNotify(res.error || '未匹配到刮削结果');
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '刮削出错');
    } finally {
      setRescraping(false);
    }
  };

  const handleSaveNotes = async () => {
    const updated = await api.updateMovie(movie.id, { notes });
    onUpdated(updated);
    onNotify('备注已保存');
  };

  const copyStreamUrl = async () => {
    if (!absoluteStreamUrl) return;
    try {
      await navigator.clipboard.writeText(absoluteStreamUrl);
      onNotify('已复制局域网直链，可粘贴到手机播放器播放');
    } catch {
      onNotify(absoluteStreamUrl);
    }
  };

  const customTags = movie.tags.filter((t) => t.kind === 'custom');
  const scrapedTags = movie.tags.filter((t) => t.kind === 'scraped');

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="detail-modal" onClick={(e) => e.stopPropagation()}>
        <button className="detail-close" onClick={onClose} aria-label="关闭详情">
          <X size={18} />
        </button>

        <div className="detail-scroll">
          {/* Hero Header */}
          <div className="detail-hero">
            {fanartUrl && <div className="detail-hero-bg" style={{ backgroundImage: `url(${fanartUrl})` }} />}
            <div className="detail-hero-content">
              <div className="detail-poster">
                {coverUrl ? (
                  <img src={coverUrl} alt={movie.title} style={{ width: '100%', objectFit: 'cover' }} />
                ) : (
                  <div className="poster-fallback" style={{ aspectRatio: '2/3' }}>
                    <div className="poster-fallback-code">{movie.code}</div>
                    <div className="poster-fallback-sub">暂无封面</div>
                  </div>
                )}
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 12, paddingRight: 36 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <span
                    className="mono"
                    style={{
                      fontSize: 15,
                      fontWeight: 700,
                      color: 'var(--accent-amber)',
                      background: 'rgba(12,13,16,0.65)',
                      padding: '3px 10px',
                      borderRadius: 6,
                      border: '1px solid var(--border-strong)',
                    }}
                  >
                    {movie.code}
                  </span>
                  {movie.is4k && <span className="badge badge-4k">4K</span>}
                  {movie.hasSubtitle && <span className="badge badge-sub">中文字幕</span>}
                  {movie.isUncensored && <span className="badge badge-part">无码/破解</span>}
                  <span
                    className="badge"
                    style={{
                      background: movie.driveOnline ? 'var(--accent-emerald-soft)' : 'var(--accent-crimson-soft)',
                      color: movie.driveOnline ? 'var(--accent-emerald)' : 'var(--accent-crimson)',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                    }}
                  >
                    {movie.driveOnline ? <HardDrive size={11} /> : <Unplug size={11} />}
                    {movie.driveName} · {movie.driveOnline ? '在线' : '离线'}
                  </span>
                </div>

                <h1 style={{ margin: 0, fontSize: 21, lineHeight: 1.35, fontWeight: 700 }}>{movie.title}</h1>

                {/* Star Rating + Quick Flags */}
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                  <div style={{ display: 'inline-flex', gap: 3 }}>
                    {[1, 2, 3, 4, 5].map((n) => (
                      <button
                        key={n}
                        onClick={() => void handleRating(n)}
                        title={`评 ${n} 星`}
                        style={{ padding: 2 }}
                      >
                        <Star
                          size={18}
                          color={n <= movie.rating ? 'var(--accent-amber)' : 'var(--text-muted)'}
                          fill={n <= movie.rating ? 'var(--accent-amber)' : 'none'}
                        />
                      </button>
                    ))}
                  </div>

                  <button
                    className={`btn btn-sm ${movie.isFavorite ? 'btn-danger' : 'btn-secondary'}`}
                    onClick={() => void handleToggleFavorite()}
                  >
                    <Heart size={13} fill={movie.isFavorite ? 'currentColor' : 'none'} />
                    {movie.isFavorite ? '已收藏' : '收藏'}
                  </button>

                  <button
                    className={`btn btn-sm ${movie.isWatched ? 'btn-secondary' : 'btn-ghost'}`}
                    onClick={() => void handleToggleWatched()}
                    style={movie.isWatched ? { borderColor: 'var(--accent-emerald)', color: 'var(--accent-emerald)' } : undefined}
                  >
                    <CheckCircle2 size={13} />
                    {movie.isWatched ? `已看 (${movie.playCount}次)` : '标记已看'}
                  </button>
                </div>

                {/* Multi-Part Selector */}
                {movie.files.length > 1 && (
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                    <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>选择分段：</span>
                    {movie.files.map((f, idx) => (
                      <button
                        key={f.id}
                        className={`chip ${activeFile?.id === f.id ? 'active' : ''}`}
                        onClick={() => setSelectedFileId(f.id)}
                      >
                        {f.partLabel || `Part ${idx + 1}`} ({formatBytes(f.sizeBytes)})
                      </button>
                    ))}
                  </div>
                )}

                {/* Primary Play Bar */}
                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 4 }}>
                  {isDesktop ? (
                    <>
                      <button
                        className="btn btn-primary"
                        disabled={!movie.driveOnline}
                        onClick={() => void handleDesktopPlay()}
                      >
                        <Play size={15} fill="currentColor" />
                        用 PotPlayer 播放
                      </button>
                      <button
                        className="btn btn-secondary"
                        disabled={!movie.driveOnline}
                        onClick={() => void handleOpenWebPlayer()}
                      >
                        <Tv size={15} />
                        网页内预览
                      </button>
                      <button
                        className="btn btn-secondary"
                        disabled={!movie.driveOnline}
                        onClick={() => void handleRevealFolder()}
                      >
                        <FolderOpen size={15} />
                        打开文件位置
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        className="btn btn-primary"
                        disabled={!movie.driveOnline}
                        onClick={() => void handleOpenWebPlayer()}
                      >
                        <Play size={15} fill="currentColor" />
                        手机立即播放
                      </button>
                      <button className="btn btn-secondary" onClick={() => void copyStreamUrl()}>
                        <Copy size={15} />
                        复制播放直链
                      </button>
                    </>
                  )}

                  <button
                    className="btn btn-ghost"
                    onClick={() => setShowRescrapeBox((v) => !v)}
                  >
                    <RefreshCw size={14} />
                    修正番号/重新刮削
                  </button>
                </div>

                {!movie.driveOnline && (
                  <div
                    style={{
                      fontSize: 12.5,
                      color: 'var(--accent-crimson)',
                      background: 'var(--accent-crimson-soft)',
                      padding: '8px 12px',
                      borderRadius: 8,
                    }}
                  >
                    原视频位于移动硬盘「{movie.driveName}」（当前离线），接入该硬盘后即可播放。
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="detail-body">
            {/* Built-in HTML5 Mobile/LAN Video Player */}
            {showWebPlayer && activeFile && movie.driveOnline && (
              <div className="web-player-box">
                <video
                  key={streamRelativeUrl}
                  src={streamRelativeUrl}
                  controls
                  autoPlay
                  playsInline
                />
                <div
                  style={{
                    padding: '10px 14px',
                    background: 'var(--bg-surface)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                    flexWrap: 'wrap',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <Smartphone size={14} color="var(--accent-amber)" />
                    <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                      如果 {activeFile.extension.toUpperCase()} 无法出画/无声：
                    </span>
                    <button
                      className={`btn btn-sm ${useRemux ? 'btn-primary' : 'btn-secondary'}`}
                      onClick={() => setUseRemux((v) => !v)}
                    >
                      {useRemux ? '正在使用 FFmpeg 兼容流' : '切换 FFmpeg 兼容模式'}
                    </button>
                  </div>

                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <a
                      className="btn btn-secondary btn-sm"
                      href={`vlc://${absoluteStreamUrl.replace(/^https?:\/\//, '')}`}
                    >
                      <ExternalLink size={12} /> VLC 打开
                    </a>
                    <a className="btn btn-secondary btn-sm" href={`nplayer-${absoluteStreamUrl}`}>
                      <ExternalLink size={12} /> nPlayer
                    </a>
                    <a
                      className="btn btn-secondary btn-sm"
                      href={`infuse://x-callback-url/play?url=${encodeURIComponent(absoluteStreamUrl)}`}
                    >
                      <ExternalLink size={12} /> Infuse
                    </a>
                    <button className="btn btn-ghost btn-sm" onClick={() => void copyStreamUrl()}>
                      <Copy size={12} /> 复制直链
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Manual Code & Rescrape Panel */}
            {showRescrapeBox && (
              <div className="panel-card" style={{ borderColor: 'var(--border-strong)' }}>
                <div style={{ fontWeight: 600, marginBottom: 8 }}>手动指定番号并重新在线刮削</div>
                {movie.scrapeError && (
                  <div style={{ fontSize: 12, color: 'var(--accent-crimson)', marginBottom: 10 }}>
                    上次刮削提示：{movie.scrapeError}
                  </div>
                )}
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <input
                    className="input mono"
                    value={manualCode}
                    onChange={(e) => setManualCode(e.target.value)}
                    placeholder="输入正确番号，例如 SSIS-001"
                    style={{ width: 240 }}
                  />
                  <button
                    className="btn btn-primary"
                    disabled={rescraping}
                    onClick={() => void handleRescrape()}
                  >
                    <RefreshCw size={14} className={rescraping ? 'spin' : ''} />
                    {rescraping ? '正在刮削...' : '立即刮削'}
                  </button>
                </div>
              </div>
            )}

            {/* Metadata Info Grid */}
            <div className="info-grid">
              <div>
                <div className="info-label">发行日期</div>
                <div className="info-value">{movie.releaseDate || '--'}</div>
              </div>
              <div>
                <div className="info-label">时长</div>
                <div className="info-value">{formatDuration(movie.durationSec)}</div>
              </div>
              <div>
                <div className="info-label">制作商 / 厂牌</div>
                <div className="info-value">{[movie.studio, movie.label].filter(Boolean).join(' / ') || '--'}</div>
              </div>
              <div>
                <div className="info-label">系列</div>
                <div className="info-value">{movie.series || '--'}</div>
              </div>
              <div>
                <div className="info-label">分辨率 / 体积</div>
                <div className="info-value">
                  {movie.resolution || '未知'} · {formatBytes(movie.totalSizeBytes)}
                </div>
              </div>
              <div>
                <div className="info-label">原文件名（严格只读）</div>
                <div className="info-value mono" style={{ fontSize: 11.5, wordBreak: 'break-all' }}>
                  {activeFile?.fileName || '--'}
                </div>
              </div>
            </div>

            {/* Actors */}
            <div>
              <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 10, color: 'var(--text-secondary)' }}>
                出演演员
              </div>
              {movie.actors.length > 0 ? (
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {movie.actors.map((actor) => (
                    <button
                      key={actor.id}
                      className="chip"
                      onClick={() => {
                        onFilterActor(actor.id);
                        onClose();
                      }}
                    >
                      {actor.name}
                    </button>
                  ))}
                </div>
              ) : (
                <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>暂无演员信息</div>
              )}
            </div>

            {/* Custom & Scraped Tags */}
            <div>
              <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 10, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: 6 }}>
                <TagIcon size={14} color="var(--accent-amber)" />
                我的自定义标签
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 14 }}>
                {customTags.map((tag) => (
                  <span key={tag.id} className="tag-pill custom">
                    <button
                      onClick={() => {
                        onFilterTag(tag.id);
                        onClose();
                      }}
                    >
                      {tag.name}
                    </button>
                    <button onClick={() => void handleRemoveTag(tag.id)} title="移除标签" style={{ opacity: 0.75 }}>
                      <X size={12} />
                    </button>
                  </span>
                ))}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleAddTag();
                  }}
                  style={{ display: 'inline-flex', gap: 6 }}
                >
                  <input
                    className="input"
                    value={newTag}
                    onChange={(e) => setNewTag(e.target.value)}
                    placeholder="添加自定义标签..."
                    style={{ padding: '4px 10px', fontSize: 12, width: 150 }}
                  />
                  <button type="submit" className="btn btn-secondary btn-sm">
                    <Plus size={13} /> 添加
                  </button>
                </form>
              </div>

              {scrapedTags.length > 0 && (
                <>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 8 }}>刮削类别标签</div>
                  <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap' }}>
                    {scrapedTags.map((tag) => (
                      <button
                        key={tag.id}
                        className="tag-pill"
                        onClick={() => {
                          onFilterTag(tag.id);
                          onClose();
                        }}
                      >
                        {tag.name}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>

            {/* Plot & Personal Notes */}
            {movie.plot && (
              <div>
                <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6, color: 'var(--text-secondary)' }}>
                  简介
                </div>
                <p style={{ margin: 0, color: 'var(--text-secondary)', lineHeight: 1.65 }}>{movie.plot}</p>
              </div>
            )}

            <div>
              <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6, color: 'var(--text-secondary)' }}>
                个人备注
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <input
                  className="input"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="写点观影感受或记录..."
                  style={{ flex: 1 }}
                />
                <button className="btn btn-secondary" onClick={() => void handleSaveNotes()}>
                  保存
                </button>
              </div>
            </div>

            {/* Preview Stills Gallery */}
            {movie.extrafanart.length > 0 && (
              <div>
                <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 10, color: 'var(--text-secondary)' }}>
                  预览剧照 ({movie.extrafanart.length})
                </div>
                <div className="stills-grid">
                  {movie.extrafanart.map((imgRel) => {
                    const src = mediaUrl(imgRel);
                    if (!src) return null;
                    return (
                      <img
                        key={imgRel}
                        src={src}
                        alt="剧照"
                        loading="lazy"
                        onClick={() => setLightboxUrl(src)}
                      />
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {lightboxUrl && (
        <div
          className="modal-backdrop"
          style={{ zIndex: 80 }}
          onClick={(e) => {
            e.stopPropagation();
            setLightboxUrl(null);
          }}
        >
          <img
            src={lightboxUrl}
            alt="剧照大图"
            style={{ maxWidth: '92vw', maxHeight: '90vh', borderRadius: 10, boxShadow: 'var(--shadow-modal)' }}
          />
        </div>
      )}
    </div>
  );
}
