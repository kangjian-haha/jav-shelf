import { useId, type CSSProperties } from 'react';

interface AppLogoProps {
  size?: number;
  className?: string;
  style?: CSSProperties;
}

const SOFT_L =
  'M41 36 C32 48 16 68 15 83 C15 94 31 99 47 96 C55 94 60 88 60 80 C60 64 51 45 45 36 C44 34.4 42 34.4 41 36 Z';
const SOFT_R =
  'M87 36 C96 48 112 68 113 83 C113 94 97 99 81 96 C73 94 68 88 68 80 C68 64 77 45 83 36 C84 34.4 86 34.4 87 36 Z';
const SOFT_SHADE_L =
  'M16 83 C17 93 32 98 47 95 C55 93 60 87 60 80 C53 87 38 90 16 83 Z';
const SOFT_SHADE_R =
  'M112 83 C111 93 96 98 81 95 C73 93 68 87 68 80 C75 87 90 90 112 83 Z';

/**
 * Custom JAV Shelf vector emblem (3C):
 * Frameless tilted die-cut anime sticker pink-and-white striped halter bikini with fine rose-berry ink outline.
 */
export function AppLogo({ size = 34, className, style }: AppLogoProps) {
  const uid = useId().replace(/:/g, '');
  const clipL = `js-logo-cL-${uid}`;
  const clipR = `js-logo-cR-${uid}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 128 128"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      style={{ flexShrink: 0, display: 'block', ...style }}
      aria-label="JAV Shelf Logo"
    >
      <defs>
        <clipPath id={clipL}>
          <path d={SOFT_L} />
        </clipPath>
        <clipPath id={clipR}>
          <path d={SOFT_R} />
        </clipPath>
      </defs>

      <g transform="rotate(-7 64 66)">
        {/* Crisp die-cut sticker halo */}
        <g
          stroke="#FFF0F7"
          strokeWidth="13"
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="#FFF0F7"
        >
          <path d="M43 37 C43 24 47 16 52 11" />
          <path d="M85 37 C85 24 81 16 76 11" />
          <path d={SOFT_L} />
          <path d={SOFT_R} />
          <path d="M62 93 L54 113 M66 93 L74 113" />
        </g>

        {/* Halter straps */}
        <path d="M43 37 C43 24 47 16 52 11" stroke="#B81D5B" strokeWidth="5.2" strokeLinecap="round" />
        <path d="M43 37 C43 24 47 16 52 11" stroke="#FF6BA9" strokeWidth="3.0" strokeLinecap="round" />
        <path d="M85 37 C85 24 81 16 76 11" stroke="#B81D5B" strokeWidth="5.2" strokeLinecap="round" />
        <path d="M85 37 C85 24 81 16 76 11" stroke="#FF6BA9" strokeWidth="3.0" strokeLinecap="round" />

        {/* Underband */}
        <path d="M18 91 Q64 96 110 91" stroke="#B81D5B" strokeWidth="5.0" strokeLinecap="round" />
        <path d="M18 91 Q64 96 110 91" stroke="#FF6BA9" strokeWidth="2.8" strokeLinecap="round" />

        {/* Left Cup */}
        <g clipPath={`url(#${clipL})`}>
          <rect x="10" y="32" width="56" height="70" fill="#FFFFFF" />
          <rect x="10" y="36" width="56" height="9.5" fill="#FF63A5" />
          <rect x="10" y="55" width="56" height="9.5" fill="#FF63A5" />
          <rect x="10" y="74" width="56" height="9.5" fill="#FF63A5" />
          <rect x="10" y="93" width="56" height="9.5" fill="#FF63A5" />
          <path d={SOFT_SHADE_L} fill="#BE185D" fillOpacity="0.2" />
        </g>
        <path d={SOFT_L} stroke="#B81D5B" strokeWidth="2.4" strokeLinejoin="round" />

        {/* Right Cup */}
        <g clipPath={`url(#${clipR})`}>
          <rect x="62" y="32" width="56" height="70" fill="#FFFFFF" />
          <rect x="62" y="36" width="56" height="9.5" fill="#FF63A5" />
          <rect x="62" y="55" width="56" height="9.5" fill="#FF63A5" />
          <rect x="62" y="74" width="56" height="9.5" fill="#FF63A5" />
          <rect x="62" y="93" width="56" height="9.5" fill="#FF63A5" />
          <path d={SOFT_SHADE_R} fill="#BE185D" fillOpacity="0.2" />
        </g>
        <path d={SOFT_R} stroke="#B81D5B" strokeWidth="2.4" strokeLinejoin="round" />

        {/* Center Bow + White Heart */}
        <path d="M62 93 L54 113 M66 93 L74 113" stroke="#B81D5B" strokeWidth="5.0" strokeLinecap="round" />
        <path d="M62 93 L54 113 M66 93 L74 113" stroke="#FF7EB6" strokeWidth="2.8" strokeLinecap="round" />
        <path
          d="M64 89 C55 80 46 83 48 91 C50 97 58 96 64 91 Z"
          fill="#FF4F9A"
          stroke="#B81D5B"
          strokeWidth="2.2"
          strokeLinejoin="round"
        />
        <path
          d="M64 89 C73 80 82 83 80 91 C78 97 70 96 64 91 Z"
          fill="#FF4F9A"
          stroke="#B81D5B"
          strokeWidth="2.2"
          strokeLinejoin="round"
        />
        <path
          d="M64 87.2 C62.3 84.8 59 85.2 59 87.8 C59 90.4 64 93.8 64 93.8 C64 93.8 69 90.4 69 87.8 C69 85.2 65.7 84.8 64 87.2 Z"
          fill="#FFFFFF"
        />
      </g>

      {/* Top-right sparkle */}
      <path d="M107 18 L109 24 L115 26 L109 28 L107 34 L105 28 L99 26 L105 24 Z" fill="#F9A8D4" />
    </svg>
  );
}
