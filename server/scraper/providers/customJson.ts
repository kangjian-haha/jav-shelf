import { fetchText } from '../httpClient.js';
import type { ScrapedMetadata, ScraperContext, ScraperProvider } from '../types.js';

/**
 * Allows the user to configure a custom JSON metadata endpoint, e.g.:
 *   http://127.0.0.1:8080/api/metadata?code={code}
 * Expected JSON response shape:
 *   { title, studio, label, series, director, releaseDate, durationSec,
 *     posterUrl, fanartUrl, extrafanartUrls, actors, tags, plot }
 */
export class CustomJsonProvider implements ScraperProvider {
  readonly id = 'custom';
  readonly name = '自定义 API';

  async scrape(code: string, ctx: ScraperContext): Promise<ScrapedMetadata | null> {
    const template = ctx.customScraperUrl?.trim();
    if (!template) return null;

    const normalized = code.trim().toUpperCase();
    const url = template.includes('{code}')
      ? template.replace(/\{code\}/g, encodeURIComponent(normalized))
      : `${template}${template.includes('?') ? '&' : '?'}code=${encodeURIComponent(normalized)}`;

    const res = await fetchText(url, {
      proxyEnabled: ctx.proxyEnabled,
      proxyUrl: ctx.proxyUrl,
      headers: { Accept: 'application/json' },
    });

    if (res.status !== 200) return null;
    const data = JSON.parse(res.body) as Record<string, unknown>;
    if (!data || typeof data.title !== 'string' || !data.title.trim()) return null;

    const releaseDate = typeof data.releaseDate === 'string' ? data.releaseDate : null;
    const year = releaseDate ? Number.parseInt(releaseDate.slice(0, 4), 10) : null;

    return {
      source: this.id,
      code: typeof data.code === 'string' ? data.code.toUpperCase() : normalized,
      title: data.title.trim(),
      originalTitle: typeof data.originalTitle === 'string' ? data.originalTitle : null,
      plot: typeof data.plot === 'string' ? data.plot : null,
      studio: typeof data.studio === 'string' ? data.studio : null,
      label: typeof data.label === 'string' ? data.label : null,
      series: typeof data.series === 'string' ? data.series : null,
      director: typeof data.director === 'string' ? data.director : null,
      releaseDate,
      year: year && Number.isFinite(year) ? year : null,
      durationSec: typeof data.durationSec === 'number' ? data.durationSec : null,
      posterUrl: typeof data.posterUrl === 'string' ? data.posterUrl : null,
      fanartUrl: typeof data.fanartUrl === 'string' ? data.fanartUrl : null,
      extrafanartUrls: Array.isArray(data.extrafanartUrls) ? data.extrafanartUrls.map(String) : [],
      actors: Array.isArray(data.actors) ? data.actors.map(String) : [],
      tags: Array.isArray(data.tags) ? data.tags.map(String) : [],
    };
  }
}
