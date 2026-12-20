/**
 * Pure isomorphic chess accuracy & performance core module.
 * Shared verbatim by both the browser application (`AccuracyService` / `ReviewPipeline`)
 * and Node.js calibration / benchmark runners (`scripts/*.mjs`) to guarantee
 * 100% numerical parity across environments.
 */

export const ACCURACY_CORE_VERSION = 'v3.2-phase9_4';

export function getAccuracyVersion(mode = 'standard') {
  return `${ACCURACY_CORE_VERSION}-${mode}`;
}

export function isValidScore(score) {
  return Boolean(
    score &&
      (score.type === 'cp' || score.type === 'mate') &&
      Number.isFinite(score.value)
  );
}

export function formatPercent(value, unavailableLabel = '—') {
  if (value === null || value === undefined || typeof value !== 'number' || !Number.isFinite(value)) {
    return unavailableLabel;
  }
  const rounded = Math.round(value * 10) / 10;
  const normalized = Object.is(rounded, -0) || rounded === 0 ? 0 : rounded;
  const text = Number.isInteger(normalized) ? `${normalized}` : normalized.toFixed(1).replace(/\.0$/, '');
  return `${text}%`;
}

export function formatPercentPointsDelta(value, unavailableLabel = '—') {
  if (value === null || value === undefined || typeof value !== 'number' || !Number.isFinite(value)) {
    return unavailableLabel;
  }
  const rounded = Math.round(value * 10) / 10;
  const normalized = Object.is(rounded, -0) || rounded === 0 ? 0 : rounded;
  const absText = Number.isInteger(normalized)
    ? `${Math.abs(normalized)}`
    : Math.abs(normalized).toFixed(1).replace(/\.0$/, '');
  if (normalized === 0) return '0 pp';
  return normalized > 0 ? `+${absText} pp` : `-${absText} pp`;
}

export function formatRatioPercent(numerator, denominator, unavailableLabel = '—') {
  if (
    numerator === null ||
    numerator === undefined ||
    denominator === null ||
    denominator === undefined ||
    !Number.isFinite(numerator) ||
    !Number.isFinite(denominator) ||
    denominator <= 0
  ) {
    return unavailableLabel;
  }
  return formatPercent((numerator / denominator) * 100, unavailableLabel);
}

export function formatAccuracy(value, unavailableLabel = 'N/A') {
  return formatPercent(value, unavailableLabel);
}

export function scoreToCentipawns(score) {
  if (!score || !Number.isFinite(score.value)) return 0;
  if (score.type === 'cp') {
    return Math.max(-2000, Math.min(2000, score.value));
  }
  // Mate score: mate in N (0 = already checkmated; preserve -0 sign if Black delivered mate)
  if (score.value > 0) {
    return Math.max(1000, 2500 - score.value * 50);
  }
  if (score.value < 0) {
    return Math.min(-1000, -2500 - score.value * 50);
  }
  return Object.is(score.value, -0) ? -2500 : 2500;
}

export function centipawnsToWinProb(cp) {
  if (!Number.isFinite(cp)) return 50;
  const clamped = Math.max(-3000, Math.min(3000, cp));
  const scaled = 0.00368208 * clamped;
  const probability = 2 / (1 + Math.exp(-scaled)) - 1;
  return Math.max(0, Math.min(100, 50 + 50 * probability));
}

export function getPlayerWinProbability(score, turn) {
  const cp = scoreToCentipawns(score);
  const whiteWinProb = centipawnsToWinProb(cp);
  return turn === 'w' ? whiteWinProb : 100 - whiteWinProb;
}

export function calculateCentipawnLoss(scoreBefore, scoreAfter, turn) {
  const cpBefore = scoreToCentipawns(scoreBefore);
  const cpAfter = scoreToCentipawns(scoreAfter);
  const playerCpBefore = turn === 'w' ? cpBefore : -cpBefore;
  const playerCpAfter = turn === 'w' ? cpAfter : -cpAfter;
  return Math.max(0, playerCpBefore - playerCpAfter);
}

