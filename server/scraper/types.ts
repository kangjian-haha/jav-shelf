export interface ScrapedMetadata {
  source: string;
  code: string;
  title: string;
  originalTitle?: string | null;
  plot?: string | null;
  studio?: string | null;
  label?: string | null;
  series?: string | null;
  director?: string | null;
  releaseDate?: string | null;
  year?: number | null;
  durationSec?: number | null;
  posterUrl?: string | null;
  fanartUrl?: string | null;
  extrafanartUrls: string[];
  actors: string[];
  actorAvatars?: Record<string, string>;
  tags: string[];
  referer?: string;
}

export type SessionFetchText = (
  url: string,
  opts?: {
    proxyEnabled?: boolean;
    proxyUrl?: string;
    headers?: Record<string, string>;
    timeoutMs?: number;
  },
) => Promise<{ status: number; body: string }>;

export type SessionDownloadBinary = (
  url: string,
  destPath: string,
  opts?: {
    proxyEnabled?: boolean;
    proxyUrl?: string;
    headers?: Record<string, string>;
    timeoutMs?: number;
  },
) => Promise<boolean>;

export type SessionFetchBuffer = (
  url: string,
  opts?: {
    proxyEnabled?: boolean;
    proxyUrl?: string;
    headers?: Record<string, string>;
    timeoutMs?: number;
  },
) => Promise<{ contentType: string; data: Buffer } | null>;

export interface ScraperContext {
  proxyEnabled: boolean;
  proxyUrl: string;
  javbusBaseUrl?: string;
  javbusCookie?: string;
  javdbBaseUrl?: string;
  javdbCookie?: string;
  customScraperUrl: string;
  javdbFetchText?: SessionFetchText;
  javdbDownloadBinary?: SessionDownloadBinary;
  javdbFetchBuffer?: SessionFetchBuffer;
}

export interface ScraperProvider {
  readonly id: string;
  readonly name: string;
  scrape(code: string, ctx: ScraperContext): Promise<ScrapedMetadata | null>;
}

export interface ScrapeQueueStatus {
  running: boolean;
  currentMovieId: string | null;
  currentCode: string | null;
  queuedCount: number;
  completedCount: number;
  failedCount: number;
  recentLogs: {
    timestamp: string;
    code: string;
    status: 'ok' | 'failed' | 'fallback';
    message: string;
  }[];
}
