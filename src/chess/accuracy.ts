import {
  EngineScore,
  MoveAnalysis,
  GameAnalysisResult,
  AccuracyMode,
  GamePhaseMetrics,
  PerformanceEstimate,
  TournamentPerformanceResult,
} from '../types/chess';
import {
  getAccuracyVersion,
  isValidScore,
  formatPercent,
  formatPercentPointsDelta,
  formatRatioPercent,
  formatAccuracy,
  scoreToCentipawns,
  centipawnsToWinProb,
  getPlayerWinProbability,
  calculateCentipawnLoss,
  calculateMoveAccuracy,
  calculateLichessMoveAccuracy,
  calculateBalancedMoveAccuracy,
  computeSingleMoveAccuracy,
  calculateAggregateMetrics,
  calculateLichessAggregateMetrics,
  calculateBalancedAggregateMetrics,
  aggregateMetricsByMode,
  calculatePerformanceRating,
  estimatePerformanceRatingDetails,
  calculateTournamentPerformanceRating,
  calculatePhaseMetrics,
} from './accuracyCore.mjs';

/**
 * Accuracy and Win-Probability Transformation Service
 *
 * Delegates pure numerical computation to `src/chess/accuracyCore.mjs` so that
 * the browser app and offline calibration benchmarks share identical equations
 * with zero drift.
 */
export class AccuracyService {
  static getAccuracyVersion(mode: AccuracyMode = 'standard'): string {
    return getAccuracyVersion(mode);
  }

  static isValidScore(score?: EngineScore | null): score is EngineScore {
    return isValidScore(score);
  }

  static formatPercent(value: number | null | undefined, unavailableLabel = '—'): string {
    return formatPercent(value, unavailableLabel);
  }

  static formatPercentPointsDelta(value: number | null | undefined, unavailableLabel = '—'): string {
    return formatPercentPointsDelta(value, unavailableLabel);
  }

  static formatRatioPercent(
    numerator: number | null | undefined,
    denominator: number | null | undefined,
    unavailableLabel = '—'
  ): string {
    return formatRatioPercent(numerator, denominator, unavailableLabel);
  }

  static formatAccuracy(value: number | null | undefined, unavailableLabel = 'N/A'): string {
    return formatAccuracy(value, unavailableLabel);
  }

  static scoreToCentipawns(score: EngineScore): number {
    return scoreToCentipawns(score);
  }

  static centipawnsToWinProb(cp: number): number {
    return centipawnsToWinProb(cp);
  }

  static getPlayerWinProbability(score: EngineScore, turn: 'w' | 'b'): number {
    return getPlayerWinProbability(score, turn);
  }

  static calculateCentipawnLoss(scoreBefore: EngineScore, scoreAfter: EngineScore, turn: 'w' | 'b'): number {
    return calculateCentipawnLoss(scoreBefore, scoreAfter, turn);
  }

  static calculateMoveAccuracy(
    winProbBefore: number,
    winProbAfter: number,
    centipawnLoss: number = 0
  ): number | null {
    return calculateMoveAccuracy(winProbBefore, winProbAfter, centipawnLoss);
  }

  static calculateLichessMoveAccuracy(winProbBefore: number, winProbAfter: number): number | null {
    return calculateLichessMoveAccuracy(winProbBefore, winProbAfter);
  }

  static calculateBalancedMoveAccuracy(
    winProbBefore: number,
    winProbAfter: number,
    centipawnLoss: number = 0,
    evalBefore?: EngineScore | null,
    evalAfter?: EngineScore | null,
    turn?: 'w' | 'b'
  ): number | null {
    return calculateBalancedMoveAccuracy(winProbBefore, winProbAfter, centipawnLoss, evalBefore, evalAfter, turn);
  }

  static calculateLichessAggregateMetrics(
    moveAccuracies: Array<number | null | undefined>,
    centipawnLosses: Array<number | null | undefined>,
    winProbsBefore: Array<number | null | undefined>
  ): { accuracy: number | null; acpl: number | null } {
    return calculateLichessAggregateMetrics(moveAccuracies, centipawnLosses, winProbsBefore);
  }

  static calculateBalancedAggregateMetrics(
    moveAccuracies: Array<number | null | undefined>,
    centipawnLosses: Array<number | null | undefined>,
    winProbsBefore: Array<number | null | undefined>
  ): { accuracy: number | null; acpl: number | null } {
    return calculateBalancedAggregateMetrics(moveAccuracies, centipawnLosses, winProbsBefore);
  }

  static calculateAggregateMetrics(
    moveAccuracies: Array<number | null | undefined>,
    centipawnLosses: Array<number | null | undefined>
  ): { accuracy: number | null; acpl: number | null } {
    return calculateAggregateMetrics(moveAccuracies, centipawnLosses);
  }

  static calculatePerformanceRating(
    accuracy: number | null,
    acpl: number | null,
    opponentElo?: number,
    accuracyMode: AccuracyMode = 'standard'
  ): number | null {
    return calculatePerformanceRating(accuracy, acpl, opponentElo, accuracyMode);
  }

  static estimatePerformanceRatingDetails(params: {
    accuracy: number | null;
    acpl: number | null;
    opponentElo?: number;
    evaluatedMoveCount: number;
    accuracyMode?: AccuracyMode;
  }): PerformanceEstimate {
    return estimatePerformanceRatingDetails(params);
  }

