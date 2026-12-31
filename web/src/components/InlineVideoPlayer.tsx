import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Copy,
  ExternalLink,
  FastForward,
  PictureInPicture2,
  RotateCcw,
  RotateCw,
  Smartphone,
  Subtitles,
} from 'lucide-react';
import { api } from '../api/client';
import type { MovieFileRecord, MovieSummary, SubtitleTrack } from '../types';

interface InlineVideoPlayerProps {
  movie: MovieSummary;
  activeFile: MovieFileRecord;
  absoluteStreamUrl: string;
  onCopyStreamUrl: () => void;
  onUpdated: (movie: MovieSummary, progressOnly?: boolean) => void;
  onNotify: (msg: string) => void;
}

const SPEED_OPTIONS = [0.75, 1, 1.25, 1.5, 2];

function formatClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  return `${m}:${String(r).padStart(2, '0')}`;
}

export function InlineVideoPlayer({
  movie,
  activeFile,
  absoluteStreamUrl,
  onCopyStreamUrl,
  onUpdated,
  onNotify,
}: InlineVideoPlayerProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const lastReportAtRef = useRef(0);
  const restoredForFileRef = useRef<string | null>(null);
  const boostActiveRef = useRef(false);
  const preBoostSpeedRef = useRef(1);

  const [useRemux, setUseRemux] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [rotation, setRotation] = useState<0 | 90 | 180 | 270>(0);
  const [boostActive, setBoostActive] = useState(false);
  const [subtitles, setSubtitles] = useState<SubtitleTrack[]>([]);
  const [activeSubIndex, setActiveSubIndex] = useState<number | null>(null);

  const streamUrl = useRemux
    ? `/api/stream/${activeFile.id}/remux`
    : `/api/stream/${activeFile.id}`;

  // Load external subtitles discovered alongside video file
  useEffect(() => {
    let alive = true;
    api
      .getFileSubtitles(activeFile.id)
      .then((res) => {
        if (!alive) return;
        setSubtitles(res.tracks);
        setActiveSubIndex(res.tracks.length > 0 ? 0 : null);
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
  }, [activeFile.id]);

  // Sync HTML5 textTracks visibility with selected external subtitle index
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const applyTracks = () => {
      for (let i = 0; i < video.textTracks.length; i++) {
        video.textTracks[i].mode = activeSubIndex === i ? 'showing' : 'disabled';
      }
    };
    applyTracks();
    const t = window.setTimeout(applyTracks, 120);
    return () => window.clearTimeout(t);
  }, [activeSubIndex, subtitles, streamUrl]);

  // Sync playbackRate
  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.playbackRate = boostActive ? 2 : playbackRate;
    }
  }, [playbackRate, boostActive]);

  // Hold ArrowRight for temporary 2x fast-forward (like Peach / Bilibili)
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
    video.playbackRate = playbackRate;
    const saved = activeFile.resumeSec ?? 0;
    if (saved > 5 && restoredForFileRef.current !== activeFile.id) {
      restoredForFileRef.current = activeFile.id;
      if (!Number.isFinite(video.duration) || saved < video.duration - 10) {
        video.currentTime = saved;
        onNotify(`已从上次位置 ${formatClock(saved)} 自动续播`);
      }
    }
  };

  const handleRestartFromBeginning = () => {
    if (videoRef.current) {
      videoRef.current.currentTime = 0;
      void videoRef.current.play().catch(() => {});
    }
    void api
      .updateMovieProgress(movie.id, { fileId: activeFile.id, positionSec: 0 })
      .then((res) => onUpdated(res.movie))
      .catch(() => {});
  };

  const handleTogglePiP = async () => {
    const video = videoRef.current;
    if (!video || !document.pictureInPictureEnabled) {
      onNotify('当前浏览器不支持画中画');
      return;
    }
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else {
        await video.requestPictureInPicture();
      }
    } catch {
      onNotify('开启画中画失败');
    }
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
      <div className="web-player-stage">
        <video
          ref={videoRef}
          key={streamUrl}
          src={streamUrl}
          controls
          autoPlay
          playsInline
          crossOrigin="anonymous"
          onLoadedMetadata={handleLoadedMetadata}
          onTimeUpdate={() => reportProgress(false)}
          onPause={(e) => { if (!e.currentTarget.ended) reportProgress(true); }}
          onEnded={() => reportProgress(true)}
          style={{
            transform: rotation !== 0 ? `rotate(${rotation}deg) scale(${isRotatedVertical ? 0.62 : 1})` : undefined,
            transition: 'transform 0.24s cubic-bezier(0.22, 1, 0.36, 1)',
          }}
        >
          {subtitles.map((sub, i) => (
            <track
              key={sub.url}
              kind="subtitles"
              label={sub.label}
              srcLang={sub.lang}
              src={sub.url}
              default={i === 0}
            />
          ))}
        </video>

        {boostActive && (
          <div className="player-boost-badge">
            <FastForward size={13} />
            2.0× 临时倍速中
          </div>
        )}
      </div>

      {/* Pro Playback Controls Strip */}
      <div className="web-player-controls">
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <button
            type="button"
            className={`btn btn-sm ${playbackRate !== 1 ? 'btn-primary' : 'btn-secondary'}`}
            onClick={cycleSpeed}
            title="点击切换播放倍速（长按 → 键临时 2x）"
          >
            <FastForward size={12} />
            {playbackRate}x
          </button>

          <button
            type="button"
            className={`btn btn-sm ${rotation !== 0 ? 'btn-primary' : 'btn-secondary'}`}
            onClick={cycleRotation}
            title="旋转画面 90°（适合竖屏/侧拍视频）"
          >
            <RotateCw size={12} />
            旋转 {rotation}°
          </button>

          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => void handleTogglePiP()}
            title="画中画悬浮播放"
          >
            <PictureInPicture2 size={12} />
            画中画
          </button>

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

          {subtitles.length > 0 && (
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
              <Subtitles size={13} color="var(--accent)" />
              <button
                type="button"
                className={`chip ${activeSubIndex === null ? 'active' : ''}`}
                onClick={() => setActiveSubIndex(null)}
              >
                关闭字幕
              </button>
              {subtitles.map((sub, idx) => (
                <button
                  key={sub.url}
                  type="button"
                  className={`chip ${activeSubIndex === idx ? 'active' : ''}`}
                  onClick={() => setActiveSubIndex(idx)}
                  title={sub.fileName}
                >
                  {sub.label}
                </button>
              ))}
            </div>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', paddingTop: 6, borderTop: '1px solid var(--border-subtle)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <Smartphone size={13} color="var(--accent)" />
            <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
              {activeFile.extension.toUpperCase()} 若无声/黑屏：
            </span>
            <button
              type="button"
              className={`btn btn-sm ${useRemux ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setUseRemux((v) => !v)}
            >
              {useRemux ? 'FFmpeg 兼容流运行中' : '切换 FFmpeg 兼容模式'}
            </button>
          </div>

          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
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
          </div>
        </div>
      </div>
    </div>
  );
}
