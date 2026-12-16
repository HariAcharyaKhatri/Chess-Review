import { Chess } from 'chess.js';
import { GameAnalysisResult, GameMetadata, MoveAnalysis, EngineScore } from '../types/chess';
import { TacticalDetectionService } from './tacticalDetectionService';
import { AccuracyService } from '../chess/accuracy';
import { getMoveNumberFromAnalysis } from '../chess/fenUtils';

export type PuzzleCategory =
  | 'find_best_move'
  | 'avoid_blunder'
  | 'find_tactic'
  | 'find_defense'
  | 'convert_advantage'
  | 'find_forced_mate'
  | 'save_draw';

export interface PersonalPuzzle {
  id: string;
  sourceGameId: string;
  sourceTitle: string;
  sourceWhite?: string;
  sourceBlack?: string;
  moveNumber: number;
  ply: number;
  fen: string;
  sideToMove: 'w' | 'b';
  category: PuzzleCategory;
  themes: string[];
  verifiedSolutionUci: string;
  verifiedSolutionSan: string;
  solutionLineUci: string[];
  solutionLineSan: string[];
  acceptableAlternativesUci: string[];
  playedBadMoveSan: string;
  centipawnLoss: number;
  evalBeforeScore?: EngineScore;
  difficulty: 'easy' | 'medium' | 'hard';
  supportingPv: string[];
  sourceAnalysisVersion: string;
}

export interface PuzzleProgressRecord {
  puzzleId: string;
  attempts: number;
  solvedCount: number;
  intervalDays: number;
  easeFactor: number;
  lastAttemptAt?: string;
  nextReviewAt?: string;
  flaggedForPractice?: boolean;
}

const PROGRESS_STORAGE_KEY = 'chess_review_puzzle_srs_v1';

export class PuzzleGenerationService {
  /**
   * Generates deduplicated, engine-verified personal puzzles from analysed games.
   */
  static generateFromGames(
    games: GameMetadata[],
    results: GameAnalysisResult[],
    playerFilter?: string
  ): PersonalPuzzle[] {
    const gameMap = new Map(games.map((g) => [g.id, g]));
    const seenFens = new Set<string>();
    const puzzles: PersonalPuzzle[] = [];
    const target = playerFilter?.trim().toLowerCase();

    for (const res of results) {
      const game = gameMap.get(res.gameId);
      if (!game) continue;

      const whiteMatches = !target || game.white.toLowerCase().includes(target);
      const blackMatches = !target || game.black.toLowerCase().includes(target);

      for (const m of res.moves) {
        if (m.turn === 'w' && !whiteMatches) continue;
        if (m.turn === 'b' && !blackMatches) continue;
        if (!m.isEvaluated || !m.bestMove || m.isForced) continue;
        if (m.uci.toLowerCase() === m.bestMove.toLowerCase()) continue;
        if (m.centipawnLoss < 100 && m.classification !== 'missed_win') continue;

        const normFen = m.fenBefore.split(' ').slice(0, 4).join(' ');
        if (seenFens.has(normFen)) continue;
        seenFens.add(normFen);

        const patterns = TacticalDetectionService.detectPatternsForMove({
          fenBefore: m.fenBefore,
          uciMove: m.bestMove,
          status: 'missed',
          evalScore: m.evalBefore.score,
        });

        const category = this.categorizePuzzle(m, patterns.map((p) => p.type));
        const themes = patterns.length > 0 ? patterns.map((p) => p.label) : [category.replace(/_/g, ' ')];

        // Accept alternative topLines within 25cp of best move
        const bestCp = AccuracyService.scoreToCentipawns(m.evalBefore.score);
        const playerBestCp = m.turn === 'w' ? bestCp : -bestCp;
        const alternatives = (m.evalBefore.topLines || [])
          .filter((l) => {
            const firstUci = l.pv?.[0];
            if (!firstUci || firstUci.toLowerCase() === m.bestMove.toLowerCase()) return false;
            const lineCp = AccuracyService.scoreToCentipawns(l.score);
            const playerLineCp = m.turn === 'w' ? lineCp : -lineCp;
            return playerBestCp - playerLineCp <= 25;
          })
          .map((l) => l.pv[0]);

        const difficulty: PersonalPuzzle['difficulty'] =
          m.centipawnLoss >= 300 ? 'easy' : m.centipawnLoss >= 180 ? 'medium' : 'hard';

        // Extract verified multi-move solution ONLY for clear tactical/mate lines where >=3 legal plies exist
        const { solutionUci, solutionSan } = this.extractVerifiedSolutionLine(m, category);

        puzzles.push({
          id: `puz_${res.gameId}_${m.ply}`,
          sourceGameId: res.gameId,
          sourceTitle: `${game.white} vs ${game.black}`,
          sourceWhite: game.white,
          sourceBlack: game.black,
          moveNumber: getMoveNumberFromAnalysis(m, res.moves[0]?.fenBefore || game.initialFen),
          ply: m.ply,
          fen: m.fenBefore,
          sideToMove: m.turn,
          category,
          themes,
          verifiedSolutionUci: m.bestMove,
          verifiedSolutionSan: m.bestMoveSan || m.bestMove,
          solutionLineUci: solutionUci,
          solutionLineSan: solutionSan,
          acceptableAlternativesUci: alternatives,
          playedBadMoveSan: m.san,
          centipawnLoss: m.centipawnLoss,
          evalBeforeScore: m.evalBefore.score,
          difficulty,
          supportingPv: m.evalBefore.pvSan?.slice(0, 5) || [m.bestMoveSan || m.bestMove],
          sourceAnalysisVersion: res.accuracyVersion || res.engineVersion || 'v3',
        });
      }
    }

    return puzzles.sort((a, b) => b.centipawnLoss - a.centipawnLoss);
  }

