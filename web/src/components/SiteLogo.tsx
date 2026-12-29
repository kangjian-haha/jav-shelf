import { Code2, FileText, Pencil, Puzzle, Sparkles } from 'lucide-react';
import { useState } from 'react';
import javbusLogoUrl from '../assets/javbus-logo.png';

export type BrandSite = 'javbus' | 'javdb' | 'wikipedia';

interface SiteLogoProps {
  site: BrandSite;
  /** Visual height in px (width scales proportionally to each brand's aspect ratio) */
  height?: number;
  className?: string;
}

export function JavDbWordmarkSvg({ height = 20, className = '' }: { height?: number; className?: string }) {
  const width = Math.round((height * 326) / 111);
  return (
    <svg
      width={width}
      height={height}
      viewBox="0 0 326 111"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`site-wordmark-svg ${className}`}
      aria-label="JavDB"
    >
      <rect x="166" y="11" width="160" height="93" rx="10" fill="#2F80ED" />
      <path
        d="M196.781 27.0078H213.41C217.736 27.0078 221.445 27.4089 224.539 28.2109C227.633 29.013 230.44 30.5169 232.961 32.7227C239.521 38.3372 242.801 46.8737 242.801 58.332C242.801 62.1133 242.471 65.5651 241.812 68.6875C241.154 71.8099 240.137 74.6315 238.762 77.1523C237.387 79.6445 235.625 81.8789 233.477 83.8555C231.786 85.3737 229.939 86.5911 227.934 87.5078C225.928 88.4245 223.766 89.069 221.445 89.4414C219.154 89.8138 216.561 90 213.668 90H197.039C194.719 90 192.971 89.6562 191.797 88.9688C190.622 88.2526 189.849 87.2643 189.477 86.0039C189.133 84.7148 188.961 83.0534 188.961 81.0195V34.8281C188.961 32.0781 189.577 30.0872 190.809 28.8555C192.04 27.6237 194.031 27.0078 196.781 27.0078ZM201.723 37.1055V79.8594H211.391C213.51 79.8594 215.172 79.8021 216.375 79.6875C217.578 79.5729 218.824 79.2865 220.113 78.8281C221.402 78.3698 222.52 77.7253 223.465 76.8945C227.733 73.2852 229.867 67.069 229.867 58.2461C229.867 52.0299 228.922 47.375 227.031 44.2812C225.169 41.1875 222.863 39.2253 220.113 38.3945C217.363 37.5352 214.04 37.1055 210.145 37.1055H201.723ZM280.914 90H261.664C258.885 90 256.895 89.3841 255.691 88.1523C254.517 86.8919 253.93 84.901 253.93 82.1797V34.8281C253.93 32.0495 254.531 30.0586 255.734 28.8555C256.966 27.6237 258.943 27.0078 261.664 27.0078H282.074C285.082 27.0078 287.689 27.194 289.895 27.5664C292.1 27.9388 294.077 28.6549 295.824 29.7148C297.314 30.6029 298.632 31.7344 299.777 33.1094C300.923 34.4557 301.797 35.9596 302.398 37.6211C303 39.2539 303.301 40.987 303.301 42.8203C303.301 49.1224 300.15 53.7344 293.848 56.6562C302.126 59.2917 306.266 64.4193 306.266 72.0391C306.266 75.5625 305.363 78.7422 303.559 81.5781C301.754 84.3854 299.319 86.4622 296.254 87.8086C294.335 88.6107 292.129 89.1836 289.637 89.5273C287.145 89.8424 284.237 90 280.914 90ZM279.969 62.0273H266.691V80.418H280.398C289.021 80.418 293.332 77.3099 293.332 71.0938C293.332 67.9141 292.215 65.6081 289.98 64.1758C287.746 62.7435 284.409 62.0273 279.969 62.0273ZM266.691 36.5898V52.875H278.379C281.559 52.875 284.008 52.5742 285.727 51.9727C287.474 51.3711 288.806 50.2253 289.723 48.5352C290.439 47.332 290.797 45.9857 290.797 44.4961C290.797 41.3164 289.665 39.2109 287.402 38.1797C285.139 37.1198 281.688 36.5898 277.047 36.5898H266.691Z"
        fill="white"
      />
      <path
        d="M47.4375 29.5469V65.5469C47.4375 68.6719 47.2969 71.3281 47.0156 73.5156C46.7656 75.7031 46.1719 77.9219 45.2344 80.1719C43.6719 83.9531 41.0938 86.9062 37.5 89.0312C33.9062 91.125 29.5312 92.1719 24.375 92.1719C19.7188 92.1719 15.8281 91.4375 12.7031 89.9688C9.60938 88.5 7.10938 86.125 5.20312 82.8438C4.20312 81.0938 3.39062 79.0781 2.76562 76.7969C2.14062 74.5156 1.82812 72.3438 1.82812 70.2812C1.82812 68.0938 2.4375 66.4219 3.65625 65.2656C4.875 64.1094 6.4375 63.5312 8.34375 63.5312C10.1875 63.5312 11.5781 64.0625 12.5156 65.125C13.4531 66.1875 14.1719 67.8438 14.6719 70.0938C15.2031 72.5 15.7344 74.4219 16.2656 75.8594C16.7969 77.2969 17.6875 78.5312 18.9375 79.5625C20.1875 80.5938 21.9688 81.1094 24.2812 81.1094C30.4375 81.1094 33.5156 76.5938 33.5156 67.5625V29.5469C33.5156 26.7344 34.125 24.625 35.3438 23.2188C36.5938 21.8125 38.2812 21.1094 40.4062 21.1094C42.5625 21.1094 44.2656 21.8125 45.5156 23.2188C46.7969 24.625 47.4375 26.7344 47.4375 29.5469ZM93.9844 84.9531C90.8906 87.3594 87.8906 89.1719 84.9844 90.3906C82.1094 91.5781 78.875 92.1719 75.2812 92.1719C72 92.1719 69.1094 91.5312 66.6094 90.25C64.1406 88.9375 62.2344 87.1719 60.8906 84.9531C59.5469 82.7344 58.875 80.3281 58.875 77.7344C58.875 74.2344 59.9844 71.25 62.2031 68.7812C64.4219 66.3125 67.4688 64.6562 71.3438 63.8125C72.1562 63.625 74.1719 63.2031 77.3906 62.5469C80.6094 61.8906 83.3594 61.2969 85.6406 60.7656C87.9531 60.2031 90.4531 59.5312 93.1406 58.75C92.9844 55.375 92.2969 52.9062 91.0781 51.3438C89.8906 49.75 87.4062 48.9531 83.625 48.9531C80.375 48.9531 77.9219 49.4062 76.2656 50.3125C74.6406 51.2188 73.2344 52.5781 72.0469 54.3906C70.8906 56.2031 70.0625 57.4062 69.5625 58C69.0938 58.5625 68.0625 58.8438 66.4688 58.8438C65.0312 58.8438 63.7812 58.3906 62.7188 57.4844C61.6875 56.5469 61.1719 55.3594 61.1719 53.9219C61.1719 51.6719 61.9688 49.4844 63.5625 47.3594C65.1562 45.2344 67.6406 43.4844 71.0156 42.1094C74.3906 40.7344 78.5938 40.0469 83.625 40.0469C89.25 40.0469 93.6719 40.7188 96.8906 42.0625C100.109 43.375 102.375 45.4688 103.688 48.3438C105.031 51.2188 105.703 55.0312 105.703 59.7812C105.703 62.7812 105.688 65.3281 105.656 67.4219C105.656 69.5156 105.641 71.8438 105.609 74.4062C105.609 76.8125 106 79.3281 106.781 81.9531C107.594 84.5469 108 86.2188 108 86.9688C108 88.2812 107.375 89.4844 106.125 90.5781C104.906 91.6406 103.516 92.1719 101.953 92.1719C100.641 92.1719 99.3438 91.5625 98.0625 90.3438C96.7812 89.0938 95.4219 87.2969 93.9844 84.9531ZM93.1406 66.4375C91.2656 67.125 88.5312 67.8594 84.9375 68.6406C81.375 69.3906 78.9062 69.9531 77.5312 70.3281C76.1562 70.6719 74.8438 71.375 73.5938 72.4375C72.3438 73.4688 71.7188 74.9219 71.7188 76.7969C71.7188 78.7344 72.4531 80.3906 73.9219 81.7656C75.3906 83.1094 77.3125 83.7812 79.6875 83.7812C82.2188 83.7812 84.5469 83.2344 86.6719 82.1406C88.8281 81.0156 90.4062 79.5781 91.4062 77.8281C92.5625 75.8906 93.1406 72.7031 93.1406 68.2656V66.4375ZM125.344 48.1094L135.703 77.1719L146.859 46.8438C147.734 44.4062 148.594 42.6875 149.438 41.6875C150.281 40.6562 151.562 40.1406 153.281 40.1406C154.906 40.1406 156.281 40.6875 157.406 41.7812C158.562 42.875 159.141 44.1406 159.141 45.5781C159.141 46.1406 159.031 46.7969 158.812 47.5469C158.625 48.2969 158.391 49 158.109 49.6562C157.859 50.3125 157.562 51.0625 157.219 51.9062L144.938 82.375C144.594 83.25 144.141 84.3594 143.578 85.7031C143.047 87.0469 142.438 88.2031 141.75 89.1719C141.094 90.1094 140.266 90.8438 139.266 91.375C138.297 91.9062 137.109 92.1719 135.703 92.1719C133.891 92.1719 132.438 91.7656 131.344 90.9531C130.281 90.1094 129.484 89.2031 128.953 88.2344C128.453 87.2344 127.594 85.2812 126.375 82.375L114.188 52.2344C113.906 51.4844 113.609 50.7344 113.297 49.9844C113.016 49.2344 112.766 48.4688 112.547 47.6875C112.359 46.9062 112.266 46.2344 112.266 45.6719C112.266 44.7969 112.531 43.9375 113.062 43.0938C113.594 42.2188 114.328 41.5156 115.266 40.9844C116.203 40.4219 117.219 40.1406 118.312 40.1406C120.438 40.1406 121.891 40.75 122.672 41.9688C123.484 43.1875 124.375 45.2344 125.344 48.1094Z"
        fill="currentColor"
      />
    </svg>
  );
}

