import { AccuracyService } from '../chess/accuracy';
import { ChessPlatform, GameMetadata, TimeClass } from '../types/chess';
import {
  CareerAggregate,
  CareerOpeningStat,
  GameAnalysisSummary,
  MoveClassificationTotals,
  PlayerGamePerformance,
} from '../types/playerIntelligence';
import { PlayerSummaryService } from './playerSummaryService';

function emptyTotals(): MoveClassificationTotals {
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

function getGameTimestamp(date: string, endTime?: number): number {
  if (typeof endTime === 'number' && Number.isFinite(endTime)) return endTime;
  const parsed = Date.parse((date || '').replace(/\./g, '-'));
  return Number.isFinite(parsed) ? parsed : 0;
}

function ratingBand(elo?: number): string {
  if (!elo || !Number.isFinite(elo)) return 'Unrated / Unknown';
  if (elo < 1000) return '< 1000';
  if (elo < 1400) return '1000–1399';
  if (elo < 1800) return '1400–1799';
  if (elo < 2200) return '1800–2199';
  return '2200+';
}

export interface CareerFilterOptions {
  usernames?: string[];
  playerId?: string;
  timeClass?: TimeClass | 'all';
  platform?: ChessPlatform | 'all';
  dateFrom?: string;
  dateTo?: string;
  event?: string;
  gameIds?: string[];
  limitRecent?: number;
  platformLifetimeGames?: number | null;
}

export class PlayerCareerService {
  /**
   * Computes comprehensive career statistics across permanent `GameAnalysisSummary` records
   * merged idempotently with raw `GameMetadata` (never double-counting a game ID).
   */
  static computeCareerAggregate(
    primaryName: string,
    summaries: GameAnalysisSummary[],
    rawGames: GameMetadata[] = [],
    options?: CareerFilterOptions
  ): CareerAggregate {
    const namesSet = new Set(
      [primaryName, ...(options?.usernames || [])]
        .map((n) => n.trim().toLowerCase())
        .filter(Boolean)
    );

    const matchesPlayer = (white: string, black: string, wId?: string, bId?: string): 'w' | 'b' | null => {
      if (options?.playerId) {
        if (wId === options.playerId) return 'w';
        if (bId === options.playerId) return 'b';
      }
      if (namesSet.has(white.trim().toLowerCase())) return 'w';
      if (namesSet.has(black.trim().toLowerCase())) return 'b';
      return null;
    };

    // Deduplicate all known games by gameId cleanly
    interface MergedEntry {
      gameId: string;
      side: 'w' | 'b';
      date: string;
      endTime?: number;
      platform: ChessPlatform;
      timeClass: TimeClass;
      result: GameMetadata['result'];
      title: string;
      plyCount: number;
      eco: string;
      openingName: string;
      playerRating?: number;
      opponentRating?: number;
      summary?: GameAnalysisSummary;
      perf?: PlayerGamePerformance;
    }

    const byGameId = new Map<string, MergedEntry>();
    const rawById = new Map(rawGames.map((g) => [g.id, g]));
    const gameIdFilter = options?.gameIds && options.gameIds.length > 0 ? new Set(options.gameIds) : null;
    const eventFilter = options?.event && options.event !== 'all' ? options.event.trim().toLowerCase() : null;

    for (const s of summaries) {
      if (gameIdFilter && !gameIdFilter.has(s.gameId)) continue;
      if (eventFilter) {
        const rawEvt = rawById.get(s.gameId)?.event?.trim().toLowerCase();
        if (!rawEvt || rawEvt !== eventFilter) continue;
      }
      if (options?.timeClass && options.timeClass !== 'all' && s.timeClass !== options.timeClass) continue;
      if (options?.platform && options.platform !== 'all' && s.platform !== options.platform) continue;
      if (options?.dateFrom && s.date.replace(/\./g, '-') < options.dateFrom) continue;
      if (options?.dateTo && s.date.replace(/\./g, '-') > options.dateTo) continue;

      const side = matchesPlayer(s.white, s.black, s.whitePlayerId, s.blackPlayerId);
      if (!side) continue;
      const perf = side === 'w' ? s.whitePerformance : s.blackPerformance;

      byGameId.set(s.gameId, {
        gameId: s.gameId,
        side,
        date: s.date,
        endTime: s.endTime,
        platform: s.platform,
        timeClass: s.timeClass,
        result: s.result,
        title: `${s.white} vs ${s.black}`,
        plyCount: s.plyCount,
        eco: s.eco || '---',
        openingName: s.openingName || 'Unclassified Opening',
        playerRating: perf.ratingAtGame,
        opponentRating: perf.opponentRating,
        summary: s,
        perf,
      });
    }

    for (const g of rawGames) {
      if (byGameId.has(g.id)) continue;
      if (gameIdFilter && !gameIdFilter.has(g.id)) continue;
      if (eventFilter) {
        const rawEvt = g.event?.trim().toLowerCase();
        if (!rawEvt || rawEvt !== eventFilter) continue;
      }
      if (options?.timeClass && options.timeClass !== 'all' && g.timeClass !== options.timeClass) continue;
      if (options?.platform && options.platform !== 'all' && g.platform !== options.platform) continue;
      if (options?.dateFrom && g.date.replace(/\./g, '-') < options.dateFrom) continue;
      if (options?.dateTo && g.date.replace(/\./g, '-') > options.dateTo) continue;

      const side = matchesPlayer(g.white, g.black);
      if (!side) continue;

      byGameId.set(g.id, {
        gameId: g.id,
        side,
        date: g.date,
        endTime: g.endTime,
        platform: g.platform,
        timeClass: g.timeClass,
        result: g.result,
        title: `${g.white} vs ${g.black}`,
        plyCount: g.plyCount || 0,
        eco: g.eco || '---',
        openingName: g.openingName || 'Unclassified Opening',
        playerRating: side === 'w' ? g.whiteElo : g.blackElo,
        opponentRating: side === 'w' ? g.blackElo : g.whiteElo,
      });
    }

    let chronological = Array.from(byGameId.values()).sort(
      (a, b) => getGameTimestamp(a.date, a.endTime) - getGameTimestamp(b.date, b.endTime)
    );

    if (options?.limitRecent && options.limitRecent > 0) {
      chronological = chronological.slice(-options.limitRecent);
    }

    let wins = 0;
    let draws = 0;
    let losses = 0;
    let summaryOnlyGames = 0;
    let analysedGames = 0;

    let whiteGames = 0, whiteAnalysed = 0, whiteWins = 0, whiteDraws = 0, whiteLosses = 0;
    let whiteAccSum = 0, whiteAccMoves = 0;
    let blackGames = 0, blackAnalysed = 0, blackWins = 0, blackDraws = 0, blackLosses = 0;
    let blackAccSum = 0, blackAccMoves = 0;

    let totalEvaluatedMoves = 0;
    let totalAccSum = 0;
    let totalCplSum = 0;
    let totalBestMoves = 0;
    let totalForcedMoves = 0;
    let totalPliesSum = 0;
    let pliesGamesCount = 0;

    let openingAccSum = 0, openingMoves = 0;
    let middleAccSum = 0, middleMoves = 0;
    let endgameAccSum = 0, endgameMoves = 0;
    let tacticalAccSum = 0, tacticalMoves = 0;
    let conversionAccSum = 0, conversionMoves = 0;
    let defensiveAccSum = 0, defensiveMoves = 0;

    let gamesWithClocks = 0;
    let totalThinkSec = 0;
    let clockMovesCount = 0;
    let timeTroubleMoves = 0;
    let timeTroubleErrors = 0;

    const allCpls: number[] = [];
    const clsTotals = emptyTotals();
    const methodologyBreakdown: Record<string, number> = {};
    const ratingPoints: CareerAggregate['ratingPoints'] = [];

    const accuracyDist = [
      { label: '90–100%', min: 90, max: 100.1, count: 0 },
      { label: '80–89.9%', min: 80, max: 90, count: 0 },
      { label: '70–79.9%', min: 70, max: 80, count: 0 },
      { label: '60–69.9%', min: 60, max: 70, count: 0 },
      { label: '< 60%', min: 0, max: 60, count: 0 },
    ];

    let longestGame: CareerAggregate['longestGame'] = null;
    let shortestGame: CareerAggregate['shortestGame'] = null;
    let highestAcc: CareerAggregate['highestAccuracyGame'] = null;
    let lowestAcc: CareerAggregate['lowestAccuracyGame'] = null;
    let bestPerf: CareerAggregate['bestPerformanceGame'] = null;
    let worstPerf: CareerAggregate['worstPerformanceGame'] = null;

    let curType: 'win' | 'loss' | 'draw' | 'none' = 'none';
    let curCount = 0;
    let maxWinStreak = 0;
    let maxLossStreak = 0;

    const tcMap = new Map<
      TimeClass,
      { games: number; analysed: number; wins: number; draws: number; losses: number; accSum: number; moves: number; cplSum: number }
    >();
    const opMap = new Map<
      string,
      { eco: string; name: string; games: number; analysed: number; wins: number; draws: number; losses: number; accSum: number; moves: number; cplSum: number }
    >();
    const oppBandMap = new Map<string, { games: number; wins: number; draws: number; losses: number }>();
    const monthMap = new Map<string, { games: number; wins: number; draws: number; losses: number; accSum: number; accCount: number }>();

    for (const item of chronological) {
      const outcome: 'win' | 'draw' | 'loss' | 'ongoing' =
        item.result === '1-0'
          ? item.side === 'w'
            ? 'win'
            : 'loss'
          : item.result === '0-1'
          ? item.side === 'b'
            ? 'win'
            : 'loss'
          : item.result === '1/2-1/2'
          ? 'draw'
          : 'ongoing';

      if (outcome !== 'ongoing') {
        if (outcome === 'win') wins++;
        else if (outcome === 'loss') losses++;
        else draws++;

        if (outcome === curType) {
          curCount++;
        } else {
          curType = outcome;
          curCount = 1;
        }
        if (outcome === 'win' && curCount > maxWinStreak) maxWinStreak = curCount;
        if (outcome === 'loss' && curCount > maxLossStreak) maxLossStreak = curCount;
      }

      if (item.side === 'w') {
        whiteGames++;
        if (outcome === 'win') whiteWins++;
        else if (outcome === 'loss') whiteLosses++;
        else if (outcome === 'draw') whiteDraws++;
      } else {
        blackGames++;
        if (outcome === 'win') blackWins++;
        else if (outcome === 'loss') blackLosses++;
        else if (outcome === 'draw') blackDraws++;
      }

      if (item.plyCount > 0) {
        totalPliesSum += item.plyCount;
        pliesGamesCount++;
        if (!longestGame || item.plyCount > longestGame.plies) {
          longestGame = { gameId: item.gameId, title: item.title, plies: item.plyCount, date: item.date };
        }
        if (!shortestGame || item.plyCount < shortestGame.plies) {
          shortestGame = { gameId: item.gameId, title: item.title, plies: item.plyCount, date: item.date };
        }
      }

      if (item.playerRating && Number.isFinite(item.playerRating)) {
        ratingPoints.push({
          date: item.date,
          rating: item.playerRating,
          gameId: item.gameId,
          format: item.timeClass,
          platform: item.platform,
        });
      }

      const tcBucket = tcMap.get(item.timeClass) || {
        games: 0,
        analysed: 0,
        wins: 0,
        draws: 0,
        losses: 0,
        accSum: 0,
        moves: 0,
        cplSum: 0,
      };
      tcBucket.games++;
      if (outcome === 'win') tcBucket.wins++;
      else if (outcome === 'loss') tcBucket.losses++;
      else if (outcome === 'draw') tcBucket.draws++;

      const opKey = item.openingName.split(':')[0].trim();
      const opBucket = opMap.get(opKey) || {
        eco: item.eco,
        name: opKey,
        games: 0,
        analysed: 0,
        wins: 0,
        draws: 0,
        losses: 0,
        accSum: 0,
        moves: 0,
        cplSum: 0,
      };
      opBucket.games++;
      if (outcome === 'win') opBucket.wins++;
      else if (outcome === 'loss') opBucket.losses++;
      else if (outcome === 'draw') opBucket.draws++;

      const band = ratingBand(item.opponentRating);
      const bandBucket = oppBandMap.get(band) || { games: 0, wins: 0, draws: 0, losses: 0 };
      bandBucket.games++;
      if (outcome === 'win') bandBucket.wins++;
      else if (outcome === 'loss') bandBucket.losses++;
      else if (outcome === 'draw') bandBucket.draws++;
      oppBandMap.set(band, bandBucket);

      const monthKey = (item.date || '').replace(/\./g, '-').slice(0, 7) || 'Unknown';
      const monthBucket = monthMap.get(monthKey) || { games: 0, wins: 0, draws: 0, losses: 0, accSum: 0, accCount: 0 };
      monthBucket.games++;
      if (outcome === 'win') monthBucket.wins++;
      else if (outcome === 'loss') monthBucket.losses++;
      else if (outcome === 'draw') monthBucket.draws++;

      if (item.summary && item.perf) {
        analysedGames++;
        if (item.summary.retentionMode === 'summary_only') summaryOnlyGames++;
        const p = item.perf;
        const mKey = `${item.summary.methodology.engineBuild} | d=${item.summary.methodology.targetDepth} | ${item.summary.methodology.accuracyMode}`;
        methodologyBreakdown[mKey] = (methodologyBreakdown[mKey] || 0) + 1;

        if (item.side === 'w') {
          whiteAnalysed++;
          whiteAccSum += p.accuracySum;
          whiteAccMoves += p.evaluatedMoveCount;
        } else {
          blackAnalysed++;
          blackAccSum += p.accuracySum;
          blackAccMoves += p.evaluatedMoveCount;
        }

        totalEvaluatedMoves += p.evaluatedMoveCount;
        totalAccSum += p.accuracySum;
        totalCplSum += p.totalCplSum;
        totalBestMoves += p.bestMoveCount;
        totalForcedMoves += p.forcedCount;
        for (const c of p.cpls) allCpls.push(c);

        for (const k of Object.keys(clsTotals) as Array<keyof MoveClassificationTotals>) {
          clsTotals[k] += p.classifications[k] || 0;
        }

        openingAccSum += p.openingAccuracySum;
        openingMoves += p.openingEvaluatedCount;
        middleAccSum += p.middlegameAccuracySum;
        middleMoves += p.middlegameEvaluatedCount;
        endgameAccSum += p.endgameAccuracySum;
        endgameMoves += p.endgameEvaluatedCount;
        tacticalAccSum += p.tacticalAccuracySum;
        tacticalMoves += p.tacticalOpportunityCount;
        conversionAccSum += p.winningPositionAccuracySum;
        conversionMoves += p.winningPositionMovesCount;
        defensiveAccSum += p.defensivePositionAccuracySum;
        defensiveMoves += p.defensivePositionMovesCount;

        if (p.hasClockData) {
          gamesWithClocks++;
          totalThinkSec += p.totalThinkTimeSec;
          clockMovesCount += p.clockMovesCount;
          timeTroubleMoves += p.timeTroubleMovesCount;
          timeTroubleErrors += p.timeTroubleErrorsCount;
        }

        tcBucket.analysed++;
        tcBucket.accSum += p.accuracySum;
        tcBucket.moves += p.evaluatedMoveCount;
        tcBucket.cplSum += p.totalCplSum;

        opBucket.analysed++;
        opBucket.accSum += p.accuracySum;
        opBucket.moves += p.evaluatedMoveCount;
        opBucket.cplSum += p.totalCplSum;

        if (p.accuracy !== null && Number.isFinite(p.accuracy)) {
          monthBucket.accSum += p.accuracy;
          monthBucket.accCount++;
          for (const b of accuracyDist) {
            if (p.accuracy >= b.min && p.accuracy < b.max) {
              b.count++;
              break;
            }
          }
          if (!highestAcc || p.accuracy > highestAcc.accuracy) {
            highestAcc = { gameId: item.gameId, title: item.title, accuracy: p.accuracy, date: item.date };
          }
          if (!lowestAcc || p.accuracy < lowestAcc.accuracy) {
            lowestAcc = { gameId: item.gameId, title: item.title, accuracy: p.accuracy, date: item.date };
          }

          const estPerf = AccuracyService.estimatePerformanceRatingDetails({
            accuracy: p.accuracy,
            acpl: p.acpl,
            opponentElo: p.opponentRating,
            evaluatedMoveCount: p.evaluatedMoveCount,
          });
          if (!bestPerf || p.accuracy > bestPerf.accuracy) {
            bestPerf = {
              gameId: item.gameId,
              title: item.title,
              accuracy: p.accuracy,
              opponentRating: p.opponentRating,
              estimatedPerf: estPerf.rating,
              date: item.date,
            };
          }
          if (!worstPerf || p.accuracy < worstPerf.accuracy) {
            worstPerf = {
              gameId: item.gameId,
              title: item.title,
              accuracy: p.accuracy,
              opponentRating: p.opponentRating,
              date: item.date,
            };
          }
        }
      }

      tcMap.set(item.timeClass, tcBucket);
      opMap.set(opKey, opBucket);
      monthMap.set(monthKey, monthBucket);
    }

    const totalImportedGames = chronological.length;
    const finishedCount = wins + draws + losses;
    const totalClassCount = PlayerSummaryService.getClassificationTotal(clsTotals);

    const classificationRatesPct = {} as Record<keyof MoveClassificationTotals, number | null>;
    for (const k of Object.keys(clsTotals) as Array<keyof MoveClassificationTotals>) {
      classificationRatesPct[k] =
        totalClassCount > 0 ? Math.round((clsTotals[k] / totalClassCount) * 1000) / 10 : null;
    }

    const medianCpl = (() => {
      if (allCpls.length === 0) return null;
      const sorted = [...allCpls].sort((a, b) => a - b);
      const mid = Math.floor(sorted.length / 2);
      const m = sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
      return Math.round(m * 10) / 10;
    })();

    const openingsAll: CareerOpeningStat[] = Array.from(opMap.values())
      .map((o) => ({
        eco: o.eco,
        name: o.name,
        games: o.games,
        analysedGames: o.analysed,
        wins: o.wins,
        draws: o.draws,
        losses: o.losses,
        winRate: o.wins + o.draws + o.losses > 0 ? Math.round((o.wins / (o.wins + o.draws + o.losses)) * 1000) / 10 : 0,
        averageAccuracy: o.moves > 0 ? Math.round((o.accSum / o.moves) * 10) / 10 : null,
        averageAcpl: o.moves > 0 ? Math.round((o.cplSum / o.moves) * 10) / 10 : null,
      }))
      .sort((a, b) => b.games - a.games);

    const qualifiedOpenings = openingsAll.filter((o) => o.games >= 2);
    const openingRankSource = qualifiedOpenings.length > 0 ? qualifiedOpenings : openingsAll;
    const strongestOpenings = [...openingRankSource]
      .sort((a, b) => b.winRate - a.winRate || (b.averageAccuracy ?? 0) - (a.averageAccuracy ?? 0))
      .slice(0, 5);
    const weakestOpenings = [...openingRankSource]
      .sort((a, b) => a.winRate - b.winRate || (a.averageAccuracy ?? 100) - (b.averageAccuracy ?? 100))
      .slice(0, 5);

    const coverageDenominator =
      options?.platformLifetimeGames && options.platformLifetimeGames > 0
        ? Math.max(options.platformLifetimeGames, totalImportedGames)
        : totalImportedGames;

    return {
      playerName: primaryName,
      playerId: options?.playerId,
      totalImportedGames,
      analysedGames,
      summaryOnlyGames,
      platformLifetimeGames: options?.platformLifetimeGames ?? null,
      analysisCoveragePct:
        coverageDenominator > 0 ? Math.round((analysedGames / coverageDenominator) * 1000) / 10 : null,
      wins,
      draws,
      losses,
      ongoingGames: Math.max(0, totalImportedGames - finishedCount),
      winRate: finishedCount > 0 ? Math.round((wins / finishedCount) * 1000) / 10 : null,
      whiteRecord: {
        games: whiteGames,
        analysed: whiteAnalysed,
        wins: whiteWins,
        draws: whiteDraws,
        losses: whiteLosses,
        winRate: whiteWins + whiteDraws + whiteLosses > 0 ? Math.round((whiteWins / (whiteWins + whiteDraws + whiteLosses)) * 1000) / 10 : null,
        avgAccuracy: whiteAccMoves > 0 ? Math.round((whiteAccSum / whiteAccMoves) * 10) / 10 : null,
      },
      blackRecord: {
        games: blackGames,
        analysed: blackAnalysed,
        wins: blackWins,
        draws: blackDraws,
        losses: blackLosses,
        winRate: blackWins + blackDraws + blackLosses > 0 ? Math.round((blackWins / (blackWins + blackDraws + blackLosses)) * 1000) / 10 : null,
        avgAccuracy: blackAccMoves > 0 ? Math.round((blackAccSum / blackAccMoves) * 10) / 10 : null,
      },
      timeControls: Array.from(tcMap.entries()).map(([tc, v]) => ({
        timeClass: tc,
        games: v.games,
        analysedGames: v.analysed,
        wins: v.wins,
        draws: v.draws,
        losses: v.losses,
        winRate: v.wins + v.draws + v.losses > 0 ? Math.round((v.wins / (v.wins + v.draws + v.losses)) * 1000) / 10 : 0,
        averageAccuracy: v.moves > 0 ? Math.round((v.accSum / v.moves) * 10) / 10 : null,
        averageAcpl: v.moves > 0 ? Math.round((v.cplSum / v.moves) * 10) / 10 : null,
      })),
      averageAccuracy: totalEvaluatedMoves > 0 ? Math.round((totalAccSum / totalEvaluatedMoves) * 10) / 10 : null,
      accuracyDistribution: accuracyDist,
      averageAcpl: totalEvaluatedMoves > 0 ? Math.round((totalCplSum / totalEvaluatedMoves) * 10) / 10 : null,
      medianCpl,
      bestMoveRate: totalEvaluatedMoves > 0 ? Math.round((totalBestMoves / totalEvaluatedMoves) * 1000) / 10 : null,
      totalEvaluatedDecisions: totalEvaluatedMoves,
      totalForcedMoves,
      classifications: clsTotals,
      classificationRatesPct,
      brilliantPer100Decisions:
        totalEvaluatedMoves > 0 ? Math.round(((clsTotals.brilliant / totalEvaluatedMoves) * 100) * 100) / 100 : null,
      blundersPerGame: analysedGames > 0 ? Math.round((clsTotals.blunder / analysedGames) * 100) / 100 : null,
      mistakesPerGame: analysedGames > 0 ? Math.round((clsTotals.mistake / analysedGames) * 100) / 100 : null,
      inaccuraciesPerGame: analysedGames > 0 ? Math.round((clsTotals.inaccuracy / analysedGames) * 100) / 100 : null,
      blundersPer100Decisions:
        totalEvaluatedMoves > 0 ? Math.round(((clsTotals.blunder / totalEvaluatedMoves) * 100) * 100) / 100 : null,
      averageGameLengthPlies: pliesGamesCount > 0 ? Math.round((totalPliesSum / pliesGamesCount) * 10) / 10 : null,
      longestGame,
      shortestGame,
      currentStreak: { type: curType, count: curCount },
      longestWinStreak: maxWinStreak,
      longestLossStreak: maxLossStreak,
      highestAccuracyGame: highestAcc,
      lowestAccuracyGame: lowestAcc,
      strongestOpenings,
      weakestOpenings,
      allOpenings: openingsAll,
      phasePerformance: {
        opening: openingMoves > 0 ? Math.round((openingAccSum / openingMoves) * 10) / 10 : null,
        middlegame: middleMoves > 0 ? Math.round((middleAccSum / middleMoves) * 10) / 10 : null,
        endgame: endgameMoves > 0 ? Math.round((endgameAccSum / endgameMoves) * 10) / 10 : null,
        tactical: tacticalMoves > 0 ? Math.round((tacticalAccSum / tacticalMoves) * 10) / 10 : null,
        conversion: conversionMoves > 0 ? Math.round((conversionAccSum / conversionMoves) * 10) / 10 : null,
        defensive: defensiveMoves > 0 ? Math.round((defensiveAccSum / defensiveMoves) * 10) / 10 : null,
      },
      opponentRatingDistribution: Array.from(oppBandMap.entries()).map(([band, v]) => ({
        band,
        ...v,
      })),
      bestPerformanceGame: bestPerf,
      worstPerformanceGame: worstPerf,
      monthlyActivity: Array.from(monthMap.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([month, v]) => ({
          month,
          games: v.games,
          wins: v.wins,
          draws: v.draws,
          losses: v.losses,
          avgAccuracy: v.accCount > 0 ? Math.round((v.accSum / v.accCount) * 10) / 10 : null,
        })),
      clockSummary: {
        gamesWithClocks,
        totalTrackedMinutes: gamesWithClocks > 0 ? Math.round((totalThinkSec / 60) * 10) / 10 : null,
        avgThinkTimeSec: clockMovesCount > 0 ? Math.round((totalThinkSec / clockMovesCount) * 10) / 10 : null,
        timeTroubleErrorRatePct:
          timeTroubleMoves > 0 ? Math.round((timeTroubleErrors / timeTroubleMoves) * 1000) / 10 : null,
      },
      methodologyBreakdown,
      ratingPoints,
    };
  }
}