  /**
   * Recalculates game-level accuracy from existing MoveAnalysis evaluations under any AccuracyMode
   * ('standard' | 'lichess' | 'balanced') without re-running Stockfish.
   * Synchronizes per-move accuracy, CPL, win probabilities, phase metrics, and performance estimates.
   */
  static recalculateGameAccuracy(
    result: GameAnalysisResult,
    mode: AccuracyMode,
    opponentElos?: { whiteOpponentElo?: number; blackOpponentElo?: number }
  ): GameAnalysisResult {
    const wAcc: Array<number | null> = [];
    const bAcc: Array<number | null> = [];
    const wCpl: Array<number | null> = [];
    const bCpl: Array<number | null> = [];
    const wWp: Array<number | null> = [];
    const bWp: Array<number | null> = [];

    const updatedMoves: MoveAnalysis[] = result.moves.map((m) => {
      const scoreAfter = m.playedMoveScore || m.evalAfter?.score;
      const valid = isValidScore(m.evalBefore?.score) && isValidScore(scoreAfter);
      if (!valid) {
        if (m.turn === 'w') {
          wAcc.push(null);
          wCpl.push(null);
          wWp.push(null);
        } else {
          bAcc.push(null);
          bCpl.push(null);
          bWp.push(null);
        }
        return { ...m, accuracy: null, isEvaluated: false };
      }

      const wpB = getPlayerWinProbability(m.evalBefore.score, m.turn);
      const wpA = getPlayerWinProbability(scoreAfter!, m.turn);
      const isBest = Boolean(m.uci && m.bestMove && m.uci.toLowerCase() === m.bestMove.toLowerCase());
      const cpl = isBest ? 0 : calculateCentipawnLoss(m.evalBefore.score, scoreAfter!, m.turn);
      const isForced = m.isForced ?? m.classification === 'forced';

      const moveAcc = computeSingleMoveAccuracy(mode, {
        winProbBefore: wpB,
        winProbAfter: wpA,
        centipawnLoss: cpl,
        evalBefore: m.evalBefore.score,
        evalAfter: scoreAfter,
        turn: m.turn,
        isBest,
      });

      const aggAcc = isForced ? null : moveAcc;
      const aggCpl = isForced ? null : cpl;
      if (m.turn === 'w') {
        wAcc.push(aggAcc);
        wCpl.push(aggCpl);
        wWp.push(isForced ? null : wpB);
      } else {
        bAcc.push(aggAcc);
        bCpl.push(aggCpl);
        bWp.push(isForced ? null : wpB);
      }

      return {
        ...m,
        accuracy: moveAcc,
        centipawnLoss: cpl,
        winProbabilityBefore: Math.round(wpB * 10) / 10,
        winProbabilityAfter: Math.round(wpA * 10) / 10,
        isEvaluated: moveAcc !== null,
      };
    });

    const wMetrics = aggregateMetricsByMode(mode, wAcc, wCpl, wWp);
    const bMetrics = aggregateMetricsByMode(mode, bAcc, bCpl, bWp);

    const wEvalCount = wAcc.filter((v) => v !== null).length;
    const bEvalCount = bAcc.filter((v) => v !== null).length;
    const whitePerformanceDetails = estimatePerformanceRatingDetails({
      accuracy: wMetrics.accuracy,
      acpl: wMetrics.acpl,
      opponentElo: opponentElos?.whiteOpponentElo,
      evaluatedMoveCount: wEvalCount,
      accuracyMode: mode,
    });
    const blackPerformanceDetails = estimatePerformanceRatingDetails({
      accuracy: bMetrics.accuracy,
      acpl: bMetrics.acpl,
      opponentElo: opponentElos?.blackOpponentElo,
      evaluatedMoveCount: bEvalCount,
      accuracyMode: mode,
    });

    const wNonForced = updatedMoves.filter((m) => m.turn === 'w' && !m.isForced && m.isEvaluated);
    const bNonForced = updatedMoves.filter((m) => m.turn === 'b' && !m.isForced && m.isEvaluated);
    const whiteBestMoveRate =
      wNonForced.length > 0
        ? Math.round((wNonForced.filter((m) => m.uci && m.bestMove && m.uci.toLowerCase() === m.bestMove.toLowerCase()).length / wNonForced.length) * 1000) / 10
        : null;
    const blackBestMoveRate =
      bNonForced.length > 0
        ? Math.round((bNonForced.filter((m) => m.uci && m.bestMove && m.uci.toLowerCase() === m.bestMove.toLowerCase()).length / bNonForced.length) * 1000) / 10
        : null;

    return {
      ...result,
      accuracyMode: mode,
      accuracyVersion: getAccuracyVersion(mode),
      whiteAccuracy: wMetrics.accuracy,
      blackAccuracy: bMetrics.accuracy,
      whiteAcpl: wMetrics.acpl,
      blackAcpl: bMetrics.acpl,
      whitePerformanceRating: whitePerformanceDetails.rating,
      blackPerformanceRating: blackPerformanceDetails.rating,
      whitePerformanceDetails,
      blackPerformanceDetails,
      whiteBestMoveRate,
      blackBestMoveRate,
      whiteForcedCount: updatedMoves.filter((m) => m.turn === 'w' && m.isForced).length,
      blackForcedCount: updatedMoves.filter((m) => m.turn === 'b' && m.isForced).length,
      whiteBookCount: updatedMoves.filter((m) => m.turn === 'w' && m.isBook).length,
      blackBookCount: updatedMoves.filter((m) => m.turn === 'b' && m.isBook).length,
      moves: updatedMoves,
      phaseMetrics: calculatePhaseMetrics(updatedMoves, mode),
    };
  }

  static calculateTournamentPerformanceRating(
    games: Array<{ opponentRating?: number | null; score: 0 | 0.5 | 1 }>
  ): TournamentPerformanceResult {
    return calculateTournamentPerformanceRating(games);
  }

  static calculatePhaseMetrics(moves: MoveAnalysis[], mode: AccuracyMode = 'standard'): GamePhaseMetrics {
    return calculatePhaseMetrics(moves, mode);
  }
}