export function SiteLogo({ site, height = 18, className = '' }: SiteLogoProps) {
  const [wikiFailed, setWikiFailed] = useState(false);

  if (site === 'javdb') {
    return <JavDbWordmarkSvg height={height} className={className} />;
  }

  if (site === 'javbus') {
    return (
      <img
        src={javbusLogoUrl}
        alt="JavBus"
        className={`site-wordmark-img ${className}`}
        style={{ height, width: 'auto' }}
      />
    );
  }

  if (wikiFailed) {
    return (
      <span
        className={`site-logo-fallback site-wikipedia ${className}`}
        style={{ width: height, height, fontSize: Math.max(9, Math.round(height * 0.56)) }}
      >
        W
      </span>
    );
  }

  return (
    <img
      src="/api/assets/site-logo/wikipedia"
      alt="Wikipedia"
      width={height}
      height={height}
      loading="lazy"
      className={`site-logo-img ${className}`}
      style={{ width: height, height }}
      onError={() => setWikiFailed(true)}
    />
  );
}

export function parseScraperSourceInfo(rawSource: string | null | undefined): {
  label: string;
  site?: BrandSite;
  hasWordmark: boolean;
  kind: 'site' | 'userscript' | 'custom' | 'nfo' | 'manual' | 'auto' | 'other';
} {
  const s = (rawSource || '').trim().toLowerCase();
  if (s === 'javdb') return { label: 'JavDB', site: 'javdb', hasWordmark: true, kind: 'site' };
  if (s === 'javbus') return { label: 'JavBus', site: 'javbus', hasWordmark: true, kind: 'site' };
  if (s === 'userscript-javdb') return { label: '油猴', site: 'javdb', hasWordmark: true, kind: 'userscript' };
  if (s === 'userscript-javbus') return { label: '油猴', site: 'javbus', hasWordmark: true, kind: 'userscript' };
  if (s.startsWith('userscript')) return { label: '油猴剪藏', hasWordmark: false, kind: 'userscript' };
  if (s === 'custom') return { label: '自定义 API', hasWordmark: false, kind: 'custom' };
  if (s === 'nfo') return { label: '本地 NFO', hasWordmark: false, kind: 'nfo' };
  if (s === 'manual') return { label: '手动编辑', hasWordmark: false, kind: 'manual' };
  if (s === 'auto') return { label: '自动优先级', hasWordmark: false, kind: 'auto' };
  return { label: rawSource || '未知', hasWordmark: false, kind: 'other' };
}

