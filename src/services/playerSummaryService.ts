import { AccuracyService } from '../chess/accuracy';
import { PgnParser } from '../chess/pgnParser';
import {
  ClassificationCounts,
  GameAnalysisResult,
  GameMetadata,
  MoveAnalysis,
  MoveClassification,
} from '../types/chess';
import {
  AnalysisMethodologyVersion,
  DataRetentionMode,
  GameAnalysisSummary,
  MoveClassificationTotals,
  PlayerGamePerformance,
} from '../types/playerIntelligence';

function emptyClassifications(): MoveClassificationTotals {
  return {
    brilliant: 0,
    great: 0,
    best: 0,
    excellent: 0,
    good: 0,
    book: 0,
    inaccuracy: 0,
    mistake: 0,
    missed_win: 0,
    blunder: 0,
    forced: 0,
    unevaluated: 0,
  };
}

function medianOf(nums: number[]): number | null {
  if (nums.length === 0) return null;
  const sorted = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const val = sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
  return Math.round(val * 10) / 10;
}

function buildMethodology(result: GameAnalysisResult): AnalysisMethodologyVersion {
  const mode = result.accuracyMode || 'standard';
  const formulaMap = {
    standard: 'Standard (Win% Decay + Lost-Position Guard)',
    balanced: 'Balanced (Conversion-Calibrated + Harmonic Blend)',
    lichess: 'Lichess-Inspired (Volatility-Weighted + Harmonic Mean)',
  };
  return {
    engineId: String(result.engineId || 'unknown'),
    engineBuild: result.engineBuild || result.engineVersion || 'Stockfish',
    nnueNetwork: result.nnueNetwork,
    targetDepth: result.targetDepth,
    accuracyVersion: result.accuracyVersion || 'v3.0-legacy',
    accuracyMode: mode,
    formulaLabel: formulaMap[mode] || String(mode),
  };
}

function reconcileClassifications(
  rawCounts: ClassificationCounts | undefined,
  movesForSide: MoveAnalysis[]
): MoveClassificationTotals {
  const totals = emptyClassifications();
  if (movesForSide.length > 0) {
    for (const m of movesForSide) {
      const key = (m.classification in totals ? m.classification : 'unevaluated') as MoveClassification;
      totals[key]++;
    }
    return totals;
  }
  if (rawCounts) {
    for (const k of Object.keys(totals) as Array<keyof MoveClassificationTotals>) {
      const val = (rawCounts as Record<string, number | undefined>)[k];
      totals[k] = typeof val === 'number' && Number.isFinite(val) ? val : 0;
    }
  }
  return totals;
}

