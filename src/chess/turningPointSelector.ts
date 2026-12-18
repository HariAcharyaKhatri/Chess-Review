import { Chess, Square } from 'chess.js';
import {
  EngineScore,
  GameAnalysisResult,
  GameMetadata,
  MoveAnalysis,
  MoveClassification,
  WdlProbability,
} from '../types/chess';
import { AccuracyService } from './accuracy';
import { formatMoveLabel, getMoveDisplayMeta, STANDARD_START_FEN } from './fenUtils';
import { allocateWdlPercentages } from './wdlUtils';
import { UciParser } from '../engine/uciParser';
import { CoachLevel, CoachService } from '../services/coachService';

export type ProbabilityDisplayKind = 'wdl' | 'expected_score' | 'evaluation_only';

export type TurningPointCategory =
  | 'missed_mate'
  | 'turning_point'
  | 'conversion_error'
  | 'tactical_mistake'
  | 'first_major_mistake';

export interface ContinuationStep {
  plyOffset: number; // 1 for the first move played from fenBefore
  moveLabel: string; // e.g. "23. Qd2!" or "42...Ke7"
  san: string;
  uci: string;
  turn: 'w' | 'b';
  fenBefore: string;
  fenAfter: string;
}

export interface TurningPointExplanation {
  whatWentWrong: string;
  opponentThreat: string;
  whyBetter: string;
  lesson: string;
  simpleSummary: string;
}

export interface TurningPointItem {
  rank: number;
  ply: number;
  preMovePly: number;
  moveNumber: number;
  turn: 'w' | 'b';
  sideLabel: 'White' | 'Black';
  playerName: string;
  playedSan: string;
  playedUci: string;
  playedLabel: string;
  bestSan: string;
  bestUci: string;
  bestLabel: string;
  classification: MoveClassification;
  classificationLabel: string;
  fenBefore: string;
  fenAfter: string;
  evalBefore: EngineScore;
  evalAfter: EngineScore;
  evalBeforeDisplay: string;
  evalAfterDisplay: string;
  evalTransitionDisplay: string;
  centipawnLoss: number;
  probabilityKind: ProbabilityDisplayKind;
  probabilityLabel: string;
  probBeforePct: number | null;
  probAfterPct: number | null;
  probLossPct: number | null;
  probabilityTransitionDisplay: string;
  wdlBefore?: WdlProbability | null;
  wdlAfter?: WdlProbability | null;
  category: TurningPointCategory;
  reasonBadge: string;
  impactScore: number;
  betterContinuation: ContinuationStep[];
  hasFullPv: boolean;
  explanation: TurningPointExplanation;
}

export interface TurningPointsAnalysis {
  featured: TurningPointItem[];
  allMistakes: TurningPointItem[];
  summary: {
    hasAnalysis: boolean;
    headline: string;
    subheadline: string;
    whiteMistakeCount: number;
    blackMistakeCount: number;
    hasMajorTurningPoints: boolean;
  };
}

const EXCLUDED_CLASSIFICATIONS = new Set<MoveClassification>([
  'best',
  'brilliant',
  'great',
  'forced',
  'unevaluated',
  'book',
]);

const MISTAKE_CLASSIFICATIONS = new Set<MoveClassification>([
  'blunder',
  'missed_win',
  'mistake',
]);

const CLASSIFICATION_DISPLAY: Record<MoveClassification, string> = {
  brilliant: 'Brilliant',
  great: 'Great',
  best: 'Best',
  excellent: 'Excellent',
  good: 'Good',
  inaccuracy: 'Inaccuracy',
  mistake: 'Mistake',
  missed_win: 'Miss',
  blunder: 'Blunder',
  forced: 'Forced',
  book: 'Book',
  unevaluated: 'Unevaluated',
};

const CLASSIFICATION_SYMBOL: Partial<Record<MoveClassification, string>> = {
  inaccuracy: '?!',
  mistake: '?',
  missed_win: '?!',
  blunder: '??',
};

/**
 * Normalizes a UCI string (e.g. `e7e8q`) into `chess.js` move components and applies it safely.
 */
