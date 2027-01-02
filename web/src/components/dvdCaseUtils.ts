import { useEffect, useState } from 'react';
import type { MovieSummary } from '../types';
import { mediaUrl } from '../api/client';

export type CaseShellColor = 'white' | 'black' | 'clear' | 'bluray';
export type ShelfShellMode = 'auto' | CaseShellColor;
export type WrapMode = 'auto' | 'wrap' | 'single';

export interface MovieCaseOverride {
  wrapMode?: WrapMode;
  spinePct?: number;
  spineOffsetPct?: number;
}

const OVERRIDES_STORAGE_KEY = 'jav_shelf_dvd_case_overrides';
const overrideListeners = new Set<() => void>();
let overridesCache: Record<string, MovieCaseOverride> | null = null;

function loadOverrides(): Record<string, MovieCaseOverride> {
  if (overridesCache) return overridesCache;
  try {
    const raw = localStorage.getItem(OVERRIDES_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        overridesCache = parsed as Record<string, MovieCaseOverride>;
        return overridesCache;
      }
    }
  } catch {
    // ignore
  }
  overridesCache = {};
  return overridesCache;
}

export function getMovieCaseOverride(movieId: string): MovieCaseOverride | undefined {
  return loadOverrides()[movieId];
}

export function setMovieCaseOverride(movieId: string, next: MovieCaseOverride | null): void {
  const map = { ...loadOverrides() };
  if (
    !next ||
    ((!next.wrapMode || next.wrapMode === 'auto') &&
      (next.spinePct == null || Math.abs(next.spinePct - DEFAULT_SPINE_PCT) < 0.01) &&
      (next.spineOffsetPct == null || Math.abs(next.spineOffsetPct) < 0.01))
  ) {
    delete map[movieId];
  } else {
    map[movieId] = next;
  }
  overridesCache = map;
  try {
    localStorage.setItem(OVERRIDES_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore
  }
  for (const fn of overrideListeners) fn();
}

export function useMovieCaseOverride(movieId: string): MovieCaseOverride | undefined {
  const [val, setVal] = useState<MovieCaseOverride | undefined>(() => getMovieCaseOverride(movieId));

  useEffect(() => {
    setVal(getMovieCaseOverride(movieId));
    const onChange = () => setVal(getMovieCaseOverride(movieId));
    overrideListeners.add(onChange);
    return () => {
      overrideListeners.delete(onChange);
    };
  }, [movieId]);

  return val;
}

export const CASE_SHELLS: { id: CaseShellColor; label: string }[] = [
  { id: 'white', label: '日系白' },
  { id: 'black', label: '经典黑' },
  { id: 'clear', label: '半透磨砂' },
  { id: 'bluray', label: '蓝光蓝' },
];

export const SHELF_SHELL_MODES: { id: ShelfShellMode; label: string; shortLabel: string }[] = [
  { id: 'auto', label: '自动（4K 蓝光蓝 + 普通日系白）', shortLabel: '自动' },
  { id: 'white', label: '全部日系白盒', shortLabel: '全白' },
  { id: 'black', label: '全部经典黑盒', shortLabel: '全黑' },
  { id: 'clear', label: '全部半透磨砂', shortLabel: '全磨砂' },
  { id: 'bluray', label: '全部蓝光蓝盒', shortLabel: '全蓝光' },
];

export const DEFAULT_SPINE_PCT = 5.4; // Standard Japanese DVD wrap: ~47.3% back | 5.4% spine | 47.3% front
export const PAPER_PAD_Y = 5; // Matches .dvd3d-front / .dvd3d-spine / .dvd3d-back vertical plastic rim
export const OPEN_LID_DEG = -152; // Natural open-book clamshell angle
export const OPEN_SYMMETRIC_ROT_Y = -14; // Exact bisector where both open wings face the viewer symmetrically
export const BLURAY_HEIGHT_RATIO = 0.888; // Real Blu-ray 170mm vs DVD 191mm

export interface ImageDims {
  w: number;
  h: number;
}

const imageDimCache = new Map<string, ImageDims | null>();
const inflightProbes = new Map<string, Promise<ImageDims | null>>();

export function getCachedImageDimensions(url: string | null): ImageDims | null | undefined {
  if (!url) return null;
  return imageDimCache.get(url);
}

export function probeImageDimensions(url: string): Promise<ImageDims | null> {
  if (imageDimCache.has(url)) {
    return Promise.resolve(imageDimCache.get(url) ?? null);
  }
  const existing = inflightProbes.get(url);
  if (existing) return existing;

  const promise = new Promise<ImageDims | null>((resolve) => {
    const img = new Image();
    img.onload = () => {
      const dims =
        img.naturalWidth > 0 && img.naturalHeight > 0
          ? { w: img.naturalWidth, h: img.naturalHeight }
          : null;
      imageDimCache.set(url, dims);
      inflightProbes.delete(url);
      resolve(dims);
    };
    img.onerror = () => {
      imageDimCache.set(url, null);
      inflightProbes.delete(url);
      resolve(null);
    };
    img.src = url;
  });

  inflightProbes.set(url, promise);
  return promise;
}

export function useImageDimensions(url: string | null, enabled = true): ImageDims | null {
  const [dims, setDims] = useState<ImageDims | null>(() => {
    if (!url) return null;
    return imageDimCache.get(url) ?? null;
  });

  useEffect(() => {
    if (!url) {
      setDims(null);
      return;
    }
    if (imageDimCache.has(url)) {
      setDims(imageDimCache.get(url) ?? null);
      return;
    }
    if (!enabled) return;

    let alive = true;
    void probeImageDimensions(url).then((result) => {
      if (alive) setDims(result);
    });
    return () => {
      alive = false;
    };
  }, [url, enabled]);

  return dims;
}

export function isFullWrapAspect(dims: ImageDims | null): boolean {
  if (!dims || dims.h <= 0) return false;
  const aspect = dims.w / dims.h;
  return aspect >= 1.32 && aspect <= 1.68;
}

export function resolveShellColor(mode: ShelfShellMode, is4k: boolean): CaseShellColor {
  if (mode === 'auto') return is4k ? 'bluray' : 'white';
  return mode;
}

export function getMovieWrapImageUrl(movie: MovieSummary): string | null {
  return mediaUrl(movie.fanartPath || movie.posterPath);
}
