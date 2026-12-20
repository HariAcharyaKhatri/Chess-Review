import { MoveAnalysis } from '../types/chess';
import {
  OpeningLineTrace,
  STANDARD_START_FEN,
  traceOpeningLine,
} from '../chess/openings';
import { formatPercent } from '../chess/accuracyCore.mjs';

export interface OpeningAccuracySummary {
  scope: 'single-game' | 'aggregate';
  minRequired: number;
  eligibleMoves: number;
  sum: number;
  accuracy: number | null;
  displayValue: string;
  lowSampleNote: string | null;
}

export interface RecordedOpeningDepthSummary {
  gamesEvaluated: number;
  gamesExcludedCustomOrUnavailable: number;
  medianPersonalMatchedMoves: number | null;
  whiteMatchedTotal: number;
  blackMatchedTotal: number;
  whiteDepartedFirst: number;
  blackDepartedFirst: number;
  coverageEndedCount: number;
  gameEndedInCoverageCount: number;
  exampleSummary: {
    gameId?: string;
    openingAccuracy: number | null;
    personalMatchedMoves: number;
    firstUnlistedMoveLabel: string | null;
    reviewPlyBeforeDeparture: number | null;
    departedSide: 'w' | 'b' | null;
    text: string;
  } | null;
}

export interface TrainerRecallAttempt {
  positionKey: string;
  color: 'w' | 'b';
  repertoireVersion: string;
  attemptedAt: string;
  unassistedFirstAttempt: boolean;
  usedHintOrReveal: boolean;
  correct: boolean;
  attemptIndex?: number;
}

export interface OpeningRecallSummary {
  status: 'not-tested' | 'building' | 'ready';
  minDistinctPositions: number;
  distinctTestedPositions: number;
  correctCount: number;
  recallPercent: number | null;
  displayValue: string;
  ruleNote: string;
}

export const OPENING_ACCURACY_MIN_SINGLE = 2;
export const OPENING_ACCURACY_MIN_AGGREGATE = 6;
export const OPENING_RECALL_MIN_POSITIONS = 10;

/**
 * Shared canonical selector for Opening Accuracy eligible decisions:
 * finite, evaluated, non-forced, opening-phase moves for the specified side.
 */
export function selectOpeningAccuracyMoves(
  moves: MoveAnalysis[],
  side?: 'w' | 'b'
): MoveAnalysis[] {
  return moves.filter(
    (m) =>
      m.phase === 'opening' &&
      !m.isForced &&
      (!side || m.turn === side) &&
      m.accuracy !== null &&
      m.accuracy !== undefined &&
      Number.isFinite(m.accuracy)
  );
}

/**
 * Computes Opening Accuracy from actual decision scores (never unweighted average of per-game %).
 */
export function computeOpeningAccuracy(
  moves: MoveAnalysis[],
  options: { scope: 'single-game' | 'aggregate'; side?: 'w' | 'b'; gameCount?: number }
): OpeningAccuracySummary {
  const eligible = selectOpeningAccuracyMoves(moves, options.side);
  const minRequired =
    options.scope === 'single-game' ? OPENING_ACCURACY_MIN_SINGLE : OPENING_ACCURACY_MIN_AGGREGATE;
  const sum = eligible.reduce((acc, m) => acc + (m.accuracy as number), 0);
  const hasEnough = eligible.length >= minRequired;
  const accuracy = hasEnough ? Math.round((sum / eligible.length) * 10) / 10 : null;
  const lowSampleNote =
    hasEnough && options.scope === 'aggregate' && (options.gameCount ?? 0) > 0 && (options.gameCount ?? 0) < 3
      ? `Low sample (${options.gameCount} game(s), ${eligible.length} opening moves)`
      : null;

  return {
    scope: options.scope,
    minRequired,
    eligibleMoves: eligible.length,
    sum,
    accuracy,
    displayValue: accuracy !== null ? formatPercent(accuracy) : 'Insufficient data',
    lowSampleNote,
  };
}

/**
 * Formats a compact, human-readable label for a departure move (e.g. `5.a3` or `5...Nf6`).
 */
export function formatDepartureMoveNotation(moveNumber: number, side: 'w' | 'b', san: string): string {
  return side === 'w' ? `${moveNumber}.${san}` : `${moveNumber}...${san}`;
}

