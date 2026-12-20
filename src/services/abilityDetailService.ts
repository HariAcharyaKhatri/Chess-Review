import {
  GameAnalysisResult,
  GameMetadata,
  MoveAnalysis,
} from '../types/chess';
import {
  GameAnalysisSummary,
  RadarDimensionKey,
  RadarDimensionScore,
} from '../types/playerIntelligence';
import {
  PersonalPlayerScope,
  resolvePlayerSideInGame,
} from '../chess/personalBatchSelector';
import { AccuracyService } from '../chess/accuracy';
import { PlayerSummaryService } from './playerSummaryService';
import { PlayerCareerService } from './playerCareerService';
import { RadarMetricsService } from './radarMetricsService';
import { TacticalDetectionService } from './tacticalDetectionService';
import { getMoveNumberFromAnalysis } from '../chess/fenUtils';

export interface AbilityEvidenceExample {
  gameId: string;
  title: string;
  date: string;
  side: 'w' | 'b';
  preMovePly: number;
  moveNumber: number;
  san: string;
  bestMoveSan?: string;
  accuracy: number | null;
  cpl: number | null;
  summaryText: string;
  reviewUrl: string;
  drillUrl?: string;
}

export interface AbilityTrendComparison {
  comparable: boolean;
  earlierLabel: string;
  earlierScore: number | null;
  earlierGames: number;
  recentLabel: string;
  recentScore: number | null;
  recentGames: number;
  delta: number | null;
  note: string;
}

export interface AbilityDimensionDetail {
  key: RadarDimensionKey;
  label: string;
  score: number | null;
  sampleSize: number;
  evaluatedGames: number;
  evaluatedDecisions: number;
  meaning: string;
  formula: string;
  shortObservation: string;
  insufficiencyReason: string | null;
  whiteScore: number | null;
  whiteGames: number;
  blackScore: number | null;
  blackGames: number;
  strongestExamples: AbilityEvidenceExample[];
  weakestExamples: AbilityEvidenceExample[];
  trend: AbilityTrendComparison;
}

export interface BatchAbilityOverview {
  scopeName: string;
  scopePlayerId: string;
  scopeSideLabel: string;
  analysedGamesCount: number;
  radarDimensions: RadarDimensionScore[];
  detailsByKey: Record<RadarDimensionKey, AbilityDimensionDetail>;
}

const DIMENSION_MEANINGS: Record<RadarDimensionKey, string> = {
  opening:
    'Accuracy and preparation quality across opening phase decisions (plies 1-24 before major simplification), excluding forced/unevaluated moves.',
  middlegame:
    'Piece coordination, calculation, and advantage maintenance during middlegame combat before endgame reduction.',
  endgame:
    'Technique and precision once material reduces to endgame thresholds (non-king pieces/major minor thresholds).',
  tactical:
    'Accuracy specifically on sharp tactical positions involving forks, pins, skewers, discovered threats, or large tactical swings.',
  attacking:
    'Effectiveness when holding offensive initiative (advantage >= +70 cp) without giving away counterplay.',
  defensive:
    'Resilience and resourcefulness when defending inferior positions (-70 cp or worse) to limit further damage.',
  positional:
    'Precision in quiet maneuvering positions without forcing tactical tactical strikes (< 80 cp sharp swing).',
  conversion:
    'Ability to cleanly convert already winning positions (+150 cp or greater advantage) into full points.',
  consistency:
    'Move-to-move and game-to-game stability derived cleanly from accuracy standard deviation across evaluated games.',
  calculation:
    'Depth of concrete variation accuracy in complex forcing sequences and critical evaluations.',
  time_management:
    'Decision accuracy specifically under clock pressure relative to overall move precision when PGN clock tags exist.',
  mistake_avoidance:
    'Rate of avoiding mistakes, missed wins, and blunders across all evaluated non-forced decisions.',
};

function shortObservationFor(dim: RadarDimensionScore): string {
  if (dim.score === null) {
    return dim.unavailableReason || 'Insufficient evaluated samples for a reliable score.';
  }
  if (dim.score >= 88) {
    return `Strong ${dim.label.toLowerCase()} at ${dim.score.toFixed(1)} across ${dim.sampleSize} samples.`;
  }
  if (dim.score >= 74) {
    return `Solid ${dim.label.toLowerCase()} (${dim.score.toFixed(1)}) with selective tactical refinement needed.`;
  }
  return `Primary growth area: ${dim.label.toLowerCase()} stands at ${dim.score.toFixed(1)} (${dim.sampleSize} samples).`;
}

