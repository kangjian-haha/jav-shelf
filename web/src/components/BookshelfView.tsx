import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence } from 'motion/react';
import {
  BookOpen,
  Film,
  FlipHorizontal2,
  Info,
  Maximize2,
  Play,
} from 'lucide-react';
import type { MovieSummary } from '../types';
import { DvdCase3D } from './DvdCase3D';
import {
  BLURAY_HEIGHT_RATIO,
  DEFAULT_SPINE_PCT,
  OPEN_SYMMETRIC_ROT_Y,
  SHELF_SHELL_MODES,
  getCachedImageDimensions,
  getMovieCaseOverride,
  getMovieWrapImageUrl,
  isFullWrapAspect,
  probeImageDimensions,
  resolveShellColor,
  useMovieCaseOverride,
  type CaseShellColor,
  type ImageDims,
  type ShelfShellMode,
} from './dvdCaseUtils';
import { DvdCase3DModal } from './DvdCase3DModal';

const SHELL_MODE_STORAGE_KEY = 'jav_shelf_bookshelf_shell_mode';
const SHOWCASE_DEFAULT_ROT_X = -6;
const SHOWCASE_DEFAULT_ROT_Y = 18;
const OPEN_LID_CLOSE_MS = 220;

const DVD_SPINE_W = 24;
const DVD_SPINE_H = 304;
const BLURAY_SPINE_W = 21;
const BLURAY_SPINE_H = 270; // ~88.8% of DVD height (real 170mm vs 191mm, 34px shorter)
const SPINE_RIM_Y = 4;

interface CascadeStep {
  index: number;
  durationMs: number;
}

function readStoredShellMode(): ShelfShellMode {
  try {
    const raw = localStorage.getItem(SHELL_MODE_STORAGE_KEY);
    if (raw === 'auto' || raw === 'white' || raw === 'black' || raw === 'clear' || raw === 'bluray') {
      return raw;
    }
  } catch {
    // ignore storage errors
  }
  return 'auto';
}

function normalizeDeg(deg: number): number {
  let n = ((deg % 360) + 360) % 360;
  if (n > 180) n -= 360;
  return n;
}

function shortestAngle(current: number, target: number): number {
  const normalized = ((current % 360) + 360) % 360;
  let delta = target - normalized;
  if (delta > 180) delta -= 360;
  if (delta < -180) delta += 360;
  return current + delta;
}

/**
 * Builds a physical flip-through sequence from `fromIdx` to `toIdx`:
 * - Distance <= 6: flips through every single disc along the way with smooth acceleration & braking.
 * - Distance > 6: departs smoothly (2 consecutive steps), rapidly sweeps 3 real discs across the middle,
 *   then brakes through the final 3 consecutive neighbors so the target physically slides out of the stack.
 */
function buildCascadeSteps(fromIdx: number, toIdx: number): CascadeStep[] {
  const dist = Math.abs(toIdx - fromIdx);
  if (dist === 0) return [];
  const dir = toIdx > fromIdx ? 1 : -1;

  if (dist === 1) {
    return [{ index: toIdx, durationMs: 560 }];
  }

  let indices: number[];
  if (dist <= 6) {
    indices = [];
    for (let s = 1; s <= dist; s++) {
      indices.push(fromIdx + s * dir);
    }
  } else {
    const raw: number[] = [
      fromIdx + dir,
      fromIdx + 2 * dir,
      Math.round(fromIdx + (toIdx - fromIdx) * 0.3),
      Math.round(fromIdx + (toIdx - fromIdx) * 0.56),
      Math.round(fromIdx + (toIdx - fromIdx) * 0.78),
      toIdx - 2 * dir,
      toIdx - dir,
      toIdx,
    ];
    indices = [];
    let last = fromIdx;
    for (const candidate of raw) {
      if ((dir > 0 && candidate > last && candidate <= toIdx) || (dir < 0 && candidate < last && candidate >= toIdx)) {
        indices.push(candidate);
        last = candidate;
      }
    }
    if (indices[indices.length - 1] !== toIdx) {
      indices.push(toIdx);
    }
  }

  const n = indices.length;
  return indices.map((index, i) => {
    if (i === n - 1) return { index, durationMs: 520 }; // final brake & settle to front cover
    if (n === 2) return { index, durationMs: 185 };
    if (n === 3) return { index, durationMs: i === 0 ? 150 : 185 };
    if (i === n - 2) return { index, durationMs: 210 };
    if (i === n - 3) return { index, durationMs: 150 };
    if (i === 0) return { index, durationMs: 135 };
    return { index, durationMs: 95 };
  });
}

