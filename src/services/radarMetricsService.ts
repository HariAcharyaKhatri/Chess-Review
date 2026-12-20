import {
  CareerAggregate,
  GameAnalysisSummary,
  PlayerGamePerformance,
  RadarDimensionKey,
  RadarDimensionScore,
} from '../types/playerIntelligence';

function round1(val: number): number {
  return Math.max(0, Math.min(100, Math.round(val * 10) / 10));
}

export const RADAR_AXIS_PRESETS: Record<'6' | '8' | '10' | '12', RadarDimensionKey[]> = {
  '6': ['opening', 'middlegame', 'endgame', 'tactical', 'defensive', 'consistency'],
  '8': ['opening', 'middlegame', 'endgame', 'tactical', 'attacking', 'defensive', 'positional', 'consistency'],
  '10': [
    'opening',
    'middlegame',
    'endgame',
    'tactical',
    'attacking',
    'defensive',
    'positional',
    'conversion',
    'consistency',
    'calculation',
  ],
  '12': [
    'opening',
    'middlegame',
    'endgame',
    'tactical',
    'attacking',
    'defensive',
    'positional',
    'conversion',
    'consistency',
    'calculation',
    'time_management',
    'mistake_avoidance',
  ],
};

export class RadarMetricsService {
  /**
   * Computes single-game 12-dimension skill radar metrics from a `GameAnalysisSummary`.
   * Unavailable dimensions explicitly return `score: null` and NEVER substitute 0.
   */
  static computeSingleGameRadar(
    perf: PlayerGamePerformance,
    summary?: GameAnalysisSummary
  ): RadarDimensionScore[] {
    const scope = 'single_game' as const;
    const minOpening = 2;
    const minMiddlegame = 3;
    const minTactical = 2;
    const minAttack = 2;
    const minDefense = 2;
    const minPositional = 3;
    const minEndgame = 3;
    const minConversion = 2;
    const minDecisions = 6;
    const minCalc = 2;
    const minClockMoves = 5;

    const atkN = perf.attackingMoveCount ?? 0;
    const atkSum = perf.attackingAccuracySum ?? 0;
    const posN = perf.positionalMoveCount ?? 0;
    const posSum = perf.positionalAccuracySum ?? 0;
    const calcN = perf.calculationMoveCount ?? 0;
    const calcSum = perf.calculationAccuracySum ?? 0;

    const consistencyScore =
      perf.evaluatedMoveCount >= minDecisions && perf.accuracy !== null
        ? perf.accuracyStdDev !== undefined && perf.accuracyStdDev !== null
          ? round1(Math.max(0, 100 - perf.accuracyStdDev * 2.2))
          : round1(
              Math.max(
                0,
                perf.accuracy -
                  ((perf.classifications.mistake * 4 + perf.classifications.blunder * 10) /
                    Math.max(1, perf.evaluatedMoveCount)) *
                    12
              )
            )
        : null;

    const blunderPenaltyWeighted =
      perf.classifications.blunder * 3.5 +
      perf.classifications.mistake * 1.8 +
      perf.classifications.missed_win * 1.8 +
      perf.classifications.inaccuracy * 0.6;
    const mistakeAvoidanceScore =
      perf.evaluatedMoveCount >= minDecisions
        ? round1(Math.max(0, 100 - (blunderPenaltyWeighted / Math.max(1, perf.evaluatedMoveCount)) * 100))
        : null;

    const timeMgmtScore =
      perf.hasClockData && perf.clockMovesCount >= minClockMoves
        ? round1(
            100 -
              (perf.timeTroubleMovesCount > 0
                ? (perf.timeTroubleErrorsCount / perf.timeTroubleMovesCount) * 55 + 10
                : 0)
          )
        : null;

    const contextNote = summary ? `${summary.white} vs ${summary.black}` : 'Single game';

    return [
      {
        key: 'opening',
        label: 'Opening Accuracy',
        score: perf.openingEvaluatedCount >= minOpening ? perf.openingAccuracy : null,
        sampleSize: perf.openingEvaluatedCount,
        formula: 'Mean accuracy of non-forced evaluated opening-phase moves (independent of catalogue depth or recall).',
        evidence: `${perf.openingEvaluatedCount} opening move(s) evaluated (${contextNote}).`,
        scope,
        unavailableReason: perf.openingEvaluatedCount < minOpening ? `Requires >= ${minOpening} evaluated opening moves.` : undefined,
      },
      {
        key: 'middlegame',
        label: 'Middlegame',
        score: perf.middlegameEvaluatedCount >= minMiddlegame ? perf.middlegameAccuracy : null,
        sampleSize: perf.middlegameEvaluatedCount,
        formula: 'Mean non-forced move accuracy during middlegame plies.',
        evidence: `${perf.middlegameEvaluatedCount} middlegame move(s) evaluated.`,
        scope,
        unavailableReason: perf.middlegameEvaluatedCount < minMiddlegame ? `Requires >= ${minMiddlegame} middlegame moves.` : undefined,
      },
      {
        key: 'endgame',
        label: 'Endgame Technique',
        score: perf.endgameEvaluatedCount >= minEndgame ? perf.endgameAccuracy : null,
        sampleSize: perf.endgameEvaluatedCount,
        formula: 'Mean non-forced move accuracy during endgame plies.',
        evidence: `${perf.endgameEvaluatedCount} endgame move(s) evaluated.`,
        scope,
        unavailableReason: perf.endgameEvaluatedCount < minEndgame ? `Requires >= ${minEndgame} endgame moves.` : undefined,
      },
      {
        key: 'tactical',
        label: 'Tactical Ability',
        score: perf.tacticalOpportunityCount >= minTactical ? perf.tacticalAccuracy : null,
        sampleSize: perf.tacticalOpportunityCount,
        formula: 'Mean accuracy in sharp tactical swings, captures, checks, and major opportunities.',
        evidence: `${perf.tacticalOpportunityCount} tactical move(s) evaluated.`,
        scope,
        unavailableReason: perf.tacticalOpportunityCount < minTactical ? `Requires >= ${minTactical} tactical moves.` : undefined,
      },
      {
        key: 'attacking',
        label: 'Attacking Ability',
        score: atkN >= minAttack ? round1(atkSum / atkN) : null,
        sampleSize: atkN,
        formula: 'Mean move accuracy while pressing an initiative (winProb 55%–85% or checks).',
        evidence: `${atkN} attacking/initiative move(s).`,
        scope,
        unavailableReason: atkN < minAttack ? `Requires >= ${minAttack} initiative moves.` : undefined,
      },
      {
        key: 'defensive',
        label: 'Defensive Ability',
        score: perf.defensivePositionMovesCount >= minDefense ? perf.defensiveScore : null,
        sampleSize: perf.defensivePositionMovesCount,
        formula: 'Mean move accuracy under pressure (expected score <= 35%).',
        evidence: `${perf.defensivePositionMovesCount} defensive move(s) evaluated.`,
        scope,
        unavailableReason: perf.defensivePositionMovesCount < minDefense ? `Requires >= ${minDefense} defensive moves.` : undefined,
      },
      {
        key: 'positional',
        label: 'Positional Decisions',
        score: posN >= minPositional ? round1(posSum / posN) : null,
        sampleSize: posN,
        formula: 'Mean move accuracy on quiet non-capture, non-check middlegame moves.',
        evidence: `${posN} quiet middlegame move(s).`,
        scope,
        unavailableReason: posN < minPositional ? `Requires >= ${minPositional} quiet middlegame moves.` : undefined,
      },
      {
        key: 'conversion',
        label: 'Advantage Conversion',
        score: perf.winningPositionMovesCount >= minConversion ? perf.conversionScore : null,
        sampleSize: perf.winningPositionMovesCount,
        formula: 'Mean move accuracy in winning positions (expected score >= 80%).',
        evidence: `${perf.winningPositionMovesCount} winning-position move(s).`,
        scope,
        unavailableReason: perf.winningPositionMovesCount < minConversion ? `Requires >= ${minConversion} winning-position moves.` : undefined,
      },
      {
        key: 'consistency',
        label: 'Consistency',
        score: consistencyScore,
        sampleSize: perf.evaluatedMoveCount,
        formula:
          perf.accuracyStdDev !== undefined && perf.accuracyStdDev !== null
            ? 'Move-by-move stability score: 100 - 2.2 * stdev(move accuracy) across evaluated decisions.'
            : 'Legacy fallback: game accuracy weighted by major error frequency.',
        evidence:
          perf.accuracyStdDev !== undefined && perf.accuracyStdDev !== null
            ? `Move accuracy stdev ${perf.accuracyStdDev} across ${perf.evaluatedMoveCount} evaluated decisions.`
            : `${perf.evaluatedMoveCount} evaluated decisions (${perf.classifications.blunder} blunders, ${perf.classifications.mistake} mistakes).`,
        scope,
        unavailableReason: perf.evaluatedMoveCount < minDecisions ? `Requires >= ${minDecisions} evaluated moves.` : undefined,
      },
      {
        key: 'calculation',
        label: 'Calculation Quality',
        score: calcN >= minCalc ? round1(calcSum / calcN) : null,
        sampleSize: calcN,
        formula: 'Mean accuracy on non-book forcing sequences (checks, promotions, sharp multi-PV gaps >= 65 cp).',
        evidence: `${calcN} concrete forcing calculation decision(s).`,
        scope,
        unavailableReason: calcN < minCalc ? `Requires >= ${minCalc} forcing calculation moves.` : undefined,
      },
      {
        key: 'time_management',
        label: 'Time Management',
        score: timeMgmtScore,
        sampleSize: perf.clockMovesCount,
        formula: '100 minus error rate penalty during low-clock trouble (<= 30s remaining).',
        evidence: perf.hasClockData
          ? `${perf.clockMovesCount} clocked move(s), avg ${perf.avgThinkTimeSec ?? 'N/A'}s/move, ${perf.timeTroubleErrorsCount} low-clock error(s).`
          : 'No [%clk ...] timestamps present in PGN.',
        scope,
        unavailableReason:
          !perf.hasClockData || perf.clockMovesCount < minClockMoves
            ? `Requires PGN clock annotations on >= ${minClockMoves} moves.`
            : undefined,
      },
      {
        key: 'mistake_avoidance',
        label: 'Mistake Avoidance',
        score: mistakeAvoidanceScore,
        sampleSize: perf.evaluatedMoveCount,
        formula: '100 minus weighted density of blunders, mistakes, misses, and inaccuracies.',
        evidence: `${perf.classifications.blunder} blunders, ${perf.classifications.mistake} mistakes, ${perf.classifications.missed_win} misses in ${perf.evaluatedMoveCount} moves.`,
        scope,
        unavailableReason: perf.evaluatedMoveCount < minDecisions ? `Requires >= ${minDecisions} evaluated moves.` : undefined,
      },
    ];
  }

