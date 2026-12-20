/**
 * Centralized typed route-building helpers to prevent route mismatches and unencoded IDs.
 */
import { ChessPlatform } from '../types/chess';
import { createSelectionRef, readSelectionRef } from './selectionStore';

export interface AnalysisRouteOptions {
  gameIds?: string[];
  source?: 'retrieved' | 'newly_imported' | 'selected';
}

export interface ReviewRouteOptions {
  autoReview?: boolean;
  forceReanalyse?: boolean;
  depth?: number;
  ply?: number;
  source?: 'drill' | 'skill' | 'import' | 'analysis';
  puzzleId?: string;
}

export interface DrillsRouteOptions {
  puzzleId?: string;
  gameId?: string;
}

export interface LiveRouteOptions {
  gameId?: string;
  roundId?: string;
  tab?: 'games' | 'tournaments' | 'upcoming' | 'completed' | 'followed' | 'saved' | 'import';
}

export type PlayerRouteTab =
  | 'overview'
  | 'games'
  | 'ratings'
  | 'abilities'
  | 'progress'
  | 'openings'
  | 'endgames'
  | 'training'
  | 'management'
  | 'career'
  | 'progression'
  | 'skills';

export interface PlayerRouteOptions {
  playerId?: string;
  username?: string;
  tab?: PlayerRouteTab;
  sessionId?: string;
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
  if (options?.ply !== undefined && Number.isFinite(options.ply) && options.ply >= 0) {
    params.set('ply', String(Math.floor(options.ply)));
  }
  if (options?.source) {
    params.set('source', options.source);
  }
  if (options?.puzzleId) {
    params.set('puzzleId', options.puzzleId);
  }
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

export function buildDrillsRoute(options?: DrillsRouteOptions): string {
  const params = new URLSearchParams();
  if (options?.puzzleId) {
    params.set('puzzleId', options.puzzleId);
  }
  if (options?.gameId) {
    params.set('gameId', options.gameId);
  }
  const qs = params.toString();
  return qs ? `/drills?${qs}` : '/drills';
}

export function buildReportRoute(gameId: string): string {
  return `/report/${encodeURIComponent(gameId)}`;
}

export function buildSessionRoute(sessionId: string): string {
  return `/analysis/session/${encodeURIComponent(sessionId)}`;
}

export function buildPlayerRoute(options?: PlayerRouteOptions): string {
  const params = new URLSearchParams();
  if (options?.tab) params.set('tab', options.tab);
  if (options?.sessionId) params.set('sessionId', options.sessionId);

  if (options?.playerId) {
    const qs = params.toString();
    const base = `/player/${encodeURIComponent(options.playerId)}`;
    return qs ? `${base}?${qs}` : base;
  }

  if (options?.username) {
    params.set('username', options.username);
    return `/player?${params.toString()}`;
  }

  const qs = params.toString();
  return qs ? `/player?${qs}` : '/player';
}

export function buildLiveRoute(options?: LiveRouteOptions): string {
  const params = new URLSearchParams();
  if (options?.tab) params.set('tab', options.tab);
  if (options?.gameId) params.set('gameId', options.gameId);
  if (options?.roundId) params.set('roundId', options.roundId);
  const qs = params.toString();
  return qs ? `/live?${qs}` : '/live';
}

export interface CompareRouteOptions {
  mode?: 'cohort' | 'period' | 'players';
  players?: string[];
  playerIds?: string[];
  sessionId?: string;
  scope?: 'batch' | 'career';
}

export function buildCompareRoute(options?: CompareRouteOptions): string {
  const params = new URLSearchParams();
  if (options?.mode) params.set('mode', options.mode);
  if (options?.sessionId) params.set('sessionId', options.sessionId);
  if (options?.scope) params.set('scope', options.scope);
  if (options?.players) {
    for (const p of options.players) {
      const trimmed = p.trim();
      if (trimmed) params.append('player', trimmed);
    }
  }
  if (options?.playerIds) {
    for (const id of options.playerIds) {
      const trimmed = id.trim();
      if (trimmed) params.append('playerId', trimmed);
    }
  }
  const qs = params.toString();
  return qs ? `/compare?${qs}` : '/compare';
}

export function buildToolsRoute(): string {
  return '/tools';
}

export function buildLibraryRoute(params?: { q?: string }): string {
  const qs = new URLSearchParams();
  if (params?.q?.trim()) qs.set('q', params.q.trim());
  const str = qs.toString();
  return str ? `/library?${str}` : '/library';
}

export type BatchSubRoute =
  | 'overview'
  | 'games'
  | 'opponents'
  | 'abilities'
  | 'moves'
  | 'diagnostics';

export function buildBatchSubRoute(
  sessionId: string,
  sub: BatchSubRoute,
  options?: { dimensionKey?: string; opponentKey?: string }
): string {
  const safeSession = encodeURIComponent(sessionId.trim());
  const base = `/analysis/session/${safeSession}`;
  if (sub === 'overview') return base;
  if (sub === 'abilities' && options?.dimensionKey) {
    return `${base}/abilities/${encodeURIComponent(options.dimensionKey)}`;
  }
  const suffix = `${base}/${sub}`;
  if (sub === 'opponents' && options?.opponentKey) {
    return `${suffix}?opponent=${encodeURIComponent(options.opponentKey)}`;
  }
  return suffix;
}

export interface BatchSelectionNavOptions {
  player?: string;
  playerId?: string;
  platform?: ChessPlatform | 'local' | 'mixed';
  sourceLabel?: string;
}

export function buildBatchAnalysisRoute(
  gameIds: string[],
  options?: BatchSelectionNavOptions
): string {
  const uniqueIds = Array.from(new Set(gameIds.map((g) => g.trim()).filter(Boolean)));
  const params = new URLSearchParams();
  if (uniqueIds.length > 20) {
    const selRef = createSelectionRef({
      gameIds: uniqueIds,
      requestedPlayer: options?.player,
      requestedPlayerId: options?.playerId,
      requestedPlatform: options?.platform,
      sourceLabel: options?.sourceLabel,
    });
    params.set('selRef', selRef);
  } else if (uniqueIds.length > 0) {
    params.set('gameIds', uniqueIds.join(','));
  }
  if (options?.player?.trim()) params.set('player', options.player.trim());
  if (options?.playerId?.trim()) params.set('playerId', options.playerId.trim());
  if (options?.platform) params.set('platform', options.platform);
  const qs = params.toString();
  return qs ? `/analysis?${qs}` : '/analysis';
}

export function resolveAnalysisSelection(searchParams: URLSearchParams): {
  gameIds: string[];
  selRef: string | null;
  selRefExpired: boolean;
  requestedPlayer?: string;
  requestedPlayerId?: string;
  requestedPlatform?: ChessPlatform | 'local' | 'mixed';
} {
  const selRef = searchParams.get('selRef')?.trim() || null;
  const paramPlayer = searchParams.get('player')?.trim() || undefined;
  const paramPlayerId = searchParams.get('playerId')?.trim() || undefined;
  const paramPlatform = (searchParams.get('platform')?.trim() || undefined) as
    | ChessPlatform
    | 'local'
    | 'mixed'
    | undefined;

  if (selRef) {
    const stored = readSelectionRef(selRef);
    if (!stored) {
      return {
        gameIds: [],
        selRef,
        selRefExpired: true,
        requestedPlayer: paramPlayer,
        requestedPlayerId: paramPlayerId,
        requestedPlatform: paramPlatform,
      };
    }
    return {
      gameIds: stored.gameIds,
      selRef,
      selRefExpired: false,
      requestedPlayer: stored.requestedPlayer || paramPlayer,
      requestedPlayerId: stored.requestedPlayerId || paramPlayerId,
      requestedPlatform: stored.requestedPlatform || paramPlatform,
    };
  }

  return {
    gameIds: parseGameIdsParam(searchParams),
    selRef: null,
    selRefExpired: false,
    requestedPlayer: paramPlayer,
    requestedPlayerId: paramPlayerId,
    requestedPlatform: paramPlatform,
  };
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
