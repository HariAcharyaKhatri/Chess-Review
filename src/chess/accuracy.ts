import { EngineScore, MoveAnalysis, GamePhaseMetrics, PhaseAccuracy } from '../types/chess';

/**
 * Accuracy and Win-Probability Transformation Service
 *
 * Implements a transparent, documented win-probability model:
 * Win Probability = 50 + 50 * (2 / (1 + exp(-0.00368208 * cp)) - 1)
 *
 * Move Accuracy = clamp(0, 100, 103.1668 * exp(-0.04354 * deltaWinProb) - 3.1668)
 */
export class AccuracyService {
  /**
   * Converts an EngineScore (cp or mate) into bounded centipawn equivalent.
   * White advantage is positive, Black advantage is negative.
   */
  static scoreToCentipawns(score: EngineScore): number {
    if (score.type === 'cp') {
      return Math.max(-2000, Math.min(2000, score.value));
    }
    // Mate score: mate in N
    if (score.value > 0) {
      // White mate in score.value
      return Math.max(1000, 2500 - score.value * 50);
    } else if (score.value < 0) {
      // Black mate in Math.abs(score.value)
      return Math.min(-1000, -2500 - score.value * 50);
    }
    return 0;
  }

  /**
   * Calculates win probability (0 to 100%) from centipawns from White's perspective.
   */
  static centipawnsToWinProb(cp: number): number {
    // Sigmoid curve with scaling constant 0.00368208
    const scaled = 0.00368208 * cp;
    const probability = 2 / (1 + Math.exp(-scaled)) - 1;
    return 50 + 50 * probability;
  }

  /**
   * Gets win probability from the perspective of the player to move.
   * @param score EngineScore
   * @param turn 'w' | 'b'
   */
  static getPlayerWinProbability(score: EngineScore, turn: 'w' | 'b'): number {
    const cp = this.scoreToCentipawns(score);
    const whiteWinProb = this.centipawnsToWinProb(cp);
    return turn === 'w' ? whiteWinProb : 100 - whiteWinProb;
  }

  /**
   * Calculates centipawn loss from the player's perspective.
   */
  static calculateCentipawnLoss(scoreBefore: EngineScore, scoreAfter: EngineScore, turn: 'w' | 'b'): number {
    const cpBefore = this.scoreToCentipawns(scoreBefore);
    const cpAfter = this.scoreToCentipawns(scoreAfter);

    const playerCpBefore = turn === 'w' ? cpBefore : -cpBefore;
    const playerCpAfter = turn === 'w' ? cpAfter : -cpAfter;

    // Centipawn loss cannot be negative (playing a better move than engine's first choice or equal)
    return Math.max(0, playerCpBefore - playerCpAfter);
  }

  /**
   * Calculates accuracy percentage for a single move based on win probability loss
   * and tactical error magnitude (centipawn loss).
   *
   * Solves the 'lost position anomaly' where further material blunders in an already
   * lost game only drop win probability by 2-5%, which would otherwise assign artificially
   * high scores (70-80%) to major blunders.
   */
  static calculateMoveAccuracy(
    winProbBefore: number,
    winProbAfter: number,
    centipawnLoss: number = 0
  ): number {
    const deltaWinProb = Math.max(0, winProbBefore - winProbAfter);
    if (deltaWinProb <= 0.001 && centipawnLoss <= 5) return 100;

    // Standard CAPS-calibrated exponential decay on win probability loss
    const wpAccuracy = 103.1668 * Math.exp(-0.04354 * deltaWinProb) - 3.1668;

    // Tactical error bound based on centipawn loss:
    // If the player remains overwhelmingly winning (winProbBefore >= 85 && winProbAfter >= 80),
    // a safe simplification (e.g. trading queens for a slightly slower mate) is not penalized.
    const isDecisivelyWinningSimplification = winProbBefore >= 85 && winProbAfter >= 80;

    let cplAccuracy = 100;
    if (centipawnLoss > 15 && !isDecisivelyWinningSimplification) {
      cplAccuracy = 100 * Math.exp(-0.0055 * centipawnLoss);
    }

    const rawAccuracy = Math.min(wpAccuracy, cplAccuracy);
    return Math.max(0, Math.min(100, Math.round(rawAccuracy * 10) / 10));
  }

