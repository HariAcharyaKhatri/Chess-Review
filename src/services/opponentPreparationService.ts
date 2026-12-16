import { GameMetadata, GameAnalysisResult, TimeClass } from '../types/chess';
import { PgnParser } from '../chess/pgnParser';
import { analyzeOpening } from '../chess/openings';
import { ChessComImporter } from './chessComImporter';
import { LichessImporter } from './lichessImporter';
import { getMoveNumberFromAnalysis } from '../chess/fenUtils';

export interface OpponentOpeningSummary {
  eco: string;
  name: string;
  side: 'w' | 'b';
  gamesCount: number;
  frequencyPct: number;
  wins: number;
  draws: number;
  losses: number;
  scorePct: number | null;
  commonFirstMoves: string[];
  sampleLineSan: string[];
  gameIds: string[];
}

export interface OpponentPreparationReport {
  username: string;
  platform: 'chesscom' | 'lichess' | 'local';
  gamesAnalysed: number;
  sideFilter: 'w' | 'b' | 'all';
  timeClassFilter: TimeClass | 'all';
  firstMoveDistribution: Array<{ move: string; count: number; pct: number }>;
  openings: OpponentOpeningSummary[];
  observedMistakes: Array<{
    gameId: string;
    title: string;
    moveNumber: number;
    ply: number;
    san: string;
    cpl: number;
  }>;
  limitations: string;
}

export class OpponentPreparationService {
  /**
   * Fetches public recent games for a target opponent from Chess.com or Lichess
   * strictly validating that each returned game includes the queried username.
   */
  static async fetchOpponentGames(params: {
    username: string;
    platform: 'chesscom' | 'lichess';
    limit?: number;
  }): Promise<{ games: GameMetadata[]; errors: string[] }> {
    const cleanUser = params.username.trim();
    const limit = Math.max(5, Math.min(100, params.limit || 25));
    if (!cleanUser) {
      throw new Error('Please enter an opponent username.');
    }

    const res =
      params.platform === 'chesscom'
        ? await ChessComImporter.fetchGamesDetailed(cleanUser, limit)
        : await LichessImporter.fetchGamesDetailed(cleanUser, limit);

    const targetLower = cleanUser.toLowerCase();
    const verifiedGames = res.games.filter(
      (g) =>
        g.white.toLowerCase() === targetLower ||
        g.black.toLowerCase() === targetLower
    );

    const errors = [
      ...('archiveErrors' in res ? res.archiveErrors : []),
      ...res.gameErrors.map((e) => e.reason),
    ];

    return { games: verifiedGames, errors };
  }

