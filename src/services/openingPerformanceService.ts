import { GameMetadata, GameAnalysisResult, TimeClass } from '../types/chess';
import { PgnParser } from '../chess/pgnParser';
import { analyzeOpening, normalizeOpeningFenKey } from '../chess/openings';
import { Repertoire } from './repertoireService';
import { Chess } from 'chess.js';
import { getMoveNumberFromAnalysis } from '../chess/fenUtils';

export type PlayingStylePreference =
  | 'tactical'
  | 'positional'
  | 'aggressive'
  | 'defensive'
  | 'flexible'
  | 'solid'
  | 'developing';

export interface OpeningPerformanceEntry {
  key: string; // `${eco}_${side}`
  eco: string;
  name: string;
  side: 'w' | 'b';
  gamesPlayed: number;
  wins: number;
  draws: number;
  losses: number;
  scorePct: number | null;
  openingAccuracy: number | null;
  middlegameAccuracyAfter: number | null;
  openingAcpl: number | null;
  avgTheoryDepthPlies: number | null;
  sampleSufficient: boolean;
  firstMistakeExamples: Array<{
    gameId: string;
    title: string;
    moveNumber: number;
    ply: number;
    san: string;
    bestMoveSan: string;
    cpl: number;
    date: string;
  }>;
  frequentResponses: Array<{ san: string; count: number }>;
}

export interface OpeningRecommendation {
  id: string;
  eco: string;
  name: string;
  side: 'w' | 'b';
  moves: string[];
  reason: string;
  kind: 'repertoire_gap' | 'weak_opening_fix' | 'style_match';
  limitations: string;
}

