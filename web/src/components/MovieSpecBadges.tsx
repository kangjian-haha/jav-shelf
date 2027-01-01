export interface MovieSpecFlags {
  is4k?: boolean;
  hasSubtitle?: boolean;
  isLtx?: boolean;
  isUncensored?: boolean;
  isLeaked?: boolean;
}

interface MovieSpecBadgesProps {
  movie: MovieSpecFlags;
  variant?: 'overlay' | 'inline';
  verbose?: boolean;
}

export function MovieSpecBadges({
  movie,
  variant = 'overlay',
  verbose = false,
}: MovieSpecBadgesProps) {
  const modeClass = `spec-badge spec-badge--${variant}`;

  return (
    <>
      {movie.is4k && (
        <span className={`${modeClass} spec-4k mono`} title="4K 超清画质">
          4K
        </span>
      )}
      {movie.hasSubtitle && (
        <span className={`${modeClass} spec-sub`} title="含中文字幕">
          {verbose ? '中文字幕' : '中字'}
        </span>
      )}
      {movie.isLtx && (
        <span className={`${modeClass} spec-ltx mono`} title="LTX 版本">
          LTX
        </span>
      )}
      {movie.isUncensored && (
        <span className={`${modeClass} spec-uncensored`} title="无码 / 破解版">
          {verbose ? '无码/破解' : '无码'}
        </span>
      )}
      {movie.isLeaked && (
        <span className={`${modeClass} spec-leaked`} title="流出版本">
          流出
        </span>
      )}
    </>
  );
}