export class PlayerSummaryService {
  static buildPlayerPerformance(
    game: GameMetadata,
    result: GameAnalysisResult,
    side: 'w' | 'b',
    parsedMovesClocks?: Array<{ ply: number; clockSeconds?: number; thinkTimeSeconds?: number }>
  ): PlayerGamePerformance {
    const isWhite = side === 'w';
    const playerName = isWhite ? game.white : game.black;
    const opponentName = isWhite ? game.black : game.white;
    const ratingAtGame = isWhite ? game.whiteElo : game.blackElo;
    const opponentRating = isWhite ? game.blackElo : game.whiteElo;
    const ratingDiff = isWhite ? game.whiteRatingDiff : game.blackRatingDiff;
    const beforeRating = isWhite ? game.whiteBeforeRating : game.blackBeforeRating;

    let ratingBefore: number | undefined;
    let ratingAfter: number | undefined;
    let ratingDelta: number | undefined;
    if (ratingDiff !== undefined && Number.isFinite(ratingDiff)) {
      ratingDelta = ratingDiff;
      if (beforeRating !== undefined && Number.isFinite(beforeRating)) {
        ratingBefore = beforeRating;
        ratingAfter = beforeRating + ratingDiff;
      } else if (ratingAtGame !== undefined && Number.isFinite(ratingAtGame)) {
        ratingBefore = ratingAtGame;
        ratingAfter = ratingAtGame + ratingDiff;
      }
    }

    let outcome: PlayerGamePerformance['outcome'] = 'ongoing';
    if (game.result === '1-0') outcome = isWhite ? 'win' : 'loss';
    else if (game.result === '0-1') outcome = isWhite ? 'loss' : 'win';
    else if (game.result === '1/2-1/2') outcome = 'draw';

    const sideMoves = result.moves.filter((m) => m.turn === side);
    const clockLookup = new Map((parsedMovesClocks || []).map((c) => [c.ply, c]));
    const classifications = reconcileClassifications(
      isWhite ? result.whiteClassifications : result.blackClassifications,
      sideMoves
    );

    const evalAccs: number[] = [];
    const evalCpls: number[] = [];
    let bestMoveCount = 0;
    let forcedCount = 0;
    let bookCount = 0;
    let openingAccSum = 0;
    let openingEvalCount = 0;
    let middleAccSum = 0;
    let middleEvalCount = 0;
    let endgameAccSum = 0;
    let endgameEvalCount = 0;
    let tacticalAccSum = 0;
    let tacticalOps = 0;
    let attackingAccSum = 0;
    let attackingCount = 0;
    let positionalAccSum = 0;
    let positionalCount = 0;
    let calculationAccSum = 0;
    let calculationCount = 0;
    let winPosAccSum = 0;
    let winPosCount = 0;
    let defPosAccSum = 0;
    let defPosCount = 0;
    let criticalMistakes = 0;
    let clockMovesCount = 0;
    let totalThinkTimeSec = 0;
    let timeTroubleMovesCount = 0;
    let timeTroubleErrorsCount = 0;

    for (const m of sideMoves) {
      if (m.isForced || m.classification === 'forced') forcedCount++;
      if (m.isBook || m.classification === 'book') bookCount++;
      if (['mistake', 'blunder', 'missed_win'].includes(m.classification)) {
        criticalMistakes++;
      }

      const clk = m.clockSeconds ?? clockLookup.get(m.ply)?.clockSeconds;
      const think = m.thinkTimeSeconds ?? clockLookup.get(m.ply)?.thinkTimeSeconds;
      if (clk !== undefined && Number.isFinite(clk)) {
        clockMovesCount++;
        if (clk <= 30) {
          timeTroubleMovesCount++;
          if (['inaccuracy', 'mistake', 'blunder', 'missed_win'].includes(m.classification)) {
            timeTroubleErrorsCount++;
          }
        }
      }
      if (think !== undefined && Number.isFinite(think)) {
        totalThinkTimeSec += Math.max(0, think);
      }

      if (!m.isEvaluated || m.accuracy === null || m.isForced || m.classification === 'forced') {
        continue;
      }

      evalAccs.push(m.accuracy);
      evalCpls.push(Math.max(0, m.centipawnLoss));

      const isBest =
        m.classification === 'best' ||
        m.classification === 'great' ||
        m.classification === 'brilliant' ||
        (Boolean(m.bestMove) && m.uci.toLowerCase() === m.bestMove.toLowerCase());
      if (isBest) bestMoveCount++;

      if (m.phase === 'opening') {
        openingAccSum += m.accuracy;
        openingEvalCount++;
      } else if (m.phase === 'middlegame') {
        middleAccSum += m.accuracy;
        middleEvalCount++;
      } else if (m.phase === 'endgame') {
        endgameAccSum += m.accuracy;
        endgameEvalCount++;
      }

      // Sharp tactical decision: big swing candidate or mistake/brilliant
      const isSharpTactical =
        m.centipawnLoss >= 100 ||
        ['brilliant', 'great', 'missed_win', 'blunder'].includes(m.classification) ||
        m.san.includes('x') ||
        m.san.includes('+');
      if (isSharpTactical) {
        tacticalAccSum += m.accuracy;
        tacticalOps++;
      }

      // Attacking initiative: pressing with advantage (55%..85% winProb or checks)
      if ((m.winProbabilityBefore >= 55 && m.winProbabilityBefore < 85) || m.san.includes('+')) {
        attackingAccSum += m.accuracy;
        attackingCount++;
      }

      // Positional: quiet non-book, non-capture moves in balanced middlegame/late opening
      if (!m.isBook && !m.san.includes('x') && !m.san.includes('+') && m.phase !== 'endgame' && m.ply > 8) {
        positionalAccSum += m.accuracy;
        positionalCount++;
      }

      // Calculation Quality: concrete variation finding in narrow multi-PV (>= 65 cp gap)
      // or non-book forcing positions (checks, promotions, deep captures, critical missed tactics)
      const topLines = m.evalBefore?.topLines;
      let hasNarrowMultiPvGap = false;
      if (topLines && topLines.length >= 2) {
        const cp1 = AccuracyService.scoreToCentipawns(topLines[0].score);
        const cp2 = AccuracyService.scoreToCentipawns(topLines[1].score);
        hasNarrowMultiPvGap = Math.abs(cp1 - cp2) >= 65;
      }
      const isForcingCalculation =
        !m.isBook &&
        m.ply > 8 &&
        m.winProbabilityBefore >= 20 &&
        m.winProbabilityBefore <= 80 &&
        (hasNarrowMultiPvGap ||
          m.san.includes('+') ||
          m.san.includes('=') ||
          m.classification === 'brilliant' ||
          m.classification === 'great' ||
          m.classification === 'missed_win' ||
          ((m.evalBefore?.pv?.length ?? 0) >= 4 && m.san.includes('x')));
      if (isForcingCalculation) {
        calculationAccSum += m.accuracy;
        calculationCount++;
      }

      if (m.winProbabilityBefore >= 80) {
        winPosAccSum += m.accuracy;
        winPosCount++;
      }
      if (m.winProbabilityBefore <= 35) {
        defPosAccSum += m.accuracy;
        defPosCount++;
      }
    }

    const accuracy = isWhite ? result.whiteAccuracy : result.blackAccuracy;
    const acpl = isWhite ? result.whiteAcpl : result.blackAcpl;
    const evaluatedMoveCount = evalAccs.length;
    const accuracySum = Math.round(evalAccs.reduce((s, v) => s + v, 0) * 10) / 10;
    const accuracyMean = evaluatedMoveCount > 0 ? accuracySum / evaluatedMoveCount : null;
    const accuracyStdDev =
      evaluatedMoveCount >= 2 && accuracyMean !== null
        ? Math.round(
            Math.sqrt(evalAccs.reduce((s, v) => s + Math.pow(v - accuracyMean, 2), 0) / evaluatedMoveCount) * 10
          ) / 10
        : null;
    const totalCplSum = Math.round(evalCpls.reduce((s, v) => s + v, 0) * 10) / 10;

    return {
      gameId: game.id,
      side,
      playerName,
      normalizedName: playerName.trim().toLowerCase(),
      ratingAtGame,
      ratingBefore,
      ratingAfter,
      ratingDelta,
      opponentName,
      opponentRating,
      outcome,
      accuracy,
      accuracySum,
      accuracyStdDev,
      acpl,
      totalCplSum,
      medianCpl: medianOf(evalCpls),
      cpls: evalCpls,
      bestMoveRate:
        evaluatedMoveCount > 0 ? Math.round((bestMoveCount / evaluatedMoveCount) * 1000) / 10 : null,
      bestMoveCount,
      meaningfulDecisionCount: evaluatedMoveCount,
      evaluatedMoveCount,
      forcedCount,
      bookCount,
      openingAccuracy:
        openingEvalCount > 0 ? Math.round((openingAccSum / openingEvalCount) * 10) / 10 : null,
      openingAccuracySum: Math.round(openingAccSum * 10) / 10,
      openingEvaluatedCount: openingEvalCount,
      middlegameAccuracy:
        middleEvalCount > 0 ? Math.round((middleAccSum / middleEvalCount) * 10) / 10 : null,
      middlegameAccuracySum: Math.round(middleAccSum * 10) / 10,
      middlegameEvaluatedCount: middleEvalCount,
      endgameAccuracy:
        endgameEvalCount > 0 ? Math.round((endgameAccSum / endgameEvalCount) * 10) / 10 : null,
      endgameAccuracySum: Math.round(endgameAccSum * 10) / 10,
      endgameEvaluatedCount: endgameEvalCount,
      tacticalAccuracy:
        tacticalOps > 0 ? Math.round((tacticalAccSum / tacticalOps) * 10) / 10 : null,
      tacticalOpportunityCount: tacticalOps,
      tacticalAccuracySum: Math.round(tacticalAccSum * 10) / 10,
      attackingAccuracySum: Math.round(attackingAccSum * 10) / 10,
      attackingMoveCount: attackingCount,
      positionalAccuracySum: Math.round(positionalAccSum * 10) / 10,
      positionalMoveCount: positionalCount,
      calculationAccuracySum: Math.round(calculationAccSum * 10) / 10,
      calculationMoveCount: calculationCount,
      conversionScore:
        winPosCount > 0 ? Math.round((winPosAccSum / winPosCount) * 10) / 10 : null,
      winningPositionMovesCount: winPosCount,
      winningPositionAccuracySum: Math.round(winPosAccSum * 10) / 10,
      defensiveScore:
        defPosCount > 0 ? Math.round((defPosAccSum / defPosCount) * 10) / 10 : null,
      defensivePositionMovesCount: defPosCount,
      defensivePositionAccuracySum: Math.round(defPosAccSum * 10) / 10,
      criticalMistakesCount: criticalMistakes,
      hasClockData: clockMovesCount > 0,
      clockMovesCount,
      totalThinkTimeSec: Math.round(totalThinkTimeSec * 10) / 10,
      avgThinkTimeSec:
        clockMovesCount > 0 ? Math.round((totalThinkTimeSec / clockMovesCount) * 10) / 10 : null,
      timeTroubleMovesCount,
      timeTroubleErrorsCount,
      classifications,
    };
  }