function moveBelongsToDimension(m: MoveAnalysis, key: RadarDimensionKey): boolean {
  if (m.isEvaluated === false || m.classification === 'unevaluated') return false;
  switch (key) {
    case 'opening':
      return m.phase === 'opening' || m.ply <= 20;
    case 'middlegame':
      return m.phase === 'middlegame';
    case 'endgame':
      return m.phase === 'endgame';
    case 'tactical': {
      const tactics = TacticalDetectionService.detectPatternsForMove({
        fenBefore: m.fenBefore,
        uciMove: m.uci,
        status: 'played',
        evalScore: m.evalBefore?.score,
      });
      return tactics.length > 0 || m.centipawnLoss >= 90 || m.classification === 'brilliant' || m.classification === 'missed_win';
    }
    case 'attacking':
      return m.winProbabilityBefore >= 58;
    case 'defensive':
      return m.winProbabilityBefore <= 42;
    case 'conversion':
      return m.winProbabilityBefore >= 68;
    case 'time_management':
      return typeof m.clockSeconds === 'number' || typeof m.thinkTimeSeconds === 'number';
    case 'mistake_avoidance':
      return !m.isBook && !m.isForced && m.classification !== 'book' && m.classification !== 'forced';
    default:
      return !m.isBook && !m.isForced;
  }
}

function extractColorRadarScore(
  summaries: GameAnalysisSummary[],
  side: 'w' | 'b',
  playerName: string,
  playerId: string,
  key: RadarDimensionKey
): { score: number | null; games: number } {
  const colorSummaries = summaries.filter((s) =>
    side === 'w' ? s.whitePerformance.normalizedName === playerName.toLowerCase() : s.blackPerformance.normalizedName === playerName.toLowerCase()
  );
  if (colorSummaries.length === 0) return { score: null, games: 0 };

  const agg = PlayerCareerService.computeCareerAggregate(playerName, colorSummaries, [], { playerId });
  const radar = RadarMetricsService.computeCareerRadar(colorSummaries, agg, [playerName], playerId, 'batch_profile');
  const found = radar.find((r) => r.key === key);
  return { score: found?.score ?? null, games: colorSummaries.length };
}

function buildTrendComparison(
  summaries: GameAnalysisSummary[],
  playerName: string,
  playerId: string,
  key: RadarDimensionKey
): AbilityTrendComparison {
  if (summaries.length < 6) {
    return {
      comparable: false,
      earlierLabel: 'Earlier games',
      earlierScore: null,
      earlierGames: Math.floor(summaries.length / 2),
      recentLabel: 'Recent games',
      recentScore: null,
      recentGames: Math.ceil(summaries.length / 2),
      delta: null,
      note: 'At least 6 comparable analysed games (3 earlier + 3 recent) are needed before comparing form.',
    };
  }

  const chronological = [...summaries].sort((a, b) => {
    const tA = a.endTime || Date.parse(a.date.replace(/\./g, '-')) || 0;
    const tB = b.endTime || Date.parse(b.date.replace(/\./g, '-')) || 0;
    return tA - tB;
  });

  const mid = Math.floor(chronological.length / 2);
  const earlySlice = chronological.slice(0, mid);
  const recentSlice = chronological.slice(mid);

  const evalHalf = (slice: GameAnalysisSummary[]): number | null => {
    const agg = PlayerCareerService.computeCareerAggregate(playerName, slice, [], { playerId });
    const radar = RadarMetricsService.computeCareerRadar(slice, agg, [playerName], playerId, 'batch_profile');
    return radar.find((d) => d.key === key)?.score ?? null;
  };

  const earlierScore = evalHalf(earlySlice);
  const recentScore = evalHalf(recentSlice);
  const comparable = earlierScore !== null && recentScore !== null;
  const delta = comparable ? Math.round((recentScore - earlierScore) * 10) / 10 : null;

  return {
    comparable,
    earlierLabel: `First ${earlySlice.length} games`,
    earlierScore,
    earlierGames: earlySlice.length,
    recentLabel: `Latest ${recentSlice.length} games`,
    recentScore,
    recentGames: recentSlice.length,
    delta,
    note: comparable
      ? delta! > 0
        ? `Recent ${recentSlice.length} games improved by +${delta!.toFixed(1)} points over the earlier ${earlySlice.length} games.`
        : delta! < 0
          ? `Recent ${recentSlice.length} games dipped by ${delta!.toFixed(1)} points compared to the earlier ${earlySlice.length} games.`
          : 'Performance remained flat between earlier and recent samples.'
      : 'One half lacks sufficient non-empty samples for this specific skill dimension.',
  };
}

