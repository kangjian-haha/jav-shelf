import { Building2 } from 'lucide-react';
import { resolveBundledStudioLogo } from './studioAssets';

interface StudioLogoProps {
  name: string;
  size?: number;
  className?: string;
}

export function StudioLogo({ name, size = 36, className = '' }: StudioLogoProps) {
  const bundled = resolveBundledStudioLogo(name);

  if (bundled) {
    return (
      <span
        className={`studio-logo-box studio-plate-${bundled.plate} ${className}`}
        style={{ width: Math.round(size * 1.45), height: size, padding: Math.max(2, Math.round(size * 0.12)) }}
      >
        <img src={bundled.url} alt={name} loading="lazy" style={{ objectFit: 'contain' }} />
      </span>
    );
  }

  const trimmed = name?.trim();
  if (!trimmed) {
    return (
      <span
        className={`studio-logo-box studio-logo-placeholder ${className}`}
        style={{ width: Math.round(size * 1.45), height: size }}
      >
        <Building2 size={Math.max(12, Math.round(size * 0.48))} color="var(--text-muted)" />
      </span>
    );
  }

  return (
    <span
      className={`studio-logo-box studio-plate-light studio-logo-text-plate ${className}`}
      style={{ width: Math.round(size * 1.45), height: size }}
      title={trimmed}
    >
      <span className="studio-logo-text-label">{trimmed}</span>
    </span>
  );
}