/**
 * Traces a game's recorded opening line depth and summarizes who departed first,
 * without ever penalizing the focus player for the opponent leaving the catalogue first.
 */
export function evaluateSingleGameOpeningDepth(
  movesSan: string[],
  options?: {
    startFen?: string;
    focusSide?: 'w' | 'b';
    openingAccuracy?: number | null;
    gameId?: string;
  }
): {
  trace: OpeningLineTrace;
  focusMatchedMoves: number | null;
  focusDepartedFirst: boolean | null;
  firstUnlistedLabel: string | null;
  compactSummary: string;
} {
  const startFen = options?.startFen?.trim() || STANDARD_START_FEN;
  const trace = traceOpeningLine(movesSan, { startFen });

  if (!trace.available || trace.startKind === 'custom') {
    return {
      trace,
      focusMatchedMoves: null,
      focusDepartedFirst: null,
      firstUnlistedLabel: null,
      compactSummary:
        trace.startKind === 'custom'
          ? 'Custom start position — earlier opening depth is not inferred.'
          : 'Opening catalogue unavailable.',
    };
  }

  const focusMatchedMoves =
    options?.focusSide === 'w'
      ? trace.whiteMatchedPlies
      : options?.focusSide === 'b'
      ? trace.blackMatchedPlies
      : null;

  const firstUnlistedLabel =
    trace.stopReason === 'unlisted-move' && trace.firstOutside
      ? formatDepartureMoveNotation(
          trace.firstOutside.moveNumber,
          trace.firstOutside.side,
          trace.firstOutside.san
        )
      : null;

  const focusDepartedFirst =
    trace.stopReason === 'unlisted-move' && trace.firstOutside && options?.focusSide
      ? trace.firstOutside.side === options.focusSide
      : null;

  const parts: string[] = [];
  if (options?.openingAccuracy !== null && options?.openingAccuracy !== undefined && Number.isFinite(options.openingAccuracy)) {
    parts.push(`Opening accuracy ${formatPercent(options.openingAccuracy)}`);
  }
  if (focusMatchedMoves !== null) {
    parts.push(`${focusMatchedMoves} move${focusMatchedMoves === 1 ? '' : 's'} followed`);
  } else {
    parts.push(`${trace.matchedPlies} plies followed (${trace.whiteMatchedPlies}W / ${trace.blackMatchedPlies}B)`);
  }

  if (firstUnlistedLabel) {
    parts.push(`First unlisted move ${firstUnlistedLabel}`);
  } else if (trace.stopReason === 'coverage-ended') {
    parts.push('Catalogue coverage ended');
  } else if (trace.stopReason === 'game-ended') {
    parts.push('Game ended in coverage');
  }

  return {
    trace,
    focusMatchedMoves,
    focusDepartedFirst,
    firstUnlistedLabel,
    compactSummary: parts.join(' · '),
  };
}

/**
 * Computes median helper (returns null for empty arrays).
 */
function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid];
  return Math.round(((sorted[mid - 1] + sorted[mid]) / 2) * 10) / 10;
}

/**
 * Aggregates Recorded Line Depth across multiple games for a focus player.
 */