interface SourceLogoIconProps {
  source: string | null | undefined;
  size?: number;
}

export function SourceLogoIcon({ source, size = 16 }: SourceLogoIconProps) {
  const info = parseScraperSourceInfo(source);
  if (info.site) {
    return <SiteLogo site={info.site} height={size} />;
  }
  switch (info.kind) {
    case 'userscript':
      return <Puzzle size={size} color="var(--accent)" />;
    case 'custom':
      return <Code2 size={size} color="var(--accent-amber)" />;
    case 'nfo':
      return <FileText size={size} color="var(--text-secondary)" />;
    case 'manual':
      return <Pencil size={size} color="var(--accent)" />;
    case 'auto':
      return <Sparkles size={size} color="var(--accent)" />;
    default:
      return null;
  }
}

interface SourceBadgeProps {
  source: string | null | undefined;
  prefix?: string;
  height?: number;
  className?: string;
}

export function SourceBadge({ source, prefix, height = 14, className = 'badge badge-part' }: SourceBadgeProps) {
  const info = parseScraperSourceInfo(source);
  const cls = className ? `${className} source-pill-inline` : 'source-pill-inline';
  return (
    <span className={cls}>
      {prefix && <span className="source-pill-prefix">{prefix}</span>}
      {info.kind === 'userscript' && info.site && <span className="source-pill-prefix">油猴 ·</span>}
      <SourceLogoIcon source={source} size={height} />
      {!info.hasWordmark && <span>{info.label}</span>}
    </span>
  );
}
