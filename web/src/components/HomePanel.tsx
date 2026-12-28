import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { Dices, Film, HardDrive, Play } from 'lucide-react';
import { api, formatDuration, mediaUrl } from '../api/client';
import type { HomeFeedResponse, MovieSummary } from '../types';

interface HomePanelProps {
  onOpenMovie: (movie: MovieSummary, originRect?: DOMRect) => void;
  onQuickPlay: (movie: MovieSummary) => void;
  onOpenActor: (actorId: string) => void;
  onSearchLibrary: (query: string) => void;
  onBrowseLibrary: (preset?: {
    sortBy?: 'added_desc' | 'release_desc' | 'rating_desc';
    watched?: 'all' | 'unwatched';
    favoriteOnly?: boolean;
    studio?: string;
  }) => void;
  onOpenDrives: () => void;
  onNotify: (msg: string) => void;
  refreshTick?: number;
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function HomePanel({
  onOpenMovie,
  onQuickPlay,
  onOpenActor,
  onOpenDrives,
  onNotify,
  refreshTick = 0,
}: HomePanelProps) {
  const [feed, setFeed] = useState<HomeFeedResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [currentMovie, setCurrentMovie] = useState<MovieSummary | null>(null);

  // Shuffle animation state
  const [shuffling, setShuffling] = useState(false);
  const [shuffleStep, setShuffleStep] = useState(0);
  const [diceSpinKey, setDiceSpinKey] = useState(0);
  const [dealPop, setDealPop] = useState(false);
  const coverCardRef = useRef<HTMLDivElement | null>(null);
  const shufflingRef = useRef(false);

  const loadInitial = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const data = await api.getHomeFeed();
        setFeed(data);
        setCurrentMovie((prev) => {
          if (prev) {
            const refreshed =
              data.spotlightPool.find((m) => m.id === prev.id) ||
              data.recentlyAdded.find((m) => m.id === prev.id);
            return refreshed ?? prev;
          }
          return data.spotlightPool[0] ?? data.recentlyAdded[0] ?? null;
        });
      } catch (err) {
        onNotify(err instanceof Error ? err.message : '加载首页失败');
      } finally {
        setLoading(false);
      }
    },
    [onNotify],
  );

  useEffect(() => {
    void loadInitial(feed !== null);
  }, [loadInitial, refreshTick]);

  // Distinct local covers to cycle visually during card shuffle
  const deckCovers = useMemo(() => {
    const urls: string[] = [];
    const seen = new Set<string>();
    const all = [
      ...(feed?.spotlightPool ?? []),
      ...(feed?.unwatchedGems ?? []),
      ...(feed?.recentlyAdded ?? []),
    ];
    for (const m of all) {
      const u = mediaUrl(m.fanartPath || m.posterPath);
      if (u && !seen.has(u)) {
        seen.add(u);
        urls.push(u);
      }
    }
    return urls;
  }, [feed]);

  const rollNextMovie = useCallback(async () => {
    if (shufflingRef.current) return;

    shufflingRef.current = true;
    setShuffling(true);
    setDealPop(false);
    setDiceSpinKey((k) => k + 1);
    setShuffleStep(0);

    const excludeId = currentMovie?.id;

    const fetchPromise = (async () => {
      let res = await api.getRandomMovie({ onlineOnly: true, excludeId });
      if (!res.movie && excludeId) {
        res = await api.getRandomMovie({ onlineOnly: true });
      }
      if (!res.movie) {
        res = await api.getRandomMovie({ excludeId });
        if (!res.movie) {
          res = await api.getRandomMovie({});
        }
      }
      return res.movie;
    })();

    const shuffleAnimPromise = (async () => {
      for (let step = 1; step <= 4; step++) {
        setShuffleStep(step);
        await sleep(105);
      }
    })();

    try {
      const [nextMovie] = await Promise.all([fetchPromise, shuffleAnimPromise]);
      if (!nextMovie) {
        onNotify('当前片库里暂无可推荐的影片');
      } else {
        setCurrentMovie(nextMovie);
        setDealPop(true);
        setTimeout(() => setDealPop(false), 320);
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '随机换片失败');
    } finally {
      setShuffling(false);
      shufflingRef.current = false;
    }
  }, [currentMovie?.id, onNotify]);

  // Spacebar shortcut to roll the dice
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'Space') return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'BUTTON') return;
      if (document.querySelector('.modal-backdrop')) return;
      e.preventDefault();
      void rollNextMovie();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [rollNextMovie]);

  if (loading && !currentMovie) {
    return (
      <div className="home-min-stage" style={{ paddingTop: 96, color: 'var(--text-muted)' }}>
        正在挑选精选影片...
      </div>
    );
  }

  if (!currentMovie) {
    return (
      <div className="empty-state" style={{ marginTop: 48 }}>
        <Film size={42} color="var(--accent)" />
        <h2>欢迎来到 JAV Shelf</h2>
        <p>先去「硬盘管理」添加一个影片目录，扫描完成后这里会为你精选展示影片封面。</p>
        <button type="button" className="btn btn-primary" onClick={onOpenDrives}>
          <HardDrive size={15} /> 添加第一个影片目录
        </button>
      </div>
    );
  }

  const currentCover = mediaUrl(currentMovie.fanartPath || currentMovie.posterPath);
  const deckLen = deckCovers.length;
  const displayCover =
    shuffling && deckLen > 0
      ? deckCovers[(shuffleStep * 2) % deckLen]
      : currentCover;
  const ghostLeftCover =
    deckLen > 1 ? deckCovers[(shuffleStep + 1) % deckLen] : currentCover;
  const ghostRightCover =
    deckLen > 2 ? deckCovers[(shuffleStep + 2) % deckLen] : currentCover;

  const handleOpenDetail = () => {
    if (shuffling) return;
    onOpenMovie(currentMovie, coverCardRef.current?.getBoundingClientRect());
  };

  return (
    <div className="home-min-stage">
      {/* Subtle Ambient Aura Matching Current Cover */}
      {displayCover && (
        <div
          className="home-min-aura"
          style={{ backgroundImage: `url("${displayCover}")` }}
        />
      )}

      {/* Clean Cover Deck with Card-Shuffle Animation */}
      <div className="home-deck-stage">
        {/* Back Deck Card (Left Fan) */}
        <motion.div
          className="home-deck-ghost"
          aria-hidden="true"
          animate={
            shuffling
              ? {
                  x: shuffleStep % 2 === 1 ? -76 : 54,
                  y: shuffleStep % 2 === 1 ? -10 : 8,
                  rotate: shuffleStep % 2 === 1 ? -7 : 4.5,
                  scale: 0.94,
                  opacity: 0.85,
                }
              : {
                  x: -16,
                  y: 6,
                  rotate: -2,
                  scale: 0.955,
                  opacity: 0.25,
                }
          }
          transition={{ type: 'spring', stiffness: 360, damping: 24 }}
        >
          {ghostLeftCover && <img src={ghostLeftCover} alt="" />}
        </motion.div>

        {/* Back Deck Card (Right Fan) */}
        <motion.div
          className="home-deck-ghost"
          aria-hidden="true"
          animate={
            shuffling
              ? {
                  x: shuffleStep % 2 === 1 ? 76 : -54,
                  y: shuffleStep % 2 === 1 ? 10 : -10,
                  rotate: shuffleStep % 2 === 1 ? 7 : -4.5,
                  scale: 0.94,
                  opacity: 0.85,
                }
              : {
                  x: 16,
                  y: 6,
                  rotate: 2,
                  scale: 0.955,
                  opacity: 0.25,
                }
          }
          transition={{ type: 'spring', stiffness: 360, damping: 24 }}
        >
          {ghostRightCover && <img src={ghostRightCover} alt="" />}
        </motion.div>

        {/* Single Stable Front Cover Card (zero duplicate/exit glitch) */}
        <motion.div
          ref={coverCardRef}
          className={`home-deck-main ${shuffling ? 'is-shuffling' : ''}`}
          animate={
            shuffling
              ? {
                  x: shuffleStep % 2 === 1 ? 22 : -22,
                  y: 0,
                  rotate: shuffleStep % 2 === 1 ? 2.2 : -2.2,
                  scale: 0.965,
                }
              : dealPop
                ? { x: 0, y: [ -10, 0 ], rotate: 0, scale: [ 0.96, 1 ] }
                : { x: 0, y: 0, rotate: 0, scale: 1 }
          }
          transition={{ type: 'spring', stiffness: 340, damping: 25 }}
          onClick={handleOpenDetail}
          title="点击查看影片详情"
        >
          {displayCover ? (
            <img src={displayCover} alt={currentMovie.title} className="home-deck-cover-img" />
          ) : (
            <div className="home-deck-placeholder">
              <Film size={40} color="var(--text-muted)" />
              <span className="mono">{currentMovie.code}</span>
            </div>
          )}

          {!shuffling && (
            <div className="home-deck-corner-badges">
              <span className="home-deck-code-pill mono">{currentMovie.code}</span>
              {currentMovie.is4k && <span className="badge badge-4k">4K</span>}
              {currentMovie.hasSubtitle && <span className="badge badge-sub">中字</span>}
              {currentMovie.isLtx && <span className="badge badge-ltx">LTX</span>}
              {!currentMovie.driveOnline && <span className="badge badge-offline">离线</span>}
            </div>
          )}
        </motion.div>
      </div>

      {/* Minimal Basic Info + Two Actions Only */}
      <motion.div
        className="home-min-footer"
        animate={{ opacity: shuffling ? 0.35 : 1, y: shuffling ? 4 : 0 }}
        transition={{ duration: 0.16 }}
      >
        <div className="home-min-title" onClick={handleOpenDetail} title={currentMovie.title}>
          {currentMovie.title}
        </div>

        <div className="home-min-meta">
          {currentMovie.actors.length > 0 && (
            <span className="home-min-actors">
              {currentMovie.actors.slice(0, 4).map((a, idx) => (
                <span key={a.id}>
                  {idx > 0 && ' · '}
                  <button
                    type="button"
                    className="home-min-actor-link"
                    onClick={() => onOpenActor(a.id)}
                  >
                    {a.name}
                  </button>
                </span>
              ))}
            </span>
          )}
          {currentMovie.releaseDate && <span>{currentMovie.releaseDate}</span>}
          {currentMovie.durationSec ? <span>{formatDuration(currentMovie.durationSec)}</span> : null}
          {currentMovie.studio && <span>{currentMovie.studio}</span>}
        </div>

        <div className="home-min-actions">
          <button
            type="button"
            className="btn btn-primary home-dice-btn"
            disabled={shuffling}
            onClick={() => void rollNextMovie()}
            title="洗牌随机切换下一部精选（按空格键也可以）"
          >
            <motion.span
              key={diceSpinKey}
              style={{ display: 'inline-flex', alignItems: 'center' }}
              initial={{ rotate: 0 }}
              animate={{ rotate: diceSpinKey > 0 ? 360 : 0 }}
              transition={{ duration: 0.45, ease: 'easeOut' }}
            >
              <Dices size={16} />
            </motion.span>
            <span>{shuffling ? '洗牌中...' : '换一部'}</span>
          </button>

          <button
            type="button"
            className="btn btn-secondary home-action-pill"
            disabled={shuffling || !currentMovie.driveOnline}
            onClick={() => onQuickPlay(currentMovie)}
          >
            <Play size={15} fill="currentColor" />
            <span>{currentMovie.driveOnline ? '立即播放' : '硬盘离线'}</span>
          </button>
        </div>
      </motion.div>
    </div>
  );
}