  private static categorizePuzzle(m: MoveAnalysis, patternTypes: string[]): PuzzleCategory {
    if (
      m.evalBefore.score.type === 'mate' &&
      ((m.turn === 'w' && m.evalBefore.score.value > 0) || (m.turn === 'b' && m.evalBefore.score.value < 0))
    ) {
      return 'find_forced_mate';
    }
    if (patternTypes.length > 0) return 'find_tactic';
    if (m.winProbabilityBefore >= 75) return 'convert_advantage';
    if (m.winProbabilityBefore <= 35) return 'find_defense';
    if (m.winProbabilityBefore >= 40 && m.winProbabilityBefore <= 60 && m.centipawnLoss >= 200) {
      return 'avoid_blunder';
    }
    return 'find_best_move';
  }

  private static extractVerifiedSolutionLine(
    m: MoveAnalysis,
    category: PuzzleCategory
  ): { solutionUci: string[]; solutionSan: string[] } {
    const pv = m.evalBefore.pv || [];
    const fallback = {
      solutionUci: [m.bestMove],
      solutionSan: [m.bestMoveSan || m.bestMove],
    };
    // Only build multi-move puzzles for forced mates or verified tactical strikes with >= 3 legal PV moves
    const allowMulti = category === 'find_forced_mate' || (category === 'find_tactic' && pv.length >= 3);
    if (!allowMulti || pv.length < 3) return fallback;

    try {
      const c = new Chess(m.fenBefore);
      const ucis: string[] = [];
      const sans: string[] = [];
      for (const uci of pv.slice(0, 3)) {
        const mv = c.move({
          from: uci.slice(0, 2),
          to: uci.slice(2, 4),
          promotion: uci.slice(4, 5) || undefined,
        });
        if (!mv) break;
        ucis.push(uci);
        sans.push(mv.san);
        if (c.isCheckmate()) break;
      }
      // Require odd number of plies so puzzle ends cleanly on user's move (1 or 3 plies)
      if (ucis.length === 3 && ucis[0].toLowerCase() === m.bestMove.toLowerCase()) {
        return { solutionUci: ucis, solutionSan: sans };
      }
    } catch {
      // Fallback safely to single-move puzzle
    }
    return fallback;
  }

  static validateMoveAttempt(
    puzzle: PersonalPuzzle,
    uciMove: string,
    stepIndex: number = 0
  ): {
    correct: boolean;
    isAlternative: boolean;
  } {
    const normalized = uciMove.toLowerCase();
    const expected = (puzzle.solutionLineUci?.[stepIndex] || puzzle.verifiedSolutionUci).toLowerCase();
    if (normalized === expected) {
      return { correct: true, isAlternative: false };
    }
    if (stepIndex === 0 && puzzle.acceptableAlternativesUci.some((a) => a.toLowerCase() === normalized)) {
      return { correct: true, isAlternative: true };
    }
    return { correct: false, isAlternative: false };
  }

  static loadProgress(): Record<string, PuzzleProgressRecord> {
    try {
      const raw = localStorage.getItem(PROGRESS_STORAGE_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  }

  static saveProgress(map: Record<string, PuzzleProgressRecord>): void {
    try {
      localStorage.setItem(PROGRESS_STORAGE_KEY, JSON.stringify(map));
    } catch {
      // Ignore storage quota errors
    }
  }

  /**
   * SM-2 inspired lightweight spaced repetition update.
   */
  static recordAttempt(puzzleId: string, solved: boolean): PuzzleProgressRecord {
    const all = this.loadProgress();
    const prev: PuzzleProgressRecord = all[puzzleId] || {
      puzzleId,
      attempts: 0,
      solvedCount: 0,
      intervalDays: 0,
      easeFactor: 2.5,
    };

    const attempts = prev.attempts + 1;
    const solvedCount = prev.solvedCount + (solved ? 1 : 0);
    let intervalDays = prev.intervalDays;
    let easeFactor = prev.easeFactor;

    if (solved) {
      if (prev.intervalDays <= 0) intervalDays = 1;
      else if (prev.intervalDays === 1) intervalDays = 3;
      else intervalDays = Math.round(prev.intervalDays * easeFactor);
      easeFactor = Math.min(2.8, easeFactor + 0.1);
    } else {
      intervalDays = 1;
      easeFactor = Math.max(1.3, easeFactor - 0.2);
    }

    const now = new Date();
    const nextDate = new Date(now.getTime() + intervalDays * 86400 * 1000);

    const updated: PuzzleProgressRecord = {
      ...prev,
      attempts,
      solvedCount,
      intervalDays,
      easeFactor,
      lastAttemptAt: now.toISOString(),
      nextReviewAt: nextDate.toISOString(),
    };

    all[puzzleId] = updated;
    this.saveProgress(all);
    return updated;
  }
}