function applyLegalUciMove(
  chess: Chess,
  uci: string
): { san: string; uci: string; turn: 'w' | 'b'; fenAfter: string } | null {
  const clean = (uci || '').trim().toLowerCase();
  if (!/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(clean)) return null;
  const from = clean.slice(0, 2) as Square;
  const to = clean.slice(2, 4) as Square;
  const promotion = clean.length === 5 ? (clean[4] as 'q' | 'r' | 'b' | 'n') : undefined;

  try {
    const turnBefore = chess.turn();
    const res = chess.move({ from, to, promotion });
    if (!res) return null;
    return {
      san: res.san,
      uci: res.from + res.to + (res.promotion || ''),
      turn: turnBefore,
      fenAfter: chess.fen(),
    };
  } catch {
    return null;
  }
}

/**
 * Validates and constructs a legal continuation sequence from `fenBefore` using `chess.js`.
 * Properly handles castling, en passant, promotions, checks/mates, and custom starting FENs.
 */
export function buildValidatedContinuation(
  fenBefore: string,
  candidateUcis: string[],
  startingPly: number,
  startingFen?: string,
  maxSteps: number = 6
): ContinuationStep[] {
  if (!fenBefore || !candidateUcis || candidateUcis.length === 0) return [];
  let chess: Chess;
  try {
    chess = new Chess(fenBefore);
  } catch {
    return [];
  }

  const out: ContinuationStep[] = [];
  const rootFen = startingFen || STANDARD_START_FEN;

  for (let i = 0; i < Math.min(maxSteps, candidateUcis.length); i++) {
    const curFenBefore = chess.fen();
    const played = applyLegalUciMove(chess, candidateUcis[i]);
    if (!played) break;

    const ply1Based = Math.max(1, startingPly) + i;
    const label = formatMoveLabel(ply1Based, played.san, rootFen, false);
    out.push({
      plyOffset: i + 1,
      moveLabel: label,
      san: played.san,
      uci: played.uci,
      turn: played.turn,
      fenBefore: curFenBefore,
      fenAfter: played.fenAfter,
    });

    if (chess.isGameOver()) break;
  }

  return out;
}

/**
 * Extracts genuine Stockfish/terminal WDL percentages from the mover's perspective (`w` vs `b`),
 * or falls back cleanly without fabricating WDL when unavailable.
 */
function resolveProbabilityMetrics(move: MoveAnalysis, evalBefore: EngineScore, evalAfter: EngineScore): {
  kind: ProbabilityDisplayKind;
  label: string;
  beforePct: number | null;
  afterPct: number | null;
  lossPct: number | null;
  transitionDisplay: string;
  rankingExpectedDrop: number;
} {
  const hasWdl =
    Boolean(move.wdlBefore && move.wdlBefore.source !== 'unavailable' && move.wdlBefore.source !== 'maia3_value') &&
    Boolean(move.wdlAfter && move.wdlAfter.source !== 'unavailable' && move.wdlAfter.source !== 'maia3_value');

  if (hasWdl && move.wdlBefore && move.wdlAfter) {
    const allocBefore = allocateWdlPercentages([move.wdlBefore.white, move.wdlBefore.draw, move.wdlBefore.black], 1);
    const allocAfter = allocateWdlPercentages([move.wdlAfter.white, move.wdlAfter.draw, move.wdlAfter.black], 1);

    if (allocBefore && allocAfter) {
      const moverWinBefore = move.turn === 'w' ? allocBefore[0] : allocBefore[2];
      const moverWinAfter = move.turn === 'w' ? allocAfter[0] : allocAfter[2];
      const moverExpBefore = (move.turn === 'w' ? allocBefore[0] : allocBefore[2]) + allocBefore[1] * 0.5;
      const moverExpAfter = (move.turn === 'w' ? allocAfter[0] : allocAfter[2]) + allocAfter[1] * 0.5;
      const expDrop = Math.max(0, moverExpBefore - moverExpAfter);
      const winDrop = Math.max(0, moverWinBefore - moverWinAfter);

      // Prefer pure mover win% when it captures most of the swing; use result probability (W + D/2)
      // when a drawn position collapsed into a loss (e.g., W:8% D:84% -> W:1% D:14%).
      const showPureWin = winDrop >= 0.7 * expDrop && moverWinBefore >= 12;
      const b = Math.round(showPureWin ? moverWinBefore : moverExpBefore);
      const a = Math.round(showPureWin ? moverWinAfter : moverExpAfter);
      const diff = Math.max(0, b - a);
      const label = showPureWin ? 'Win probability' : 'Score probability';

      return {
        kind: 'wdl',
        label,
        beforePct: b,
        afterPct: a,
        lossPct: diff,
        transitionDisplay: `${b}% → ${a}% (-${diff}%)`,
        rankingExpectedDrop: expDrop,
      };
    }
  }

  const wpBefore =
    Number.isFinite(move.winProbabilityBefore)
      ? move.winProbabilityBefore
      : AccuracyService.getPlayerWinProbability(evalBefore, move.turn);
  const wpAfter =
    Number.isFinite(move.winProbabilityAfter)
      ? move.winProbabilityAfter
      : AccuracyService.getPlayerWinProbability(evalAfter, move.turn);

  if (Number.isFinite(wpBefore) && Number.isFinite(wpAfter)) {
    const b = Math.round(Math.max(0, Math.min(100, wpBefore)));
    const a = Math.round(Math.max(0, Math.min(100, wpAfter)));
    const diff = Math.max(0, b - a);
    return {
      kind: 'expected_score',
      label: 'Expected score',
      beforePct: b,
      afterPct: a,
      lossPct: diff,
      transitionDisplay: `${b}% → ${a}% (-${diff}%)`,
      rankingExpectedDrop: Math.max(0, wpBefore - wpAfter),
    };
  }

  return {
    kind: 'evaluation_only',
    label: 'Evaluation',
    beforePct: null,
    afterPct: null,
    lossPct: null,
    transitionDisplay: `${UciParser.formatScore(evalBefore)} → ${UciParser.formatScore(evalAfter)}`,
    rankingExpectedDrop: 0,
  };
}

