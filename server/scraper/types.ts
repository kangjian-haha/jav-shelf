export type ActorGender = 'female' | 'male' | 'unknown';

export interface ActorExternalUrls {
  javbusUrl?: string;
  javdbUrl?: string;
}

export interface ScrapedMetadata {
  source: string;
  sourceUrl?: string | null;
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
  communityRating?: number | null;
  communityRatingCount?: number | null;
  posterUrl?: string | null;
  fanartUrl?: string | null;
  extrafanartUrls: string[];
  extrafanartFallbacks?: Record<string, string>;
  actors: string[];
  actorGenders?: Record<string, ActorGender>;
  actorUrls?: Record<string, ActorExternalUrls>;
  actorAvatars?: Record<string, string>;
  tags: string[];
  referer?: string;
}

export interface ScraperContext {
  proxyEnabled: boolean;
  proxyUrl: string;
  javbusBaseUrl?: string;
  javbusCookie?: string;
  javdbBaseUrl?: string;
  javdbCookie?: string;
  customScraperUrl: string;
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
