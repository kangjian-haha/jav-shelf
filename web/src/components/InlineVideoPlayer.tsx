import { useCallback, useEffect, useMemo, useRef, useState, type TouchEvent as ReactTouchEvent } from 'react';
import {
  Copy,
  ExternalLink,
  FastForward,
  Maximize,
  Minimize,
  MoreHorizontal,
  PictureInPicture2,
  Rewind,
  RotateCcw,
  RotateCw,
  SlidersHorizontal,
  Subtitles,
  Wrench,
} from 'lucide-react';
import { api } from '../api/client';
import type { MovieFileRecord, MovieSummary, SubtitleTrack } from '../types';
import { getActiveVttCues, parseWebVtt, type ParsedVttCue } from '../utils/vttParser';

interface InlineVideoPlayerProps {
  movie: MovieSummary;
  activeFile: MovieFileRecord;
  initialSubtitles?: SubtitleTrack[];
  absoluteStreamUrl: string;
  onCopyStreamUrl: () => void;
  onUpdated: (movie: MovieSummary, progressOnly?: boolean) => void;
  onNotify: (msg: string) => void;
}

type SubtitleSize = 'sm' | 'md' | 'lg';
type SubtitleBg = 'glass' | 'shadow' | 'solid';
type SubtitlePosition = 'low' | 'mid' | 'high';

interface SubtitlePrefs {
  size: SubtitleSize;
  bg: SubtitleBg;
  position: SubtitlePosition;
  bilingualStyle: boolean;
  preferredLang: string | null;
}

interface WebkitHTMLVideoElement extends HTMLVideoElement {
  webkitEnterFullscreen?: () => void;
  webkitExitFullscreen?: () => void;
  webkitDisplayingFullscreen?: boolean;
  webkitSupportsPresentationMode?: (mode: string) => boolean;
  webkitSetPresentationMode?: (mode: string) => void;
  webkitPresentationMode?: string;
}

interface SeekHudState {
  dir: 'back' | 'forward';
  seconds: number;
  nonce: number;
}

const SPEED_OPTIONS = [0.75, 1, 1.25, 1.5, 2];
const SUBTITLE_PREFS_KEY = 'jav_shelf_subtitle_prefs';
const NATIVE_CONTROLS_GUARD_PX = 54;
const LONG_PRESS_DELAY_MS = 360;
const DOUBLE_TAP_WINDOW_MS = 280;

const DEFAULT_SUBTITLE_PREFS: SubtitlePrefs = {
  size: 'md',
  bg: 'glass',
  position: 'mid',
  bilingualStyle: true,
  preferredLang: null,
};

function loadSubtitlePrefs(): SubtitlePrefs {
  try {
    const raw = window.localStorage.getItem(SUBTITLE_PREFS_KEY);
    if (!raw) return DEFAULT_SUBTITLE_PREFS;
    const parsed = JSON.parse(raw) as Partial<SubtitlePrefs>;
    return {
      size: parsed.size === 'sm' || parsed.size === 'md' || parsed.size === 'lg' ? parsed.size : 'md',
      bg: parsed.bg === 'glass' || parsed.bg === 'shadow' || parsed.bg === 'solid' ? parsed.bg : 'glass',
      position: parsed.position === 'low' || parsed.position === 'mid' || parsed.position === 'high' ? parsed.position : 'mid',
      bilingualStyle: typeof parsed.bilingualStyle === 'boolean' ? parsed.bilingualStyle : true,
      preferredLang: typeof parsed.preferredLang === 'string' ? parsed.preferredLang : null,
    };
  } catch {
    return DEFAULT_SUBTITLE_PREFS;
  }
}

function saveSubtitlePrefs(prefs: SubtitlePrefs): void {
  try {
    window.localStorage.setItem(SUBTITLE_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // ignore quota / private mode errors
  }
}

function formatClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  return `${m}:${String(r).padStart(2, '0')}`;
}

function formatOffset(sec: number): string {
  if (Math.abs(sec) < 0.05) return '0.0s';
  const sign = sec > 0 ? '+' : '';
  return `${sign}${sec.toFixed(1)}s`;
}