  /**
   * Builds a frequency-grounded Opponent Preparation Report from real games (no invented predictions).
   */
  static buildPreparationReport(
    games: GameMetadata[],
    username: string,
    options?: {
      platform?: 'chesscom' | 'lichess' | 'local';
      side?: 'w' | 'b' | 'all';
      timeClass?: TimeClass | 'all';
      resultsMap?: Map<string, GameAnalysisResult>;
    }
  ): OpponentPreparationReport {
    const targetLower = username.trim().toLowerCase();
    const sideFilter = options?.side || 'all';
    const timeFilter = options?.timeClass || 'all';
    const platform = options?.platform || 'local';

    const matchedGames = games.filter((g) => {
      if (timeFilter !== 'all' && g.timeClass !== timeFilter) return false;
      const isW = g.white.trim().toLowerCase() === targetLower;
      const isB = g.black.trim().toLowerCase() === targetLower;
      if (!isW && !isB) return false;
      if (sideFilter === 'w' && !isW) return false;
      if (sideFilter === 'b' && !isB) return false;
      return true;
    });

    const firstMoveCounts = new Map<string, number>();
    const observedMistakes: OpponentPreparationReport['observedMistakes'] = [];

    interface Bucket {
      eco: string;
      name: string;
      side: 'w' | 'b';
      count: number;
      w: number;
      d: number;
      l: number;
      firstMoves: Map<string, number>;
      sampleLine: string[];
      gameIds: string[];
    }
    const buckets = new Map<string, Bucket>();

    for (const g of matchedGames) {
      const oppSide: 'w' | 'b' =
        g.white.trim().toLowerCase() === targetLower ? 'w' : 'b';
      if (sideFilter !== 'all' && oppSide !== sideFilter) continue;

      let sans: string[] = [];
      try {
        sans = PgnParser.parseGame(g.pgn, g.id).moves.map((m) => m.san);
      } catch {
        continue;
      }
      if (sans.length === 0) continue;

      const oppFirstMove = oppSide === 'w' ? sans[0] : sans[1];
      if (oppFirstMove) {
        firstMoveCounts.set(oppFirstMove, (firstMoveCounts.get(oppFirstMove) || 0) + 1);
      }

      const info = analyzeOpening(sans.slice(0, 20));
      const eco = g.eco || info?.opening.eco || 'A00';
      const name = (g.openingName || info?.opening.name || 'Unclassified Opening').split(':')[0].trim();
      const key = `${eco}_${oppSide}`;

      const b: Bucket = buckets.get(key) || {
        eco,
        name,
        side: oppSide,
        count: 0,
        w: 0,
        d: 0,
        l: 0,
        firstMoves: new Map(),
        sampleLine: sans.slice(0, 10),
        gameIds: [],
      };
      b.count++;
      b.gameIds.push(g.id);
      if (oppFirstMove) b.firstMoves.set(oppFirstMove, (b.firstMoves.get(oppFirstMove) || 0) + 1);

      if (g.result === '1-0') {
        if (oppSide === 'w') b.w++;
        else b.l++;
      } else if (g.result === '0-1') {
        if (oppSide === 'b') b.w++;
        else b.l++;
      } else if (g.result === '1/2-1/2') {
        b.d++;
      }

      const analysis = options?.resultsMap?.get(g.id);
      if (analysis) {
        for (const m of analysis.moves) {
          if (m.turn === oppSide && m.ply <= 20 && m.centipawnLoss >= 100 && m.isEvaluated) {
            observedMistakes.push({
              gameId: g.id,
              title: `${g.white} vs ${g.black}`,
              moveNumber: getMoveNumberFromAnalysis(m, analysis.moves[0]?.fenBefore || g.initialFen),
              ply: m.ply,
              san: m.san,
              cpl: m.centipawnLoss,
            });
            break;
          }
        }
      }

      buckets.set(key, b);
    }

    const total = matchedGames.length;
    const firstMoveDistribution = Array.from(firstMoveCounts.entries())
      .map(([move, count]) => ({
        move,
        count,
        pct: total > 0 ? Math.round((count / total) * 1000) / 10 : 0,
      }))
      .sort((a, b) => b.count - a.count);

    const openings: OpponentOpeningSummary[] = Array.from(buckets.values())
      .map((b) => {
        const completed = b.w + b.d + b.l;
        return {
          eco: b.eco,
          name: b.name,
          side: b.side,
          gamesCount: b.count,
          frequencyPct: total > 0 ? Math.round((b.count / total) * 1000) / 10 : 0,
          wins: b.w,
          draws: b.d,
          losses: b.l,
          scorePct: completed > 0 ? Math.round(((b.w + 0.5 * b.d) / completed) * 1000) / 10 : null,
          commonFirstMoves: Array.from(b.firstMoves.entries())
            .sort((a, c) => c[1] - a[1])
            .map(([m]) => m),
          sampleLineSan: b.sampleLine,
          gameIds: b.gameIds,
        };
      })
      .sort((a, b) => b.gamesCount - a.gamesCount);

    const limitations =
      total < 5
        ? `Small sample (${total} game(s)): opening frequencies are preliminary.`
        : `Based on ${total} retrieved/saved game(s) for ${username}. Frequencies reflect observed history, not certainty of future move choices.`;

    return {
      username,
      platform,
      gamesAnalysed: total,
      sideFilter,
      timeClassFilter: timeFilter,
      firstMoveDistribution,
      openings,
      observedMistakes: observedMistakes.sort((a, b) => b.cpl - a.cpl).slice(0, 8),
      limitations,
    };
  }
}
