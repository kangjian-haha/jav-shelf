import { movieTitle } from './movieTitle';
import { CheckSquare, Unplug, Heart, Play, Square, Star } from 'lucide-react';
import { formatBytes, formatDuration, mediaUrl } from '../api/client';
import type { MovieSummary } from '../types';
import { PosterImage } from './PosterImage';

interface MovieCardProps {
  movie: MovieSummary;
  viewMode: 'poster' | 'landscape' | 'list';
  selectMode: boolean;
  selected: boolean;
  onSelect: () => void;
  onOpen: (originRect?: DOMRect) => void;
  onQuickPlay: () => void;
}

function formatCoverDuration(sec: number | null | undefined): string | null {
  if (!sec || !Number.isFinite(sec) || sec <= 0) return null;
  const total = Math.round(sec);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = String(m).padStart(2, '0');
  const ss = String(s).padStart(2, '0');
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

function formatReleaseDate(releaseDate: string | null | undefined, year: number | null | undefined): string | null {
  const raw = releaseDate?.trim();
  if (raw) {
    const m = raw.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
    if (m) {
      return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
    }
    return raw;
  }
  return year ? String(year) : null;
}

export function MovieCard({
  movie,
  viewMode,
  selectMode,
  selected,
  onSelect,
  onOpen,
  onQuickPlay,
}: MovieCardProps) {
  const coverSrc =
    viewMode === 'landscape' || viewMode === 'list'
      ? mediaUrl(movie.fanartPath || movie.posterPath)
      : mediaUrl(movie.posterPath || movie.fanartPath);

  const actorText =
    movie.actors.length > 0 ? movie.actors.map((a) => a.name).join(' / ') : movie.studio || movie.driveName;

  const durationLabel = formatCoverDuration(movie.durationSec);
  const releaseDateLabel = formatReleaseDate(movie.releaseDate, movie.year);
  const canHoverPlay = !selectMode && movie.driveOnline;

  const titleText = movieTitle(movie);
  const activateCard = (el: HTMLElement) => {
    if (selectMode) {
      onSelect();
    } else {
      onOpen(el.getBoundingClientRect());
    }
  };
  const handleCardKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      activateCard(e.currentTarget);
    }
  };

  if (viewMode === 'list') {
    return (
      <div
        role="button"
        tabIndex={0}
        aria-label={selectMode ? `选择影片：${movie.code} ${titleText}` : `查看影片详情：${movie.code} ${titleText}`}
        aria-pressed={selectMode ? selected : undefined}
        className={`movie-list-row ${selected ? 'selected' : ''}`}
        onClick={(e) => activateCard(e.currentTarget)}
        onKeyDown={handleCardKeyDown}
      >
        {coverSrc ? (
          <PosterImage className="movie-list-thumb" src={coverSrc} alt={movie.code} framing="landscape" loading="lazy" />
        ) : (
          <div className="movie-list-thumb" style={{ display: 'grid', placeItems: 'center', fontSize: 10, color: 'var(--accent-amber)' }}>
            {movie.code.slice(0, 8)}
          </div>
        )}

        <div className="mono" style={{ color: 'var(--accent-amber)', fontWeight: 600, fontSize: 13 }}>
          {movie.code}
        </div>

        <div style={{ minWidth: 0 }}>
          <div style={{ fontWeight: 500, lineHeight: 1.45, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {titleText}
          </div>
          <div style={{ fontSize: 12, color: 'var(--text-muted)', display: 'flex', gap: 8, marginTop: 2 }}>
            <span>{actorText}</span>
            {durationLabel && <span className="mono">{durationLabel}</span>}
            {!movie.driveOnline && <span style={{ color: 'var(--accent-crimson)' }}>离线 · {movie.driveName}</span>}
          </div>
        </div>

        <div className="hide-mobile mono" style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
          {releaseDateLabel || '--'}
        </div>

        <div className="hide-mobile mono" style={{ fontSize: 12, color: 'var(--text-muted)' }}>
          {formatBytes(movie.totalSizeBytes)}
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
          {movie.driveOnline && !selectMode && (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={(e) => {
                e.stopPropagation();
                onQuickPlay();
              }}
              title="播放"
            >
              <Play size={13} fill="currentColor" />
              播放
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <article
      role="button"
      tabIndex={0}
      aria-label={selectMode ? `选择影片：${movie.code} ${titleText}` : `查看影片详情：${movie.code} ${titleText}`}
      aria-pressed={selectMode ? selected : undefined}
      className={`movie-card ${!movie.driveOnline ? 'offline-card' : ''} ${selected ? 'selected' : ''}`}
      onClick={(e) => activateCard(e.currentTarget)}
      onKeyDown={handleCardKeyDown}
    >
      <div className="poster-media">
        {coverSrc ? (
          <PosterImage
            src={coverSrc}
            alt={movieTitle(movie)}
            framing={viewMode === 'landscape' ? 'landscape' : 'portrait'}
            loading="lazy"
          />
        ) : (
          <div className="poster-fallback">
            <div className="poster-fallback-code">{movie.code}</div>
            <div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginBottom: 4 }}>
                {movie.scrapeStatus === 'failed'
                  ? '暂未刮削到封面'
                  : movie.scrapeStatus === 'pending' || movie.scrapeStatus === 'queued'
                    ? '等待刮削'
                    : '暂无封面'}
              </div>
              <div className="poster-fallback-sub">{movie.driveName}</div>
            </div>
          </div>
        )}

        <div className="poster-badges-top">
          <div className="badge-group">
            {movie.is4k && <span className="badge badge-4k">4K</span>}
            {movie.hasSubtitle && <span className="badge badge-sub">中字</span>}
            {movie.isLtx && <span className="badge badge-ltx">LTX</span>}
            {movie.isUncensored && <span className="badge badge-uncensored">无码/破解</span>}
            {movie.isLeaked && <span className="badge badge-leaked">流出</span>}
            {movie.files.length > 1 && (
              <span className="badge badge-part">
                {movie.files.length}{movie.files.every((f) => f.partLabel) ? 'P' : ' 个文件'}
              </span>
            )}
          </div>

          <div className="badge-group">
            {selectMode ? (
              <span className="badge badge-part" style={{ display: 'inline-flex', alignItems: 'center' }}>
                {selected ? <CheckSquare size={14} color="var(--accent-amber)" /> : <Square size={14} />}
              </span>
            ) : (
              <>
                {movie.isFavorite && (
                  <span className="badge" style={{ background: 'rgba(20,20,24,0.78)', color: 'var(--accent-crimson)' }}>
                    <Heart size={11} fill="currentColor" />
                  </span>
                )}
                {!movie.driveOnline && (
                  <span className="badge badge-offline" style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                    <Unplug size={10} />
                    离线
                  </span>
                )}
              </>
            )}
          </div>
        </div>

        {durationLabel && (
          <span
            className={`poster-duration-badge ${canHoverPlay ? 'hide-on-hover-play' : ''}`}
            title={`片长 ${formatDuration(movie.durationSec)}`}
          >
            {durationLabel}
          </span>
        )}

        {canHoverPlay && (
          <button
            type="button"
            className="poster-hover-play"
            aria-label={`快速播放：${movie.code}`}
            title="立即播放"
            onClick={(e) => {
              e.stopPropagation();
              onQuickPlay();
            }}
          >
            <Play size={17} fill="currentColor" style={{ marginLeft: 2 }} />
          </button>
        )}
      </div>

      <div className="card-body">
        <div className="card-meta-top">
          <span className="card-code">{movie.code}</span>
          <div className="card-meta-right">
            {releaseDateLabel && (
              <span className="card-date mono" title={`发行日期：${releaseDateLabel}`}>
                {releaseDateLabel}
              </span>
            )}
            {movie.communityRating != null && movie.communityRating > 0 && (
              <span
                className="card-community-rating mono"
                title={
                  movie.communityRatingCount
                    ? `JavDB 评分：${movie.communityRating.toFixed(2)} 分（${movie.communityRatingCount} 人评价）`
                    : `JavDB 评分：${movie.communityRating.toFixed(2)} 分`
                }
              >
                <span className="card-db-dot">DB</span>
                {movie.communityRating.toFixed(2)}
              </span>
            )}
            {movie.rating > 0 && (
              <span className="card-rating" title={`我的评分：${movie.rating.toFixed(1)} 星`}>
                <Star size={11} fill="var(--accent-amber)" color="var(--accent-amber)" />
                {movie.rating.toFixed(1)}
              </span>
            )}
          </div>
        </div>
        <div className="card-title" title={movieTitle(movie)}>
          {movieTitle(movie)}
        </div>
        <div className="card-footer">
          <span className="card-actors" title={actorText}>
            {actorText}
          </span>
          <span className="card-size">{formatBytes(movie.totalSizeBytes)}</span>
        </div>
      </div>
    </article>
  );
}