export interface BookshelfViewProps {
  movies: MovieSummary[];
  onOpenMovie: (movie: MovieSummary, originRect?: DOMRect) => void;
  onQuickPlay: (movie: MovieSummary) => void;
  emptyMessage?: string;
}

interface ShelfSpineProps {
  movie: MovieSummary;
  shellColor: CaseShellColor;
  selected: boolean;
  leanLevel: 0 | 1 | 2;
  tooltipAlign: 'center' | 'left' | 'right';
  observeEl: (el: HTMLElement | null, url: string | null, onDims: (dims: ImageDims | null) => void) => () => void;
  registerSpineRef: (id: string, el: HTMLButtonElement | null) => void;
  onSelect: (movie: MovieSummary) => void;
  onOpenDetail: (movie: MovieSummary, rect?: DOMRect) => void;
}

const ShelfSpine = memo(function ShelfSpine({
  movie,
  shellColor,
  selected,
  leanLevel,
  tooltipAlign,
  observeEl,
  registerSpineRef,
  onSelect,
  onOpenDetail,
}: ShelfSpineProps) {
  const imageUrl = getMovieWrapImageUrl(movie);
  const [dims, setDims] = useState<ImageDims | null>(() => {
    const cached = getCachedImageDimensions(imageUrl);
    return cached === undefined ? null : cached;
  });
  const btnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!imageUrl) {
      setDims(null);
      return;
    }
    const cached = getCachedImageDimensions(imageUrl);
    if (cached !== undefined) {
      setDims(cached);
      return;
    }
    return observeEl(btnRef.current, imageUrl, setDims);
  }, [imageUrl, observeEl]);

  const setRef = useCallback(
    (el: HTMLButtonElement | null) => {
      btnRef.current = el;
      registerSpineRef(movie.id, el);
    },
    [movie.id, registerSpineRef],
  );

  const override = useMovieCaseOverride(movie.id);
  const is4k = movie.is4k;
  const spineH = is4k ? BLURAY_SPINE_H : DVD_SPINE_H;
  const innerH = spineH - SPINE_RIM_Y * 2;
  const detectedFullWrap = Boolean(imageUrl) && isFullWrapAspect(dims);
  const isFullWrap =
    Boolean(imageUrl) &&
    (override?.wrapMode === 'wrap'
      ? true
      : override?.wrapMode === 'single'
        ? false
        : detectedFullWrap);

  // True 1:1 natural aspect ratio (zero horizontal stretching, matching DvdCase3D exactly)
  const spinePctVal = override?.spinePct ?? DEFAULT_SPINE_PCT;
  const spineOffsetVal = override?.spineOffsetPct ?? 0;
  const spineFrac = Math.max(0.03, Math.min(0.1, spinePctVal / 100));
  const offsetFrac = Math.max(-0.04, Math.min(0.04, spineOffsetVal / 100));
  const backFrac = Math.max(0.35, Math.min(0.55, (1 - spineFrac) / 2 + offsetFrac));
  const naturalAspect = isFullWrap && dims ? dims.w / dims.h : 800 / 538;
  const totalWrapW = innerH * naturalAspect;
  const spineW = isFullWrap
    ? Math.max(16, Math.round(totalWrapW * spineFrac))
    : is4k
      ? BLURAY_SPINE_W
      : DVD_SPINE_W;
  const bgW = Math.round(totalWrapW);
  const bgPosX = -Math.round(totalWrapW * backFrac);

  const displayTitle = movie.titleZh || movie.title;

  return (
    <button
      ref={setRef}
      type="button"
      className={[
        'bookshelf-spine',
        `dvd3d-shell-${shellColor}`,
        is4k ? 'is-4k' : 'is-dvd',
        selected ? 'is-selected' : '',
        !movie.driveOnline ? 'is-offline' : '',
        leanLevel === 1 ? 'is-leaning-1' : leanLevel === 2 ? 'is-leaning-2' : '',
      ]
        .filter(Boolean)
        .join(' ')}
      style={{
        width: spineW,
        height: spineH,
      }}
      aria-pressed={selected}
      aria-label={`${movie.code} ${displayTitle}`}
      onClick={() => onSelect(movie)}
      onDoubleClick={(e) => onOpenDetail(movie, e.currentTarget.getBoundingClientRect())}
    >
      <span className="bookshelf-spine-body">
        {isFullWrap && imageUrl ? (
          <span
            className="bookshelf-spine-art"
            style={{
              backgroundImage: `url("${imageUrl}")`,
              backgroundSize: `${bgW}px ${innerH}px`,
              backgroundPosition: `${bgPosX}px 0px`,
            }}
          />
        ) : (
          <span className="bookshelf-spine-virtual">
            {imageUrl && (
              <span
                className="bookshelf-spine-virtual-bg"
                style={{ backgroundImage: `url("${imageUrl}")` }}
              />
            )}
            <span className="bookshelf-spine-virtual-studio">
              {(movie.studio || 'JAV').slice(0, 6)}
            </span>
            <span className="bookshelf-spine-virtual-title">{displayTitle}</span>
            <span className="bookshelf-spine-virtual-code mono">{movie.code}</span>
          </span>
        )}
        <span className="bookshelf-spine-bevel" aria-hidden="true" />
      </span>

      {(movie.isFavorite || movie.isWatched) && (
        <span className="bookshelf-spine-dots" aria-hidden="true">
          {movie.isFavorite && <span className="bookshelf-dot favorite" />}
          {movie.isWatched && <span className="bookshelf-dot watched" />}
        </span>
      )}

      <span className={`bookshelf-tooltip align-${tooltipAlign} mono`} role="tooltip">
        {movie.code}
      </span>
    </button>
  );
});

