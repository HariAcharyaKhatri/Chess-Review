import { GameAnalysisResult, GameMetadata, MoveAnalysis, MoveClassification } from '../types/chess';
import {
  OpeningLineTrace,
  formatPlayedMoveNotation,
  splitOpeningName,
  traceOpeningFromParsedMoves,
  traceOpeningLine,
} from '../chess/openings';
import { formatPercent } from '../chess/accuracyCore.mjs';
import {
  TrainerRecallAttempt,
  computeOpeningRecall,
  OpeningRecallSummary,
} from './openingMetricsService';

export interface OpeningKnowledgeMoveRow {
  ply: number;
  moveNumber: number;
  side: 'w' | 'b';
  san: string;
  notation: string;
  theoryLabel: 'Book' | 'Outside';
  engineQuality: MoveClassification | 'pending';
  accuracy: number | null;
  centipawnLoss: number | null;
  isAfterDeparture: boolean;
  isForced: boolean;
  bestMoveSan?: string;
}

export interface PracticalOpeningKnowledgeReport {
  openingName: string;
  openingFamily: string;
  variation?: string;
  eco: string;
  side: 'w' | 'b';
  // A. Opening Theory Depth (works BEFORE engine analysis)
  recordedTotalPlies: number;
  playerMatchedMoves: number;
  opponentMatchedMoves: number;
  firstUnlistedMove: string | null;
  firstUnlistedPly: number | null;
  departedSide: 'w' | 'b' | null;
  focusDepartedFirst: boolean | null;
  coverageEndReason: OpeningLineTrace['stopReason'];
  reentryAtPly: number | null;
  recordedAlternatives: string[];
  // B. Opening Accuracy (engine-based, excludes forced & unevaluated)
  openingEligibleMoves: number;
  openingAccuracy: number | null;
  openingAccuracyLabel: string;
  // C. Good or Better Opening Moves (each eligible move counted ONCE; independent of Book tag)
  goodOrBetterCount: number;
  goodOrBetterTotal: number;
  goodOrBetterLabel: string;
  // D. Independent Opening Play (after leaving recorded theory, still within opening phase)
  independentMovesCount: number;
  independentAccuracy: number | null;
  independentAccuracyLabel: string;
  independentGoodOrBetter: number;
  independentInaccuracies: number;
  independentMistakes: number;
  independentBlunders: number;
  independentAvgCpl: number | null;
  firstSignificantError: {
    ply: number;
    notation: string;
    classification: MoveClassification;
    bestMoveSan?: string;
    reviewPlyBefore: number;
  } | null;
  // E. Opening Recall (strictly unassisted first trainer attempts)
  recall: OpeningRecallSummary;
  // Evidence breakdown & truthful explanation
  rows: OpeningKnowledgeMoveRow[];
  explanation: string;
  links: {
    viewOpeningPly: number;
    firstDeviationPly: number | null;
    firstOpeningMistakePly: number | null;
    betterContinuationSan: string | null;
  };
}

const GOOD_OR_BETTER: ReadonlySet<MoveClassification> = new Set([
  'brilliant',
  'great',
  'best',
  'excellent',
  'good',
]);

const SIGNIFICANT_ERRORS: ReadonlySet<MoveClassification> = new Set([
  'inaccuracy',
  'mistake',
  'blunder',
  'missed_win',
]);

/**
 * Generates a practical, evidence-based Opening Knowledge report combining
 * recorded local catalogue depth and Stockfish opening-phase performance,
 * without ever inferring memorized recall from engine accuracy alone.
 */
