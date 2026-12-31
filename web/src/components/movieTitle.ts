import type { MovieSummary } from '../types';

export function movieTitle(movie: MovieSummary) {
  if (!movie.titleZh) return movie.title;
  const display = localStorage.getItem('shelf.translationDisplay');
  if (display === 'original') return movie.title;
  return display === 'both' ? `${movie.titleZh} · ${movie.title}` : movie.titleZh;
}