export function calculateMoveAccuracy(winProbBefore, winProbAfter, centipawnLoss = 0) {
  if (!Number.isFinite(winProbBefore) || !Number.isFinite(winProbAfter) || !Number.isFinite(centipawnLoss)) {
    return null;
  }
  const safeCpl = Math.max(0, centipawnLoss);
  const deltaWinProb = Math.max(0, winProbBefore - winProbAfter);

  if (deltaWinProb <= 0.65 && safeCpl <= 12) return 100;

  const effectiveDelta = Math.max(0, deltaWinProb - 0.55);
  const wpAccuracy = 103.1668 * Math.exp(-0.04354 * effectiveDelta) - 3.1668;

  let cplAccuracy = 100;
  if (winProbBefore < 20 && safeCpl > 60) {
    cplAccuracy = 100 * Math.exp(-0.0045 * safeCpl);
  }

  const rawAccuracy = Math.min(wpAccuracy, cplAccuracy);
  if (!Number.isFinite(rawAccuracy)) return null;
  return Math.max(0, Math.min(100, Math.round(rawAccuracy * 10) / 10));
}

export function calculateLichessMoveAccuracy(winProbBefore, winProbAfter) {
  if (!Number.isFinite(winProbBefore) || !Number.isFinite(winProbAfter)) {
    return null;
  }
  const delta = Math.max(0, winProbBefore - winProbAfter);
  const raw = 103.1668 * Math.exp(-0.04354 * delta) - 3.1668;
  if (!Number.isFinite(raw)) return null;
  return Math.max(0, Math.min(100, Math.round(raw * 10) / 10));
}

export function calculateBalancedMoveAccuracy(
  winProbBefore,
  winProbAfter,
  centipawnLoss = 0,
  evalBefore = null,
  evalAfter = null,
  turn = undefined
) {
  if (!Number.isFinite(winProbBefore) || !Number.isFinite(winProbAfter) || !Number.isFinite(centipawnLoss)) {
    return null;
  }
  const safeCpl = Math.max(0, centipawnLoss);
  const deltaWinProb = Math.max(0, winProbBefore - winProbAfter);

  if (deltaWinProb <= 0.35 && safeCpl <= 8) return 100;

  const effectiveDelta = Math.max(0, deltaWinProb - 0.25);
  const wpAccuracy = 103.1668 * Math.exp(-0.04354 * effectiveDelta) - 3.1668;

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

  let lostGuard = 100;
  if (winProbBefore < 20 && safeCpl > 60) {
    lostGuard = 100 * Math.exp(-0.0045 * safeCpl);
  }

  const raw = Math.min(wpAccuracy, conversionAccuracy, lostGuard);
  if (!Number.isFinite(raw)) return null;
  return Math.max(0, Math.min(100, Math.round(raw * 10) / 10));
}

export function computeSingleMoveAccuracy(mode, params) {
  const { winProbBefore, winProbAfter, centipawnLoss, evalBefore, evalAfter, turn, isBest } = params;
  if (!Number.isFinite(winProbBefore) || !Number.isFinite(winProbAfter) || !Number.isFinite(centipawnLoss)) {
    return null;
  }
  if (isBest) return 100;
  if (mode === 'lichess') return calculateLichessMoveAccuracy(winProbBefore, winProbAfter);
  if (mode === 'balanced') {
    return calculateBalancedMoveAccuracy(winProbBefore, winProbAfter, centipawnLoss, evalBefore, evalAfter, turn);
  }
  return calculateMoveAccuracy(winProbBefore, winProbAfter, centipawnLoss);
}

function buildValidPairs(moveAccuracies, winProbsBefore) {
  const validPairs = [];
  for (let i = 0; i < moveAccuracies.length; i++) {
    const acc = moveAccuracies[i];
    if (acc !== null && acc !== undefined && Number.isFinite(acc)) {
      const wp =
        winProbsBefore[i] !== null && winProbsBefore[i] !== undefined && Number.isFinite(winProbsBefore[i])
          ? Math.max(0, Math.min(100, winProbsBefore[i]))
          : 50;
      validPairs.push({ acc: Math.max(0, Math.min(100, acc)), wp });
    }
  }
  return validPairs;
}

function computeVolatilityWeights(validPairs) {
  const windowSize = Math.max(2, Math.min(8, Math.floor(validPairs.length / 2) || 2));
  const weights = [];
  for (let i = 0; i < validPairs.length; i++) {
    const start = Math.max(0, i - Math.floor(windowSize / 2));
    const end = Math.min(validPairs.length, start + windowSize);
    const slice = validPairs.slice(start, end);
    const mean = slice.reduce((s, item) => s + item.wp, 0) / slice.length;
    const variance = slice.reduce((s, item) => s + Math.pow(item.wp - mean, 2), 0) / slice.length;
    weights.push(Math.max(0.5, Math.min(12, Math.sqrt(variance))));
  }
  return weights;
}