  /**
   * Calculates average accuracy and average centipawn loss for a set of moves.
   */
  static calculateAggregateMetrics(moveAccuracies: number[], centipawnLosses: number[]): { accuracy: number; acpl: number } {
    if (moveAccuracies.length === 0) {
      return { accuracy: 100, acpl: 0 };
    }

    const totalAccuracy = moveAccuracies.reduce((sum, val) => sum + val, 0);
    const totalCpl = centipawnLosses.reduce((sum, val) => sum + val, 0);

    const accuracy = Math.round((totalAccuracy / moveAccuracies.length) * 10) / 10;
    const acpl = Math.round((totalCpl / centipawnLosses.length) * 10) / 10;

    return { accuracy, acpl };
  }

  /**
   * Calculates estimated Elo performance rating based on accuracy, ACPL, and optional opponent rating.
   */
  static calculatePerformanceRating(accuracy: number, acpl: number, opponentElo?: number): number {
    let baseRating: number;

    if (accuracy >= 98) {
      baseRating = 2650 + Math.min(250, (accuracy - 98) * 100 - Math.max(0, acpl - 10) * 5);
    } else if (accuracy >= 90) {
      baseRating = 2100 + (accuracy - 90) * 68 - Math.min(100, Math.max(0, acpl - 20) * 2.5);
    } else if (accuracy >= 80) {
      baseRating = 1600 + (accuracy - 80) * 50 - Math.min(80, Math.max(0, acpl - 35) * 2);
    } else if (accuracy >= 70) {
      baseRating = 1200 + (accuracy - 70) * 40 - Math.min(60, Math.max(0, acpl - 55) * 1.5);
    } else if (accuracy >= 55) {
      baseRating = 800 + (accuracy - 55) * 26.6;
    } else {
      baseRating = Math.max(400, 800 - (55 - accuracy) * 12);
    }

    if (opponentElo && opponentElo >= 600 && opponentElo <= 3200) {
      // Blend 70% intrinsic move performance with 30% opponent level adjustment
      const expectedShift = accuracy >= 85 ? 120 : accuracy >= 70 ? 0 : -120;
      const opponentScaled = opponentElo + expectedShift;
      baseRating = 0.65 * baseRating + 0.35 * opponentScaled;
    }

    const clamped = Math.max(400, Math.min(2950, Math.round(baseRating / 10) * 10));
    return clamped;
  }

  /**
   * Calculates breakdown of accuracy and ACPL across Opening, Middlegame, and Endgame.
   */
  static calculatePhaseMetrics(moves: MoveAnalysis[]): GamePhaseMetrics {
    const calcPhase = (phaseMoves: MoveAnalysis[]): PhaseAccuracy => {
      const whiteMoves = phaseMoves.filter((m) => m.turn === 'w');
      const blackMoves = phaseMoves.filter((m) => m.turn === 'b');

      const whiteRes = this.calculateAggregateMetrics(
        whiteMoves.map((m) => m.accuracy),
        whiteMoves.map((m) => m.centipawnLoss)
      );

      const blackRes = this.calculateAggregateMetrics(
        blackMoves.map((m) => m.accuracy),
        blackMoves.map((m) => m.centipawnLoss)
      );

      return {
        whiteAccuracy: whiteRes.accuracy,
        blackAccuracy: blackRes.accuracy,
        whiteAcpl: whiteRes.acpl,
        blackAcpl: blackRes.acpl,
        plies: phaseMoves.length,
      };
    };

    const openingMoves = moves.filter((m) => m.phase === 'opening');
    const middlegameMoves = moves.filter((m) => m.phase === 'middlegame');
    const endgameMoves = moves.filter((m) => m.phase === 'endgame');

    return {
      opening: calcPhase(openingMoves.length > 0 ? openingMoves : moves.slice(0, 16)),
      middlegame: calcPhase(middlegameMoves.length > 0 ? middlegameMoves : moves.slice(16, 40)),
      endgame: calcPhase(endgameMoves.length > 0 ? endgameMoves : moves.slice(40)),
    };
  }
}