export function InlineVideoPlayer({
  movie,
  activeFile,
  initialSubtitles,
  absoluteStreamUrl,
  onCopyStreamUrl,
  onUpdated,
  onNotify,
}: InlineVideoPlayerProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<WebkitHTMLVideoElement | null>(null);
  const lastReportAtRef = useRef(0);
  const restoredForFileRef = useRef<string | null>(null);
  const boostActiveRef = useRef(false);
  const preBoostSpeedRef = useRef(1);
  const nativeCueBaseTimesRef = useRef<WeakMap<TextTrackCue, { start: number; end: number }>>(new WeakMap());

  // Touch gesture tracking refs
  const longPressTimerRef = useRef<number | null>(null);
  const touchStartPosRef = useRef<{ x: number; y: number } | null>(null);
  const touchLongPressTriggeredRef = useRef(false);
  const lastTapRef = useRef<{ time: number; x: number; y: number } | null>(null);
  const seekHudTimerRef = useRef<number | null>(null);

  const [useRemux, setUseRemux] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [rotation, setRotation] = useState<0 | 90 | 180 | 270>(0);
  const [boostActive, setBoostActive] = useState(false);
  const [seekHud, setSeekHud] = useState<SeekHudState | null>(null);
  const [canPiP, setCanPiP] = useState(() =>
    typeof document !== 'undefined' && Boolean(document.pictureInPictureEnabled),
  );

  const [subtitles, setSubtitles] = useState<SubtitleTrack[]>([]);
  const [activeSubIndex, setActiveSubIndex] = useState<number | null>(null);
  const [subPrefs, setSubPrefs] = useState<SubtitlePrefs>(() => loadSubtitlePrefs());
  const [showSubSettings, setShowSubSettings] = useState(false);
  const [showMorePanel, setShowMorePanel] = useState(false);
  const [subOffsetSec, setSubOffsetSec] = useState(0);
  const [parsedCues, setParsedCues] = useState<ParsedVttCue[]>([]);
  const [activeCues, setActiveCues] = useState<ParsedVttCue[]>([]);
  const [isPlaying, setIsPlaying] = useState(false);

  // Fullscreen states:
  // - isStageFullscreen: our .web-player-stage is fullscreen (custom overlay stays visible)
  // - isNativeVideoFullscreen: iOS AVPlayer or native <video> fullscreen (fallback to native <track>)
  const [isStageFullscreen, setIsStageFullscreen] = useState(false);
  const [isNativeVideoFullscreen, setIsNativeVideoFullscreen] = useState(false);

  const streamUrl = useRemux
    ? `/api/stream/${activeFile.id}/remux`
    : `/api/stream/${activeFile.id}`;

  const activeSubtitle = activeSubIndex !== null ? subtitles[activeSubIndex] ?? null : null;

  const updateSubPrefs = useCallback((patch: Partial<SubtitlePrefs>) => {
    setSubPrefs((prev) => {
      const next = { ...prev, ...patch };
      saveSubtitlePrefs(next);
      return next;
    });
  }, []);

  // Detect standard or iOS WebKit Picture-in-Picture support
  const refreshPiPSupport = useCallback(() => {
    const video = videoRef.current;
    const stdSupported = typeof document !== 'undefined' && Boolean(document.pictureInPictureEnabled);
    const webkitSupported = Boolean(
      video &&
        typeof video.webkitSupportsPresentationMode === 'function' &&
        video.webkitSupportsPresentationMode('picture-in-picture'),
    );
    setCanPiP(stdSupported || webkitSupported);
  }, []);

  useEffect(() => {
    refreshPiPSupport();
  }, [refreshPiPSupport, streamUrl]);

  // Cleanup gesture timers on unmount
  useEffect(() => {
    return () => {
      if (longPressTimerRef.current !== null) window.clearTimeout(longPressTimerRef.current);
      if (seekHudTimerRef.current !== null) window.clearTimeout(seekHudTimerRef.current);
    };
  }, []);

  // Load external subtitles discovered alongside video file, respecting saved language preference
  useEffect(() => {
    const applyTracks = (tracks: SubtitleTrack[]) => {
      setSubtitles(tracks);
      if (tracks.length === 0) {
        setActiveSubIndex(null);
        return;
      }
      const savedLang = loadSubtitlePrefs().preferredLang;
      if (savedLang === 'off') {
        setActiveSubIndex(null);
        return;
      }
      if (savedLang) {
        const matchedIdx = tracks.findIndex((t) => t.lang === savedLang);
        if (matchedIdx >= 0) {
          setActiveSubIndex(matchedIdx);
          return;
        }
      }
      setActiveSubIndex(0);
    };

    setSubOffsetSec(0);
    if (initialSubtitles !== undefined) {
      applyTracks(initialSubtitles);
      return;
    }

    let alive = true;
    api
      .getFileSubtitles(activeFile.id)
      .then((res) => {
        if (alive) applyTracks(res.tracks);
      })
      .catch(() => {
        if (alive) {
          setSubtitles([]);
          setActiveSubIndex(null);
        }
      });
    return () => {
      alive = false;
    };
  }, [activeFile.id, initialSubtitles]);

  // Fetch and parse active VTT subtitle for custom overlay rendering
  useEffect(() => {
    if (activeSubIndex === null || !subtitles[activeSubIndex]) {
      setParsedCues([]);
      return;
    }
    const track = subtitles[activeSubIndex];
    const controller = new AbortController();
    fetch(track.url, { signal: controller.signal })
      .then((r) => (r.ok ? r.text() : Promise.reject(new Error('subtitle fetch failed'))))
      .then((vttText) => {
        if (!controller.signal.aborted) {
          setParsedCues(parseWebVtt(vttText));
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setParsedCues([]);
        }
      });
    return () => controller.abort();
  }, [activeSubIndex, subtitles]);

  // Track both stage fullscreen (Android/Desktop) and native video fullscreen (iOS Safari / native button)
  useEffect(() => {
    const video = videoRef.current;

    const handleDocFullscreenChange = () => {
      const fsEl = document.fullscreenElement;
      setIsStageFullscreen(Boolean(stageRef.current && fsEl === stageRef.current));
      setIsNativeVideoFullscreen(Boolean(video && fsEl === video));
    };

    const handleWebkitBeginFullscreen = () => {
      setIsNativeVideoFullscreen(true);
    };

    const handleWebkitEndFullscreen = () => {
      setIsNativeVideoFullscreen(false);
    };

    document.addEventListener('fullscreenchange', handleDocFullscreenChange);
    document.addEventListener('webkitfullscreenchange', handleDocFullscreenChange);
    video?.addEventListener('webkitbeginfullscreen', handleWebkitBeginFullscreen);
    video?.addEventListener('webkitendfullscreen', handleWebkitEndFullscreen);

    return () => {
      document.removeEventListener('fullscreenchange', handleDocFullscreenChange);
      document.removeEventListener('webkitfullscreenchange', handleDocFullscreenChange);
      video?.removeEventListener('webkitbeginfullscreen', handleWebkitBeginFullscreen);
      video?.removeEventListener('webkitendfullscreen', handleWebkitEndFullscreen);
    };
  }, [streamUrl]);

  // Sync HTML5 textTracks:
  // - Disabled during normal inline & stage-fullscreen playback (custom overlay renders instead)
  // - Enabled automatically when entering iOS/native <video> fullscreen so subtitles never disappear
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    const applyTracks = () => {
      for (let i = 0; i < video.textTracks.length; i++) {
        const track = video.textTracks[i];
        const shouldShowNative = isNativeVideoFullscreen && activeSubIndex === i;
        track.mode = shouldShowNative ? 'showing' : 'disabled';

        if (shouldShowNative && track.cues) {
          for (let j = 0; j < track.cues.length; j++) {
            const cue = track.cues[j];
            let base = nativeCueBaseTimesRef.current.get(cue);
            if (!base) {
              base = { start: cue.startTime, end: cue.endTime };
              nativeCueBaseTimesRef.current.set(cue, base);
            }
            const nextStart = Math.max(0, base.start + subOffsetSec);
            const nextEnd = Math.max(nextStart + 0.05, base.end + subOffsetSec);
            if (Math.abs(cue.startTime - nextStart) > 0.01) cue.startTime = nextStart;
            if (Math.abs(cue.endTime - nextEnd) > 0.01) cue.endTime = nextEnd;
          }
        }
      }
    };

    applyTracks();
    const t = window.setTimeout(applyTracks, 160);
    return () => window.clearTimeout(t);
  }, [activeSubIndex, subtitles, streamUrl, isNativeVideoFullscreen, subOffsetSec]);

  const syncActiveCues = useCallback(
    (timeSec: number) => {
      const next =
        activeSubIndex === null || isNativeVideoFullscreen || parsedCues.length === 0
          ? []
          : getActiveVttCues(parsedCues, timeSec - subOffsetSec);
      setActiveCues((prev) =>
        prev.length === next.length && prev.every((cue, idx) => cue === next[idx]) ? prev : next,
      );
    },
    [activeSubIndex, isNativeVideoFullscreen, parsedCues, subOffsetSec],
  );

  // Re-sync active cues immediately when subtitle track, offset, or fullscreen mode changes
  useEffect(() => {
    const t = videoRef.current?.currentTime;
    syncActiveCues(typeof t === 'number' && Number.isFinite(t) ? t : 0);
  }, [syncActiveCues]);

  // High-frequency time sync while playing for crisp custom subtitle transitions (~100ms),
  // bailing out without re-rendering when the visible cue list hasn't changed.
  useEffect(() => {
    if (!isPlaying || activeSubIndex === null || isNativeVideoFullscreen || parsedCues.length === 0) {
      return;
    }
    const timer = window.setInterval(() => {
      const v = videoRef.current;
      if (v && Number.isFinite(v.currentTime)) {
        syncActiveCues(v.currentTime);
      }
    }, 100);
    return () => window.clearInterval(timer);
  }, [isPlaying, activeSubIndex, isNativeVideoFullscreen, parsedCues.length, syncActiveCues]);

  // Sync playbackRate
  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.playbackRate = boostActive ? 2 : playbackRate;
    }
  }, [playbackRate, boostActive]);

  // Hold ArrowRight for temporary 2x fast-forward (desktop keyboard)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      if (e.key === 'ArrowRight' && e.repeat && !boostActiveRef.current) {
        boostActiveRef.current = true;
        preBoostSpeedRef.current = playbackRate;
        setBoostActive(true);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight' && boostActiveRef.current) {
        boostActiveRef.current = false;
        setBoostActive(false);
        if (videoRef.current) videoRef.current.playbackRate = preBoostSpeedRef.current;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [playbackRate]);

  // Mobile touch gestures: long-press 2x speed, double-tap left/right +/-10s
  const showSeekHud = useCallback((dir: 'back' | 'forward', seconds: number) => {
    setSeekHud({ dir, seconds, nonce: Date.now() });
    if (seekHudTimerRef.current !== null) window.clearTimeout(seekHudTimerRef.current);
    seekHudTimerRef.current = window.setTimeout(() => {
      setSeekHud(null);
    }, 650);
  }, []);

  const clearLongPressTimer = useCallback(() => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  }, []);

  const endTouchBoost = useCallback(() => {
    if (touchLongPressTriggeredRef.current) {
      touchLongPressTriggeredRef.current = false;
      boostActiveRef.current = false;
      setBoostActive(false);
      if (videoRef.current) {
        videoRef.current.playbackRate = preBoostSpeedRef.current;
      }
    }
  }, []);

  const handleStageTouchStart = (e: ReactTouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 1) {
      clearLongPressTimer();
      endTouchBoost();
      touchStartPosRef.current = null;
      return;
    }
    const stage = stageRef.current;
    const touch = e.touches[0];
    if (!stage || !touch) return;

    const rect = stage.getBoundingClientRect();
    // Ignore touches in the bottom native controls bar so seeking/buttons are never interfered with
    if (rect.bottom - touch.clientY < NATIVE_CONTROLS_GUARD_PX) {
      touchStartPosRef.current = null;
      return;
    }

    touchStartPosRef.current = { x: touch.clientX, y: touch.clientY };
    touchLongPressTriggeredRef.current = false;
    clearLongPressTimer();

    longPressTimerRef.current = window.setTimeout(() => {
      touchLongPressTriggeredRef.current = true;
      boostActiveRef.current = true;
      preBoostSpeedRef.current = playbackRate;
      setBoostActive(true);
    }, LONG_PRESS_DELAY_MS);
  };

  const handleStageTouchMove = (e: ReactTouchEvent<HTMLDivElement>) => {
    const start = touchStartPosRef.current;
    const touch = e.touches[0];
    if (!start || !touch) return;
    const dist = Math.hypot(touch.clientX - start.x, touch.clientY - start.y);
    if (dist > 14 && !touchLongPressTriggeredRef.current) {
      clearLongPressTimer();
      touchStartPosRef.current = null;
    }
  };

  const handleStageTouchEnd = (e: ReactTouchEvent<HTMLDivElement>) => {
    clearLongPressTimer();
    if (touchLongPressTriggeredRef.current) {
      endTouchBoost();
      touchStartPosRef.current = null;
      e.preventDefault();
      return;
    }

    const start = touchStartPosRef.current;
    touchStartPosRef.current = null;
    if (!start) return;

    const stage = stageRef.current;
    const video = videoRef.current;
    const touch = e.changedTouches[0];
    if (!stage || !video || !touch) return;

    const now = Date.now();
    const prev = lastTapRef.current;
    if (
      prev &&
      now - prev.time <= DOUBLE_TAP_WINDOW_MS &&
      Math.hypot(touch.clientX - prev.x, touch.clientY - prev.y) < 68
    ) {
      lastTapRef.current = null;
      const rect = stage.getBoundingClientRect();
      const ratioX = (touch.clientX - rect.left) / Math.max(rect.width, 1);
      const duration = Number.isFinite(video.duration) ? video.duration : Infinity;

      if (ratioX < 0.4) {
        const next = Math.max(0, video.currentTime - 10);
        video.currentTime = next;
        syncActiveCues(next);
        showSeekHud('back', 10);
        e.preventDefault();
      } else if (ratioX > 0.6) {
        const next = Math.min(duration, video.currentTime + 10);
        video.currentTime = next;
        syncActiveCues(next);
        showSeekHud('forward', 10);
        e.preventDefault();
      } else {
        if (video.paused) void video.play().catch(() => {});
        else video.pause();
        e.preventDefault();
      }
      return;
    }

    lastTapRef.current = { time: now, x: touch.clientX, y: touch.clientY };
  };

  const handleStageTouchCancel = () => {
    clearLongPressTimer();
    endTouchBoost();
    touchStartPosRef.current = null;
  };

  const reportProgress = useCallback(
    (force = false, video = videoRef.current) => {
      if (!video) return;
      const now = Date.now();
      if (!force && now - lastReportAtRef.current < 5000) return;
      const pos = video.currentTime;
      const dur = Number.isFinite(video.duration) ? video.duration : activeFile.durationSec ?? undefined;
      if (!Number.isFinite(pos) || pos < 2) return;
      lastReportAtRef.current = now;
      api
        .updateMovieProgress(movie.id, { fileId: activeFile.id, positionSec: pos, durationSec: dur })
        .then((res) => onUpdated(res.movie, !force))
        .catch(() => {});
    },
    [movie.id, activeFile.id, activeFile.durationSec, onUpdated],
  );

  // Keep the outgoing element: on file change the ref already points at the next video.
  useEffect(() => {
    const video = videoRef.current;
    lastReportAtRef.current = 0;
    return () => {
      reportProgress(true, video);
    };
  }, [reportProgress, streamUrl]);

  const handleLoadedMetadata = () => {
    const video = videoRef.current;
    if (!video) return;
    refreshPiPSupport();
    video.playbackRate = playbackRate;
    const saved = activeFile.resumeSec ?? 0;
    if (saved > 5 && restoredForFileRef.current !== activeFile.id) {
      restoredForFileRef.current = activeFile.id;
      if (!Number.isFinite(video.duration) || saved < video.duration - 10) {
        video.currentTime = saved;
        syncActiveCues(saved);
        onNotify(`已从上次位置 ${formatClock(saved)} 自动续播`);
      }
    }
  };

  const handleRestartFromBeginning = () => {
    if (videoRef.current) {
      videoRef.current.currentTime = 0;
      syncActiveCues(0);
      void videoRef.current.play().catch(() => {});
    }
    void api
      .updateMovieProgress(movie.id, { fileId: activeFile.id, positionSec: 0 })
      .then((res) => onUpdated(res.movie))
      .catch(() => {});
  };

  const handleTogglePiP = async () => {
    const video = videoRef.current;
    if (!video) return;
    try {
      if (document.pictureInPictureEnabled) {
        if (document.pictureInPictureElement) {
          await document.exitPictureInPicture();
        } else {
          await video.requestPictureInPicture();
        }
        return;
      }
      if (
        typeof video.webkitSupportsPresentationMode === 'function' &&
        typeof video.webkitSetPresentationMode === 'function' &&
        video.webkitSupportsPresentationMode('picture-in-picture')
      ) {
        const nextMode =
          video.webkitPresentationMode === 'picture-in-picture' ? 'inline' : 'picture-in-picture';
        video.webkitSetPresentationMode(nextMode);
        return;
      }
      onNotify('当前浏览器不支持画中画');
    } catch {
      onNotify('开启画中画失败');
    }
  };

  const handleToggleFullscreen = async () => {
    const stage = stageRef.current;
    const video = videoRef.current;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
        return;
      }
      if (stage && typeof stage.requestFullscreen === 'function') {
        await stage.requestFullscreen();
        return;
      }
      if (video && typeof video.webkitEnterFullscreen === 'function') {
        video.webkitEnterFullscreen();
        return;
      }
      onNotify('当前浏览器不支持全屏');
    } catch {
      // Fallback to iOS native fullscreen if stage.requestFullscreen was rejected
      if (video && typeof video.webkitEnterFullscreen === 'function') {
        try {
          video.webkitEnterFullscreen();
          return;
        } catch {
          // ignore
        }
      }
      onNotify('进入全屏失败');
    }
  };

  const handleSelectSubtitle = (index: number | null) => {
    setActiveSubIndex(index);
    setSubOffsetSec(0);
    if (index === null) {
      updateSubPrefs({ preferredLang: 'off' });
    } else if (subtitles[index]) {
      updateSubPrefs({ preferredLang: subtitles[index].lang });
    }
  };

  const handleCopySubtitleUrl = async () => {
    if (!activeSubtitle || typeof window === 'undefined') return;
    const absSubUrl = `${window.location.origin}${activeSubtitle.url}`;
    try {
      await navigator.clipboard.writeText(absSubUrl);
      onNotify('已复制字幕直链，可在外部播放器加载');
    } catch {
      onNotify(absSubUrl);
    }
  };

  const adjustSubOffset = (delta: number) => {
    setSubOffsetSec((prev) => {
      const next = Math.round((prev + delta) * 10) / 10;
      return Math.max(-30, Math.min(30, next));
    });
  };

  const cycleRotation = () => {
    setRotation((r) => (((r + 90) % 360) as 0 | 90 | 180 | 270));
  };

  const cycleSpeed = () => {
    const idx = SPEED_OPTIONS.indexOf(playbackRate);
    const next = SPEED_OPTIONS[(idx + 1) % SPEED_OPTIONS.length];
    setPlaybackRate(next);
  };

  const isRotatedVertical = rotation === 90 || rotation === 270;

  return (
    <div className="web-player-box">
      <div
        ref={stageRef}
        className={`web-player-stage ${isStageFullscreen ? 'is-stage-fullscreen' : ''}`}
        onTouchStart={handleStageTouchStart}
        onTouchMove={handleStageTouchMove}
        onTouchEnd={handleStageTouchEnd}
        onTouchCancel={handleStageTouchCancel}
      >
        <video
          ref={videoRef}
          key={streamUrl}
          src={streamUrl}
          controls
          autoPlay
          playsInline
          crossOrigin="anonymous"
          onLoadedMetadata={handleLoadedMetadata}
          onPlay={() => setIsPlaying(true)}
          onPlaying={() => setIsPlaying(true)}
          onPause={(e) => {
            setIsPlaying(false);
            if (!e.currentTarget.ended) reportProgress(true);
          }}
          onEnded={() => {
            setIsPlaying(false);
            reportProgress(true);
          }}
          onSeeked={(e) => syncActiveCues(e.currentTarget.currentTime)}
          onTimeUpdate={(e) => {
            syncActiveCues(e.currentTarget.currentTime);
            reportProgress(false);
          }}
          style={{
            transform: rotation !== 0 ? `rotate(${rotation}deg) scale(${isRotatedVertical ? 0.62 : 1})` : undefined,
            transition: 'transform 0.24s cubic-bezier(0.22, 1, 0.36, 1)',
          }}
        >
          {subtitles.map((sub) => (
            <track
              key={sub.url}
              kind="subtitles"
              label={sub.label}
              srcLang={sub.lang}
              src={sub.url}
            />
          ))}
        </video>

        {activeCues.length > 0 && (
          <div
            className={`player-sub-overlay size-${subPrefs.size} bg-${subPrefs.bg} pos-${subPrefs.position}`}
            aria-live="off"
          >
            {activeCues.map((cue, cueIdx) => (
              <div key={`${cue.start}-${cueIdx}`} className="player-sub-cue">
                {cue.lines.map((line, lineIdx) => (
                  <span
                    key={lineIdx}
                    className={
                      subPrefs.bilingualStyle && cue.lines.length > 1 && lineIdx > 0
                        ? 'player-sub-line player-sub-line-secondary'
                        : 'player-sub-line'
                    }
                  >
                    {line}
                  </span>
                ))}
              </div>
            ))}
          </div>
        )}

        {boostActive && (
          <div className="player-boost-badge">
            <FastForward size={13} />
            2.0× 临时倍速中
          </div>
        )}

        {seekHud && (
          <div
            key={seekHud.nonce}
            className={`player-seek-hud ${seekHud.dir === 'back' ? 'is-left' : 'is-right'}`}
          >
            {seekHud.dir === 'back' ? <Rewind size={15} /> : <FastForward size={15} />}
            <span>{seekHud.dir === 'back' ? `-${seekHud.seconds}s` : `+${seekHud.seconds}s`}</span>
          </div>
        )}
      </div>

      {/* Slim Primary Controls Strip */}
      <div className="web-player-controls">
        <div className="player-controls-primary">
          <button
            type="button"
            className={`btn btn-sm ${playbackRate !== 1 ? 'btn-primary' : 'btn-secondary'}`}
            onClick={cycleSpeed}
            title="点击切换播放倍速（电脑长按 → 键 / 手机长按画面临时 2x）"
          >
            <FastForward size={12} />
            {playbackRate}x
          </button>

          <button
            type="button"
            className={`btn btn-sm ${useRemux ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setUseRemux((v) => !v)}
            title={`${activeFile.extension.toUpperCase()} 若无声或黑屏，可切换 FFmpeg 兼容流`}
          >
            <Wrench size={12} />
            {useRemux ? '兼容流中' : '兼容流'}
          </button>

          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => void handleToggleFullscreen()}
            title="全屏播放（Android / 桌面端保留自定义字幕样式）"
          >
            {isStageFullscreen ? <Minimize size={12} /> : <Maximize size={12} />}
            {isStageFullscreen ? '退出全屏' : '字幕全屏'}
          </button>

          {subtitles.length > 0 && (
            <button
              type="button"
              className={`btn btn-sm ${showSubSettings || Math.abs(subOffsetSec) >= 0.05 ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => {
                setShowSubSettings((v) => !v);
                setShowMorePanel(false);
              }}
              title="字幕选择、字号样式与时间轴同步"
            >
              <SlidersHorizontal size={12} />
              字幕
              {activeSubtitle ? '' : '(关)'}
              {Math.abs(subOffsetSec) >= 0.05 && (
                <span className="mono" style={{ fontSize: 10.5 }}>
                  {formatOffset(subOffsetSec)}
                </span>
              )}
            </button>
          )}

          <button
            type="button"
            className={`btn btn-sm player-more-btn ${showMorePanel || rotation !== 0 ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => {
              setShowMorePanel((v) => !v);
              setShowSubSettings(false);
            }}
            title="旋转画面、画中画、外部播放器与直链"
            aria-expanded={showMorePanel}
          >
            <MoreHorizontal size={14} />
            更多
          </button>
        </div>

        {/* Expandable Subtitle Panel (Track Switch + Style + Offset) */}
        {subtitles.length > 0 && showSubSettings && (
          <div className="player-sub-panel">
            <div className="player-sub-panel-row">
              <span className="player-sub-panel-label">
                <Subtitles size={12} style={{ verticalAlign: -2, marginRight: 4 }} />
                字幕轨
              </span>
              <div className="player-sub-seg">
                <button
                  type="button"
                  className={`chip ${activeSubIndex === null ? 'active' : ''}`}
                  onClick={() => handleSelectSubtitle(null)}
                >
                  关闭
                </button>
                {subtitles.map((sub, idx) => (
                  <button
                    key={sub.url}
                    type="button"
                    className={`chip ${activeSubIndex === idx ? 'active' : ''}`}
                    onClick={() => handleSelectSubtitle(idx)}
                    title={sub.fileName}
                  >
                    {sub.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="player-sub-panel-row">
              <span className="player-sub-panel-label">字号</span>
              <div className="player-sub-seg">
                {(['sm', 'md', 'lg'] as const).map((sz) => (
                  <button
                    key={sz}
                    type="button"
                    className={`chip ${subPrefs.size === sz ? 'active' : ''}`}
                    onClick={() => updateSubPrefs({ size: sz })}
                  >
                    {sz === 'sm' ? '小' : sz === 'md' ? '中' : '大'}
                  </button>
                ))}
              </div>

              <span className="player-sub-panel-label">样式</span>
              <div className="player-sub-seg">
                {(['glass', 'shadow', 'solid'] as const).map((bg) => (
                  <button
                    key={bg}
                    type="button"
                    className={`chip ${subPrefs.bg === bg ? 'active' : ''}`}
                    onClick={() => updateSubPrefs({ bg })}
                  >
                    {bg === 'glass' ? '半透底' : bg === 'shadow' ? '纯描边' : '深黑底'}
                  </button>
                ))}
              </div>

              <span className="player-sub-panel-label">位置</span>
              <div className="player-sub-seg">
                {(['low', 'mid', 'high'] as const).map((pos) => (
                  <button
                    key={pos}
                    type="button"
                    className={`chip ${subPrefs.position === pos ? 'active' : ''}`}
                    onClick={() => updateSubPrefs({ position: pos })}
                  >
                    {pos === 'low' ? '低' : pos === 'mid' ? '中' : '高'}
                  </button>
                ))}
              </div>
            </div>

            <div className="player-sub-panel-row">
              <span className="player-sub-panel-label">时间微调</span>
              <div className="player-sub-seg">
                <button type="button" className="chip" onClick={() => adjustSubOffset(-1)}>
                  -1.0s
                </button>
                <button type="button" className="chip" onClick={() => adjustSubOffset(-0.5)}>
                  -0.5s
                </button>
                <button
                  type="button"
                  className={`chip mono ${Math.abs(subOffsetSec) >= 0.05 ? 'active' : ''}`}
                  onClick={() => setSubOffsetSec(0)}
                  title="点击归零"
                >
                  {formatOffset(subOffsetSec)}
                </button>
                <button type="button" className="chip" onClick={() => adjustSubOffset(0.5)}>
                  +0.5s
                </button>
                <button type="button" className="chip" onClick={() => adjustSubOffset(1)}>
                  +1.0s
                </button>
              </div>

              <button
                type="button"
                className={`chip ${subPrefs.bilingualStyle ? 'active' : ''}`}
                onClick={() => updateSubPrefs({ bilingualStyle: !subPrefs.bilingualStyle })}
                title="双语多行字幕时，将第二行字号缩小并柔和显示"
              >
                双语主副行区分：{subPrefs.bilingualStyle ? '开' : '关'}
              </button>
            </div>
          </div>
        )}

        {/* Collapsible More & External Players Panel */}
        {showMorePanel && (
          <div className="player-sub-panel">
            <div className="player-sub-panel-row">
              <span className="player-sub-panel-label">画面工具</span>
              <button
                type="button"
                className={`btn btn-sm ${rotation !== 0 ? 'btn-primary' : 'btn-secondary'}`}
                onClick={cycleRotation}
                title="旋转画面 90°（适合竖屏/侧拍视频）"
              >
                <RotateCw size={12} />
                旋转 {rotation}°
              </button>

              {canPiP && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => void handleTogglePiP()}
                  title="画中画悬浮播放"
                >
                  <PictureInPicture2 size={12} />
                  画中画
                </button>
              )}

              {(activeFile.resumeSec ?? 0) > 5 && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={handleRestartFromBeginning}
                  title="清除续播点并从头播放"
                >
                  <RotateCcw size={12} />
                  从头播放
                </button>
              )}
            </div>

            <div className="player-sub-panel-row">
              <span className="player-sub-panel-label">外部播放</span>
              <a
                className="btn btn-secondary btn-sm"
                href={`vlc://${absoluteStreamUrl.replace(/^https?:\/\//, '')}`}
              >
                <ExternalLink size={12} /> VLC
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
              <button type="button" className="btn btn-ghost btn-sm" onClick={onCopyStreamUrl}>
                <Copy size={12} /> 复制直链
              </button>
              {activeSubtitle && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => void handleCopySubtitleUrl()}
                  title="复制当前外挂字幕直链，方便在 Infuse / nPlayer 中手动加载"
                >
                  <Subtitles size={12} /> 复制字幕链接
                </button>
              )}
            </div>

            <div className="player-gesture-hint">
              手势提示：手机端长按画面临时 2× 倍速，双击左/右侧快退或快进 10 秒。
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