export function calculateAggregateMetrics(moveAccuracies, centipawnLosses) {
  const validAcc = moveAccuracies.filter((v) => v !== null && v !== undefined && Number.isFinite(v));
  const validCpl = centipawnLosses.filter((v) => v !== null && v !== undefined && Number.isFinite(v));

  if (validAcc.length === 0) {
    return { accuracy: null, acpl: null };
  }

  const totalAccuracy = validAcc.reduce((sum, val) => sum + Math.max(0, Math.min(100, val)), 0);
  const totalCpl = validCpl.reduce((sum, val) => sum + Math.max(0, val), 0);

  const accuracy = Math.max(0, Math.min(100, Math.round((totalAccuracy / validAcc.length) * 10) / 10));
  const acpl = validCpl.length > 0 ? Math.max(0, Math.round((totalCpl / validCpl.length) * 10) / 10) : null;
  return { accuracy, acpl };
}

export function calculateLichessAggregateMetrics(moveAccuracies, centipawnLosses, winProbsBefore) {
  const validPairs = buildValidPairs(moveAccuracies, winProbsBefore);
  const validCpl = centipawnLosses.filter((v) => v !== null && v !== undefined && Number.isFinite(v));
  if (validPairs.length === 0) return { accuracy: null, acpl: null };

  const acpl =
    validCpl.length > 0
      ? Math.max(0, Math.round((validCpl.reduce((s, v) => s + Math.max(0, v), 0) / validCpl.length) * 10) / 10)
      : null;

  if (validPairs.length === 1) {
    return { accuracy: Math.round(validPairs[0].acc * 10) / 10, acpl };
  }

  const weights = computeVolatilityWeights(validPairs);
  const weightSum = weights.reduce((s, w) => s + w, 0);
  const weightedMean = validPairs.reduce((s, item, idx) => s + item.acc * weights[idx], 0) / (weightSum || 1);
  const harmonicDenom = validPairs.reduce((s, item) => s + 1 / Math.max(1, item.acc), 0);
  const harmonicMean = harmonicDenom > 0 ? validPairs.length / harmonicDenom : weightedMean;
  const combined = (weightedMean + harmonicMean) / 2;

  return {
    accuracy: Math.max(0, Math.min(100, Math.round(combined * 10) / 10)),
    acpl,
  };
}

export function calculateBalancedAggregateMetrics(moveAccuracies, centipawnLosses, winProbsBefore) {
  const validPairs = buildValidPairs(moveAccuracies, winProbsBefore);
  const validCpl = centipawnLosses.filter((v) => v !== null && v !== undefined && Number.isFinite(v));
  if (validPairs.length === 0) return { accuracy: null, acpl: null };

  const acpl =
    validCpl.length > 0
      ? Math.max(0, Math.round((validCpl.reduce((s, v) => s + Math.max(0, v), 0) / validCpl.length) * 10) / 10)
      : null;

  if (validPairs.length === 1) {
    return { accuracy: Math.round(validPairs[0].acc * 10) / 10, acpl };
  }

  const weights = computeVolatilityWeights(validPairs);
  const weightSum = weights.reduce((s, w) => s + w, 0);
  const weightedMean = validPairs.reduce((s, item, idx) => s + item.acc * weights[idx], 0) / (weightSum || 1);
  const harmonicDenom = validPairs.reduce((s, item) => s + 1 / Math.max(10, item.acc), 0);
  const harmonicMean = harmonicDenom > 0 ? validPairs.length / harmonicDenom : weightedMean;
  const combined = 0.6 * weightedMean + 0.4 * harmonicMean;

  return {
    accuracy: Math.max(0, Math.min(100, Math.round(combined * 10) / 10)),
    acpl,
  };
}

export function aggregateMetricsByMode(mode, moveAccuracies, centipawnLosses, winProbsBefore = []) {
  if (mode === 'lichess') {
    return calculateLichessAggregateMetrics(moveAccuracies, centipawnLosses, winProbsBefore);
  }
  if (mode === 'balanced') {
    return calculateBalancedAggregateMetrics(moveAccuracies, centipawnLosses, winProbsBefore);
  }
  return calculateAggregateMetrics(moveAccuracies, centipawnLosses);
}

/**
 * Estimates single-game performance rating using an empirical linear regression fit
 * on 336 Stockfish 19 (NNUE) rated training samples across Bullet, Blitz, Rapid, and Classical
 * (held-out validation n=224: No-Opp MAE 490.5 / RMSE 602.3 / bias -6.1;
 * With-Opp MAE 334.1 / RMSE 411.0 / bias -4.1). Remains an explicit experimental indicator.
 */