export class OpeningPerformanceService {
  /**
   * Computes personal opening statistics separated by player color and optional time control.
   * Uses ONLY the selected player's own moves for accuracy (never mixing in opponent accuracy).
   */
  static computePersonalOpeningStats(
    games: GameMetadata[],
    results: GameAnalysisResult[],
    options?: {
      playerName?: string;
      timeClass?: TimeClass | 'all';
      side?: 'w' | 'b' | 'all';
    }
  ): OpeningPerformanceEntry[] {
    const playerTarget = options?.playerName?.trim().toLowerCase();
    const timeFilter = options?.timeClass || 'all';
    const sideFilter = options?.side || 'all';
    const resMap = new Map(results.map((r) => [r.gameId, r]));

    interface Bucket {
      eco: string;
      name: string;
      side: 'w' | 'b';
      gamesPlayed: number;
      wins: number;
      draws: number;
      losses: number;
      openingAccs: number[];
      openingCpls: number[];
      middleAccs: number[];
      theoryPlies: number[];
      responses: Map<string, number>;
      mistakes: OpeningPerformanceEntry['firstMistakeExamples'];
    }

    const buckets = new Map<string, Bucket>();

    for (const g of games) {
      if (!g.pgn) continue;
      if (timeFilter !== 'all' && g.timeClass !== timeFilter) continue;

      const isW = playerTarget ? g.white.toLowerCase().includes(playerTarget) : false;
      const isB = playerTarget ? g.black.toLowerCase().includes(playerTarget) : false;
      if (playerTarget && !isW && !isB) continue;

      // If no playerName filter, attribute to White or Black only when sideFilter specifies, default 'w'
      const playerSides: Array<'w' | 'b'> = playerTarget
        ? [...(isW ? (['w'] as const) : []), ...(isB ? (['b'] as const) : [])]
        : sideFilter === 'b'
        ? ['b']
        : ['w'];

      let parsed;
      try {
        parsed = PgnParser.parseGame(g.pgn, g.id);
      } catch {
        continue;
      }
      if (!parsed || parsed.moves.length === 0) continue;

      const sanList = parsed.moves.map((m) => m.san);
      const openingInfo = analyzeOpening(sanList.slice(0, 24));
      const eco = g.eco || openingInfo?.opening.eco || 'A00';
      const name = (g.openingName || openingInfo?.opening.name || 'Unclassified Opening').split(':')[0].trim();

      const res = resMap.get(g.id);

      for (const side of playerSides) {
        if (sideFilter !== 'all' && side !== sideFilter) continue;

        const key = `${eco}_${side}`;
        const bucket: Bucket = buckets.get(key) || {
          eco,
          name,
          side,
          gamesPlayed: 0,
          wins: 0,
          draws: 0,
          losses: 0,
          openingAccs: [],
          openingCpls: [],
          middleAccs: [],
          theoryPlies: [],
          responses: new Map(),
          mistakes: [],
        };

        bucket.gamesPlayed++;
        if (g.result === '1-0') {
          if (side === 'w') bucket.wins++;
          else bucket.losses++;
        } else if (g.result === '0-1') {
          if (side === 'b') bucket.wins++;
          else bucket.losses++;
        } else if (g.result === '1/2-1/2') {
          bucket.draws++;
        }

        if (openingInfo) {
          bucket.theoryPlies.push(openingInfo.matchedPlies);
        }

        // Record opponent's first response move in this opening
        const oppMoveIdx = side === 'w' ? 1 : 0;
        if (sanList[oppMoveIdx]) {
          bucket.responses.set(sanList[oppMoveIdx], (bucket.responses.get(sanList[oppMoveIdx]) || 0) + 1);
        }

        if (res) {
          let recordedFirstError = false;
          for (const m of res.moves) {
            if (m.turn !== side) continue; // Strictly player-color attributed accuracy!
            if (!m.isEvaluated || m.accuracy === null || m.isForced) continue;

            if (m.phase === 'opening' || m.ply <= 16) {
              bucket.openingAccs.push(m.accuracy);
              bucket.openingCpls.push(m.centipawnLoss);
              if (!recordedFirstError && m.centipawnLoss >= 100) {
                recordedFirstError = true;
                bucket.mistakes.push({
                  gameId: g.id,
                  title: `${g.white} vs ${g.black}`,
                  moveNumber: getMoveNumberFromAnalysis(m, res.moves[0]?.fenBefore || g.initialFen),
                  ply: m.ply,
                  san: m.san,
                  bestMoveSan: m.bestMoveSan || m.bestMove,
                  cpl: m.centipawnLoss,
                  date: g.date,
                });
              }
            } else if (m.phase === 'middlegame') {
              bucket.middleAccs.push(m.accuracy);
            }
          }
        }

        buckets.set(key, bucket);
      }
    }

    const avg = (arr: number[]) =>
      arr.length > 0 ? Math.round((arr.reduce((s, v) => s + v, 0) / arr.length) * 10) / 10 : null;

    return Array.from(buckets.entries())
      .map(([key, b]) => {
        const completed = b.wins + b.draws + b.losses;
        const scorePct =
          completed > 0 ? Math.round(((b.wins + 0.5 * b.draws) / completed) * 1000) / 10 : null;
        const frequentResponses = Array.from(b.responses.entries())
          .map(([san, count]) => ({ san, count }))
          .sort((a, c) => c.count - a.count)
          .slice(0, 4);

        return {
          key,
          eco: b.eco,
          name: b.name,
          side: b.side,
          gamesPlayed: b.gamesPlayed,
          wins: b.wins,
          draws: b.draws,
          losses: b.losses,
          scorePct,
          openingAccuracy: avg(b.openingAccs),
          middlegameAccuracyAfter: avg(b.middleAccs),
          openingAcpl: avg(b.openingCpls),
          avgTheoryDepthPlies: avg(b.theoryPlies),
          sampleSufficient: b.gamesPlayed >= 2,
          firstMistakeExamples: b.mistakes.sort((a, c) => c.cpl - a.cpl).slice(0, 5),
          frequentResponses,
        };
      })
      .sort((a, b) => b.gamesPlayed - a.gamesPlayed);
  }

