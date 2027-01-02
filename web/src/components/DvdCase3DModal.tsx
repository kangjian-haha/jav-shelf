import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'motion/react';
import {
  BookOpen,
  Box,
  FlipHorizontal2,
  Pause,
  Play,
  RotateCcw,
  SlidersHorizontal,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { MovieSummary } from '../types';
import { DvdCase3D } from './DvdCase3D';
import {
  CASE_SHELLS,
  DEFAULT_SPINE_PCT,
  OPEN_SYMMETRIC_ROT_Y,
  getMovieCaseOverride,
  isFullWrapAspect,
  setMovieCaseOverride,
  useImageDimensions,
  type CaseShellColor,
  type WrapMode,
} from './dvdCaseUtils';

interface DvdCase3DModalProps {
  movie: MovieSummary;
  imageUrl: string | null;
  initialShellColor?: CaseShellColor;
  onClose: () => void;
}

const DEFAULT_ROT_X = -6;
const DEFAULT_ROT_Y = 24;

export function DvdCase3DModal({
  movie,
  imageUrl,
  initialShellColor,
  onClose,
}: DvdCase3DModalProps) {
  const imgSize = useImageDimensions(imageUrl);
  const [shellColor, setShellColor] = useState<CaseShellColor>(
    () => initialShellColor ?? (movie.is4k ? 'bluray' : 'white'),
  );
  const [rotX, setRotX] = useState(DEFAULT_ROT_X);
  const [rotY, setRotY] = useState(DEFAULT_ROT_Y);
  const [isOpen, setIsOpen] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [dragging, setDragging] = useState(false);
  const [autoSpin, setAutoSpin] = useState(false);
  const [showTune, setShowTune] = useState(false);
  const initialOverride = getMovieCaseOverride(movie.id);
  const [spinePct, setSpinePct] = useState(() => initialOverride?.spinePct ?? DEFAULT_SPINE_PCT);
  const [spineOffsetPct, setSpineOffsetPct] = useState(() => initialOverride?.spineOffsetPct ?? 0);
  const [wrapMode, setWrapMode] = useState<WrapMode>(() => initialOverride?.wrapMode ?? 'auto');
  const [stageHeight, setStageHeight] = useState(() =>
    typeof window !== 'undefined' ? Math.max(300, Math.min(480, Math.round(window.innerHeight * 0.6))) : 440,
  );

  const backdropRef = useRef<HTMLDivElement | null>(null);
  const dragStartRef = useRef<{
    x: number;
    y: number;
    rotX: number;
    rotY: number;
    moved: boolean;
    hitCase: boolean;
    hitZone: boolean;
  } | null>(null);

  useEffect(() => {
    const onResize = () => {
      setStageHeight(Math.max(300, Math.min(480, Math.round(window.innerHeight * 0.6))));
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    const el = backdropRef.current;
    if (!el) return;
    const onNativeWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setZoom((prev) => {
        const next = prev + (e.deltaY < 0 ? 0.08 : -0.08);
        return Math.max(0.72, Math.min(1.65, Number(next.toFixed(2))));
      });
    };
    el.addEventListener('wheel', onNativeWheel, { passive: false });
    return () => el.removeEventListener('wheel', onNativeWheel);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      } else if (e.key === 'r' || e.key === 'R') {
        setAutoSpin(false);
        setRotX(DEFAULT_ROT_X);
        setRotY(DEFAULT_ROT_Y);
        setZoom(1);
      } else if (e.key === ' ') {
        e.preventDefault();
        setAutoSpin((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [onClose]);

  useEffect(() => {
    if (!autoSpin || dragging) return;
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      setRotY((prev) => prev + dt * 22);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [autoSpin, dragging]);

  const detectedFullWrap = Boolean(imageUrl) && isFullWrapAspect(imgSize);
  const isFullWrap =
    Boolean(imageUrl) &&
    (wrapMode === 'wrap' ? true : wrapMode === 'single' ? false : detectedFullWrap);

  const persistOverride = (next: { wrapMode?: WrapMode; spinePct?: number; spineOffsetPct?: number }) => {
    const merged = {
      wrapMode: next.wrapMode ?? wrapMode,
      spinePct: next.spinePct ?? spinePct,
      spineOffsetPct: next.spineOffsetPct ?? spineOffsetPct,
    };
    setMovieCaseOverride(movie.id, merged);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    const hitCase = Boolean(target?.closest('.dvd3d-case'));
    const hitZone = Boolean(target?.closest('.dvd3d-stage-zone'));
    e.currentTarget.setPointerCapture(e.pointerId);
    setAutoSpin(false);
    dragStartRef.current = { x: e.clientX, y: e.clientY, rotX, rotY, moved: false, hitCase, hitZone };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStartRef.current) return;
    const dx = e.clientX - dragStartRef.current.x;
    const dy = e.clientY - dragStartRef.current.y;
    if (!dragStartRef.current.moved && Math.hypot(dx, dy) >= 5) {
      dragStartRef.current.moved = true;
      setDragging(true);
    }
    if (dragStartRef.current.moved) {
      setRotY(dragStartRef.current.rotY + dx * 0.55);
      setRotX(Math.max(-55, Math.min(55, dragStartRef.current.rotX - dy * 0.42)));
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStartRef.current) return;
    const { moved: wasDrag, hitCase, hitZone } = dragStartRef.current;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setDragging(false);
    dragStartRef.current = null;
    if (!wasDrag) {
      if (hitCase) {
        setIsOpen((prev) => {
          const next = !prev;
          if (next) {
            snapTo(OPEN_SYMMETRIC_ROT_Y, -6);
          } else {
            snapTo(DEFAULT_ROT_Y, DEFAULT_ROT_X);
          }
          return next;
        });
      } else if (!hitZone) {
        onClose();
      }
    }
  };

  const snapTo = (targetY: number, targetX = -4) => {
    setAutoSpin(false);
    setRotY((current) => {
      const normalized = ((current % 360) + 360) % 360;
      let delta = targetY - normalized;
      if (delta > 180) delta -= 360;
      if (delta < -180) delta += 360;
      return current + delta;
    });
    setRotX(targetX);
  };

  const resetAll = () => {
    setAutoSpin(false);
    setIsOpen(false);
    setRotX(DEFAULT_ROT_X);
    setRotY(DEFAULT_ROT_Y);
    setZoom(1);
    setSpinePct(DEFAULT_SPINE_PCT);
    setSpineOffsetPct(0);
    setWrapMode('auto');
    setMovieCaseOverride(movie.id, null);
  };

  const displayTitle = movie.titleZh || movie.title;

  return createPortal(
    <motion.div
      ref={backdropRef}
      className="dvd3d-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={`${movie.code} 3D 实体碟盒预览`}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.18 }}
      onClick={onClose}
    >
      <div className="dvd3d-topbar">
        <div className="dvd3d-title-group" onClick={(e) => e.stopPropagation()}>
          <span className="dvd3d-pill-badge">
            <Box size={13} />
            3D 碟盒预览
          </span>
          <strong className="mono">{movie.code}</strong>
          <span className="dvd3d-subtitle">{displayTitle}</span>
          {imgSize && (
            <span className="dvd3d-meta-tag">
              {isFullWrap ? '标准三面展开封套' : '单面封面模式'} · {imgSize.w}×{imgSize.h}
            </span>
          )}
        </div>
        <button type="button" className="lightbox-close" aria-label="关闭 3D 预览" onClick={onClose}>
          <X size={20} />
        </button>
      </div>

      <div
        className={`dvd3d-stage ${dragging ? 'is-dragging' : ''}`}
        onClick={(e) => e.stopPropagation()}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
      >
        <div className="dvd3d-stage-zone">
          <div className="dvd3d-scene" style={{ transform: `scale(${zoom})` }}>
            <DvdCase3D
              movie={movie}
              imageUrl={imageUrl}
              shellColor={shellColor}
              height={stageHeight}
              rotX={rotX}
              rotY={rotY}
              isOpen={isOpen}
              dragging={dragging}
              spinePct={spinePct}
              spineOffsetPct={spineOffsetPct}
              wrapMode={wrapMode}
              imgSize={imgSize}
            />
          </div>
        </div>

        <div className="dvd3d-drag-hint">
          点击开合碟盒 · 拖拽 360° 旋转 · 滚轮缩放 · 点击外侧空白关闭
        </div>
      </div>

      <div className="dvd3d-controls-wrap" onClick={(e) => e.stopPropagation()}>
        {showTune && (
          <div className="dvd3d-tune-panel">
            {isFullWrap && (
              <>
                <label className="dvd3d-tune-field">
                  <span>盒脊宽度</span>
                  <input
                    type="range"
                    min={3.5}
                    max={8.5}
                    step={0.1}
                    value={spinePct}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      setSpinePct(val);
                      persistOverride({ spinePct: val });
                    }}
                  />
                  <strong className="mono">{spinePct.toFixed(1)}%</strong>
                </label>
                <label className="dvd3d-tune-field">
                  <span>中线偏移</span>
                  <input
                    type="range"
                    min={-3}
                    max={3}
                    step={0.1}
                    value={spineOffsetPct}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      setSpineOffsetPct(val);
                      persistOverride({ spineOffsetPct: val });
                    }}
                  />
                  <strong className="mono">
                    {spineOffsetPct > 0 ? `+${spineOffsetPct.toFixed(1)}%` : `${spineOffsetPct.toFixed(1)}%`}
                  </strong>
                </label>
              </>
            )}
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => {
                const nextMode: WrapMode = isFullWrap ? 'single' : 'wrap';
                setWrapMode(nextMode);
                persistOverride({ wrapMode: nextMode });
              }}
            >
              {isFullWrap ? '切换单面封面模式' : '切换展开封套模式'}
            </button>
          </div>
        )}

        <div className="dvd3d-toolbar">
          <button type="button" className="dvd3d-tool-btn" onClick={() => { setIsOpen(false); snapTo(18, -5); }}>
            正面
          </button>
          <button type="button" className="dvd3d-tool-btn" onClick={() => { setIsOpen(false); snapTo(88, -2); }}>
            盒脊
          </button>
          <button type="button" className="dvd3d-tool-btn" onClick={() => { setIsOpen(false); snapTo(180, -4); }}>
            <FlipHorizontal2 size={14} />
            封底
          </button>
          <button
            type="button"
            className={`dvd3d-tool-btn ${isOpen ? 'active' : ''}`}
            onClick={() => {
              setIsOpen((prev) => {
                const next = !prev;
                if (next) snapTo(OPEN_SYMMETRIC_ROT_Y, -6);
                else snapTo(DEFAULT_ROT_Y, DEFAULT_ROT_X);
                return next;
              });
            }}
          >
            <BookOpen size={14} />
            {isOpen ? '合盒' : '开盒'}
          </button>
          <span className="dvd3d-toolbar-sep" />
          <button
            type="button"
            className={`dvd3d-tool-btn ${autoSpin ? 'active' : ''}`}
            onClick={() => setAutoSpin((v) => !v)}
            title="自动旋转展示 (空格)"
          >
            {autoSpin ? <Pause size={14} /> : <Play size={14} />}
            {autoSpin ? '暂停' : '旋转'}
          </button>
          <button
            type="button"
            className="dvd3d-tool-btn"
            onClick={() => setZoom((z) => Math.max(0.72, Number((z - 0.15).toFixed(2))))}
            aria-label="缩小"
            title="缩小"
          >
            <ZoomOut size={14} />
          </button>
          <span className="dvd3d-zoom-val mono">{Math.round(zoom * 100)}%</span>
          <button
            type="button"
            className="dvd3d-tool-btn"
            onClick={() => setZoom((z) => Math.min(1.65, Number((z + 0.15).toFixed(2))))}
            aria-label="放大"
            title="放大"
          >
            <ZoomIn size={14} />
          </button>
          <span className="dvd3d-toolbar-sep" />
          <div className="dvd3d-shell-swatches" role="radiogroup" aria-label="盒壳颜色">
            {CASE_SHELLS.map((shell) => (
              <button
                key={shell.id}
                type="button"
                role="radio"
                aria-checked={shellColor === shell.id}
                className={`dvd3d-swatch dvd3d-swatch-${shell.id} ${shellColor === shell.id ? 'active' : ''}`}
                title={`盒壳颜色：${shell.label}`}
                aria-label={`盒壳颜色：${shell.label}`}
                onClick={() => setShellColor(shell.id)}
              />
            ))}
          </div>
          <span className="dvd3d-toolbar-sep" />
          <button
            type="button"
            className={`dvd3d-tool-btn ${showTune ? 'active' : ''}`}
            onClick={() => setShowTune((v) => !v)}
            title="微调盒脊宽度与位置"
          >
            <SlidersHorizontal size={14} />
            微调
          </button>
          <button type="button" className="dvd3d-tool-btn" onClick={resetAll} title="复位视角 (R)">
            <RotateCcw size={14} />
            复位
          </button>
        </div>
      </div>
    </motion.div>,
    document.body,
  );
}