export function buildPracticalOpeningKnowledgeReport(params: {
  game: GameMetadata;
  side: 'w' | 'b';
  analysis?: GameAnalysisResult | null;
  movesSanFallback?: string[];
  trainerAttempts?: TrainerRecallAttempt[];
}): PracticalOpeningKnowledgeReport {
  const { game, side, analysis, movesSanFallback, trainerAttempts = [] } = params;
  const analyzedMoves = analysis?.moves || [];

  const trace =
    analyzedMoves.length > 0
      ? traceOpeningFromParsedMoves(analyzedMoves, { startFen: game.initialFen })
      : traceOpeningLine(movesSanFallback || [], { startFen: game.initialFen });

  const fullName =
    trace.lastReachedOpening?.name || game.openingName || 'Unclassified Opening';
  const { family, variation } = splitOpeningName(fullName);
  const eco = trace.lastReachedOpening?.eco || game.eco || '—';

  const playerMatchedMoves =
    side === 'w' ? trace.whiteMatchedPlies : trace.blackMatchedPlies;
  const opponentMatchedMoves =
    side === 'w' ? trace.blackMatchedPlies : trace.whiteMatchedPlies;

  const firstUnlistedPly = trace.firstOutside?.ply ?? null;
  const departedSide = trace.firstOutside?.side ?? null;
  const firstUnlistedMove = trace.firstOutside
    ? formatPlayedMoveNotation(
        trace.firstOutside.moveNumber,
        trace.firstOutside.side,
        trace.firstOutside.san
      )
    : null;
  const focusDepartedFirst = departedSide ? departedSide === side : null;

  const playerOpeningMoves: MoveAnalysis[] = analyzedMoves.filter(
    (m) => m.turn === side && m.phase === 'opening'
  );
  const eligibleOpeningMoves = playerOpeningMoves.filter(
    (m) =>
      !m.isForced &&
      m.isEvaluated !== false &&
      m.accuracy !== null &&
      m.accuracy !== undefined &&
      Number.isFinite(m.accuracy)
  );

  const openingAccuracy =
    eligibleOpeningMoves.length > 0
      ? Math.round(
          (eligibleOpeningMoves.reduce((s, m) => s + (m.accuracy as number), 0) /
            eligibleOpeningMoves.length) *
            10
        ) / 10
      : null;

  const goodOrBetterCount = eligibleOpeningMoves.filter((m) =>
    GOOD_OR_BETTER.has(m.classification)
  ).length;

  // Independent opening play = player's eligible opening-phase moves strictly outside initial theory streak
  const independentEligible = eligibleOpeningMoves.filter(
    (m) => !trace.membershipByPly[m.ply - 1]
  );
  const independentAccuracy =
    independentEligible.length > 0
      ? Math.round(
          (independentEligible.reduce((s, m) => s + (m.accuracy as number), 0) /
            independentEligible.length) *
            10
        ) / 10
      : null;
  const independentGoodOrBetter = independentEligible.filter((m) =>
    GOOD_OR_BETTER.has(m.classification)
  ).length;
  const independentInaccuracies = independentEligible.filter(
    (m) => m.classification === 'inaccuracy'
  ).length;
  const independentMistakes = independentEligible.filter(
    (m) => m.classification === 'mistake'
  ).length;
  const independentBlunders = independentEligible.filter(
    (m) => m.classification === 'blunder' || m.classification === 'missed_win'
  ).length;
  const independentAvgCpl =
    independentEligible.length > 0
      ? Math.round(
          (independentEligible.reduce((s, m) => s + Math.max(0, m.centipawnLoss || 0), 0) /
            independentEligible.length) *
            10
        ) / 10
      : null;

  // First significant opening error by focus player (can even be on a named book move like Fool's Mate!)
  const firstErrMove = playerOpeningMoves.find(
    (m) => !m.isForced && SIGNIFICANT_ERRORS.has(m.classification)
  );
  const firstSignificantError = firstErrMove
    ? {
        ply: firstErrMove.ply,
        notation: formatPlayedMoveNotation(
          Math.floor((firstErrMove.ply - 1) / 2) + 1,
          firstErrMove.turn,
          firstErrMove.san
        ),
        classification: firstErrMove.classification,
        bestMoveSan: firstErrMove.bestMoveSan,
        reviewPlyBefore: Math.max(0, firstErrMove.ply - 1),
      }
    : null;

  const recall = computeOpeningRecall(trainerAttempts);

  const rows: OpeningKnowledgeMoveRow[] = playerOpeningMoves.map((m) => {
    const moveNumber = Math.floor((m.ply - 1) / 2) + 1;
    const inBook = Boolean(trace.membershipByPly[m.ply - 1]);
    return {
      ply: m.ply,
      moveNumber,
      side: m.turn,
      san: m.san,
      notation: formatPlayedMoveNotation(moveNumber, m.turn, m.san),
      theoryLabel: inBook ? 'Book' : 'Outside',
      engineQuality: m.isEvaluated === false ? 'pending' : m.classification,
      accuracy: m.accuracy ?? null,
      centipawnLoss: Number.isFinite(m.centipawnLoss) ? m.centipawnLoss : null,
      isAfterDeparture: !inBook,
      isForced: Boolean(m.isForced),
      bestMoveSan: m.bestMoveSan,
    };
  });

  // Concise truthful explanation strictly backed by observed evidence
  let explanation = '';
  if (!analysis || eligibleOpeningMoves.length === 0) {
    if (trace.startKind === 'custom') {
      explanation =
        'Custom starting position: earlier opening theory depth is not inferred. Run analysis to evaluate opening play.';
    } else if (trace.matchedPlies > 0) {
      explanation = `Followed a recorded opening for ${playerMatchedMoves} personal move${
        playerMatchedMoves === 1 ? '' : 's'
      }${
        firstUnlistedMove
          ? ` (first unlisted move ${firstUnlistedMove}${
              focusDepartedFirst === false ? ' by your opponent' : ''
            })`
          : ''
      }. Engine analysis is pending.`;
    } else {
      explanation = 'No recorded theory moves matched from the start. Engine analysis is pending.';
    }
  } else {
    const parts: string[] = [];
    if (trace.startKind === 'custom') {
      parts.push('Started from a custom position, so earlier book depth is not inferred.');
    } else if (playerMatchedMoves > 0) {
      parts.push(
        `You followed a recorded opening for ${playerMatchedMoves} move${
          playerMatchedMoves === 1 ? '' : 's'
        }.`
      );
    } else {
      parts.push('The game left recorded theory immediately.');
    }

    if (focusDepartedFirst === false && firstUnlistedMove) {
      parts.push(`Your opponent made the first unlisted move (${firstUnlistedMove}).`);
    }

    if (independentEligible.length > 0 && firstSignificantError) {
      parts.push(
        `After leaving theory, you continued to ${firstSignificantError.notation} (${firstSignificantError.classification}).`
      );
    } else if (independentEligible.length > 0) {
      parts.push(
        `After leaving theory, all ${independentEligible.length} opening-phase move${
          independentEligible.length === 1 ? '' : 's'
        } were rated Good or better.`
      );
    }
    explanation = parts.join(' ');
  }

  return {
    openingName: fullName,
    openingFamily: family,
    variation,
    eco,
    side,
    recordedTotalPlies: trace.matchedPlies,
    playerMatchedMoves,
    opponentMatchedMoves,
    firstUnlistedMove,
    firstUnlistedPly,
    departedSide,
    focusDepartedFirst,
    coverageEndReason: trace.stopReason,
    reentryAtPly: trace.reentryAtPly,
    recordedAlternatives: trace.firstOutside?.recordedAlternatives.map((a) => a.move) || [],
    openingEligibleMoves: eligibleOpeningMoves.length,
    openingAccuracy,
    openingAccuracyLabel:
      openingAccuracy !== null ? formatPercent(openingAccuracy) : 'Unavailable',
    goodOrBetterCount,
    goodOrBetterTotal: eligibleOpeningMoves.length,
    goodOrBetterLabel:
      eligibleOpeningMoves.length > 0
        ? `${goodOrBetterCount}/${eligibleOpeningMoves.length}`
        : 'Unavailable',
    independentMovesCount: independentEligible.length,
    independentAccuracy,
    independentAccuracyLabel:
      independentAccuracy !== null ? formatPercent(independentAccuracy) : 'Unavailable',
    independentGoodOrBetter,
    independentInaccuracies,
    independentMistakes,
    independentBlunders,
    independentAvgCpl,
    firstSignificantError,
    recall,
    rows,
    explanation,
    links: {
      viewOpeningPly: Math.max(0, trace.matchedPlies),
      firstDeviationPly: firstUnlistedPly !== null ? Math.max(0, firstUnlistedPly - 1) : null,
      firstOpeningMistakePly: firstSignificantError?.reviewPlyBefore ?? null,
      betterContinuationSan: firstSignificantError?.bestMoveSan || null,
    },
  };
}
