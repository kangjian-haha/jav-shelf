import { movieTitle } from './movieTitle';
import { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { ChevronRight, Dices, Film, HardDrive, Heart, Play, Undo2, UserRound } from 'lucide-react';
import { api, formatDuration, mediaUrl } from '../api/client';
import type { MovieSummary } from '../types';

interface HomePanelProps {
  onOpenMovie: (movie: MovieSummary, originRect?: DOMRect) => void;
  onQuickPlay: (movie: MovieSummary) => void;
  onOpenActor: (actorId: string) => void;
  onBrowseActors: (favoriteOnly: boolean) => void;
  onBrowseRecent: () => void;
  onOpenDrives: () => void;
  onNotify: (msg: string) => void;
  updatedMovie?: MovieSummary;
}

function coverOf(movie: MovieSummary) {
  return mediaUrl(movie.fanartPath || movie.posterPath);
}

export function HomePanel({
  onOpenMovie,
  onQuickPlay,
  onOpenActor,
  onBrowseActors,
  onBrowseRecent,
  onOpenDrives,
  onNotify,
  updatedMovie,
}: HomePanelProps) {
  const [cinema, setCinema] = useState<Awaited<ReturnType<typeof api.getHomeCinema>>>();
  const [loadError, setLoadError] = useState('');
  const [index, setIndex] = useState(0);
  const [shuffleStep, setShuffleStep] = useState(0);
  const [savingFavorite, setSavingFavorite] = useState(false);
  const shufflingRef = useRef(false);
  const shuffling = shuffleStep !== 0;
  const current = cinema?.deck[index];

  const loadCinema = useCallback(() => {
    setLoadError('');
    api
      .getHomeCinema()
      .then(setCinema)
      .catch((err) => setLoadError(err instanceof Error ? err.message : '无法读取本地片库服务'));
  }, []);

  useEffect(() => {
    loadCinema();
  }, [loadCinema]);

  const updateMovie = useCallback((movie: MovieSummary) => {
    const replace = (item: MovieSummary) => item.id === movie.id ? movie : item;
    setCinema((prev) => prev && {
      ...prev,
      deck: prev.deck.map(replace),
      recentlyAdded: prev.recentlyAdded.map(replace),
    });
  }, []);

  useEffect(() => {
    if (updatedMovie) updateMovie(updatedMovie);
  }, [updatedMovie, updateMovie]);

  const changeMovie = useCallback(async (direction: -1 | 1) => {
    if (!cinema || cinema.deck.length < 2 || shufflingRef.current || savingFavorite) return;
    const { deck } = cinema;
    const next = index + direction;
    if (next < 0) {
      setIndex(deck.length - 1);
      return;
    }
    shufflingRef.current = true;
    try {
      const shuffle = async () => {
        for (let step = 1; step <= 4; step++) {
          setShuffleStep(step);
          await new Promise((resolve) => setTimeout(resolve, 100));
        }
      };
      const [round] = await Promise.all([next === deck.length ? api.getHomeCinema() : null, shuffle()]);
      if (round) {
        // Keep the previous round for undo while keeping every movie ID unique in the deck.
        const history = deck.slice(-12);
        const historyIds = new Set(history.map((m) => m.id));
        const fresh = round.deck.filter((m) => !historyIds.has(m.id));
        if (fresh.length > 0) {
          setCinema({ ...round, deck: [...history, ...fresh] });
          setIndex(history.length);
        } else {
          const nextDeck = [...round.deck];
          if (nextDeck.length > 1 && nextDeck[0].id === deck[index].id) {
            nextDeck.push(nextDeck.shift()!);
          }
          setCinema({ ...round, deck: nextDeck });
          setIndex(0);
        }
      } else {
        setIndex(next);
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '换片失败');
    } finally {
      setShuffleStep(0);
      shufflingRef.current = false;
    }
  }, [cinema, index, savingFavorite, onNotify]);

  const focusSideMovie = useCallback((direction: -1 | 1) => {
    if (!cinema || cinema.deck.length < 2 || shufflingRef.current || savingFavorite) return;
    const len = cinema.deck.length;
    setIndex((prev) => (prev + direction + len) % len);
  }, [cinema, savingFavorite]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.repeat || document.querySelector('.modal-backdrop')) return;
      const target = event.target as HTMLElement;
      if (target.closest('input, textarea, select, button, [contenteditable="true"]')) return;
      if (event.code === 'Space') {
        event.preventDefault();
        void changeMovie(1);
      } else if (event.code === 'ArrowLeft') {
        event.preventDefault();
        focusSideMovie(-1);
      } else if (event.code === 'ArrowRight') {
        event.preventDefault();
        focusSideMovie(1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [changeMovie, focusSideMovie]);

  if (loadError) {
    return (
      <div className="empty-state" role="alert" style={{ marginTop: 48 }}>
        <Film size={36} color="var(--accent-crimson)" />
        <h2>无法加载首页推荐</h2>
        <p>{loadError}。请确认本地片库服务正常运行后重试。</p>
        <button type="button" className="btn btn-secondary" onClick={loadCinema}>
          重试加载
        </button>
      </div>
    );
  }
  if (!cinema) return <div className="empty-state">正在挑选影片…</div>;
  if (!current) {
    return (
      <div className="empty-state" style={{ marginTop: 48 }}>
        <Film size={42} color="var(--accent)" />
        <h2>欢迎来到 JAV Shelf</h2>
        <p>添加影片目录，扫描完成后就可以随机挑片。</p>
        <button type="button" className="btn btn-primary" onClick={onOpenDrives}>
          <HardDrive size={15} /> 添加第一个影片目录
        </button>
      </div>
    );
  }

  const { deck, favoriteActors, recentlyAdded } = cinema;
  const displayCover = coverOf(shuffling ? deck[(index + shuffleStep) % deck.length] : current);
  const busy = shuffling || savingFavorite;
  const toggleFavorite = async () => {
    setSavingFavorite(true);
    try {
      updateMovie(await api.updateMovie(current.id, { isFavorite: !current.isFavorite }));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '更新影片收藏失败');
    } finally {
      setSavingFavorite(false);
    }
  };

  const visibleSlots: { movie: MovieSummary; position: -1 | 0 | 1 }[] = [];
  if (deck.length > 1) {
    const leftIndex = (index - 1 + deck.length) % deck.length;
    const rightIndex = (index + 1) % deck.length;
    if (deck.length >= 3 && leftIndex !== rightIndex) {
      visibleSlots.push({ movie: deck[leftIndex], position: -1 });
    }
    visibleSlots.push({ movie: deck[rightIndex], position: 1 });
  }
  visibleSlots.push({ movie: current, position: 0 });

  return (
    <div className="home-cinema">
      <section className="home-min-stage" aria-label="随机放映室">
        {displayCover && <div className="home-min-aura" style={{ backgroundImage: `url("${displayCover}")` }} />}
        <div className="home-deck-stage">
          {visibleSlots.map(({ movie: slotMovie, position }) => {
            const isCenter = position === 0;
            const slotCover = isCenter ? displayCover : coverOf(slotMovie);
            const sideOffset = shuffling ? (shuffleStep % 2 === 1 ? 29 : 10) : 23;

            return (
              <motion.div
                key={slotMovie.id}
                className={isCenter ? 'home-deck-main' : 'home-deck-ghost'}
                initial={false}
                animate={
                  isCenter
                    ? {
                        x: '0%',
                        rotate: shuffling ? (shuffleStep % 2 ? -2 : 2) : 0,
                        scale: shuffling ? 0.96 : 1,
                        opacity: 1,
                        zIndex: 3,
                      }
                    : {
                        x: `${position * sideOffset}%`,
                        rotate: position * (shuffling ? 9 : 6),
                        scale: shuffling ? 0.9 : 0.84,
                        opacity: 0.62,
                        zIndex: 1,
                      }
                }
                whileHover={
                  !isCenter && !busy
                    ? {
                        x: `${position * 26}%`,
                        scale: 0.87,
                        opacity: 0.92,
                        zIndex: 2,
                      }
                    : undefined
                }
                transition={{ type: 'spring', stiffness: 320, damping: 28 }}
              >
                {isCenter ? (
                  <>
                    <button
                      type="button"
                      className="home-deck-open"
                      title={movieTitle(current)}
                      aria-label={`查看影片详情：${movieTitle(current)}`}
                      disabled={busy}
                      onClick={(event) => onOpenMovie(current, event.currentTarget.getBoundingClientRect())}
                    >
                      {slotCover ? (
                        <img src={slotCover} alt="" className="home-deck-cover-img" />
                      ) : (
                        <span className="home-deck-placeholder"><Film size={44} /></span>
                      )}
                      <span className="home-deck-label"><Dices size={14} />随机放映室</span>
                      <span className="home-min-title" aria-live="polite">{movieTitle(current)}</span>
                    </button>
                    <button
                      type="button"
                      className="home-favorite"
                      aria-label={current.isFavorite ? '取消收藏影片' : '收藏影片'}
                      title={current.isFavorite ? '取消收藏影片' : '收藏影片'}
                      aria-pressed={current.isFavorite}
                      disabled={busy}
                      onClick={() => void toggleFavorite()}
                    >
                      <Heart size={19} fill={current.isFavorite ? 'currentColor' : 'none'} />
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className="home-deck-side-btn"
                    title={`切换居中：${movieTitle(slotMovie)}`}
                    aria-label={`切换居中：${movieTitle(slotMovie)}`}
                    disabled={busy}
                    onClick={() => focusSideMovie(position)}
                  >
                    {slotCover ? (
                      <img src={slotCover} alt="" />
                    ) : (
                      <span className="home-deck-placeholder"><Film size={32} /></span>
                    )}
                  </button>
                )}
              </motion.div>
            );
          })}
        </div>

        <div className="home-min-footer">
          <div className="home-min-meta">
            <strong className="mono">{current.code}</strong>
            {current.actors.slice(0, 3).map((actor) => (
              <button type="button" key={actor.id} className="home-min-actor-link" onClick={() => onOpenActor(actor.id)}>
                {actor.name}
              </button>
            ))}
            {current.releaseDate && <span className="home-min-num">{current.releaseDate}</span>}
            {current.durationSec && current.durationSec > 0 ? <span className="home-min-num">{formatDuration(current.durationSec)}</span> : null}
            {current.studio && <span>{current.studio}</span>}
            {current.is4k && <span className="badge badge-4k">4K</span>}
            {current.hasSubtitle && <span className="badge badge-sub">中字</span>}
            {current.isLtx && <span className="badge badge-ltx">LTX</span>}
            {current.isUncensored && <span className="badge badge-uncensored">无码/破解</span>}
            {current.isLeaked && <span className="badge badge-leaked">流出</span>}
          </div>
          <div className="home-min-actions">
            <button
              type="button"
              className="btn btn-secondary home-action-pill"
              disabled={busy || deck.length < 2}
              onClick={() => focusSideMovie(-1)}
            >
              <Undo2 size={15} /> 上一部
            </button>
            <button
              type="button"
              className="btn btn-primary home-dice-btn"
              disabled={busy || deck.length < 2}
              onClick={() => void changeMovie(1)}
            >
              <motion.span animate={{ rotate: shuffling ? 360 : 0 }} transition={{ duration: shuffling ? 0.4 : 0 }}>
                <Dices size={17} />
              </motion.span>
              {shuffling ? '洗牌中…' : '换一部'}
            </button>
            <button
              type="button"
              className="btn btn-secondary home-action-pill"
              disabled={busy || !current.driveOnline}
              onClick={() => onQuickPlay(current)}
            >
              <Play size={14} fill="currentColor" />{current.driveOnline ? '播放' : '离线'}
            </button>
          </div>
          {deck.length > 1 && (
            <div className="home-shuffle-hint"><kbd>空格</kbd> 换片 · <kbd>←</kbd> <kbd>→</kbd> 切换 · 本轮不重复</div>
          )}
        </div>
      </section>

      <section className="home-shelf">
        <div className="home-shelf-heading">
          <h2>最近收藏的演员</h2>
          <button type="button" onClick={() => onBrowseActors(favoriteActors.length > 0)}>
            {favoriteActors.length ? '查看全部' : '去演员墙'} <ChevronRight size={14} />
          </button>
        </div>
        {favoriteActors.length ? (
          <div className="home-shelf-row home-actors">
            {favoriteActors.map((actor) => (
              <button type="button" key={actor.id} className="home-actor" title={actor.name} onClick={() => onOpenActor(actor.id)}>
                <span className="home-avatar">
                  {actor.avatarPath ? (
                    <img src={mediaUrl(actor.avatarPath)!} alt="" loading="lazy" />
                  ) : (
                    <UserRound size={27} />
                  )}
                </span>
                <span className="home-ellipsis">{actor.name}</span>
              </button>
            ))}
          </div>
        ) : (
          <p className="home-actors-empty">在演员墙点亮头像上的爱心，收藏的演员就会出现在这里。</p>
        )}
      </section>

      <section className="home-shelf">
        <div className="home-shelf-heading">
          <h2>最近入库</h2>
          <button type="button" onClick={onBrowseRecent}>查看全部 <ChevronRight size={14} /></button>
        </div>
        <div className="home-shelf-row home-recent">
          {recentlyAdded.map((movie) => {
            const cover = coverOf(movie);
            return (
              <button
                type="button"
                key={movie.id}
                className="home-recent-film"
                title={movieTitle(movie)}
                onClick={(event) => onOpenMovie(movie, event.currentTarget.getBoundingClientRect())}
              >
                <span className="home-thumb">
                  {cover ? <img src={cover} alt="" loading="lazy" /> : <Film size={24} />}
                  {!movie.driveOnline && <span className="badge badge-offline">离线</span>}
                  {movie.isFavorite && <Heart size={14} fill="currentColor" className="home-thumb-heart" />}
                </span>
                <strong className="home-ellipsis mono">{movie.code}</strong>
                {movieTitle(movie) !== movie.code && <span className="home-ellipsis">{movieTitle(movie)}</span>}
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