function classifyTurningPointCategory(
  move: MoveAnalysis,
  evalBefore: EngineScore,
  evalAfter: EngineScore,
  expectedDrop: number
): { category: TurningPointCategory; reasonBadge: string } {
  const beforeForMover = move.turn === 'w' ? evalBefore.value : -evalBefore.value;
  const afterForMover = move.turn === 'w' ? evalAfter.value : -evalAfter.value;
  const hadMate = evalBefore.type === 'mate' && beforeForMover > 0;
  const stillHasMate = evalAfter.type === 'mate' && afterForMover > 0;
  const allowedMate = evalAfter.type === 'mate' && afterForMover <= 0 && !hadMate;

  if (hadMate && !stillHasMate) {
    return { category: 'missed_mate', reasonBadge: 'Missed Mate' };
  }
  if (allowedMate) {
    return { category: 'tactical_mistake', reasonBadge: 'Allowed Mate' };
  }

  const winBefore = AccuracyService.getPlayerWinProbability(evalBefore, move.turn);
  const winAfter = AccuracyService.getPlayerWinProbability(evalAfter, move.turn);
  if (winBefore >= 65 && winAfter <= 52 && expectedDrop >= 12) {
    return { category: 'conversion_error', reasonBadge: 'Lost Winning Edge' };
  }

  if (move.classification === 'missed_win') {
    return { category: 'missed_mate', reasonBadge: 'Missed Win' };
  }
  if (move.classification === 'blunder') {
    return { category: 'turning_point', reasonBadge: 'Critical Blunder' };
  }
  if (move.classification === 'mistake') {
    return { category: 'tactical_mistake', reasonBadge: 'Key Mistake' };
  }
  return { category: 'turning_point', reasonBadge: 'Key Moment' };
}

