import { Chess } from 'chess.js';
import { GameMetadata, TimeClass } from '../types/chess';
import { normalizeOpeningFenKey } from '../chess/openings';

export type ExplorerSourceType = 'masters' | 'lichess' | 'my_games';

export interface ExplorerMoveStat {
  uci: string;
  san: string;
  white: number;
  draws: number;
  black: number;
  totalGames: number;
  whitePct: number;
  drawPct: number;
  blackPct: number;
  popularityPct: number;
  averageRating?: number;
  opening?: { eco: string; name: string };
}

export interface ExplorerPositionStats {
  source: ExplorerSourceType;
  fen: string;
  available: boolean;
  unavailableReason?: string;
  white: number;
  draws: number;
  black: number;
  totalGames: number;
  whitePct: number;
  drawPct: number;
  blackPct: number;
  moves: ExplorerMoveStat[];
  opening?: { eco: string; name: string };
  supportedFilters: string[];
  cached?: boolean;
}

export interface MyGamesStatsFilter {
  timeClass?: TimeClass | 'all';
  playerName?: string;
  playerColor?: 'all' | 'w' | 'b';
  sinceYear?: number;
  untilYear?: number;
}

const remoteCache = new Map<string, ExplorerPositionStats>();

/**
 * Largest-remainder rounding so White% + Draw% + Black% always sum to 100.
 */
function roundTriplet(w: number, d: number, b: number): { whitePct: number; drawPct: number; blackPct: number } {
  const total = w + d + b;
  if (total <= 0) return { whitePct: 0, drawPct: 0, blackPct: 0 };
  const exact = [
    { k: 'w', v: (w / total) * 100 },
    { k: 'd', v: (d / total) * 100 },
    { k: 'b', v: (b / total) * 100 },
  ];
  const floored = exact.map((e) => ({ k: e.k, f: Math.floor(e.v), rem: e.v - Math.floor(e.v) }));
  let diff = 100 - floored.reduce((s, e) => s + e.f, 0);
  const byRem = [...floored].sort((a, c) => c.rem - a.rem);
  for (let i = 0; i < diff && i < byRem.length; i++) {
    byRem[i].f += 1;
  }
  const map = new Map(byRem.map((x) => [x.k, x.f]));
  return {
    whitePct: map.get('w') || 0,
    drawPct: map.get('d') || 0,
    blackPct: map.get('b') || 0,
  };
}

export class OpeningStatisticsService {
  static clearCache(): void {
    remoteCache.clear();
  }

