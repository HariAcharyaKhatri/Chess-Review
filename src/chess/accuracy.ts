import {
  EngineScore,
  MoveAnalysis,
  GameAnalysisResult,
  AccuracyMode,
  GamePhaseMetrics,
  PhaseAccuracy,
  PerformanceEstimate,
  TournamentPerformanceResult,
} from '../types/chess';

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
   * Computes single-move accuracy following the Lichess AccuracyPercent.scala formula:
   *   103.1668 * exp(-0.04354 * max(0, winProbBefore - winProbAfter)) - 3.1668
   */
  static calculateLichessMoveAccuracy(winProbBefore: number, winProbAfter: number): number | null {
    if (!Number.isFinite(winProbBefore) || !Number.isFinite(winProbAfter)) {
      return null;
    }
    const delta = Math.max(0, winProbBefore - winProbAfter);
    const raw = 103.1668 * Math.exp(-0.04354 * delta) - 3.1668;
    if (!Number.isFinite(raw)) return null;
    return Math.max(0, Math.min(100, Math.round(raw * 10) / 10));
  }

  /**
   * Balanced Move Accuracy (Phase 5):
   * Combines winning-chance loss with a dominant-position conversion guard
   * (so dropping +8.0 -> +3.0 or missing forced mates is penalized proportionally
   * instead of scoring 98-100%) and a lost-position guard.
   */
  static calculateBalancedMoveAccuracy(
    winProbBefore: number,
    winProbAfter: number,
    centipawnLoss: number = 0,
    evalBefore?: EngineScore | null,
    evalAfter?: EngineScore | null,
    turn?: 'w' | 'b'
  ): number | null {
    if (!Number.isFinite(winProbBefore) || !Number.isFinite(winProbAfter) || !Number.isFinite(centipawnLoss)) {
      return null;
    }
    const safeCpl = Math.max(0, centipawnLoss);
    const deltaWinProb = Math.max(0, winProbBefore - winProbAfter);

    if (deltaWinProb <= 0.35 && safeCpl <= 8) return 100;

    const effectiveDelta = Math.max(0, deltaWinProb - 0.25);
    const wpAccuracy = 103.1668 * Math.exp(-0.04354 * effectiveDelta) - 3.1668;

    // Dominant-position conversion guard: losing >= 80 cp when already >= 80% winning
    let conversionAccuracy = 100;
    if (winProbBefore >= 80 && safeCpl >= 80) {
      conversionAccuracy = 100 * Math.exp(-0.0014 * (safeCpl - 40));
      if (
        evalBefore?.type === 'mate' &&
        ((turn === 'w' && evalBefore.value > 0) || (turn === 'b' && evalBefore.value < 0) || !turn) &&
        evalAfter?.type !== 'mate'
      ) {
        conversionAccuracy *= 0.85;
      }
      conversionAccuracy = 0.4 * wpAccuracy + 0.6 * conversionAccuracy;
    }

    // Lost-position guard
    let lostGuard = 100;
    if (winProbBefore < 20 && safeCpl > 60) {
      lostGuard = 100 * Math.exp(-0.0045 * safeCpl);
    }

    const raw = Math.min(wpAccuracy, conversionAccuracy, lostGuard);
    if (!Number.isFinite(raw)) return null;
    return Math.max(0, Math.min(100, Math.round(raw * 10) / 10));
  }

  /**
   * Computes Lichess-compatible game accuracy combining:
   * 1. Win-probability volatility weighted mean (sliding-window stdev clamped to [0.5, 12])
   * 2. Harmonic mean across evaluated moves
   * Returns both aggregate accuracy and ACPL cleanly.
   */
  static calculateLichessAggregateMetrics(
    moveAccuracies: Array<number | null | undefined>,
    centipawnLosses: Array<number | null | undefined>,
    winProbsBefore: Array<number | null | undefined>
  ): { accuracy: number | null; acpl: number | null } {
    const validPairs: { acc: number; wp: number }[] = [];
    for (let i = 0; i < moveAccuracies.length; i++) {
      const acc = moveAccuracies[i];
      if (acc !== null && acc !== undefined && Number.isFinite(acc)) {
        const wp =
          winProbsBefore[i] !== null && winProbsBefore[i] !== undefined && Number.isFinite(winProbsBefore[i]!)
            ? Math.max(0, Math.min(100, winProbsBefore[i]!))
            : 50;
        validPairs.push({ acc: Math.max(0, Math.min(100, acc)), wp });
      }
    }

    const validCpl = centipawnLosses.filter(
      (v): v is number => v !== null && v !== undefined && Number.isFinite(v)
    );

    if (validPairs.length === 0) {
      return { accuracy: null, acpl: null };
    }

    const acpl =
      validCpl.length > 0
        ? Math.max(0, Math.round((validCpl.reduce((s, v) => s + Math.max(0, v), 0) / validCpl.length) * 10) / 10)
        : null;

    if (validPairs.length === 1) {
      return { accuracy: Math.round(validPairs[0].acc * 10) / 10, acpl };
    }

    const windowSize = Math.max(2, Math.min(8, Math.floor(validPairs.length / 2) || 2));
    const weights: number[] = [];

    for (let i = 0; i < validPairs.length; i++) {
      const start = Math.max(0, i - Math.floor(windowSize / 2));
      const end = Math.min(validPairs.length, start + windowSize);
      const slice = validPairs.slice(start, end);
      const mean = slice.reduce((s, item) => s + item.wp, 0) / slice.length;
      const variance = slice.reduce((s, item) => s + Math.pow(item.wp - mean, 2), 0) / slice.length;
      const stdev = Math.sqrt(variance);
      weights.push(Math.max(0.5, Math.min(12, stdev)));
    }

    const weightSum = weights.reduce((s, w) => s + w, 0);
    const weightedMean =
      validPairs.reduce((s, item, idx) => s + item.acc * weights[idx], 0) / (weightSum || 1);

    const harmonicDenom = validPairs.reduce((s, item) => s + 1 / Math.max(1, item.acc), 0);
    const harmonicMean = harmonicDenom > 0 ? validPairs.length / harmonicDenom : weightedMean;

    const combined = (weightedMean + harmonicMean) / 2;
    return {
      accuracy: Math.max(0, Math.min(100, Math.round(combined * 10) / 10)),
      acpl,
    };
  }

  /**
   * Balanced aggregate accuracy (Phase 6):
   * Uses win-probability volatility weights blended with a floored harmonic mean (floor = 10%)
   * so a single catastrophic blunder (0%) does not artificially collapse a 40-move game,
   * while repeated errors still lower the score meaningfully.
   */
  static calculateBalancedAggregateMetrics(
    moveAccuracies: Array<number | null | undefined>,
    centipawnLosses: Array<number | null | undefined>,
    winProbsBefore: Array<number | null | undefined>
  ): { accuracy: number | null; acpl: number | null } {
    const validPairs: { acc: number; wp: number }[] = [];
    for (let i = 0; i < moveAccuracies.length; i++) {
      const acc = moveAccuracies[i];
      if (acc !== null && acc !== undefined && Number.isFinite(acc)) {
        const wp =
          winProbsBefore[i] !== null && winProbsBefore[i] !== undefined && Number.isFinite(winProbsBefore[i]!)
            ? Math.max(0, Math.min(100, winProbsBefore[i]!))
            : 50;
        validPairs.push({ acc: Math.max(0, Math.min(100, acc)), wp });
      }
    }

    const validCpl = centipawnLosses.filter(
      (v): v is number => v !== null && v !== undefined && Number.isFinite(v)
    );

    if (validPairs.length === 0) return { accuracy: null, acpl: null };

    const acpl =
      validCpl.length > 0
        ? Math.max(0, Math.round((validCpl.reduce((s, v) => s + Math.max(0, v), 0) / validCpl.length) * 10) / 10)
        : null;

    if (validPairs.length === 1) {
      return { accuracy: Math.round(validPairs[0].acc * 10) / 10, acpl };
    }

    const windowSize = Math.max(2, Math.min(8, Math.floor(validPairs.length / 2) || 2));
    const weights: number[] = [];
    for (let i = 0; i < validPairs.length; i++) {
      const start = Math.max(0, i - Math.floor(windowSize / 2));
      const end = Math.min(validPairs.length, start + windowSize);
      const slice = validPairs.slice(start, end);
      const mean = slice.reduce((s, item) => s + item.wp, 0) / slice.length;
      const variance = slice.reduce((s, item) => s + Math.pow(item.wp - mean, 2), 0) / slice.length;
      weights.push(Math.max(0.5, Math.min(12, Math.sqrt(variance))));
    }

    const weightSum = weights.reduce((s, w) => s + w, 0);
    const weightedMean =
      validPairs.reduce((s, item, idx) => s + item.acc * weights[idx], 0) / (weightSum || 1);
    const harmonicDenom = validPairs.reduce((s, item) => s + 1 / Math.max(10, item.acc), 0);
    const harmonicMean = harmonicDenom > 0 ? validPairs.length / harmonicDenom : weightedMean;
    const combined = 0.6 * weightedMean + 0.4 * harmonicMean;

    return {
      accuracy: Math.max(0, Math.min(100, Math.round(combined * 10) / 10)),
      acpl,
    };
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
   * Produces an honest, experimental single-game performance Elo estimate with sample-size gating
   * and an approximate confidence interval. Explicitly gates low sample sizes (< 10 non-forced moves).
   */
  static estimatePerformanceRatingDetails(params: {
    accuracy: number | null;
    acpl: number | null;
    opponentElo?: number;
    evaluatedMoveCount: number;
  }): PerformanceEstimate {
    const { accuracy, acpl, opponentElo, evaluatedMoveCount } = params;
    const MIN_MOVES_FOR_PERF = 10;

    if (
      accuracy === null ||
      acpl === null ||
      !Number.isFinite(accuracy) ||
      !Number.isFinite(acpl) ||
      evaluatedMoveCount < MIN_MOVES_FOR_PERF
    ) {
      return {
        rating: null,
        minRating: null,
        maxRating: null,
        confidence: 'insufficient',
        label: 'Insufficient data',
        isExperimental: true,
        sufficientData: false,
        evaluatedMoveCount,
        method: 'experimental_move_quality_v3',
        reason:
          evaluatedMoveCount < MIN_MOVES_FOR_PERF
            ? `Insufficient data for performance estimation (${evaluatedMoveCount}/${MIN_MOVES_FOR_PERF} non-forced evaluated moves).`
            : 'Insufficient data for performance estimation.',
      };
    }

    const pointEstimate = this.calculatePerformanceRating(accuracy, acpl, opponentElo);
    if (pointEstimate === null) {
      return {
        rating: null,
        minRating: null,
        maxRating: null,
        confidence: 'insufficient',
        label: 'Insufficient data',
        isExperimental: true,
        sufficientData: false,
        evaluatedMoveCount,
        method: 'experimental_move_quality_v3',
        reason: 'Insufficient data for performance estimation.',
      };
    }

    // Uncertainty tightens roughly with sqrt(N): ~240 Elo at N=10, ~170 at N=20, ~120 at N>=40
    const spread = Math.max(110, Math.min(280, Math.round(760 / Math.sqrt(evaluatedMoveCount) / 10) * 10));
    const minRating = Math.max(400, pointEstimate - spread);
    const maxRating = Math.min(2950, pointEstimate + spread);
    const confidence: PerformanceEstimate['confidence'] =
      evaluatedMoveCount >= 35 ? 'high' : evaluatedMoveCount >= 20 ? 'medium' : 'low';

    return {
      rating: pointEstimate,
      minRating,
      maxRating,
      confidence,
      label: `~${pointEstimate} (${minRating}–${maxRating})`,
      isExperimental: true,
      sufficientData: true,
      evaluatedMoveCount,
      method: 'experimental_move_quality_v3',
      reason: 'Experimental single-game move-quality estimate (not an official Elo or statistical confidence interval).',
    };
  }

  /**
   * Recalculates game-level accuracy from existing MoveAnalysis evaluations under any AccuracyMode
   * ('standard' | 'lichess' | 'balanced') without re-running Stockfish.
   */
  static recalculateGameAccuracy(
    result: GameAnalysisResult,
    mode: AccuracyMode
  ): GameAnalysisResult {
    const wAcc: Array<number | null> = [];
    const bAcc: Array<number | null> = [];
    const wCpl: Array<number | null> = [];
    const bCpl: Array<number | null> = [];
    const wWp: Array<number | null> = [];
    const bWp: Array<number | null> = [];

    const updatedMoves: MoveAnalysis[] = result.moves.map((m) => {
      const scoreAfter = m.playedMoveScore || m.evalAfter?.score;
      const valid = this.isValidScore(m.evalBefore?.score) && this.isValidScore(scoreAfter);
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

      const wpB = this.getPlayerWinProbability(m.evalBefore.score, m.turn);
      const wpA = this.getPlayerWinProbability(scoreAfter!, m.turn);
      const isBest = Boolean(m.uci && m.bestMove && m.uci.toLowerCase() === m.bestMove.toLowerCase());
      const cpl = isBest ? 0 : this.calculateCentipawnLoss(m.evalBefore.score, scoreAfter!, m.turn);
      const isForced = m.isForced ?? m.classification === 'forced';

      let moveAcc: number | null;
      if (isBest) {
        moveAcc = 100;
      } else if (mode === 'lichess') {
        moveAcc = this.calculateLichessMoveAccuracy(wpB, wpA);
      } else if (mode === 'balanced') {
        moveAcc = this.calculateBalancedMoveAccuracy(wpB, wpA, cpl, m.evalBefore.score, scoreAfter, m.turn);
      } else {
        moveAcc = this.calculateMoveAccuracy(wpB, wpA, cpl);
      }

      // Exclude genuinely forced 1-legal-move positions from player aggregate accuracy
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

      return { ...m, accuracy: moveAcc, centipawnLoss: cpl, isEvaluated: moveAcc !== null };
    });

    const wMetrics =
      mode === 'lichess'
        ? this.calculateLichessAggregateMetrics(wAcc, wCpl, wWp)
        : mode === 'balanced'
        ? this.calculateBalancedAggregateMetrics(wAcc, wCpl, wWp)
        : this.calculateAggregateMetrics(wAcc, wCpl);
    const bMetrics =
      mode === 'lichess'
        ? this.calculateLichessAggregateMetrics(bAcc, bCpl, bWp)
        : mode === 'balanced'
        ? this.calculateBalancedAggregateMetrics(bAcc, bCpl, bWp)
        : this.calculateAggregateMetrics(bAcc, bCpl);

    const wEvalCount = wAcc.filter((v) => v !== null).length;
    const bEvalCount = bAcc.filter((v) => v !== null).length;
    const whitePerformanceDetails = this.estimatePerformanceRatingDetails({
      accuracy: wMetrics.accuracy,
      acpl: wMetrics.acpl,
      evaluatedMoveCount: wEvalCount,
    });
    const blackPerformanceDetails = this.estimatePerformanceRatingDetails({
      accuracy: bMetrics.accuracy,
      acpl: bMetrics.acpl,
      evaluatedMoveCount: bEvalCount,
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
      accuracyVersion: `v3.1-phase6-${mode}`,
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
      phaseMetrics: this.calculatePhaseMetrics(updatedMoves, mode),
    };
  }

  /**
   * Computes genuine FIDE-style Tournament Performance Rating (TPR) across rated games:
   *   TPR = averageOpponentRating + dp(scoreRatio)
   * where dp(p) uses the standard Elo logistic inverse clipped at +/- 800 for 100%/0%.
   */
  static calculateTournamentPerformanceRating(
    games: Array<{ opponentRating?: number | null; score: 0 | 0.5 | 1 }>
  ): TournamentPerformanceResult {
    const valid = games.filter(
      (g): g is { opponentRating: number; score: 0 | 0.5 | 1 } =>
        typeof g.opponentRating === 'number' &&
        Number.isFinite(g.opponentRating) &&
        g.opponentRating >= 400 &&
        g.opponentRating <= 3500
    );

    if (valid.length === 0) {
      return {
        tpr: null,
        gamesCount: 0,
        score: 0,
        expectedScore: null,
        opponentAvgRating: null,
        sufficientData: false,
        reason: 'Insufficient data for tournament performance rating (no rated opponents).',
      };
    }

    const totalScore = valid.reduce((s, g) => s + g.score, 0);
    const oppAvg = valid.reduce((s, g) => s + g.opponentRating, 0) / valid.length;
    const p = totalScore / valid.length;

    let dp = 0;
    if (p >= 1) {
      dp = 800;
    } else if (p <= 0) {
      dp = -800;
    } else {
      dp = -400 * Math.log10(1 / p - 1);
    }

    const tpr = Math.round(oppAvg + dp);
    return {
      tpr: Math.max(400, Math.min(3200, tpr)),
      gamesCount: valid.length,
      score: totalScore,
      expectedScore: Math.round(p * 1000) / 1000,
      opponentAvgRating: Math.round(oppAvg),
      sufficientData: valid.length >= 3,
      reason: valid.length < 3 ? 'Small rated sample (< 3 games); variance is high.' : undefined,
    };
  }

  /**
   * Calculates breakdown of accuracy and ACPL across Opening, Middlegame, and Endgame.
   * Guarantees every move belongs to strictly ONE phase with zero double-counting.
   */
  static calculatePhaseMetrics(moves: MoveAnalysis[], mode: AccuracyMode = 'standard'): GamePhaseMetrics {
    const calcPhase = (phaseMoves: MoveAnalysis[]): PhaseAccuracy => {
      const whiteMoves = phaseMoves.filter((m) => m.turn === 'w');
      const blackMoves = phaseMoves.filter((m) => m.turn === 'b');

      const wNonForced = whiteMoves.filter((m) => !(m.isForced ?? m.classification === 'forced'));
      const bNonForced = blackMoves.filter((m) => !(m.isForced ?? m.classification === 'forced'));

      const agg = (arr: MoveAnalysis[]) => {
        const accs = arr.map((m) => m.accuracy);
        const cpls = arr.map((m) => m.centipawnLoss);
        const wps = arr.map((m) => m.winProbabilityBefore);
        if (mode === 'lichess') return this.calculateLichessAggregateMetrics(accs, cpls, wps);
        if (mode === 'balanced') return this.calculateBalancedAggregateMetrics(accs, cpls, wps);
        return this.calculateAggregateMetrics(accs, cpls);
      };

      const whiteRes = agg(wNonForced);
      const blackRes = agg(bNonForced);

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