function buildSimpleExplanation(
  move: MoveAnalysis,
  playedLabel: string,
  bestLabel: string,
  evalBeforeDisplay: string,
  evalAfterDisplay: string,
  evalBefore: EngineScore,
  evalAfter: EngineScore,
  coachLevel: CoachLevel
): TurningPointExplanation {
  const coach = CoachService.explainMove(move, coachLevel);
  const moverSide = move.turn === 'w' ? 'White' : 'Black';
  const oppSide = move.turn === 'w' ? 'Black' : 'White';

  const afterForMover = move.turn === 'w' ? evalAfter.value : -evalAfter.value;
  const beforeForMover = move.turn === 'w' ? evalBefore.value : -evalBefore.value;
  const allowedMate = evalAfter.type === 'mate' && afterForMover <= 0;
  const missedMate = evalBefore.type === 'mate' && beforeForMover > 0 && !(evalAfter.type === 'mate' && afterForMover > 0);

  let whatWentWrong = coach.whatChanged;
  if (allowedMate) {
    const mateN = Math.abs(evalAfter.value);
    whatWentWrong =
      mateN <= 1
        ? `${playedLabel} allows ${oppSide} immediate checkmate on the next move.`
        : `${playedLabel} allows ${oppSide} a forced checkmate in ${mateN} moves.`;
  } else if (missedMate) {
    whatWentWrong = `${playedLabel} misses a forced checkmate and drops the advantage to ${evalAfterDisplay}.`;
  } else if (coach.tacticalEvidence.some((t) => t.status === 'allowed')) {
    const firstAllowed = coach.tacticalEvidence.find((t) => t.status === 'allowed')!;
    whatWentWrong = `${playedLabel} shifts the game (${evalBeforeDisplay} → ${evalAfterDisplay}): ${firstAllowed.explanation}`;
  } else {
    whatWentWrong = `${playedLabel} drops ${move.centipawnLoss} cp, shifting the evaluation from ${evalBeforeDisplay} to ${evalAfterDisplay}.`;
  }

  let opponentThreat = coach.opponentThreats.summary;
  if (coach.opponentThreats.threats.length > 0) {
    const topThreat = coach.opponentThreats.threats[0];
    opponentThreat = topThreat.explanation;
  } else if (!allowedMate) {
    opponentThreat = `${oppSide} improves piece activity and takes over the initiative.`;
  }

  let whyBetter = `${bestLabel} kept ${moverSide} in control (${evalBeforeDisplay}).`;
  const missedTactic = coach.tacticalEvidence.find((t) => t.status === 'missed');
  if (missedTactic) {
    whyBetter = `${bestLabel} retained the stronger position (${evalBeforeDisplay}) — ${missedTactic.explanation}`;
  } else if (missedMate) {
    whyBetter = `${bestLabel} forces checkmate instead of letting the opponent escape.`;
  } else if (move.evalBefore.bestMoveSan) {
    whyBetter = `${bestLabel} kept the evaluation at ${evalBeforeDisplay} and prevented ${oppSide}'s counterplay.`;
  }

  const lesson = coach.lesson;
  const simpleSummary = allowedMate
    ? `Allows ${oppSide} forced mate; ${bestLabel} kept the game safe.`
    : missedMate
    ? `Misses forced checkmate; ${bestLabel} wins cleanly.`
    : coach.opponentThreats.threats[0]?.kind === 'mate_threat'
    ? coach.opponentThreats.threats[0].explanation
    : coach.tacticalEvidence.find((t) => t.status === 'missed')?.explanation ||
      `${playedLabel} swings the position from ${evalBeforeDisplay} to ${evalAfterDisplay}; ${bestLabel} was stronger.`;

  return {
    whatWentWrong,
    opponentThreat,
    whyBetter,
    lesson,
    simpleSummary,
  };
}

/**
 * Deterministic, side-perspective-accurate Turning Point selector and explainer.
 * Never fabricates missing WDL probabilities or mutates the underlying analysis or game PGN.
 */