  /**
   * Queries Lichess Masters Database (public anonymous HTTPS API) or Lichess Online DB (token-gated).
   */
  static async fetchRemoteStats(params: {
    source: 'masters' | 'lichess';
    fen: string;
    sinceYear?: number;
    untilYear?: number;
    speeds?: string[];
    ratings?: number[];
    lichessToken?: string;
    signal?: AbortSignal;
  }): Promise<ExplorerPositionStats> {
    const { source, fen, sinceYear, untilYear, speeds, ratings, lichessToken, signal } = params;

    if (source === 'lichess' && !lichessToken?.trim()) {
      return {
        source: 'lichess',
        fen,
        available: false,
        unavailableReason:
          'Lichess Public Online Explorer requires authentication (HTTP 401 anonymously). Switch to Masters or My Games, or supply an optional session read token.',
        white: 0,
        draws: 0,
        black: 0,
        totalGames: 0,
        whitePct: 0,
        drawPct: 0,
        blackPct: 0,
        moves: [],
        supportedFilters: ['ratings', 'speeds', 'since', 'until (requires Lichess token)'],
      };
    }

    const qs = new URLSearchParams({ fen });
    if (sinceYear) qs.set('since', source === 'masters' ? String(sinceYear) : `${sinceYear}-01`);
    if (untilYear) qs.set('until', source === 'masters' ? String(untilYear) : `${untilYear}-12`);
    if (source === 'lichess') {
      if (speeds && speeds.length > 0) qs.set('speeds', speeds.join(','));
      if (ratings && ratings.length > 0) qs.set('ratings', ratings.join(','));
    }

    const endpoint =
      source === 'masters'
        ? `https://explorer.lichess.ovh/masters?${qs.toString()}`
        : `https://explorer.lichess.ovh/lichess?${qs.toString()}`;

    const cacheKey = `${source}:${endpoint}`;
    const cached = remoteCache.get(cacheKey);
    if (cached) return { ...cached, cached: true };

    try {
      const headers: Record<string, string> = {};
      if (source === 'lichess' && lichessToken?.trim()) {
        headers['Authorization'] = `Bearer ${lichessToken.trim()}`;
      }
      const res = await fetch(endpoint, { headers, signal });
      if (res.status === 401) {
        return {
          source,
          fen,
          available: false,
          unavailableReason: 'Authorization required (HTTP 401) for this remote explorer endpoint.',
          white: 0,
          draws: 0,
          black: 0,
          totalGames: 0,
          whitePct: 0,
          drawPct: 0,
          blackPct: 0,
          moves: [],
          supportedFilters: [],
        };
      }
      if (res.status === 429) {
        return {
          source,
          fen,
          available: false,
          unavailableReason: 'Remote Explorer rate limit reached (HTTP 429). Please wait a moment and retry.',
          white: 0,
          draws: 0,
          black: 0,
          totalGames: 0,
          whitePct: 0,
          drawPct: 0,
          blackPct: 0,
          moves: [],
          supportedFilters: [],
        };
      }
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }

      const data = await res.json();
      const total = (data.white || 0) + (data.draws || 0) + (data.black || 0);
      const headerTriplet = roundTriplet(data.white || 0, data.draws || 0, data.black || 0);

      const moves: ExplorerMoveStat[] = (data.moves || []).map((m: any) => {
        const mTotal = (m.white || 0) + (m.draws || 0) + (m.black || 0);
        const pcts = roundTriplet(m.white || 0, m.draws || 0, m.black || 0);
        return {
          uci: m.uci,
          san: m.san,
          white: m.white || 0,
          draws: m.draws || 0,
          black: m.black || 0,
          totalGames: mTotal,
          ...pcts,
          popularityPct: total > 0 ? Math.round((mTotal / total) * 1000) / 10 : 0,
          averageRating: typeof m.averageRating === 'number' ? m.averageRating : undefined,
          opening: m.opening ? { eco: m.opening.eco, name: m.opening.name } : undefined,
        };
      });

      const result: ExplorerPositionStats = {
        source,
        fen,
        available: true,
        white: data.white || 0,
        draws: data.draws || 0,
        black: data.black || 0,
        totalGames: total,
        ...headerTriplet,
        moves,
        opening: data.opening ? { eco: data.opening.eco, name: data.opening.name } : undefined,
        supportedFilters:
          source === 'masters'
            ? ['sinceYear', 'untilYear (Master games 2200+ OTB)']
            : ['ratings', 'speeds', 'sinceYear', 'untilYear'],
      };
      remoteCache.set(cacheKey, result);
      return result;
    } catch (err: any) {
      if (err?.name === 'AbortError') throw err;
      return {
        source,
        fen,
        available: false,
        unavailableReason: `Remote database unavailable (${err?.message || 'network error'}). Local My Games & Opening Tree remain active.`,
        white: 0,
        draws: 0,
        black: 0,
        totalGames: 0,
        whitePct: 0,
        drawPct: 0,
        blackPct: 0,
        moves: [],
        supportedFilters: [],
      };
    }
  }

  /**
   * Computes exact historical opening statistics for `fen` from the user's locally imported games,
   * accounting for transpositions via normalized FEN keys and applying explicit filters.
   */
  static computeMyGamesStats(
    games: GameMetadata[],
    fen: string,
    filter?: MyGamesStatsFilter
  ): ExplorerPositionStats {
    const targetKey = normalizeOpeningFenKey(fen);
    const moveAgg = new Map<
      string,
      { uci: string; san: string; w: number; d: number; b: number; eloSum: number; eloCount: number }
    >();

    let totalW = 0;
    let totalD = 0;
    let totalB = 0;
    const playerTarget = filter?.playerName?.trim().toLowerCase();

    for (const g of games) {
      if (!g.pgn) continue;
      if (filter?.timeClass && filter.timeClass !== 'all' && g.timeClass !== filter.timeClass) continue;
      if (playerTarget) {
        const isW = g.white.toLowerCase().includes(playerTarget);
        const isB = g.black.toLowerCase().includes(playerTarget);
        if (filter?.playerColor === 'w' && !isW) continue;
        if (filter?.playerColor === 'b' && !isB) continue;
        if ((!filter?.playerColor || filter.playerColor === 'all') && !isW && !isB) continue;
      }
      if (filter?.sinceYear || filter?.untilYear) {
        const yr = parseInt((g.date || '').slice(0, 4), 10);
        if (Number.isFinite(yr)) {
          if (filter.sinceYear && yr < filter.sinceYear) continue;
          if (filter.untilYear && yr > filter.untilYear) continue;
        }
      }

      try {
        const chess = new Chess();
        chess.loadPgn(g.pgn);
        const history = chess.history({ verbose: true });
        const replay = new Chess();

        const isW = g.result === '1-0' ? 1 : 0;
        const isD = g.result === '1/2-1/2' ? 1 : 0;
        const isB = g.result === '0-1' ? 1 : 0;
        // Skip ongoing (*) games from win/draw/loss outcome percentages unless counting frequency separately
        const hasCompletedResult = isW + isD + isB === 1;

        for (let i = 0; i < Math.min(history.length, 32); i++) {
          if (normalizeOpeningFenKey(replay.fen()) === targetKey) {
            const mv = history[i];
            const uci = mv.from + mv.to + (mv.promotion || '');
            if (hasCompletedResult) {
              totalW += isW;
              totalD += isD;
              totalB += isB;
            }
            const cur = moveAgg.get(mv.san) || {
              uci,
              san: mv.san,
              w: 0,
              d: 0,
              b: 0,
              eloSum: 0,
              eloCount: 0,
            };
            if (hasCompletedResult) {
              cur.w += isW;
              cur.d += isD;
              cur.b += isB;
            }
            const oppElo = replay.turn() === 'w' ? g.whiteElo : g.blackElo;
            if (typeof oppElo === 'number' && Number.isFinite(oppElo)) {
              cur.eloSum += oppElo;
              cur.eloCount += 1;
            }
            moveAgg.set(mv.san, cur);
            break;
          }
          replay.move(history[i]);
        }
      } catch {
        // Skip invalid PGN
      }
    }

    const total = totalW + totalD + totalB;
    const headerPcts = roundTriplet(totalW, totalD, totalB);
    const moves: ExplorerMoveStat[] = Array.from(moveAgg.values())
      .map((item) => {
        const mTotal = item.w + item.d + item.b;
        const pcts = roundTriplet(item.w, item.d, item.b);
        return {
          uci: item.uci,
          san: item.san,
          white: item.w,
          draws: item.d,
          black: item.b,
          totalGames: mTotal,
          ...pcts,
          popularityPct: total > 0 ? Math.round((mTotal / total) * 1000) / 10 : 0,
          averageRating: item.eloCount > 0 ? Math.round(item.eloSum / item.eloCount) : undefined,
        };
      })
      .sort((a, b) => b.totalGames - a.totalGames);

    return {
      source: 'my_games',
      fen,
      available: true,
      white: totalW,
      draws: totalD,
      black: totalB,
      totalGames: total,
      ...headerPcts,
      moves,
      supportedFilters: ['timeClass', 'playerName', 'playerColor', 'sinceYear', 'untilYear'],
    };
  }
}