export function BookshelfView({
  movies,
  onOpenMovie,
  onQuickPlay,
  emptyMessage = '当前没有可上架的影片',
}: BookshelfViewProps) {
  const [shellMode, setShellMode] = useState<ShelfShellMode>(readStoredShellMode);
  const [selectedId, setSelectedId] = useState<string | null>(() => movies[0]?.id ?? null);
  const [displayIndex, setDisplayIndex] = useState(0);
  const [rackTransitionMs, setRackTransitionMs] = useState(560);
  const [isCascading, setIsCascading] = useState(false);
  const [showFullscreen3D, setShowFullscreen3D] = useState(false);

  // Interactive center 3D case state
  const [rotX, setRotX] = useState(SHOWCASE_DEFAULT_ROT_X);
  const [rotY, setRotY] = useState(SHOWCASE_DEFAULT_ROT_Y);
  const [isOpen, setIsOpen] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [instantAngle, setInstantAngle] = useState(false);

  // Refs for cancellation-safe physics choreography
  const displayIndexRef = useRef(0);
  displayIndexRef.current = displayIndex;
  const isOpenRef = useRef(false);
  isOpenRef.current = isOpen;
  const cascadeTimersRef = useRef<number[]>([]);
  const dragStartRef = useRef<{
    x: number;
    y: number;
    rotX: number;
    rotY: number;
    moved: boolean;
    hitCase: boolean;
  } | null>(null);

  // Measure both right bookshelf width and left showcase rack width
  const tiersRef = useRef<HTMLDivElement | null>(null);
  const rackStageRef = useRef<HTMLDivElement | null>(null);
  const [shelfWidth, setShelfWidth] = useState(560);
  const [rackStageWidth, setRackStageWidth] = useState(520);
  const [stickyExtraTop, setStickyExtraTop] = useState(0);
  const [viewportH, setViewportH] = useState(() =>
    typeof window !== 'undefined' ? window.innerHeight : 900,
  );

  // Spine DOM refs for keyboard scroll-into-view
  const spineRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const registerSpineRef = useCallback((id: string, el: HTMLButtonElement | null) => {
    if (el) spineRefs.current.set(id, el);
    else spineRefs.current.delete(id);
  }, []);

  const clearCascadeTimers = useCallback(() => {
    for (const id of cascadeTimersRef.current) {
      window.clearTimeout(id);
    }
    cascadeTimersRef.current = [];
  }, []);

  useEffect(() => clearCascadeTimers, [clearCascadeTimers]);

  // Shared IntersectionObserver for lazy image dimension probing
  const pendingTargetsRef = useRef<
    Map<HTMLElement, { url: string; onDims: (dims: ImageDims | null) => void }>
  >(new Map());
  const ioRef = useRef<IntersectionObserver | null>(null);

  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const target = entry.target as HTMLElement;
          const meta = pendingTargetsRef.current.get(target);
          if (!meta) continue;
          pendingTargetsRef.current.delete(target);
          observer.unobserve(target);
          void probeImageDimensions(meta.url).then((dims) => {
            meta.onDims(dims);
          });
        }
      },
      { rootMargin: '280px 0px' },
    );
    ioRef.current = observer;

    for (const el of pendingTargetsRef.current.keys()) {
      observer.observe(el);
    }

    return () => {
      observer.disconnect();
      ioRef.current = null;
    };
  }, []);

  const observeEl = useCallback(
    (el: HTMLElement | null, url: string | null, onDims: (dims: ImageDims | null) => void) => {
      if (!el || !url) return () => {};
      pendingTargetsRef.current.set(el, { url, onDims });
      ioRef.current?.observe(el);
      return () => {
        pendingTargetsRef.current.delete(el);
        ioRef.current?.unobserve(el);
      };
    },
    [],
  );

  // Observe right shelf column width & left rack stage width
  useEffect(() => {
    const shelfEl = tiersRef.current;
    const rackEl = rackStageRef.current;
    const update = () => {
      if (shelfEl && shelfEl.clientWidth > 0) setShelfWidth(shelfEl.clientWidth);
      if (rackEl && rackEl.clientWidth > 0) setRackStageWidth(rackEl.clientWidth);
    };
    update();
    const ro = new ResizeObserver(update);
    if (shelfEl) ro.observe(shelfEl);
    if (rackEl) ro.observe(rackEl);
    return () => ro.disconnect();
  }, [movies.length]);

  // Automatically clear sticky .filter-bar on Library page while staying tight on Studio/Actor pages
  useEffect(() => {
    const measure = () => {
      setViewportH(window.innerHeight);
      const filterBar = document.querySelector('.filter-bar') as HTMLElement | null;
      if (filterBar && getComputedStyle(filterBar).position === 'sticky') {
        setStickyExtraTop(Math.ceil(filterBar.getBoundingClientRect().height));
      } else {
        setStickyExtraTop(0);
      }
    };
    measure();
    window.addEventListener('resize', measure);
    const filterBar = document.querySelector('.filter-bar') as HTMLElement | null;
    const ro = filterBar ? new ResizeObserver(measure) : null;
    if (filterBar && ro) ro.observe(filterBar);
    return () => {
      window.removeEventListener('resize', measure);
      ro?.disconnect();
    };
  }, []);

  // Re-sync cleanly when movies array changes (pagination / filter / sort)
  useEffect(() => {
    clearCascadeTimers();
    setIsCascading(false);
    if (movies.length === 0) {
      setSelectedId(null);
      setDisplayIndex(0);
      setIsOpen(false);
      return;
    }
    const existingIdx = selectedId ? movies.findIndex((m) => m.id === selectedId) : -1;
    if (existingIdx >= 0) {
      setDisplayIndex(existingIdx);
    } else {
      setSelectedId(movies[0].id);
      setDisplayIndex(0);
      setIsOpen(false);
      setRotX(SHOWCASE_DEFAULT_ROT_X);
      setRotY(SHOWCASE_DEFAULT_ROT_Y);
    }
  }, [movies, clearCascadeTimers]);

  const safeDisplayIndex = Math.max(0, Math.min(movies.length - 1, displayIndex));
  const displayedMovie = movies[safeDisplayIndex] ?? null;

  const targetIndex = useMemo(() => {
    if (movies.length === 0) return -1;
    const idx = selectedId ? movies.findIndex((m) => m.id === selectedId) : -1;
    return idx >= 0 ? idx : safeDisplayIndex;
  }, [movies, selectedId, safeDisplayIndex]);

  const navigateToIndex = useCallback(
    (nextIdx: number, scrollShelfIntoView = false) => {
      if (movies.length === 0) return;
      const clamped = Math.max(0, Math.min(movies.length - 1, nextIdx));
      const target = movies[clamped];
      if (!target) return;

      clearCascadeTimers();
      setSelectedId(target.id);

      if (scrollShelfIntoView) {
        requestAnimationFrame(() => {
          spineRefs.current.get(target.id)?.scrollIntoView({
            block: 'nearest',
            inline: 'nearest',
            behavior: 'smooth',
          });
        });
      }

      const startCascade = () => {
        const fromIdx = displayIndexRef.current;
        const steps = buildCascadeSteps(fromIdx, clamped);
        if (steps.length === 0) {
          setIsCascading(false);
          return;
        }

        setIsCascading(steps.length > 1);
        let elapsed = 0;

        steps.forEach((step, idx) => {
          const isFinal = idx === steps.length - 1;
          const tId = window.setTimeout(() => {
            setRackTransitionMs(step.durationMs);
            setRotX(SHOWCASE_DEFAULT_ROT_X);
            setRotY(SHOWCASE_DEFAULT_ROT_Y);
            setDisplayIndex(step.index);
            if (isFinal) {
              const doneId = window.setTimeout(() => {
                setIsCascading(false);
              }, step.durationMs);
              cascadeTimersRef.current.push(doneId);
            }
          }, elapsed);
          cascadeTimersRef.current.push(tId);
          elapsed += step.durationMs;
        });
      };

      // Physical order: if the center box is currently OPEN, snap-close its lid first (~220ms),
      // then immediately rotate back into spine & slide into the rack.
      if (isOpenRef.current) {
        setIsOpen(false);
        setRotX(SHOWCASE_DEFAULT_ROT_X);
        setRotY((cur) => shortestAngle(cur, SHOWCASE_DEFAULT_ROT_Y));
        const delayId = window.setTimeout(startCascade, OPEN_LID_CLOSE_MS);
        cascadeTimersRef.current.push(delayId);
      } else {
        startCascade();
      }
    },
    [movies, clearCascadeTimers],
  );

  const handleSelectMovieFromShelf = useCallback(
    (movie: MovieSummary) => {
      const idx = movies.findIndex((m) => m.id === movie.id);
      if (idx >= 0) {
        navigateToIndex(idx, false);
      }
    },
    [movies, navigateToIndex],
  );

  const handleChangeShellMode = (mode: ShelfShellMode) => {
    setShellMode(mode);
    try {
      localStorage.setItem(SHELL_MODE_STORAGE_KEY, mode);
    } catch {
      // ignore
    }
  };

  // Left / Right keyboard navigation steps cleanly from the current target
  useEffect(() => {
    if (movies.length <= 1 || showFullscreen3D) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      const active = document.activeElement as HTMLElement | null;
      if (
        active &&
        (active.tagName === 'INPUT' ||
          active.tagName === 'TEXTAREA' ||
          active.tagName === 'SELECT' ||
          active.isContentEditable)
      ) {
        return;
      }
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;

      e.preventDefault();
      navigateToIndex(targetIndex + (e.key === 'ArrowRight' ? 1 : -1), true);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [movies.length, targetIndex, navigateToIndex, showFullscreen3D]);

  const toggleOpenCase = useCallback(() => {
    if (isCascading) return;
    setInstantAngle(false);
    setRackTransitionMs(480);
    setIsOpen((prev) => {
      const next = !prev;
      if (next) {
        setRotY((cur) => shortestAngle(cur, OPEN_SYMMETRIC_ROT_Y));
        setRotX(-6);
      } else {
        setRotY((cur) => shortestAngle(cur, SHOWCASE_DEFAULT_ROT_Y));
        setRotX(SHOWCASE_DEFAULT_ROT_X);
      }
      return next;
    });
  }, [isCascading]);

  // Full-stage 3D pointer drag vs box-only click-to-open handlers
  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || isCascading) return;
    const target = e.target as HTMLElement | null;
    // Let flanking side spines handle their own click-to-switch cleanly
    if (target?.closest('.bookshelf-rack-slot.is-side')) return;
    const hitCase = Boolean(target?.closest('.bookshelf-rack-slot.is-center .dvd3d-case'));
    e.currentTarget.setPointerCapture(e.pointerId);
    setInstantAngle(false);
    dragStartRef.current = { x: e.clientX, y: e.clientY, rotX, rotY, moved: false, hitCase };
  };

  const handleStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStartRef.current) return;
    const dx = e.clientX - dragStartRef.current.x;
    const dy = e.clientY - dragStartRef.current.y;
    if (!dragStartRef.current.moved && Math.hypot(dx, dy) >= 5) {
      dragStartRef.current.moved = true;
      setDragging(true);
    }
    if (dragStartRef.current.moved) {
      setRotY(dragStartRef.current.rotY + dx * 0.6);
      setRotX(Math.max(-45, Math.min(45, dragStartRef.current.rotX - dy * 0.42)));
    }
  };

  const handleStagePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStartRef.current) return;
    const { moved: wasDrag, hitCase } = dragStartRef.current;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    dragStartRef.current = null;
    setDragging(false);

    if (!wasDrag) {
      if (hitCase) toggleOpenCase();
    } else {
      // Silently normalize multi-turn angles so parking back to spine always takes the shortest turn
      setInstantAngle(true);
      setRotY((cur) => normalizeDeg(cur));
      requestAnimationFrame(() => setInstantAngle(false));
    }
  };

  const snapShowcaseTo = (targetY: number, targetX = -5, closeFirst = false) => {
    setInstantAngle(false);
    setRackTransitionMs(460);
    if (closeFirst) setIsOpen(false);
    setRotY((current) => shortestAngle(current, targetY));
    setRotX(targetX);
  };

  // Chunk movies into responsive shelf tiers inside the right column
  const perRow = useMemo(() => {
    const usable = Math.max(180, shelfWidth - 46);
    const slotW = DVD_SPINE_W + 3;
    return Math.max(5, Math.floor(usable / slotW));
  }, [shelfWidth]);

  const rows = useMemo(() => {
    const out: MovieSummary[][] = [];
    for (let i = 0; i < movies.length; i += perRow) {
      out.push(movies.slice(i, i + perRow));
    }
    return out;
  }, [movies, perRow]);

  // Visible persistent 3D rack window [-3 .. +3] (2 visible spines per side + 1 entry/exit buffer)
  const rackWindow = useMemo(() => {
    if (movies.length === 0) return [];
    const start = Math.max(0, safeDisplayIndex - 3);
    const end = Math.min(movies.length - 1, safeDisplayIndex + 3);
    const items: { movie: MovieSummary; index: number; offset: number }[] = [];
    for (let i = start; i <= end; i++) {
      items.push({ movie: movies[i], index: i, offset: i - safeDisplayIndex });
    }
    return items;
  }, [movies, safeDisplayIndex]);

  const displayedOverride = useMovieCaseOverride(displayedMovie?.id ?? '');

  if (movies.length === 0 || !displayedMovie) {
    return (
      <div className="empty-state">
        <Film size={36} color="var(--text-muted)" />
        <h3>{emptyMessage}</h3>
      </div>
    );
  }

  const displayedImageUrl = getMovieWrapImageUrl(displayedMovie);
  const displayedShellColor = resolveShellColor(shellMode, displayedMovie.is4k);
  const baseDvdHeight = Math.max(
    248,
    Math.min(342, Math.round((viewportH - stickyExtraTop - 305) * 0.84)),
  );

  // Physical rack geometry: hug far left & far right edges with 2 equal-height pure-spine discs per side
  const centerHalfW = Math.round(baseDvdHeight * 0.703 * 0.5);
  const sideScale = 0.78;
  const rawSpineW = Math.max(22, Math.round(baseDvdHeight * 0.082));
  const scaledSpineW = Math.round(rawSpineW * sideScale);
  const spineGap = 6;
  const edgePad = 12;
  const outerX = Math.max(
    centerHalfW + 56 + scaledSpineW + spineGap,
    Math.round(rackStageWidth * 0.5 - edgePad - scaledSpineW * 0.5),
  );
  const innerX = outerX - scaledSpineW - spineGap;
  const stageMinH = Math.max(354, baseDvdHeight + 96);
  const displayedTitle = displayedMovie.titleZh || displayedMovie.title;

  return (
    <div className="bookshelf-root">
      {/* Global Shelf Controls Bar */}
      <div className="bookshelf-topbar">
        <div className="bookshelf-topbar-left">
          <span className="bookshelf-summary">
            本页上架 <strong className="mono">{movies.length}</strong> 张实体碟片 · 共{' '}
            <strong className="mono">{rows.length}</strong> 层书架
          </span>
          <span className="bookshelf-shortcut-hint hide-mobile">
            点两侧盒脊翻阅 · 点主盒开合 · 拖拽 360° 旋转 · <kbd>←</kbd> <kbd>→</kbd> 切换
          </span>
        </div>

        <div className="bookshelf-shell-bar" role="radiogroup" aria-label="整架盒壳颜色">
          <span className="bookshelf-shell-bar-label">盒壳</span>
          {SHELF_SHELL_MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              role="radio"
              aria-checked={shellMode === m.id}
              className={`bookshelf-shell-pill ${shellMode === m.id ? 'active' : ''}`}
              title={m.label}
              onClick={() => handleChangeShellMode(m.id)}
            >
              <span className={`bookshelf-shell-dot is-${m.id}`} aria-hidden="true" />
              <span>{m.shortLabel}</span>
            </button>
          ))}
        </div>
      </div>

      {/* 1:1 Left Preview / Right Bookshelf Split */}
      <div className="bookshelf-split">
        {/* Left: Sticky Architectural Studio Rack Stage */}
        <section
          className="bookshelf-showcase"
          style={{ top: `calc(var(--titlebar-height) + ${stickyExtraTop + 16}px)` }}
          aria-label="手中展台"
        >
          {/* Studio Spotlight Wall + Tactile Display Plinth */}
          <div className="bookshelf-studio-bg" aria-hidden="true">
            <div className="bookshelf-studio-spotlight" />
            <div className="bookshelf-studio-plinth" />
          </div>

          <div className="bookshelf-showcase-inner">
            <div className="bookshelf-showcase-head">
              <div className="bookshelf-showcase-head-left">
                <span className="bookshelf-code-pill mono">{displayedMovie.code}</span>
                {displayedMovie.is4k && <span className="badge badge-4k">4K</span>}
                {displayedMovie.hasSubtitle && <span className="badge badge-sub">中字</span>}
              </div>
              <span className="bookshelf-pager-count mono">
                {safeDisplayIndex + 1} / {movies.length}
              </span>
            </div>

            {/* Persistent Physical 3D Spine Rack: [Left 2 Spines] [Center Hero Case] [Right 2 Spines] */}
            <div
              ref={rackStageRef}
              className={`bookshelf-rack-stage ${isOpen ? 'is-center-open' : ''} ${dragging ? 'is-dragging' : ''}`}
              style={{ height: stageMinH }}
              onPointerDown={handleStagePointerDown}
              onPointerMove={handleStagePointerMove}
              onPointerUp={handleStagePointerUp}
              onPointerCancel={handleStagePointerUp}
            >
              {rackWindow.map(({ movie, index, offset }) => {
                const isCenter = offset === 0;
                const abs = Math.abs(offset);
                const dirSign = offset < 0 ? -1 : 1;
                const itemHeight = movie.is4k
                  ? Math.round(baseDvdHeight * BLURAY_HEIGHT_RATIO)
                  : baseDvdHeight;
                const itemW = Math.round(itemHeight * 0.703);

                // Slot position: center hero elevated; 2 equal-height spines hug far left & far right edges
                const openSpread = isOpen ? 10 : 0;
                const baseSideX = abs === 1 ? innerX : abs === 2 ? outerX : outerX + scaledSpineW + spineGap;
                const tx = isCenter ? 0 : dirSign * (baseSideX + openSpread);
                const ty = isCenter ? -16 : 14;
                const scale = isCenter ? 1 : sideScale;
                const opacity = isCenter
                  ? 1
                  : abs >= 3
                    ? 0
                    : isOpen
                      ? 0.28
                      : 0.88;
                const zIndex = isCenter ? 30 : 20 - abs;

                // Each slot owns its own centered 3D perspective, so rotY=90° & rotX=0° renders 100% pure spine only!
                const itemRotX = isCenter ? rotX : 0;
                const itemRotY = isCenter ? rotY : 90;
                const hitWidth = isCenter ? itemW + 24 : rawSpineW + 4;

                return (
                  <div
                    key={movie.id}
                    className={[
                      'bookshelf-rack-slot',
                      isCenter ? 'is-center' : 'is-side',
                      isCenter && dragging ? 'is-dragging' : '',
                      abs >= 3 ? 'is-buffer' : '',
                    ]
                      .filter(Boolean)
                      .join(' ')}
                    style={{
                      width: hitWidth,
                      height: itemHeight + 34,
                      marginLeft: -hitWidth / 2,
                      zIndex,
                      opacity,
                      transform: `translate3d(${tx}px, ${ty}px, 0px) scale(${scale})`,
                      transitionDuration: `${rackTransitionMs}ms`,
                    }}
                    role="button"
                    tabIndex={abs <= 2 ? 0 : -1}
                    aria-label={
                      isCenter
                        ? `${movie.code}，${isOpen ? '点击合上包装盒' : '点击打开包装盒'}`
                        : `切换到 ${movie.code}`
                    }
                    title={
                      isCenter
                        ? isOpen
                          ? '点击合上包装盒 · 拖拽 360° 检视'
                          : '点击打开包装盒 · 拖拽 360° 旋转'
                        : `点击抽出 ${movie.code}`
                    }
                    onClick={!isCenter && abs <= 2 ? () => navigateToIndex(index, true) : undefined}
                    onKeyDown={
                      abs <= 2
                        ? (e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              if (isCenter) toggleOpenCase();
                              else navigateToIndex(index, true);
                            }
                          }
                        : undefined
                    }
                  >
                    {!isCenter && abs <= 2 && (
                      <span
                        className={`bookshelf-rack-side-code mono ${offset < 0 ? 'is-left' : 'is-right'}`}
                      >
                        {movie.code}
                      </span>
                    )}
                    <div className="bookshelf-rack-lift">
                      {(() => {
                        const movieOverride =
                          movie.id === displayedMovie.id
                            ? displayedOverride
                            : getMovieCaseOverride(movie.id);
                        return (
                          <DvdCase3D
                            movie={movie}
                            imageUrl={getMovieWrapImageUrl(movie)}
                            shellColor={resolveShellColor(shellMode, movie.is4k)}
                            height={itemHeight}
                            rotX={itemRotX}
                            rotY={itemRotY}
                            isOpen={isCenter && isOpen}
                            dragging={isCenter && (dragging || instantAngle)}
                            transitionMs={rackTransitionMs}
                            spinePct={movieOverride?.spinePct}
                            spineOffsetPct={movieOverride?.spineOffsetPct}
                            wrapMode={movieOverride?.wrapMode}
                            showShadow
                          />
                        );
                      })()}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Compact Angle Controls + Fixed-Height Title & Actions */}
            <div className="bookshelf-showcase-foot">
              <div className="bookshelf-stage-angles">
                <button
                  type="button"
                  className="bookshelf-angle-btn"
                  onClick={() => snapShowcaseTo(18, -6, true)}
                >
                  正面
                </button>
                <button
                  type="button"
                  className="bookshelf-angle-btn"
                  onClick={() => snapShowcaseTo(88, -2, true)}
                >
                  盒脊
                </button>
                <button
                  type="button"
                  className="bookshelf-angle-btn"
                  onClick={() => snapShowcaseTo(180, -4, true)}
                >
                  <FlipHorizontal2 size={12} />
                  封底
                </button>
                <button
                  type="button"
                  className={`bookshelf-angle-btn ${isOpen ? 'is-active' : ''}`}
                  onClick={toggleOpenCase}
                >
                  <BookOpen size={12} />
                  {isOpen ? '合盒' : '开盒'}
                </button>
                <button
                  type="button"
                  className="bookshelf-angle-btn is-accent"
                  onClick={() => setShowFullscreen3D(true)}
                  title="打开全屏 3D 检视与盒脊微调"
                >
                  <Maximize2 size={12} />
                  全屏 3D
                </button>
              </div>

              <h2 className="bookshelf-showcase-title" title={displayedTitle}>
                {displayedTitle}
              </h2>

              <div className="bookshelf-showcase-actions">
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => onQuickPlay(displayedMovie)}
                >
                  <Play size={15} fill="currentColor" />
                  {displayedMovie.driveOnline ? '立即播放' : '硬盘离线'}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => onOpenMovie(displayedMovie)}
                >
                  <Info size={15} />
                  查看详情
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* Right: Tall Multi-Tier Physical Bookshelf */}
        <div className="bookshelf-tiers" ref={tiersRef} role="region" aria-label="实体影碟书架">
          {rows.map((row, rowIdx) => {
            const isLastRow = rowIdx === rows.length - 1;
            const hasLeaningSpace = isLastRow && row.length >= 2 && row.length <= perRow - 2;
            const hasDoubleLean = isLastRow && row.length >= 3 && row.length <= perRow - 3;

            return (
              <div key={rowIdx} className="bookshelf-tier">
                <div className="bookshelf-tier-alcove">
                  <div className="bookshelf-tier-bg" aria-hidden="true">
                    <div className="bookshelf-tier-led" />
                  </div>

                  <div className="bookshelf-row">
                    {row.map((movie, colIdx) => {
                      let leanLevel: 0 | 1 | 2 = 0;
                      if (hasLeaningSpace && colIdx === row.length - 1) leanLevel = 2;
                      else if (hasDoubleLean && colIdx === row.length - 2) leanLevel = 1;

                      const tooltipAlign: 'center' | 'left' | 'right' =
                        colIdx <= 1 ? 'left' : colIdx >= perRow - 2 ? 'right' : 'center';

                      return (
                        <ShelfSpine
                          key={movie.id}
                          movie={movie}
                          shellColor={resolveShellColor(shellMode, movie.is4k)}
                          selected={movie.id === selectedId}
                          leanLevel={leanLevel}
                          tooltipAlign={tooltipAlign}
                          observeEl={observeEl}
                          registerSpineRef={registerSpineRef}
                          onSelect={handleSelectMovieFromShelf}
                          onOpenDetail={onOpenMovie}
                        />
                      );
                    })}
                  </div>
                </div>

                <div className="bookshelf-plank" aria-hidden="true">
                  <div className="bookshelf-plank-top" />
                  <div className="bookshelf-plank-face" />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <AnimatePresence>
        {showFullscreen3D && (
          <DvdCase3DModal
            movie={displayedMovie}
            imageUrl={displayedImageUrl}
            initialShellColor={displayedShellColor}
            onClose={() => setShowFullscreen3D(false)}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
