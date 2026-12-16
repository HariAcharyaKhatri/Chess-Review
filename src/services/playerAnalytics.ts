import { GameMetadata, GameAnalysisResult, PlayerStats, ComparisonSample, TimeClass } from '../types/chess';
import { getPlayerOutcome } from '../chess/gameResultUtils';

export class PlayerAnalytics {
  /**
   * Generates a comprehensive PlayerStats dashboard object from games and analysis results.
   */
  static generateStats(
    username: string,
    games: GameMetadata[],
    resultsMap: Map<string, GameAnalysisResult>
  ): PlayerStats {
    const cleanUser = username.toLowerCase();
    const relevantGames = games.filter(
      (g) => g.white.toLowerCase() === cleanUser || g.black.toLowerCase() === cleanUser
    );

    let wins = 0;
    let losses = 0;
    let draws = 0;

    let totalWhiteAcc = 0;
    let whiteAccCount = 0;
    let totalBlackAcc = 0;
    let blackAccCount = 0;

    let totalCpl = 0;
    let cplCount = 0;
    let totalBlunders = 0;
    let totalMistakes = 0;
    let totalInaccuracies = 0;
    let analyzedCount = 0;

    const openingMap = new Map<string, { eco: string; name: string; games: number; analyzedGames: number; wins: number; losses: number; draws: number; totalAcc: number }>();
    const timeControlMap = new Map<TimeClass, { games: number; analyzedGames: number; wins: number; losses: number; draws: number; totalAcc: number }>();
    const ratingHistory: { date: string; rating: number; gameId: string }[] = [];

    // Sort chronologically
    const sortedGames = [...relevantGames].sort(
      (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()
    );

    for (const game of sortedGames) {
      const isWhite = game.white.toLowerCase() === cleanUser;
      const userRating = isWhite ? game.whiteElo : game.blackElo;
      if (userRating) {
        ratingHistory.push({
          date: game.date,
          rating: userRating,
          gameId: game.id,
        });
      }

      // Result tracking (ongoing '*' must never be counted as draw)
      const outcome = getPlayerOutcome(game.result, isWhite ? 'w' : 'b').outcome;

      if (outcome === 'win') wins++;
      else if (outcome === 'loss') losses++;
      else if (outcome === 'draw') draws++;

      // Analysis result tracking
      const analysis = resultsMap.get(game.id);
      let gameAccuracy: number | null = null;

      if (analysis) {
        analyzedCount++;
        const playerAccuracy = isWhite ? analysis.whiteAccuracy : analysis.blackAccuracy;
        const playerAcpl = isWhite ? analysis.whiteAcpl : analysis.blackAcpl;
        const classifications = isWhite ? analysis.whiteClassifications : analysis.blackClassifications;

        if (playerAccuracy !== null && Number.isFinite(playerAccuracy)) {
          gameAccuracy = playerAccuracy;
          if (isWhite) {
            totalWhiteAcc += playerAccuracy;
            whiteAccCount++;
          } else {
            totalBlackAcc += playerAccuracy;
            blackAccCount++;
          }
        }
        if (playerAcpl !== null && Number.isFinite(playerAcpl)) {
          totalCpl += playerAcpl;
          cplCount++;
        }
        totalBlunders += classifications.blunder;
        totalMistakes += classifications.mistake;
        totalInaccuracies += classifications.inaccuracy;
      }

      // Opening aggregation
      const openingKey = game.openingName || game.eco || 'Unknown Opening';
      const existingOpening = openingMap.get(openingKey) || {
        eco: game.eco || '---',
        name: openingKey,
        games: 0,
        analyzedGames: 0,
        wins: 0,
        losses: 0,
        draws: 0,
        totalAcc: 0,
      };
      existingOpening.games++;
      if (outcome === 'win') existingOpening.wins++;
      else if (outcome === 'loss') existingOpening.losses++;
      else if (outcome === 'draw') existingOpening.draws++;
      if (gameAccuracy !== null) {
        existingOpening.analyzedGames++;
        existingOpening.totalAcc += gameAccuracy;
      }
      openingMap.set(openingKey, existingOpening);

      // Time control aggregation
      const tcKey = game.timeClass;
      const existingTc = timeControlMap.get(tcKey) || {
        games: 0,
        analyzedGames: 0,
        wins: 0,
        losses: 0,
        draws: 0,
        totalAcc: 0,
      };
      existingTc.games++;
      if (outcome === 'win') existingTc.wins++;
      else if (outcome === 'loss') existingTc.losses++;
      else if (outcome === 'draw') existingTc.draws++;
      if (gameAccuracy !== null) {
        existingTc.analyzedGames++;
        existingTc.totalAcc += gameAccuracy;
      }
      timeControlMap.set(tcKey, existingTc);
    }

    const totalGames = relevantGames.length;
    const finishedGamesCount = wins + draws + losses;
    const winRate =
      finishedGamesCount > 0 ? Math.round((wins / finishedGamesCount) * 1000) / 10 : 0;
    const avgWhiteAcc = whiteAccCount > 0 ? Math.round((totalWhiteAcc / whiteAccCount) * 10) / 10 : null;
    const avgBlackAcc = blackAccCount > 0 ? Math.round((totalBlackAcc / blackAccCount) * 10) / 10 : null;
    const overallAvgAcc =
      whiteAccCount + blackAccCount > 0
        ? Math.round(((totalWhiteAcc + totalBlackAcc) / (whiteAccCount + blackAccCount)) * 10) / 10
        : null;

    const avgAcpl = cplCount > 0 ? Math.round((totalCpl / cplCount) * 10) / 10 : null;
    const blundersPerGame = analyzedCount > 0 ? Math.round((totalBlunders / analyzedCount) * 10) / 10 : null;
    const mistakesPerGame = analyzedCount > 0 ? Math.round((totalMistakes / analyzedCount) * 10) / 10 : null;
    const inaccuraciesPerGame =
      analyzedCount > 0 ? Math.round((totalInaccuracies / analyzedCount) * 10) / 10 : null;

    const openings = Array.from(openingMap.values())
      .map((op) => ({
        eco: op.eco,
        name: op.name,
        games: op.games,
        wins: op.wins,
        losses: op.losses,
        draws: op.draws,
        winRate: Math.round((op.wins / op.games) * 1000) / 10,
        averageAccuracy: op.analyzedGames > 0 ? Math.round((op.totalAcc / op.analyzedGames) * 10) / 10 : null,
      }))
      .sort((a, b) => b.games - a.games);

    const timeControls = Array.from(timeControlMap.entries()).map(([tc, val]) => ({
      timeClass: tc,
      games: val.games,
      wins: val.wins,
      losses: val.losses,
      draws: val.draws,
      winRate: Math.round((val.wins / val.games) * 1000) / 10,
      averageAccuracy: val.analyzedGames > 0 ? Math.round((val.totalAcc / val.analyzedGames) * 10) / 10 : null,
    }));

    return {
      username,
      platform: relevantGames[0]?.platform || 'chesscom',
      totalGames,
      analyzedGames: analyzedCount,
      wins,
      losses,
      draws,
      winRate,
      averageWhiteAccuracy: avgWhiteAcc,
      averageBlackAccuracy: avgBlackAcc,
      averageAccuracy: overallAvgAcc,
      averageAcpl: avgAcpl,
      blundersPerGame,
      mistakesPerGame,
      inaccuraciesPerGame,
      openings,
      timeControls,
      ratingHistory,
    };
  }

  /**
   * Compares the oldest N games against the most recent N games.
   */
  static compareOldestVsRecent(
    username: string,
    games: GameMetadata[],
    resultsMap: Map<string, GameAnalysisResult>,
    sampleSize: number = 25
  ): {
    oldestSample: ComparisonSample;
    recentSample: ComparisonSample;
    hasOverlap: boolean;
    overlapCount: number;
    deltaAccuracy: number | null;
    deltaAcpl: number | null;
    deltaBlunders: number | null;
    deltaWinRate: number;
    totalPlayerGames: number;
    analyzedPlayerGames: number;
  } {
    const cleanUser = username.toLowerCase();
    const userGames = games.filter(
      (g) => g.white.toLowerCase() === cleanUser || g.black.toLowerCase() === cleanUser
    );
    const analyzedPlayerGames = userGames.filter((g) => resultsMap.has(g.id)).length;

    // Sort chronologically ascending (prefer precise endTime timestamp when available)
    const parseTime = (g: GameMetadata) => {
      if (typeof g.endTime === 'number' && Number.isFinite(g.endTime)) {
        return g.endTime > 1e12 ? g.endTime : g.endTime * 1000;
      }
      const parsed = Date.parse(String(g.date || '').replace(/\./g, '-'));
      return Number.isFinite(parsed) ? parsed : 0;
    };
    const sorted = [...userGames].sort((a, b) => parseTime(a) - parseTime(b));

    const actualSize = Math.min(sampleSize, Math.floor(sorted.length / 2) || 1);
    const oldestGames = sorted.slice(0, actualSize);
    const recentGames = sorted.slice(-actualSize);

    // Check overlap
    const oldestIds = new Set(oldestGames.map((g) => g.id));
    const overlapCount = recentGames.filter((g) => oldestIds.has(g.id)).length;
    const hasOverlap = overlapCount > 0;

    const buildSample = (sampleGames: GameMetadata[], label: string): ComparisonSample => {
      let sampleWins = 0;
      let sampleLosses = 0;
      let sampleDraws = 0;

      let totalAcc = 0;
      let totalCpl = 0;
      let totalBlunders = 0;
      let totalMistakes = 0;
      let totalInacc = 0;
      let analyzed = 0;

      let whiteAcc = 0;
      let whiteCount = 0;
      let blackAcc = 0;
      let blackCount = 0;

      for (const g of sampleGames) {
        const isWhite = g.white.toLowerCase() === cleanUser;
        const outcome = getPlayerOutcome(g.result, isWhite ? 'w' : 'b').outcome;
        if (outcome === 'win') sampleWins++;
        else if (outcome === 'loss') sampleLosses++;
        else if (outcome === 'draw') sampleDraws++;

        const res = resultsMap.get(g.id);
        if (res) {
          analyzed++;
          const acc = isWhite ? res.whiteAccuracy : res.blackAccuracy;
          const cpl = isWhite ? res.whiteAcpl : res.blackAcpl;
          const cls = isWhite ? res.whiteClassifications : res.blackClassifications;

          if (acc !== null && Number.isFinite(acc)) {
            totalAcc += acc;
            if (isWhite) {
              whiteAcc += acc;
              whiteCount++;
            } else {
              blackAcc += acc;
              blackCount++;
            }
          }
          if (cpl !== null && Number.isFinite(cpl)) {
            totalCpl += cpl;
          }
          totalBlunders += cls.blunder;
          totalMistakes += cls.mistake;
          totalInacc += cls.inaccuracy;
        }
      }

      const count = sampleGames.length;
      const finishedSampleCount = sampleWins + sampleLosses + sampleDraws;
      const from = sampleGames[0]?.date || 'N/A';
      const to = sampleGames[sampleGames.length - 1]?.date || 'N/A';

      const accSampleCount = whiteCount + blackCount;
      return {
        label,
        gameCount: count,
        analyzedGames: analyzed,
        dateRange: { from, to },
        avgAccuracy: accSampleCount > 0 ? Math.round((totalAcc / accSampleCount) * 10) / 10 : null,
        avgAcpl: analyzed > 0 ? Math.round((totalCpl / analyzed) * 10) / 10 : null,
        blundersPerGame: analyzed > 0 ? Math.round((totalBlunders / analyzed) * 10) / 10 : null,
        mistakesPerGame: analyzed > 0 ? Math.round((totalMistakes / analyzed) * 10) / 10 : null,
        inaccuraciesPerGame: analyzed > 0 ? Math.round((totalInacc / analyzed) * 10) / 10 : null,
        winRate:
          finishedSampleCount > 0
            ? Math.round((sampleWins / finishedSampleCount) * 1000) / 10
            : 0,
        wins: sampleWins,
        losses: sampleLosses,
        draws: sampleDraws,
        whiteAccuracy: whiteCount > 0 ? Math.round((whiteAcc / whiteCount) * 10) / 10 : null,
        blackAccuracy: blackCount > 0 ? Math.round((blackAcc / blackCount) * 10) / 10 : null,
      };
    };

    const oldestSample = buildSample(oldestGames, `Oldest ${oldestGames.length} Games`);
    const recentSample = buildSample(recentGames, `Recent ${recentGames.length} Games`);
    const bothHaveAnalyzed =
      oldestSample.analyzedGames > 0 && recentSample.analyzedGames > 0;

    return {
      oldestSample,
      recentSample,
      hasOverlap,
      overlapCount,
      totalPlayerGames: sorted.length,
      analyzedPlayerGames,
      deltaAccuracy:
        bothHaveAnalyzed &&
        recentSample.avgAccuracy !== null &&
        oldestSample.avgAccuracy !== null
          ? Math.round((recentSample.avgAccuracy - oldestSample.avgAccuracy) * 10) / 10
          : null,
      deltaAcpl:
        bothHaveAnalyzed &&
        recentSample.avgAcpl !== null &&
        oldestSample.avgAcpl !== null
          ? Math.round((recentSample.avgAcpl - oldestSample.avgAcpl) * 10) / 10
          : null,
      deltaBlunders:
        bothHaveAnalyzed &&
        recentSample.blundersPerGame !== null &&
        oldestSample.blundersPerGame !== null
          ? Math.round((recentSample.blundersPerGame - oldestSample.blundersPerGame) * 10) / 10
          : null,
      deltaWinRate: Math.round((recentSample.winRate - oldestSample.winRate) * 10) / 10,
    };
  }
}