  /**
   * Recommends openings and repertoire additions based on coverage gaps, weak openings, and style preference.
   */
  static generateRecommendations(params: {
    personalStats: OpeningPerformanceEntry[];
    repertoires: Repertoire[];
    style?: PlayingStylePreference;
  }): OpeningRecommendation[] {
    const { personalStats, repertoires, style = 'flexible' } = params;
    const recs: OpeningRecommendation[] = [];

    const hasFenInReps = (moves: string[], side: 'w' | 'b') => {
      try {
        const c = new Chess();
        for (const m of moves) c.move(m);
        const key = normalizeOpeningFenKey(c.fen());
        return repertoires.some((r) => r.side === side && Boolean(r.positions[key]));
      } catch {
        return false;
      }
    };

    // 1. Repertoire coverage gaps
    const whiteReps = repertoires.filter((r) => r.side === 'w');
    const blackReps = repertoires.filter((r) => r.side === 'b');

    if (whiteReps.length > 0 && hasFenInReps(['e4'], 'w') && !hasFenInReps(['e4', 'c5', 'Nf3'], 'w')) {
      recs.push({
        id: 'rec_gap_sicilian',
        eco: 'B20',
        name: 'Sicilian Defense: Open / Alapin vs 1...c5',
        side: 'w',
        moves: ['e4', 'c5', 'c3', 'd5', 'exd5', 'Qxd5', 'd4'],
        reason: 'Your White repertoire covers 1.e4, but lacks a prepared response after 1...c5.',
        kind: 'repertoire_gap',
        limitations: 'Based on repertoire tree coverage; adjust branch to Open Sicilian or 2.c3 Alapin as preferred.',
      });
    }

    if (blackReps.length > 0 && !hasFenInReps(['d4'], 'b')) {
      recs.push({
        id: 'rec_gap_black_d4',
        eco: 'D30',
        name: "Queen's Gambit Declined vs 1. d4",
        side: 'b',
        moves: ['d4', 'd5', 'c4', 'e6', 'Nc3', 'Nf6'],
        reason: 'Your Black repertoire has no saved line against 1. d4.',
        kind: 'repertoire_gap',
        limitations: 'Repertoire coverage gap detected.',
      });
    }

    // 2. Weak opening follow-ups from analysed games
    const weakEntry = personalStats.find(
      (e) => e.gamesPlayed >= 2 && e.openingAccuracy !== null && e.openingAccuracy < 82
    );
    if (weakEntry) {
      recs.push({
        id: `rec_weak_${weakEntry.key}`,
        eco: weakEntry.eco,
        name: `Reinforce ${weakEntry.name} (${weakEntry.side === 'w' ? 'White' : 'Black'})`,
        side: weakEntry.side,
        moves: weakEntry.side === 'w' ? ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4'] : ['e4', 'e6', 'd4', 'd5'],
        reason: `Observed opening accuracy is ${weakEntry.openingAccuracy}% across ${weakEntry.gamesPlayed} game(s) (${weakEntry.firstMistakeExamples.length} early error(s)).`,
        kind: 'weak_opening_fix',
        limitations: `Sample size: ${weakEntry.gamesPlayed} game(s); review your exact source errors first.`,
      });
    }

    // 3. Style-aligned options (with explicit non-prescriptive disclaimer)
    const styleMap: Record<PlayingStylePreference, { eco: string; name: string; side: 'w' | 'b'; moves: string[] }> = {
      tactical: { eco: 'C45', name: 'Scotch Game', side: 'w', moves: ['e4', 'e5', 'Nf3', 'Nc6', 'd4', 'exd4', 'Nxd4'] },
      aggressive: { eco: 'B90', name: 'Sicilian Najdorf', side: 'b', moves: ['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3', 'a6'] },
      positional: { eco: 'D37', name: "Queen's Gambit Declined", side: 'w', moves: ['d4', 'd5', 'c4', 'e6', 'Nc3', 'Nf6', 'Bf4'] },
      solid: { eco: 'B12', name: 'Caro-Kann Defense', side: 'b', moves: ['e4', 'c6', 'd4', 'd5', 'e5', 'Bf5'] },
      defensive: { eco: 'C65', name: 'Ruy Lopez: Berlin Defense', side: 'b', moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'Nf6'] },
      flexible: { eco: 'A10', name: 'English Opening', side: 'w', moves: ['c4', 'e5', 'Nc3', 'Nf6', 'g3'] },
      developing: { eco: 'C50', name: 'Italian Game: Giuoco Pianissimo', side: 'w', moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'd3', 'Nf6', 'O-O'] },
    };

    const st = styleMap[style];
    recs.push({
      id: `rec_style_${style}`,
      eco: st.eco,
      name: st.name,
      side: st.side,
      moves: st.moves,
      reason: `Matches selected "${style}" study preference.`,
      kind: 'style_match',
      limitations: 'Style selection is a study preference and does not guarantee rating gains.',
    });

    return recs;
  }
}
