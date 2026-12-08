import { EngineScore, MoveAnalysis, GamePhaseMetrics, PhaseAccuracy } from '../types/chess';

/**
 * Accuracy and Win-Probability Transformation Service
 *
 * Implements a transparent, Lichess-inspired winning-chance model:
 * - Win Probability: 50 + 50 * (2 / (1 + exp(-0.00368208 * cp)) - 1)
 * - Move Accuracy:   clamp(0, 100, 103.1668 * exp(-0.04354 * effectiveDeltaWP) - 3.1668)
 *   where effectiveDeltaWP = max(0, deltaWinProb - 0.55) absorbs minor WASM depth-horizon jitter,
 *   and moves with deltaWinProb <= 0.65 and CPL <= 12 receive 100%.
 * - Lost-position guard: when already clearly losing (winProbBefore < 20% and CPL > 60),
 *   applies an auxiliary CPL decay so major material blunders in lost games are not over-scored.
 */
export class AccuracyService {
  /**
   * Returns true if an EngineScore contains a valid finite cp or mate value.
   */
  static isValidScore(score?: EngineScore | null): score is EngineScore {
    return Boolean(
      score &&
        (score.type === 'cp' || score.type === 'mate') &&
        Number.isFinite(score.value)
    );
  }

  /**
   * Formats an accuracy value or returns an explicit unavailable label.
   */
  static formatAccuracy(value: number | null | undefined, unavailableLabel = 'N/A'): string {
    return value !== null && value !== undefined && Number.isFinite(value)
      ? `${value}%`
      : unavailableLabel;
  }

  /**
   * Converts an EngineScore (cp or mate) into bounded centipawn equivalent.
   * White advantage is positive, Black advantage is negative.
   */
  static scoreToCentipawns(score: EngineScore): number {
    if (!score || !Number.isFinite(score.value)) return 0;
    if (score.type === 'cp') {
      return Math.max(-2000, Math.min(2000, score.value));
    }
    // Mate score: mate in N (0 = already checkmated; preserve -0 sign if Black delivered mate)
    if (score.value > 0) {
      return Math.max(1000, 2500 - score.value * 50);
    } else if (score.value < 0) {
      return Math.min(-1000, -2500 - score.value * 50);
    }
    return Object.is(score.value, -0) ? -2500 : 2500;
  }

  /**
   * Calculates win probability (0 to 100%) from centipawns from White's perspective.
   */
  static centipawnsToWinProb(cp: number): number {
    if (!Number.isFinite(cp)) return 50;
    const clamped = Math.max(-3000, Math.min(3000, cp));
    const scaled = 0.00368208 * clamped;
    const probability = 2 / (1 + Math.exp(-scaled)) - 1;
    return Math.max(0, Math.min(100, 50 + 50 * probability));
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
   * Calculates accuracy percentage for a single move based on winning-chance loss,
   * with a lost-position guard for blunders in already hopeless positions.
   * Returns null when engine evaluation inputs are invalid or non-finite.
   */
  static calculateMoveAccuracy(
    winProbBefore: number,
    winProbAfter: number,
    centipawnLoss: number = 0
  ): number | null {
    if (!Number.isFinite(winProbBefore) || !Number.isFinite(winProbAfter) || !Number.isFinite(centipawnLoss)) {
      return null;
    }
    const safeCpl = Math.max(0, centipawnLoss);
    const deltaWinProb = Math.max(0, winProbBefore - winProbAfter);

    // Absorb minor browser-WASM depth/horizon jitter (<= 0.65% win prob and <= 12 cp)
    if (deltaWinProb <= 0.65 && safeCpl <= 12) return 100;

    // Winning-chance exponential decay
    const effectiveDelta = Math.max(0, deltaWinProb - 0.55);
    const wpAccuracy = 103.1668 * Math.exp(-0.04354 * effectiveDelta) - 3.1668;

    // Lost position anomaly guard: when already clearly losing (winProbBefore < 20%),
    // dropping significant material only moves win probability by a few percent.
    let cplAccuracy = 100;
    if (winProbBefore < 20 && safeCpl > 60) {
      cplAccuracy = 100 * Math.exp(-0.0045 * safeCpl);
    }

    const rawAccuracy = Math.min(wpAccuracy, cplAccuracy);
    if (!Number.isFinite(rawAccuracy)) return null;
    return Math.max(0, Math.min(100, Math.round(rawAccuracy * 10) / 10));
  }

  /**
   * Calculates average accuracy and average centipawn loss for a set of moves.
   * Filters out null/non-finite values and returns null when no evaluated moves exist.
   */
  static calculateAggregateMetrics(
    moveAccuracies: Array<number | null | undefined>,
    centipawnLosses: Array<number | null | undefined>
  ): { accuracy: number | null; acpl: number | null } {
    const validAcc = moveAccuracies.filter(
      (v): v is number => v !== null && v !== undefined && Number.isFinite(v)
    );
    const validCpl = centipawnLosses.filter(
      (v): v is number => v !== null && v !== undefined && Number.isFinite(v)
    );

    if (validAcc.length === 0) {
      return { accuracy: null, acpl: null };
    }

    const totalAccuracy = validAcc.reduce((sum, val) => sum + Math.max(0, Math.min(100, val)), 0);
    const totalCpl = validCpl.reduce((sum, val) => sum + Math.max(0, val), 0);

    const accuracy = Math.max(0, Math.min(100, Math.round((totalAccuracy / validAcc.length) * 10) / 10));
    const acpl = validCpl.length > 0 ? Math.max(0, Math.round((totalCpl / validCpl.length) * 10) / 10) : null;

    return { accuracy, acpl };
  }

  /**
   * Calculates estimated Elo performance rating based on accuracy, ACPL, and optional opponent rating.
   * Returns null when accuracy or ACPL is unavailable.
   */
  static calculatePerformanceRating(
    accuracy: number | null,
    acpl: number | null,
    opponentElo?: number
  ): number | null {
    if (
      accuracy === null ||
      acpl === null ||
      !Number.isFinite(accuracy) ||
      !Number.isFinite(acpl)
    ) {
      return null;
    }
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
   * Guarantees every move belongs to strictly ONE phase with zero double-counting.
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
        whitePlies: whiteMoves.length,
        blackPlies: blackMoves.length,
      };
    };

    const openingMoves: MoveAnalysis[] = [];
    const middlegameMoves: MoveAnalysis[] = [];
    const endgameMoves: MoveAnalysis[] = [];

    for (const m of moves) {
      const resolvedPhase =
        m.phase || (m.ply <= 16 ? 'opening' : m.ply <= 40 ? 'middlegame' : 'endgame');
      if (resolvedPhase === 'opening') {
        openingMoves.push(m);
      } else if (resolvedPhase === 'middlegame') {
        middlegameMoves.push(m);
      } else {
        endgameMoves.push(m);
      }
    }

    return {
      opening: calcPhase(openingMoves),
      middlegame: calcPhase(middlegameMoves),
      endgame: calcPhase(endgameMoves),
    };
  }
}