export function calculatePerformanceRating(
  accuracy,
  acpl,
  opponentElo,
  accuracyMode = 'standard'
) {
  if (
    accuracy === null ||
    acpl === null ||
    !Number.isFinite(accuracy) ||
    !Number.isFinite(acpl)
  ) {
    return null;
  }
  const safeAcc = Math.max(0, Math.min(100, accuracy));
  const logAcpl = Math.log1p(Math.max(0, acpl));

  let baseRating;
  if (accuracyMode === 'balanced' || accuracyMode === 'lichess') {
    baseRating = 2036.08 + 13.95 * safeAcc - 329.38 * logAcpl;
  } else {
    baseRating = 1551.39 + 19.18 * safeAcc - 347.09 * logAcpl;
  }

  if (opponentElo && opponentElo >= 400 && opponentElo <= 3500) {
    const oppShift = safeAcc >= 88 ? 80 : safeAcc >= 72 ? 0 : -80;
    baseRating = 0.65 * baseRating + 0.35 * (opponentElo + oppShift);
  }

  return Math.max(400, Math.min(2950, Math.round(baseRating / 10) * 10));
}

export function estimatePerformanceRatingDetails(params) {
  const { accuracy, acpl, opponentElo, evaluatedMoveCount, accuracyMode = 'standard' } = params;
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
      method: 'empirical_move_quality_v4',
      reason:
        evaluatedMoveCount < MIN_MOVES_FOR_PERF
          ? `Insufficient data for performance estimation (${evaluatedMoveCount}/${MIN_MOVES_FOR_PERF} non-forced evaluated moves).`
          : 'Insufficient data for performance estimation.',
    };
  }

  const pointEstimate = calculatePerformanceRating(accuracy, acpl, opponentElo, accuracyMode);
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
      method: 'empirical_move_quality_v4',
      reason: 'Insufficient data for performance estimation.',
    };
  }

  // Empirical single-game uncertainty interval (~330–490 Elo RMSE scales down with larger move count)
  const spread = Math.max(180, Math.min(360, Math.round(1150 / Math.sqrt(evaluatedMoveCount) / 10) * 10));
  const minRating = Math.max(400, pointEstimate - spread);
  const maxRating = Math.min(2950, pointEstimate + spread);
  const confidence = evaluatedMoveCount >= 35 ? 'high' : evaluatedMoveCount >= 20 ? 'medium' : 'low';

  return {
    rating: pointEstimate,
    minRating,
    maxRating,
    confidence,
    label: `~${pointEstimate} (${minRating}–${maxRating})`,
    isExperimental: true,
    sufficientData: true,
    evaluatedMoveCount,
    method: 'empirical_move_quality_v4',
    reason: 'Experimental empirical single-game estimate calibrated on Stockfish 19 NNUE data (not an official rating or FIDE TPR).',
  };
}

export function calculateTournamentPerformanceRating(games) {
  const valid = games.filter(
    (g) =>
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
  if (p >= 1) dp = 800;
  else if (p <= 0) dp = -800;
  else dp = -400 * Math.log10(1 / p - 1);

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

export function calculatePhaseMetrics(moves, mode = 'standard') {
  const calcPhase = (phaseMoves) => {
    const whiteMoves = phaseMoves.filter((m) => m.turn === 'w');
    const blackMoves = phaseMoves.filter((m) => m.turn === 'b');
    const wNonForced = whiteMoves.filter((m) => !(m.isForced ?? m.classification === 'forced'));
    const bNonForced = blackMoves.filter((m) => !(m.isForced ?? m.classification === 'forced'));

    const agg = (arr) =>
      aggregateMetricsByMode(
        mode,
        arr.map((m) => m.accuracy),
        arr.map((m) => m.centipawnLoss),
        arr.map((m) => m.winProbabilityBefore)
      );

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

  const openingMoves = [];
  const middlegameMoves = [];
  const endgameMoves = [];

  for (const m of moves) {
    const resolvedPhase = m.phase || (m.ply <= 16 ? 'opening' : m.ply <= 40 ? 'middlegame' : 'endgame');
    if (resolvedPhase === 'opening') openingMoves.push(m);
    else if (resolvedPhase === 'middlegame') middlegameMoves.push(m);
    else endgameMoves.push(m);
  }

  return {
    opening: calcPhase(openingMoves),
    middlegame: calcPhase(middlegameMoves),
    endgame: calcPhase(endgameMoves),
  };
}