export function aggregateRecordedOpeningDepth(
  games: Array<{
    gameId?: string;
    movesSan: string[];
    startFen?: string;
    focusSide: 'w' | 'b';
    openingAccuracy?: number | null;
  }>
): RecordedOpeningDepthSummary {
  const personalDepths: number[] = [];
  let gamesEvaluated = 0;
  let gamesExcludedCustomOrUnavailable = 0;
  let whiteMatchedTotal = 0;
  let blackMatchedTotal = 0;
  let whiteDepartedFirst = 0;
  let blackDepartedFirst = 0;
  let coverageEndedCount = 0;
  let gameEndedInCoverageCount = 0;
  let exampleSummary: RecordedOpeningDepthSummary['exampleSummary'] = null;

  for (const g of games) {
    const evalRes = evaluateSingleGameOpeningDepth(g.movesSan, {
      startFen: g.startFen,
      focusSide: g.focusSide,
      openingAccuracy: g.openingAccuracy,
      gameId: g.gameId,
    });

    if (!evalRes.trace.available || evalRes.trace.startKind === 'custom') {
      gamesExcludedCustomOrUnavailable++;
      continue;
    }

    gamesEvaluated++;
    const matched = evalRes.focusMatchedMoves ?? 0;
    personalDepths.push(matched);
    whiteMatchedTotal += evalRes.trace.whiteMatchedPlies;
    blackMatchedTotal += evalRes.trace.blackMatchedPlies;

    if (evalRes.trace.stopReason === 'unlisted-move' && evalRes.trace.firstOutside) {
      if (evalRes.trace.firstOutside.side === 'w') whiteDepartedFirst++;
      else blackDepartedFirst++;
    } else if (evalRes.trace.stopReason === 'coverage-ended') {
      coverageEndedCount++;
    } else if (evalRes.trace.stopReason === 'game-ended') {
      gameEndedInCoverageCount++;
    }

    if (!exampleSummary && evalRes.trace.firstOutside) {
      exampleSummary = {
        gameId: g.gameId,
        openingAccuracy: g.openingAccuracy ?? null,
        personalMatchedMoves: matched,
        firstUnlistedMoveLabel: evalRes.firstUnlistedLabel,
        reviewPlyBeforeDeparture: Math.max(0, evalRes.trace.firstOutside.ply - 1),
        departedSide: evalRes.trace.firstOutside.side,
        text: evalRes.compactSummary,
      };
    }
  }

  return {
    gamesEvaluated,
    gamesExcludedCustomOrUnavailable,
    medianPersonalMatchedMoves: median(personalDepths),
    whiteMatchedTotal,
    blackMatchedTotal,
    whiteDepartedFirst,
    blackDepartedFirst,
    coverageEndedCount,
    gameEndedInCoverageCount,
    exampleSummary,
  };
}

/**
 * Evaluates actual Opening Recall strictly from unassisted, non-revealed first trainer attempts.
 * Never infers recall from Stockfish accuracy or game analysis history.
 * Applies the documented app rule: headline percentage appears only at >= 10 distinct tested positions.
 */
export function computeOpeningRecall(attempts: TrainerRecallAttempt[]): OpeningRecallSummary {
  const latestByKey = new Map<string, TrainerRecallAttempt>();

  for (const a of attempts) {
    if (!a.unassistedFirstAttempt || a.usedHintOrReveal) continue;
    if (a.attemptIndex !== undefined && a.attemptIndex > 0) continue;
    const key = `${a.positionKey}|${a.color}|${a.repertoireVersion}`;
    const prev = latestByKey.get(key);
    if (!prev || a.attemptedAt >= prev.attemptedAt) {
      latestByKey.set(key, a);
    }
  }

  const distinctTestedPositions = latestByKey.size;
  if (distinctTestedPositions === 0) {
    return {
      status: 'not-tested',
      minDistinctPositions: OPENING_RECALL_MIN_POSITIONS,
      distinctTestedPositions: 0,
      correctCount: 0,
      recallPercent: null,
      displayValue: 'Not tested',
      ruleNote: `App rule: requires ${OPENING_RECALL_MIN_POSITIONS} distinct unassisted first attempts before showing a headline percentage.`,
    };
  }

  let correctCount = 0;
  for (const rec of latestByKey.values()) {
    if (rec.correct) correctCount++;
  }

  if (distinctTestedPositions < OPENING_RECALL_MIN_POSITIONS) {
    return {
      status: 'building',
      minDistinctPositions: OPENING_RECALL_MIN_POSITIONS,
      distinctTestedPositions,
      correctCount,
      recallPercent: null,
      displayValue: `${correctCount}/${distinctTestedPositions} tested`,
      ruleNote: `App rule: headline recall percentage appears after ${OPENING_RECALL_MIN_POSITIONS} distinct tested positions (${OPENING_RECALL_MIN_POSITIONS - distinctTestedPositions} more needed).`,
    };
  }

  const recallPercent = Math.round((correctCount / distinctTestedPositions) * 1000) / 10;
  return {
    status: 'ready',
    minDistinctPositions: OPENING_RECALL_MIN_POSITIONS,
    distinctTestedPositions,
    correctCount,
    recallPercent,
    displayValue: `${correctCount}/${distinctTestedPositions} (${formatPercent(recallPercent)})`,
    ruleNote: `Latest unassisted first attempt per distinct (position, colour, repertoire version). App threshold: ${OPENING_RECALL_MIN_POSITIONS} positions.`,
  };
}