export function buildBatchAbilityOverview(params: {
  games: GameMetadata[];
  resultsMap: Record<string, GameAnalysisResult> | Map<string, GameAnalysisResult>;
  summariesMap?: Record<string, GameAnalysisSummary> | Map<string, GameAnalysisSummary>;
  scope: PersonalPlayerScope;
}): BatchAbilityOverview {
  const { games, resultsMap, summariesMap, scope } = params;
  const getResult = (id: string) => (resultsMap instanceof Map ? resultsMap.get(id) : resultsMap[id]);
  const getSummary = (id: string) => (summariesMap ? (summariesMap instanceof Map ? summariesMap.get(id) : summariesMap[id]) : undefined);

  const scopedEntries: Array<{
    game: GameMetadata;
    side: 'w' | 'b';
    result?: GameAnalysisResult;
    summary: GameAnalysisSummary;
  }> = [];

  for (const g of games) {
    const side = resolvePlayerSideInGame(g, scope);
    if (side === 'none') continue;
    const res = getResult(g.id);
    const existingSum = getSummary(g.id);
    if (!res && !existingSum) continue;

    // Normalize player performance username inside ephemeral copy when needed for aliases cleanly
    const sum = existingSum || PlayerSummaryService.buildSummary(g, res!, 'full', true, true);
    const patchedSum: GameAnalysisSummary = {
      ...sum,
      whitePerformance:
        side === 'w' ? { ...sum.whitePerformance, playerName: scope.username, normalizedName: scope.username.toLowerCase() } : sum.whitePerformance,
      blackPerformance:
        side === 'b' ? { ...sum.blackPerformance, playerName: scope.username, normalizedName: scope.username.toLowerCase() } : sum.blackPerformance,
    };
    scopedEntries.push({ game: g, side, result: res, summary: patchedSum });
  }

  const summaries = scopedEntries.map((e) => e.summary);
  const targetPlayerId = scope.playerId || `${scope.platform || 'local'}:${scope.username.toLowerCase()}`;

  const aggregate = PlayerCareerService.computeCareerAggregate(
    scope.username,
    summaries,
    scopedEntries.map((e) => e.game),
    {
      playerId: targetPlayerId,
      usernames: [scope.username, ...(scope.aliases || [])],
    }
  );
  const radarDimensions = RadarMetricsService.computeCareerRadar(
    summaries,
    aggregate,
    [scope.username],
    targetPlayerId,
    'batch_profile'
  );

  const detailsByKey = {} as Record<RadarDimensionKey, AbilityDimensionDetail>;

  for (const dim of radarDimensions) {
    const whiteSplit = extractColorRadarScore(summaries, 'w', scope.username, targetPlayerId, dim.key);
    const blackSplit = extractColorRadarScore(summaries, 'b', scope.username, targetPlayerId, dim.key);
    const trend = buildTrendComparison(summaries, scope.username, targetPlayerId, dim.key);

    // Gather concrete move examples across analysed results matching this dimension cleanly
    const candidateMoves: Array<{
      game: GameMetadata;
      side: 'w' | 'b';
      move: MoveAnalysis;
    }> = [];

    for (const entry of scopedEntries) {
      if (!entry.result || !Array.isArray(entry.result.moves)) continue;
      for (const m of entry.result.moves) {
        if (m.turn !== entry.side) continue;
        if (moveBelongsToDimension(m, dim.key)) {
          candidateMoves.push({ game: entry.game, side: entry.side, move: m });
        }
      }
    }

    // Strongest moves: highest accuracy & tactical/best/great/brilliant choices
    const strongMoves = [...candidateMoves]
      .filter((c) => typeof c.move.accuracy === 'number' && c.move.centipawnLoss <= 15)
      .sort((a, b) => (b.move.accuracy || 0) - (a.move.accuracy || 0) || a.move.centipawnLoss - b.move.centipawnLoss);

    // Weakest moves: highest centipawn loss / errors
    const weakMoves = [...candidateMoves]
      .filter((c) => c.move.centipawnLoss >= 60 || ['inaccuracy', 'mistake', 'missed_win', 'blunder'].includes(c.move.classification))
      .sort((a, b) => b.move.centipawnLoss - a.move.centipawnLoss);

    const seenStrongGames = new Set<string>();
    const strongestExamples: AbilityEvidenceExample[] = [];
    for (const item of strongMoves) {
      if (seenStrongGames.has(item.game.id)) continue;
      seenStrongGames.add(item.game.id);
      const preMovePly = Math.max(0, item.move.ply - 1);
      const moveNum = getMoveNumberFromAnalysis(item.move, item.game.initialFen);
      strongestExamples.push({
        gameId: item.game.id,
        title: `${item.game.white} vs ${item.game.black}`,
        date: item.game.date,
        side: item.side,
        preMovePly,
        moveNumber: moveNum,
        san: item.move.san,
        bestMoveSan: item.move.bestMoveSan,
        accuracy: item.move.accuracy,
        cpl: item.move.centipawnLoss,
        summaryText: `${item.side === 'w' ? `${moveNum}.` : `${moveNum}...`} ${item.move.san} (${item.move.classification}, ${AccuracyService.formatAccuracy(item.move.accuracy, '—')})`,
        reviewUrl: `/review?gameId=${encodeURIComponent(item.game.id)}&ply=${preMovePly}`,
      });
      if (strongestExamples.length >= 3) break;
    }

    const seenWeakGames = new Set<string>();
    const weakestExamples: AbilityEvidenceExample[] = [];
    for (const item of weakMoves) {
      if (seenWeakGames.has(item.game.id)) continue;
      seenWeakGames.add(item.game.id);
      const preMovePly = Math.max(0, item.move.ply - 1);
      const moveNum = getMoveNumberFromAnalysis(item.move, item.game.initialFen);
      const drillCandidate = item.move.classification === 'blunder' || item.move.classification === 'mistake' || item.move.classification === 'missed_win';
      weakestExamples.push({
        gameId: item.game.id,
        title: `${item.game.white} vs ${item.game.black}`,
        date: item.game.date,
        side: item.side,
        preMovePly,
        moveNumber: moveNum,
        san: item.move.san,
        bestMoveSan: item.move.bestMoveSan,
        accuracy: item.move.accuracy,
        cpl: item.move.centipawnLoss,
        summaryText: `${item.side === 'w' ? `${moveNum}.` : `${moveNum}...`} ${item.move.san} (-${Math.round(item.move.centipawnLoss)} cp${item.move.bestMoveSan ? `, best ${item.move.bestMoveSan}` : ''})`,
        reviewUrl: `/review?gameId=${encodeURIComponent(item.game.id)}&ply=${preMovePly}`,
        drillUrl: drillCandidate ? `/drills?gameId=${encodeURIComponent(item.game.id)}&ply=${preMovePly}` : undefined,
      });
      if (weakestExamples.length >= 3) break;
    }

    detailsByKey[dim.key] = {
      key: dim.key,
      label: dim.label,
      score: dim.score,
      sampleSize: dim.sampleSize,
      evaluatedGames: scopedEntries.length,
      evaluatedDecisions: candidateMoves.length > 0 ? candidateMoves.length : dim.sampleSize,
      meaning: DIMENSION_MEANINGS[dim.key],
      formula: dim.formula,
      shortObservation: shortObservationFor(dim),
      insufficiencyReason:
        dim.score === null
          ? dim.unavailableReason || 'Not enough analysed positions in this category yet.'
          : null,
      whiteScore: whiteSplit.score,
      whiteGames: whiteSplit.games,
      blackScore: blackSplit.score,
      blackGames: blackSplit.games,
      strongestExamples,
      weakestExamples,
      trend,
    };
  }

  return {
    scopeName: scope.username,
    scopePlayerId: targetPlayerId,
    scopeSideLabel: `${scopedEntries.length} analysed game${scopedEntries.length === 1 ? '' : 's'}`,
    analysedGamesCount: scopedEntries.length,
    radarDimensions,
    detailsByKey,
  };
}
