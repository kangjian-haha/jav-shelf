import type { MovieSummary } from '../types';
import { formatDuration, mediaUrl } from '../api/client';
import {
  DEFAULT_SPINE_PCT,
  OPEN_LID_DEG,
  PAPER_PAD_Y,
  isFullWrapAspect,
  useImageDimensions,
  type CaseShellColor,
  type ImageDims,
  type WrapMode,
} from './dvdCaseUtils';

export interface DvdCase3DProps {
  movie: MovieSummary;
  imageUrl: string | null;
  shellColor: CaseShellColor;
  height: number;
  rotX: number;
  rotY: number;
  isOpen?: boolean;
  dragging?: boolean;
  spinIn?: boolean;
  transitionMs?: number;
  spinePct?: number;
  spineOffsetPct?: number;
  wrapMode?: WrapMode;
  imgSize?: ImageDims | null;
  showShadow?: boolean;
}

export function DvdCase3D({
  movie,
  imageUrl,
  shellColor,
  height,
  rotX,
  rotY,
  isOpen = false,
  dragging = false,
  spinIn = false,
  transitionMs,
  spinePct = DEFAULT_SPINE_PCT,
  spineOffsetPct = 0,
  wrapMode = 'auto',
  imgSize: externalImgSize,
  showShadow = true,
}: DvdCase3DProps) {
  const probedImgSize = useImageDimensions(imageUrl, externalImgSize === undefined);
  const imgSize = externalImgSize !== undefined ? externalImgSize : probedImgSize;

  const aspect = imgSize ? imgSize.w / imgSize.h : 800 / 538;
  const detectedFullWrap = Boolean(imageUrl) && isFullWrapAspect(imgSize);
  const isFullWrap =
    Boolean(imageUrl) &&
    (wrapMode === 'wrap' ? true : wrapMode === 'single' ? false : detectedFullWrap);

  // Pixel-accurate 3D box geometry from natural image aspect so zero faces stretch
  const H = height;
  const innerH = Math.max(80, H - PAPER_PAD_Y * 2);
  const spineFrac = Math.max(0.03, Math.min(0.1, spinePct / 100));
  const offsetFrac = Math.max(-0.04, Math.min(0.04, spineOffsetPct / 100));
  const backFrac = Math.max(0.35, Math.min(0.55, (1 - spineFrac) / 2 + offsetFrac));
  const frontFrac = Math.max(0.35, 1 - backFrac - spineFrac);

  const totalWrapWidth = isFullWrap ? innerH * aspect : innerH * 1.487;
  const W = isFullWrap ? Math.round(totalWrapWidth * frontFrac) + 4 : Math.round(H * 0.703);
  const D = isFullWrap
    ? Math.max(16, Math.round(totalWrapWidth * spineFrac))
    : Math.max(18, Math.round(H * 0.074));
  const halfD = D / 2;
  const backPx = Math.round(totalWrapWidth * backFrac);

  // Dynamic plastic glare position derived from viewing angle
  const glareShift = ((((rotY % 360) + 360) % 360) / 360) * 100;
  const glareOpacity = 0.14 + Math.abs(Math.sin((rotY * Math.PI) / 180)) * 0.16;

  // Multi-layer realistic physical ground shadow responds dynamically to rotY and open-lid span
  const radY = (rotY * Math.PI) / 180;
  const cosY = Math.abs(Math.cos(radY));
  const sinY = Math.sin(radY);
  const openWidthFactor = isOpen ? 1.72 : 1;
  const contactW = Math.round((D + (W - D) * cosY) * openWidthFactor) + 8;
  const castW = Math.round(contactW * 1.22) + Math.round(H * 0.08);
  const castShiftX = Math.round(isOpen ? sinY * -10 : sinY * -14 + 6);

  const displayTitle = movie.titleZh || movie.title;
  const wrapBgStyle = imageUrl
    ? {
        backgroundImage: `url("${imageUrl}")`,
        backgroundSize: `${Math.round(totalWrapWidth)}px ${innerH}px`,
        backgroundRepeat: 'no-repeat' as const,
      }
    : undefined;

  const frontArtStyle = imageUrl
    ? isFullWrap && wrapBgStyle
      ? { ...wrapBgStyle, backgroundPosition: `${-(backPx + D)}px 0px` }
      : { backgroundImage: `url("${imageUrl}")`, backgroundSize: 'cover', backgroundPosition: 'center' }
    : undefined;

  // Real preview stills for tucked-in Japanese glossy photo cards (生写真)
  const stillUrls = (movie.extrafanart ?? [])
    .map((p) => mediaUrl(p))
    .filter((u): u is string => Boolean(u));
  const primaryStill = stillUrls[0] ?? null;
  const primaryStillDims = useImageDimensions(primaryStill, Boolean(primaryStill));
  const isPrimaryPortrait = Boolean(
    primaryStillDims && primaryStillDims.h > primaryStillDims.w * 1.05,
  );
  const secondaryStill = isPrimaryPortrait ? null : (stillUrls[1] ?? null);
  const photoImgMaxH = Math.round(H * (secondaryStill ? 0.32 : 0.64));

  // Disc diameter fits cleanly inside the tray well
  const discSize = Math.round(Math.min(W * 0.82, H * 0.54));

  // Center of gravity: when open, shift inner body right by +0.44*W so the spine hinge sits dead-center
  // on the rotation pivot, making both opened wings rotate symmetrically around the middle!
  const openScale = isOpen ? 0.78 : 1;
  const bodyPivotShiftX = isOpen ? Math.round(W * 0.44) : 0;
  const lidAngle = isOpen ? OPEN_LID_DEG : 0;

  return (
    <div className="dvd3d-unit">
      <div
        className={[
          'dvd3d-case',
          `dvd3d-shell-${shellColor}`,
          isOpen ? 'is-open' : '',
          dragging ? 'no-transition' : '',
          spinIn ? 'is-spin-in' : '',
        ]
          .filter(Boolean)
          .join(' ')}
        style={{
          width: W,
          height: H,
          transform: `scale(${openScale}) rotateX(${rotX}deg) rotateY(${rotY}deg)`,
          transitionDuration: !dragging && transitionMs ? `${transitionMs}ms` : undefined,
        }}
      >
        <div
          className={`dvd3d-body ${isOpen ? 'is-open' : ''}`}
          style={{
            width: W,
            height: H,
            transform: `translateX(${bodyPivotShiftX}px)`,
          }}
        >
          {/* 1. FRONT CLAMSHELL HALF (Front Cover + Inner Booklet + Front Half of Clasp/Top/Bottom Rims) */}
          <div
            className={`dvd3d-front-lid ${isOpen ? 'is-open' : ''}`}
            style={{
              width: W,
              height: H,
              transform: `translateZ(${halfD}px) rotateY(${lidAngle}deg)`,
            }}
          >
            {/* 1a. Outer Front Cover (local z = 0) */}
            <div className="dvd3d-face dvd3d-front" style={{ width: W, height: H }}>
              {frontArtStyle ? (
                <div className="dvd3d-paper" style={frontArtStyle} />
              ) : (
                <div className="dvd3d-virtual-front">
                  <span className="dvd3d-virtual-front-studio">{movie.studio || 'JAV SHELF'}</span>
                  <strong className="mono dvd3d-virtual-front-code">{movie.code}</strong>
                  <span className="dvd3d-virtual-front-title">{displayTitle}</span>
                </div>
              )}
              <div className="dvd3d-hinge-shadow left" />
              <div
                className="dvd3d-plastic-glare"
                style={{
                  backgroundPosition: `${glareShift}% 0%`,
                  opacity: glareOpacity,
                }}
              />
            </div>

            {/* 1b. Inner Front Cover: Real Molded Plastic Wall + Booklet Clips + Tucked-in Glossy Stills (生写真) */}
            <div
              className="dvd3d-face dvd3d-front-inner"
              style={{
                width: W,
                height: H,
                transform: 'translateZ(-1.5px) rotateY(180deg)',
              }}
            >
              {/* Frosted clear cases subtly show the reverse side of the outer paper cover */}
              {shellColor === 'clear' && frontArtStyle && (
                <div className="dvd3d-clear-reverse" style={frontArtStyle} aria-hidden="true" />
              )}

              {/* Injection-molded interior shell ribs & embossed marks (always present underneath) */}
              <div className="dvd3d-molded-wall" aria-hidden="true">
                <div className="dvd3d-molded-frame" />
                <div className="dvd3d-molded-rib top" />
                <div className="dvd3d-molded-rib bottom" />
                <span className="dvd3d-molded-stamp mono">
                  {movie.is4k ? 'BD-CASE · PP' : 'DVD-CASE · PP'}
                </span>
              </div>

              {/* Option A: Uncropped glossy white-bordered 生写真 tucked under clips; Option C: bare molded plastic when no stills */}
              {primaryStill && (
                <div className={`dvd3d-photos-stack ${secondaryStill ? 'is-double' : 'is-single'}`}>
                  {secondaryStill && (
                    <div className="dvd3d-photo-card is-back">
                      <div className="dvd3d-photo-img-wrap">
                        <img
                          src={secondaryStill}
                          alt=""
                          loading="lazy"
                          draggable={false}
                          style={{ maxHeight: photoImgMaxH }}
                        />
                        <div className="dvd3d-photo-gloss" />
                      </div>
                    </div>
                  )}
                  <div className="dvd3d-photo-card is-front">
                    <div className="dvd3d-photo-img-wrap">
                      <img
                        src={primaryStill}
                        alt=""
                        loading="lazy"
                        draggable={false}
                        style={{ maxHeight: photoImgMaxH }}
                      />
                      <div className="dvd3d-photo-gloss" />
                    </div>
                    <div className="dvd3d-photo-caption mono">
                      <span>{movie.code}</span>
                      {movie.actors[0]?.name && <span>{movie.actors[0].name}</span>}
                    </div>
                  </div>
                </div>
              )}

              {/* Real Amaray outer-edge molded plastic booklet clips (overlapping on top of the tucked photo edge) */}
              <div className="dvd3d-inner-clips" aria-hidden="true">
                <span />
                <span />
              </div>
            </div>

            {/* 1c. Front Lid Half of Right Clasp Wall (splits right down the centerline seam!) */}
            <div
              className="dvd3d-face dvd3d-edge-right is-half-front is-double-sided"
              style={{
                width: halfD,
                height: H,
                left: W - halfD / 2,
                transform: `translateZ(${-halfD / 2}px) rotateY(90deg)`,
              }}
            >
              <div className="dvd3d-clasp-half-notch" />
            </div>

            {/* 1d. Front Lid Half of Top Rim (double-sided interior) */}
            <div
              className="dvd3d-face dvd3d-edge-top is-double-sided"
              style={{
                width: W,
                height: halfD,
                top: -halfD / 2,
                transform: `translateZ(${-halfD / 2}px) rotateX(90deg)`,
              }}
            />

            {/* 1e. Front Lid Half of Bottom Rim (double-sided interior) */}
            <div
              className="dvd3d-face dvd3d-edge-bottom is-double-sided"
              style={{
                width: W,
                height: halfD,
                top: H - halfD / 2,
                transform: `translateZ(${-halfD / 2}px) rotateX(-90deg)`,
              }}
            />
          </div>

          {/* 2. BACK TRAY CLAMSHELL HALF (Back Cover + Inner Disc Tray + Back Half of Clasp/Top/Bottom Rims) */}
          {/* 2a. Interior Back Tray + Realistic Optical Disc */}
          <div
            className="dvd3d-face dvd3d-tray-inner"
            style={{
              width: W,
              height: H,
              transform: `translateZ(${-halfD + 1.5}px)`,
            }}
          >
            <div className="dvd3d-tray-well">
              <div
                className={`dvd3d-disc ${isOpen ? 'is-revealed' : ''}`}
                style={{ width: discSize, height: discSize }}
              >
                {imageUrl && (
                  <div
                    className="dvd3d-disc-art"
                    style={
                      isFullWrap
                        ? {
                            backgroundImage: `url("${imageUrl}")`,
                            backgroundSize: '220% auto',
                            backgroundPosition: '92% 30%',
                          }
                        : {
                            backgroundImage: `url("${imageUrl}")`,
                            backgroundSize: 'cover',
                            backgroundPosition: 'center 25%',
                          }
                    }
                  />
                )}
                <div className="dvd3d-disc-sheen" />
                <div className="dvd3d-disc-label">
                  <span className="dvd3d-disc-studio">{(movie.studio || 'JAV').slice(0, 18)}</span>
                  <span className="dvd3d-disc-code mono">{movie.code}</span>
                  <span className="dvd3d-disc-type mono">{movie.is4k ? '4K ULTRA HD' : 'DVD'}</span>
                </div>
                <div className="dvd3d-disc-ring" />
                <div className="dvd3d-disc-hub">
                  <span className="dvd3d-disc-hub-core" />
                </div>
              </div>
            </div>
          </div>

          {/* 2b. Outer Back Cover */}
          <div
            className="dvd3d-face dvd3d-back"
            style={{
              width: W,
              height: H,
              transform: `rotateY(180deg) translateZ(${halfD}px)`,
            }}
          >
            {isFullWrap && wrapBgStyle ? (
              <div className="dvd3d-paper" style={{ ...wrapBgStyle, backgroundPosition: '0px 0px' }} />
            ) : (
              <div className="dvd3d-virtual-back">
                {imageUrl && (
                  <div className="dvd3d-virtual-back-bg" style={{ backgroundImage: `url("${imageUrl}")` }} />
                )}
                <div className="dvd3d-virtual-back-body">
                  <div className="mono dvd3d-virtual-back-code">{movie.code}</div>
                  <h4>{displayTitle}</h4>
                  {movie.plotZh || movie.plot ? <p>{movie.plotZh || movie.plot}</p> : null}
                  <div className="dvd3d-virtual-back-meta">
                    {movie.studio && <span>片商：{movie.studio}</span>}
                    {movie.releaseDate && <span>发行：{movie.releaseDate}</span>}
                    {movie.durationSec ? <span>片长：{formatDuration(movie.durationSec)}</span> : null}
                  </div>
                </div>
              </div>
            )}
            <div className="dvd3d-hinge-shadow right" />
            <div
              className="dvd3d-plastic-glare"
              style={{
                backgroundPosition: `${100 - glareShift}% 0%`,
                opacity: glareOpacity * 0.9,
              }}
            />
          </div>

          {/* 2c. Back Tray Half of Right Clasp Wall (double-sided interior) */}
          <div
            className="dvd3d-face dvd3d-edge-right is-half-back is-double-sided"
            style={{
              width: halfD,
              height: H,
              left: W - halfD / 2,
              transform: `translateZ(${-halfD / 2}px) rotateY(90deg)`,
            }}
          >
            <div className="dvd3d-clasp-half-notch" />
          </div>

          {/* 2d. Back Tray Half of Top Rim (double-sided interior) */}
          <div
            className="dvd3d-face dvd3d-edge-top is-double-sided"
            style={{
              width: W,
              height: halfD,
              top: -halfD / 2,
              transform: `translateZ(${-halfD / 2}px) rotateX(90deg)`,
            }}
          />

          {/* 2e. Back Tray Half of Bottom Rim (double-sided interior) */}
          <div
            className="dvd3d-face dvd3d-edge-bottom is-double-sided"
            style={{
              width: W,
              height: halfD,
              top: H - halfD / 2,
              transform: `translateZ(${-halfD / 2}px) rotateX(-90deg)`,
            }}
          />

          {/* 3. SPINE (Outer Printed Spine + Solid Molded Inner Spine Wall) */}
          <div
            className="dvd3d-face dvd3d-spine"
            style={{
              width: D,
              height: H,
              left: -halfD,
              transform: 'rotateY(-90deg)',
            }}
          >
            {isFullWrap && wrapBgStyle ? (
              <div
                className="dvd3d-paper dvd3d-spine-paper"
                style={{ ...wrapBgStyle, backgroundPosition: `${-backPx}px 0px` }}
              />
            ) : (
              <div className="dvd3d-virtual-spine">
                {imageUrl && (
                  <div className="dvd3d-virtual-spine-bg" style={{ backgroundImage: `url("${imageUrl}")` }} />
                )}
                <span className="dvd3d-virtual-spine-studio">{movie.studio || 'JAV SHELF'}</span>
                <span className="dvd3d-virtual-spine-title">{displayTitle}</span>
                <span className="dvd3d-virtual-spine-code mono">{movie.code}</span>
              </div>
            )}
            <div className="dvd3d-spine-bevel" />
          </div>

          {/* 3b. Inner Spine Plastic Backing (solid double-sided interior when box is open) */}
          <div
            className="dvd3d-face dvd3d-spine-inner"
            style={{
              width: D,
              height: H,
              left: -halfD,
              transform: 'translateX(1px) rotateY(90deg)',
            }}
          />
        </div>
      </div>

      {showShadow && (
        <div className={`dvd3d-shadow-rig ${isOpen ? 'is-open' : ''}`} aria-hidden="true">
          <div
            className="dvd3d-shadow-cast"
            style={{
              width: castW,
              transform: `translateX(${castShiftX}px)`,
            }}
          />
          <div
            className="dvd3d-shadow-contact"
            style={{
              width: contactW,
              transform: `translateX(${Math.round(castShiftX * 0.35)}px)`,
            }}
          />
        </div>
      )}
    </div>
  );
}