  static buildSummary(
    game: GameMetadata,
    result: GameAnalysisResult,
    retentionMode: DataRetentionMode = 'full',
    hasRawPgn: boolean = true,
    hasDetailedAnalysis: boolean = true,
    ids?: { whitePlayerId?: string; blackPlayerId?: string }
  ): GameAnalysisSummary {
    let parsedClocks: Array<{ ply: number; clockSeconds?: number; thinkTimeSeconds?: number }> | undefined;
    if (game.pgn && result.moves.length > 0 && result.moves[0].clockSeconds === undefined) {
      try {
        parsedClocks = PgnParser.parseGame(game.pgn, game.id).moves.map((m) => ({
          ply: m.ply,
          clockSeconds: m.clockSeconds,
          thinkTimeSeconds: m.thinkTimeSeconds,
        }));
      } catch {
        // ignore clock fallback parse failures
      }
    }

    const whitePerformance = this.buildPlayerPerformance(game, result, 'w', parsedClocks);
    const blackPerformance = this.buildPlayerPerformance(game, result, 'b', parsedClocks);

    return {
      gameId: game.id,
      sourceGameId: game.sourceGameId,
      platform: game.platform,
      url: game.url,
      date: game.date,
      endTime: game.endTime,
      white: game.white,
      black: game.black,
      whitePlayerId: ids?.whitePlayerId,
      blackPlayerId: ids?.blackPlayerId,
      whiteElo: game.whiteElo,
      blackElo: game.blackElo,
      result: game.result,
      timeClass: game.timeClass,
      timeControl: game.timeControl,
      timeControlDisplay: game.timeControlDisplay,
      eco: game.eco,
      openingName: game.openingName,
      plyCount: game.plyCount || result.totalPlies,
      analyzedPlies: result.analyzedPlies ?? result.totalPlies ?? result.moves.length,
      retentionMode,
      hasRawPgn,
      hasDetailedAnalysis,
      methodology: buildMethodology(result),
      analyzedAt: result.analyzedAt,
      summaryUpdatedAt: new Date().toISOString(),
      whitePerformance,
      blackPerformance,
    };
  }

  static getClassificationTotal(totals: MoveClassificationTotals): number {
    return (
      totals.brilliant +
      totals.great +
      totals.best +
      totals.excellent +
      totals.good +
      totals.book +
      totals.inaccuracy +
      totals.mistake +
      totals.missed_win +
      totals.blunder +
      totals.forced +
      totals.unevaluated
    );
  }

  static formatAccuracyPct(value: number | null | undefined): string {
    return AccuracyService.formatAccuracy(value, 'N/A');
  }
}