export function analyzeTurningPoints(
  game: GameMetadata,
  result: GameAnalysisResult | null,
  coachLevel: CoachLevel = 'intermediate'
): TurningPointsAnalysis {
  if (!result || !result.moves || result.moves.length === 0) {
    return {
      featured: [],
      allMistakes: [],
      summary: {
        hasAnalysis: false,
        headline: 'Analyse this game to discover its turning points.',
        subheadline: 'Run Stockfish Game Review to pinpoint where the game turned and explore stronger moves.',
        whiteMistakeCount: 0,
        blackMistakeCount: 0,
        hasMajorTurningPoints: false,
      },
    };
  }

  const startingFen = game.initialFen || result.moves[0]?.fenBefore || STANDARD_START_FEN;
  const seenPlies = new Set<number>();
  const rawCandidates: Array<Omit<TurningPointItem, 'rank'>> = [];

  for (const move of result.moves) {
    if (seenPlies.has(move.ply)) continue;
    seenPlies.add(move.ply);

    if (move.isEvaluated === false) continue;
    if (move.isForced) continue;
    if (EXCLUDED_CLASSIFICATIONS.has(move.classification)) continue;

    const evalBefore = move.evalBefore?.score;
    const evalAfter = move.playedMoveScore || move.evalAfter?.score;
    if (!AccuracyService.isValidScore(evalBefore) || !AccuracyService.isValidScore(evalAfter)) {
      continue;
    }

    const bestUci = (move.bestMove || move.evalBefore?.bestMove || '').trim().toLowerCase();
    if (!bestUci) continue;
    if (bestUci === (move.uci || '').trim().toLowerCase()) continue;

    // Resolve authoritative best SAN legally from fenBefore
    const singleBestStep = buildValidatedContinuation(move.fenBefore, [bestUci], move.ply, startingFen, 1);
    const bestSan = singleBestStep[0]?.san || move.bestMoveSan || move.evalBefore?.bestMoveSan || bestUci;
    if (bestSan === move.san) continue;

    const prob = resolveProbabilityMetrics(move, evalBefore, evalAfter);
    const safeCpl = Number.isFinite(move.centipawnLoss) ? Math.max(0, move.centipawnLoss) : 0;

    // Require genuine meaningful turning threshold (never elevate normal good moves or tiny inaccuracies)
    const isStrongMistakeClass = MISTAKE_CLASSIFICATIONS.has(move.classification);
    const qualifiesAsImpactfulInaccuracy =
      move.classification === 'inaccuracy' && (prob.rankingExpectedDrop >= 6.5 || safeCpl >= 55);
    const qualifiesGeneral = safeCpl >= 65 || prob.rankingExpectedDrop >= 8;

    if (!isStrongMistakeClass && !qualifiesAsImpactfulInaccuracy && !qualifiesGeneral) {
      continue;
    }
    if (safeCpl < 25 && prob.rankingExpectedDrop < 4) {
      continue;
    }

    // Build validated legal PV continuation starting from fenBefore
    const pvUcis =
      move.evalBefore?.pv && move.evalBefore.pv.length > 0
        ? [
            ...(move.evalBefore.pv[0]?.toLowerCase() === bestUci ? [] : [bestUci]),
            ...move.evalBefore.pv,
          ]
        : [bestUci];
    const betterContinuation = buildValidatedContinuation(move.fenBefore, pvUcis, move.ply, startingFen, 6);
    const hasFullPv = betterContinuation.length >= 2;

    const { category, reasonBadge } = classifyTurningPointCategory(
      move,
      evalBefore,
      evalAfter,
      prob.rankingExpectedDrop
    );

    const meta = getMoveDisplayMeta(move.ply, startingFen);
    const symbol = CLASSIFICATION_SYMBOL[move.classification] || '';
    const playedLabel = `${formatMoveLabel(move.ply, move.san, startingFen, false)}${symbol}`;
    const bestLabel = formatMoveLabel(move.ply, bestSan, startingFen, false);
    const evalBeforeDisplay = UciParser.formatScore(evalBefore);
    const evalAfterDisplay = UciParser.formatScore(evalAfter);

    const winBeforeMover = AccuracyService.getPlayerWinProbability(evalBefore, move.turn);
    const winAfterMover = AccuracyService.getPlayerWinProbability(evalAfter, move.turn);
    const reversalBonus =
      (winBeforeMover >= 62 && winAfterMover <= 50) || (winBeforeMover >= 45 && winAfterMover <= 25)
        ? 10
        : 0;
    const mateBonus = category === 'missed_mate' || reasonBadge === 'Allowed Mate' ? 14 : 0;
    const severityBonus =
      move.classification === 'blunder'
        ? 10
        : move.classification === 'missed_win'
        ? 8
        : move.classification === 'mistake'
        ? 4
        : 0;

    // Practical impact prioritizes real competitive swing rather than already-lost -8 -> -15 moves
    const impactScore =
      prob.rankingExpectedDrop * 2.2 +
      Math.min(safeCpl, 600) * 0.04 +
      reversalBonus +
      mateBonus +
      severityBonus;

    const explanation = buildSimpleExplanation(
      move,
      playedLabel,
      bestLabel,
      evalBeforeDisplay,
      evalAfterDisplay,
      evalBefore,
      evalAfter,
      coachLevel
    );

    rawCandidates.push({
      ply: move.ply,
      preMovePly: Math.max(0, move.ply - 1),
      moveNumber: meta.moveNumber,
      turn: move.turn,
      sideLabel: move.turn === 'w' ? 'White' : 'Black',
      playerName: move.turn === 'w' ? game.white : game.black,
      playedSan: move.san,
      playedUci: move.uci,
      playedLabel,
      bestSan,
      bestUci,
      bestLabel,
      classification: move.classification,
      classificationLabel: CLASSIFICATION_DISPLAY[move.classification] || move.classification,
      fenBefore: move.fenBefore,
      fenAfter: move.fenAfter,
      evalBefore,
      evalAfter,
      evalBeforeDisplay,
      evalAfterDisplay,
      evalTransitionDisplay: `${evalBeforeDisplay} → ${evalAfterDisplay}`,
      centipawnLoss: Math.round(safeCpl),
      probabilityKind: prob.kind,
      probabilityLabel: prob.label,
      probBeforePct: prob.beforePct,
      probAfterPct: prob.afterPct,
      probLossPct: prob.lossPct,
      probabilityTransitionDisplay: prob.transitionDisplay,
      wdlBefore: move.wdlBefore || null,
      wdlAfter: move.wdlAfter || null,
      category,
      reasonBadge,
      impactScore: Math.round(impactScore * 10) / 10,
      betterContinuation,
      hasFullPv,
      explanation,
    });
  }

  // Chronological list of all qualifying mistakes for Previous / Next Mistake navigation
  const allMistakes: TurningPointItem[] = rawCandidates
    .slice()
    .sort((a, b) => a.ply - b.ply)
    .map((item, idx) => ({ ...item, rank: idx + 1 }));

  if (allMistakes.length === 0) {
    const analyzedMoves = result.moves.filter((m) => m.isEvaluated !== false);
    const hasInsufficient = analyzedMoves.length <= 2;
    return {
      featured: [],
      allMistakes: [],
      summary: {
        hasAnalysis: true,
        headline: hasInsufficient ? 'Too few analysed moves for turning points.' : 'No major turning points detected.',
        subheadline: hasInsufficient
          ? 'This game contains very few evaluated moves.'
          : 'Both players kept accurate control throughout the analysed moves.',
        whiteMistakeCount: 0,
        blackMistakeCount: 0,
        hasMajorTurningPoints: false,
      },
    };
  }

  // Select top up to 3 featured turning points by practical impact while avoiding near-duplicate cascade plies
  const rankedByImpact = rawCandidates
    .slice()
    .sort((a, b) => (b.impactScore !== a.impactScore ? b.impactScore - a.impactScore : a.ply - b.ply));

  const picked: Array<Omit<TurningPointItem, 'rank'>> = [];
  const deferred: Array<Omit<TurningPointItem, 'rank'>> = [];

  for (const cand of rankedByImpact) {
    if (picked.length >= 3) break;
    const isSamePlayerCascade = picked.some(
      (p) => p.turn === cand.turn && Math.abs(p.ply - cand.ply) <= 2 && (cand.probLossPct ?? 0) < 18
    );
    if (isSamePlayerCascade) {
      deferred.push(cand);
    } else {
      picked.push(cand);
    }
  }
  for (const cand of deferred) {
    if (picked.length >= 3) break;
    picked.push(cand);
  }

  const featured: TurningPointItem[] = picked.map((item, idx) => ({
    ...item,
    rank: idx + 1,
  }));

  const whiteMistakeCount = allMistakes.filter((m) => m.turn === 'w').length;
  const blackMistakeCount = allMistakes.filter((m) => m.turn === 'b').length;
  const top = featured[0];

  const headline = `${top.playedLabel} was the biggest turning point`;
  const subheadline =
    top.probBeforePct !== null && top.probAfterPct !== null
      ? `${top.playerName} (${top.sideLabel}) dropped from ${top.probBeforePct}% to ${top.probAfterPct}% — ${top.bestLabel} was stronger.`
      : `${top.playerName} (${top.sideLabel}) went from ${top.evalBeforeDisplay} to ${top.evalAfterDisplay} — ${top.bestLabel} was stronger.`;

  return {
    featured,
    allMistakes,
    summary: {
      hasAnalysis: true,
      headline,
      subheadline,
      whiteMistakeCount,
      blackMistakeCount,
      hasMajorTurningPoints: true,
    },
  };
}