  /**
   * Computes career or batch-scoped 12-dimension radar metrics across `GameAnalysisSummary[]`.
   * Single-game, batch-scoped, and career-profile scopes remain explicitly distinguished.
   */
  static computeCareerRadar(
    summaries: GameAnalysisSummary[],
    aggregate: CareerAggregate,
    targetUsernames: string[],
    playerId?: string,
    scope: 'career_profile' | 'batch_profile' = 'career_profile'
  ): RadarDimensionScore[] {
    const names = new Set(targetUsernames.map((n) => n.trim().toLowerCase()).filter(Boolean));
    const perfs: PlayerGamePerformance[] = [];

    for (const s of summaries) {
      if (playerId && s.whitePlayerId === playerId) perfs.push(s.whitePerformance);
      else if (playerId && s.blackPlayerId === playerId) perfs.push(s.blackPerformance);
      else if (names.size === 0) {
        perfs.push(s.whitePerformance, s.blackPerformance);
      } else {
        if (names.has(s.white.trim().toLowerCase())) perfs.push(s.whitePerformance);
        if (names.has(s.black.trim().toLowerCase())) perfs.push(s.blackPerformance);
      }
    }

    let openSum = 0, openN = 0;
    let midSum = 0, midN = 0;
    let tacSum = 0, tacN = 0;
    let atkSum = 0, atkN = 0;
    let defSum = 0, defN = 0;
    let posSum = 0, posN = 0;
    let endSum = 0, endN = 0;
    let convSum = 0, convN = 0;
    let calcSum = 0, calcN = 0;
    let clkMoves = 0, clkGames = 0, ttMoves = 0, ttErrors = 0;

    for (const p of perfs) {
      openSum += p.openingAccuracySum; openN += p.openingEvaluatedCount;
      midSum += p.middlegameAccuracySum || 0; midN += p.middlegameEvaluatedCount || 0;
      tacSum += p.tacticalAccuracySum; tacN += p.tacticalOpportunityCount;
      atkSum += p.attackingAccuracySum ?? 0; atkN += p.attackingMoveCount ?? 0;
      defSum += p.defensivePositionAccuracySum; defN += p.defensivePositionMovesCount;
      posSum += p.positionalAccuracySum ?? 0; posN += p.positionalMoveCount ?? 0;
      endSum += p.endgameAccuracySum; endN += p.endgameEvaluatedCount;
      convSum += p.winningPositionAccuracySum; convN += p.winningPositionMovesCount;
      calcSum += p.calculationAccuracySum ?? 0; calcN += p.calculationMoveCount ?? 0;
      if (p.hasClockData) {
        clkGames++;
        clkMoves += p.clockMovesCount;
        ttMoves += p.timeTroubleMovesCount;
        ttErrors += p.timeTroubleErrorsCount;
      }
    }

    const minGamesForCareer = scope === 'batch_profile' ? 1 : 2;
    const minDecisions = scope === 'batch_profile' ? 8 : 15;
    const totalEval = aggregate.totalEvaluatedDecisions;
    const moveStdDevs = perfs
      .map((p) => p.accuracyStdDev)
      .filter((v): v is number => v !== null && v !== undefined && Number.isFinite(v));
    const gameAccs = perfs
      .map((p) => p.accuracy)
      .filter((v): v is number => v !== null && v !== undefined && Number.isFinite(v));
    let consistencyScore: number | null = null;
    if (aggregate.analysedGames >= minGamesForCareer && totalEval >= minDecisions && aggregate.averageAccuracy !== null) {
      const avgMoveStd = moveStdDevs.length > 0 ? moveStdDevs.reduce((s, v) => s + v, 0) / moveStdDevs.length : null;
      let gameStd: number | null = null;
      if (gameAccs.length >= 2) {
        const gMean = gameAccs.reduce((s, v) => s + v, 0) / gameAccs.length;
        gameStd = Math.sqrt(gameAccs.reduce((s, v) => s + Math.pow(v - gMean, 2), 0) / gameAccs.length);
      }
      if (avgMoveStd !== null && gameStd !== null) {
        const moveStab = Math.max(0, 100 - avgMoveStd * 2.2);
        const gameStab = Math.max(0, 100 - gameStd * 2.5);
        consistencyScore = round1(0.6 * moveStab + 0.4 * gameStab);
      } else if (avgMoveStd !== null) {
        consistencyScore = round1(Math.max(0, 100 - avgMoveStd * 2.2));
      } else {
        const blunderRate = totalEval > 0 ? (aggregate.classifications.blunder / totalEval) * 100 : 0;
        consistencyScore = round1(Math.max(0, aggregate.averageAccuracy - blunderRate * 1.8));
      }
    }

    const errWeighted =
      aggregate.classifications.blunder * 3.5 +
      aggregate.classifications.mistake * 1.8 +
      aggregate.classifications.missed_win * 1.8 +
      aggregate.classifications.inaccuracy * 0.6;
    const mistakeAvoidanceScore =
      aggregate.analysedGames >= minGamesForCareer && totalEval >= minDecisions
        ? round1(Math.max(0, 100 - (errWeighted / Math.max(1, totalEval)) * 100))
        : null;

    const timeMgmtScore =
      clkGames >= minGamesForCareer && clkMoves >= 10
        ? round1(100 - (ttMoves > 0 ? (ttErrors / ttMoves) * 55 + 8 : 0))
        : null;

    return [
      {
        key: 'opening',
        label: 'Opening Accuracy',
        score: openN >= 6 ? round1(openSum / openN) : null,
        sampleSize: openN,
        formula: 'Weighted mean accuracy across evaluated opening moves.',
        evidence: `${openN} opening move(s) across ${perfs.length} analysed game(s).`,
        scope,
        unavailableReason: openN < 6 ? 'Requires >= 6 evaluated opening moves.' : undefined,
      },
      {
        key: 'middlegame',
        label: 'Middlegame',
        score: midN >= 8 ? round1(midSum / midN) : null,
        sampleSize: midN,
        formula: 'Weighted mean accuracy across non-forced middlegame moves.',
        evidence: `${midN} middlegame move(s) across ${perfs.length} analysed game(s).`,
        scope,
        unavailableReason: midN < 8 ? 'Requires >= 8 evaluated middlegame moves.' : undefined,
      },
      {
        key: 'endgame',
        label: 'Endgame Technique',
        score: endN >= 8 ? round1(endSum / endN) : null,
        sampleSize: endN,
        formula: 'Weighted non-forced accuracy in endgame plies.',
        evidence: `${endN} endgame move(s) evaluated.`,
        scope,
        unavailableReason: endN < 8 ? 'Requires >= 8 endgame moves.' : undefined,
      },
      {
        key: 'tactical',
        label: 'Tactical Ability',
        score: tacN >= 6 ? round1(tacSum / tacN) : null,
        sampleSize: tacN,
        formula: 'Weighted mean accuracy in tactical captures, checks, and sharp swings.',
        evidence: `${tacN} tactical move(s) across ${perfs.length} analysed game(s).`,
        scope,
        unavailableReason: tacN < 6 ? 'Requires >= 6 tactical opportunities.' : undefined,
      },
      {
        key: 'attacking',
        label: 'Attacking Ability',
        score: atkN >= 6 ? round1(atkSum / atkN) : null,
        sampleSize: atkN,
        formula: 'Weighted accuracy when pressing winning chances (55%–85%) or delivering checks.',
        evidence: `${atkN} initiative move(s).`,
        scope,
        unavailableReason: atkN < 6 ? 'Requires >= 6 attacking moves.' : undefined,
      },
      {
        key: 'defensive',
        label: 'Defensive Ability',
        score: defN >= 6 ? round1(defSum / defN) : null,
        sampleSize: defN,
        formula: 'Weighted accuracy in inferior positions (expected score <= 35%).',
        evidence: `${defN} defensive move(s) evaluated.`,
        scope,
        unavailableReason: defN < 6 ? 'Requires >= 6 defensive positions.' : undefined,
      },
      {
        key: 'positional',
        label: 'Positional Decisions',
        score: posN >= 10 ? round1(posSum / posN) : null,
        sampleSize: posN,
        formula: 'Weighted accuracy on quiet non-capture, non-check middlegame moves.',
        evidence: `${posN} quiet middlegame move(s).`,
        scope,
        unavailableReason: posN < 10 ? 'Requires >= 10 quiet middlegame moves.' : undefined,
      },
      {
        key: 'conversion',
        label: 'Advantage Conversion',
        score: convN >= 6 ? round1(convSum / convN) : null,
        sampleSize: convN,
        formula: 'Weighted accuracy when already clearly ahead (expected score >= 80%).',
        evidence: `${convN} winning-position move(s).`,
        scope,
        unavailableReason: convN < 6 ? 'Requires >= 6 winning-position moves.' : undefined,
      },
      {
        key: 'consistency',
        label: 'Consistency',
        score: consistencyScore,
        sampleSize: totalEval,
        formula: 'Stability of move accuracy and game-to-game accuracy (low stdev indicates reliable execution).',
        evidence: `${totalEval} evaluated decisions across ${aggregate.analysedGames} game(s).`,
        scope,
        unavailableReason:
          aggregate.analysedGames < minGamesForCareer || totalEval < minDecisions
            ? `Requires >= ${minGamesForCareer} analysed game(s) and ${minDecisions} evaluated moves.`
            : undefined,
      },
      {
        key: 'calculation',
        label: 'Calculation Quality',
        score: calcN >= 6 ? round1(calcSum / calcN) : null,
        sampleSize: calcN,
        formula: 'Weighted accuracy on non-book forcing sequences (checks, promotions, sharp multi-PV gaps >= 65 cp).',
        evidence: `${calcN} concrete forcing calculation decision(s).`,
        scope,
        unavailableReason: calcN < 6 ? 'Requires >= 6 forcing calculation decisions.' : undefined,
      },
      {
        key: 'time_management',
        label: 'Time Management',
        score: timeMgmtScore,
        sampleSize: clkMoves,
        formula: '100 minus low-clock (<= 30s) mistake penalty across clocked games.',
        evidence: clkGames > 0 ? `${clkGames} clocked game(s), ${clkMoves} moves.` : 'No clock timestamps stored.',
        scope,
        unavailableReason: clkGames < minGamesForCareer || clkMoves < 10 ? 'Requires clocked games with PGN timestamps.' : undefined,
      },
      {
        key: 'mistake_avoidance',
        label: 'Mistake Avoidance',
        score: mistakeAvoidanceScore,
        sampleSize: totalEval,
        formula: '100 minus weighted density of blunders, mistakes, misses, and inaccuracies.',
        evidence: `${aggregate.classifications.blunder} blunders, ${aggregate.classifications.mistake} mistakes across ${totalEval} moves.`,
        scope,
        unavailableReason:
          aggregate.analysedGames < minGamesForCareer || totalEval < minDecisions
            ? `Requires >= ${minGamesForCareer} analysed game(s) and ${minDecisions} evaluated moves.`
            : undefined,
      },
    ];
  }
}
