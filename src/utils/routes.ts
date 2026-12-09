/**
 * Centralized typed route-building helpers to prevent route mismatches and unencoded IDs.
 */

export interface AnalysisRouteOptions {
  gameIds?: string[];
  source?: 'retrieved' | 'newly_imported' | 'selected';
}

export interface ReviewRouteOptions {
  autoReview?: boolean;
  forceReanalyse?: boolean;
  depth?: number;
}

export function buildAnalysisRoute(options?: AnalysisRouteOptions): string {
  const params = new URLSearchParams();
  if (options?.gameIds && options.gameIds.length > 0) {
    params.set('gameIds', options.gameIds.join(','));
  }
  if (options?.source) {
    params.set('source', options.source);
  }
  const qs = params.toString();
  return qs ? `/analysis?${qs}` : '/analysis';
}

export function buildReviewRoute(gameId: string, options?: ReviewRouteOptions): string {
  const params = new URLSearchParams();
  params.set('gameId', gameId);
  if (options?.autoReview) {
    params.set('autoReview', '1');
  }
  if (options?.forceReanalyse) {
    params.set('forceReanalyse', '1');
  }
  if (options?.depth !== undefined && Number.isFinite(options.depth)) {
    params.set('depth', String(options.depth));
  }
  return `/review?${params.toString()}`;
}

export function buildReportRoute(gameId: string): string {
  return `/report/${encodeURIComponent(gameId)}`;
}

export function parseGameIdsParam(searchParams: URLSearchParams): string[] {
  const raw = searchParams.get('gameIds');
  if (!raw) return [];
  const seen = new Set<string>();
  const ids: string[] = [];
  for (const part of raw.split(',')) {
    const trimmed = part.trim();
    if (trimmed && !seen.has(trimmed)) {
      seen.add(trimmed);
      ids.push(trimmed);
    }
  }
  return ids;
}
