import { useEffect, useState, type CSSProperties, type ImgHTMLAttributes } from 'react';

interface PosterImageProps extends Omit<ImgHTMLAttributes<HTMLImageElement>, 'src'> {
  src: string;
  /**
   * 'portrait': 2:3 poster wall / detail card / square actor fallback.
   * Standard JAV DVD double-covers (~800x538, aspect 1.32-1.65) are right-aligned
   * so the crisp front cover fills the frame without showing the spine or back cover.
   * 'landscape': full cover centered.
   */
  framing: 'portrait' | 'landscape';
}

function isLikelyJavFanart(src: string): boolean {
  return src.includes('/media/fanart/');
}

function isStandardJavCoverRatio(width: number, height: number): boolean {
  if (!width || !height) return false;
  const ratio = width / height;
  return ratio >= 1.32 && ratio <= 1.65;
}

export function PosterImage({ src, framing, style, onLoad, ...rest }: PosterImageProps) {
  const [objectPosition, setObjectPosition] = useState<string>(() =>
    framing === 'portrait' && isLikelyJavFanart(src) ? 'right center' : 'center center',
  );

  useEffect(() => {
    setObjectPosition(framing === 'portrait' && isLikelyJavFanart(src) ? 'right center' : 'center center');
  }, [src, framing]);

  const mergedStyle: CSSProperties = {
    ...style,
    objectFit: 'cover',
    objectPosition,
  };

  return (
    <img
      {...rest}
      src={src}
      style={mergedStyle}
      onLoad={(e) => {
        if (framing === 'portrait') {
          const img = e.currentTarget;
          const nextPos = isStandardJavCoverRatio(img.naturalWidth, img.naturalHeight)
            ? 'right center'
            : 'center center';
          setObjectPosition((prev) => (prev === nextPos ? prev : nextPos));
        }
        onLoad?.(e);
      }}
    />
  );
}
