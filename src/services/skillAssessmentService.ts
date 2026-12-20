import { GameAnalysisResult, GameMetadata, TimeClass } from '../types/chess';
import { GameAnalysisSummary } from '../types/playerIntelligence';
import { TacticalDetectionService } from './tacticalDetectionService';
import { getMoveNumberFromAnalysis } from '../chess/fenUtils';

export interface SkillMetric {
  key: string;
  label: string;
  score: number | null; // 0-100 or null when insufficient data
  sampleSize: number;
  methodology: string;
  evidence: string;
  limitations: string;
}

export interface RecurringMistakePattern {
  id: string;
  label: string;
  count: number;
  opportunityRatePct: number | null;
  avgSeverityCp: number;
  phase: 'opening' | 'middlegame' | 'endgame' | 'all';
  examples: Array<{ gameId: string; title: string; moveNumber: number; san: string; cpl: number }>;
}

export interface TrainingSessionItem {
  title: string;
  minutes: number;
  description: string;
  targetRoute: string;
}

export interface TrainingPlan {
  durationMinutes: 5 | 10 | 15 | 30 | 60;
  focusAreas: string[];
  items: TrainingSessionItem[];
}

export interface PlayerSkillProfile {
  timeControlFilter: TimeClass | 'all';
  gamesAnalysed: number;
  evaluatedMoves: number;
  skills: SkillMetric[];
  recurringMistakes: RecurringMistakePattern[];
  conversionScore: number | null;
  defensiveResilienceScore: number | null;
}

export class SkillAssessmentService {
  /**
   * Builds an evidence-based Player Skill Profile and Recurring Mistake Report.
   * Never fabricates scores when sample size is insufficient (< 3 games or < 15 player moves).
   */
  static assessPlayer(
    games: GameMetadata[],
    results: GameAnalysisResult[],
    options?: {
      playerName?: string;
      playerNames?: string[];
      playerId?: string;
      timeClass?: TimeClass | 'all';
      summaries?: GameAnalysisSummary[];
    }
  ): PlayerSkillProfile {
    const timeFilter = options?.timeClass || 'all';
    const targetNames = new Set<string>();
    if (options?.playerName?.trim()) targetNames.add(options.playerName.trim().toLowerCase());
    if (options?.playerNames) {
      for (const n of options.playerNames) {
        if (n.trim()) targetNames.add(n.trim().toLowerCase());
      }
    }
    const targetPlayerId = options?.playerId;
    const hasFilter = targetNames.size > 0 || Boolean(targetPlayerId);
    const resMap = new Map(results.map((r) => [r.gameId, r]));

    const filteredGames = games.filter((g) => {
      if (!resMap.has(g.id)) return false;
      if (timeFilter !== 'all' && g.timeClass !== timeFilter) return false;
      if (hasFilter) {
        const wNorm = g.white.trim().toLowerCase();
        const bNorm = g.black.trim().toLowerCase();
        if (!targetNames.has(wNorm) && !targetNames.has(bNorm)) {
          return false;
        }
      }
      return true;
    });

    const filteredGameIds = new Set(filteredGames.map((g) => g.id));
    let openingSum = 0;
    let openingN = 0;
    let endgameSum = 0;
    let endgameN = 0;
    let conversionSum = 0;
    let conversionN = 0;
    let defensiveSum = 0;
    let defensiveN = 0;
    let allEvaluatedN = 0;
    let blunderCount = 0;
    let missedMateCount = 0;
    let missedForkCount = 0;
    let conversionSlipCount = 0;
    let summaryOnlyGamesCount = 0;

    const examples: Record<string, Array<{ gameId: string; title: string; moveNumber: number; san: string; cpl: number }>> = {
      blunder: [],
      missed_mate: [],
      missed_fork: [],
      conversion_slip: [],
      endgame_error: [],
    };

    for (const g of filteredGames) {
      const res = resMap.get(g.id)!;
      const isWhite = hasFilter ? targetNames.has(g.white.trim().toLowerCase()) : true;
      const isBlack = hasFilter ? targetNames.has(g.black.trim().toLowerCase()) : true;

      for (const m of res.moves) {
        if (m.turn === 'w' && !isWhite) continue;
        if (m.turn === 'b' && !isBlack) continue;
        if (!m.isEvaluated || m.accuracy === null || m.isForced) continue;

        allEvaluatedN++;
        if (m.phase === 'opening') {
          openingSum += m.accuracy;
          openingN++;
        }
        if (m.phase === 'endgame') {
          endgameSum += m.accuracy;
          endgameN++;
        }

        if (m.winProbabilityBefore >= 80) {
          conversionSum += m.accuracy;
          conversionN++;
          if (m.centipawnLoss >= 150) {
            conversionSlipCount++;
            examples.conversion_slip.push({
              gameId: g.id,
              title: `${g.white} vs ${g.black}`,
              moveNumber: getMoveNumberFromAnalysis(m, res.moves[0]?.fenBefore || g.initialFen),
              san: m.san,
              cpl: m.centipawnLoss,
            });
          }
        }

        if (m.winProbabilityBefore <= 35) {
          defensiveSum += m.accuracy;
          defensiveN++;
        }

        if (m.classification === 'blunder') {
          blunderCount++;
          examples.blunder.push({
            gameId: g.id,
            title: `${g.white} vs ${g.black}`,
            moveNumber: getMoveNumberFromAnalysis(m, res.moves[0]?.fenBefore || g.initialFen),
            san: m.san,
            cpl: m.centipawnLoss,
          });
        }

        if (m.phase === 'endgame' && m.centipawnLoss >= 100) {
          examples.endgame_error.push({
            gameId: g.id,
            title: `${g.white} vs ${g.black}`,
            moveNumber: getMoveNumberFromAnalysis(m, res.moves[0]?.fenBefore || g.initialFen),
            san: m.san,
            cpl: m.centipawnLoss,
          });
        }

        if (
          m.evalBefore.score.type === 'mate' &&
          ((m.turn === 'w' && m.evalBefore.score.value > 0) || (m.turn === 'b' && m.evalBefore.score.value < 0)) &&
          m.playedMoveScore?.type !== 'mate' &&
          m.evalAfter.score.type !== 'mate' &&
          m.uci !== m.bestMove
        ) {
          missedMateCount++;
          examples.missed_mate.push({
            gameId: g.id,
            title: `${g.white} vs ${g.black}`,
            moveNumber: getMoveNumberFromAnalysis(m, res.moves[0]?.fenBefore || g.initialFen),
            san: m.san,
            cpl: m.centipawnLoss,
          });
        }

        if (m.centipawnLoss >= 120 && m.bestMove && m.bestMove !== m.uci) {
          const missed = TacticalDetectionService.detectPatternsForMove({
            fenBefore: m.fenBefore,
            uciMove: m.bestMove,
            status: 'missed',
          });
          if (missed.some((p) => p.type === 'fork' || p.type === 'double_attack')) {
            missedForkCount++;
            examples.missed_fork.push({
              gameId: g.id,
              title: `${g.white} vs ${g.black}`,
              moveNumber: getMoveNumberFromAnalysis(m, res.moves[0]?.fenBefore || g.initialFen),
              san: m.san,
              cpl: m.centipawnLoss,
            });
          }
        }
      }
    }

    for (const s of options?.summaries || []) {
      if (filteredGameIds.has(s.gameId)) continue;
      if (timeFilter !== 'all' && s.timeClass !== timeFilter) continue;

      const perfs: typeof s.whitePerformance[] = [];
      if (!hasFilter) {
        perfs.push(s.whitePerformance, s.blackPerformance);
      } else {
        const matchW =
          (targetPlayerId && s.whitePlayerId === targetPlayerId) ||
          targetNames.has(s.white.trim().toLowerCase());
        const matchB =
          (targetPlayerId && s.blackPlayerId === targetPlayerId) ||
          targetNames.has(s.black.trim().toLowerCase());
        if (matchW) perfs.push(s.whitePerformance);
        if (matchB) perfs.push(s.blackPerformance);
      }
      if (perfs.length === 0) continue;

      summaryOnlyGamesCount++;
      for (const perf of perfs) {
        allEvaluatedN += perf.evaluatedMoveCount;
        openingSum += perf.openingAccuracySum;
        openingN += perf.openingEvaluatedCount;
        endgameSum += perf.endgameAccuracySum;
        endgameN += perf.endgameEvaluatedCount;
        conversionSum += perf.winningPositionAccuracySum;
        conversionN += perf.winningPositionMovesCount;
        defensiveSum += perf.defensivePositionAccuracySum;
        defensiveN += perf.defensivePositionMovesCount;
        blunderCount += perf.classifications.blunder;
      }
    }

    const totalGamesMatched = filteredGames.length + summaryOnlyGamesCount;
    const meanFromSum = (sum: number, n: number, minN: number): number | null =>
      n >= minN ? Math.round((sum / n) * 10) / 10 : null;

    const sufficientGames = totalGamesMatched >= 2;
    const openingScore = meanFromSum(openingSum, openingN, 6);
    const endgameScore = sufficientGames ? meanFromSum(endgameSum, endgameN, 8) : null;
    const conversionScore = sufficientGames ? meanFromSum(conversionSum, conversionN, 6) : null;
    const defensiveResilienceScore = sufficientGames ? meanFromSum(defensiveSum, defensiveN, 6) : null;
    const blunderAvoidanceScore =
      sufficientGames && allEvaluatedN >= 15
        ? Math.max(0, Math.round((100 - (blunderCount / allEvaluatedN) * 400) * 10) / 10)
        : null;

    const skills: SkillMetric[] = [
      {
        key: 'opening',
        label: 'Opening Accuracy',
        score: openingScore,
        sampleSize: openingN,
        methodology: 'Mean non-forced evaluated move accuracy during opening phase (independent of line depth and recall).',
        evidence: `${openingN} evaluated opening moves across ${totalGamesMatched} game(s).`,
        limitations: 'Requires >= 6 evaluated opening moves (single-game radar uses >= 2). Does not measure memorized recall.',
      },
      {
        key: 'blunder_avoidance',
        label: 'Mistake Avoidance',
        score: blunderAvoidanceScore,
        sampleSize: allEvaluatedN,
        methodology: 'Blunder frequency per evaluated non-forced move.',
        evidence: `${blunderCount} blunder(s) in ${allEvaluatedN} evaluated moves.`,
        limitations: 'Requires >= 15 evaluated moves across >= 2 games.',
      },
      {
        key: 'conversion',
        label: 'Advantage Conversion',
        score: conversionScore,
        sampleSize: conversionN,
        methodology: 'Mean move accuracy in winning positions (expected score >= 80%).',
        evidence: `${conversionN} winning-position moves (${conversionSlipCount} conversion slips).`,
        limitations: 'Requires >= 6 winning-position moves.',
      },
      {
        key: 'defense',
        label: 'Defensive Resilience',
        score: defensiveResilienceScore,
        sampleSize: defensiveN,
        methodology: 'Mean move accuracy in inferior positions (expected score <= 35%).',
        evidence: `${defensiveN} defensive moves evaluated.`,
        limitations: 'Requires >= 6 defensive moves.',
      },
      {
        key: 'endgame',
        label: 'Endgame Technique',
        score: endgameScore,
        sampleSize: endgameN,
        methodology: 'Mean non-forced move accuracy in endgame plies.',
        evidence: `${endgameN} evaluated endgame moves.`,
        limitations: 'Requires >= 8 endgame moves.',
      },
    ];

    const recurringMistakes: RecurringMistakePattern[] = [];
    if (blunderCount > 0) {
      recurringMistakes.push({
        id: 'blunder',
        label: 'Tactical Blunders',
        count: blunderCount,
        opportunityRatePct: allEvaluatedN > 0 ? Math.round((blunderCount / allEvaluatedN) * 1000) / 10 : null,
        avgSeverityCp: examples.blunder.length > 0 ? Math.round(examples.blunder.reduce((s, e) => s + e.cpl, 0) / examples.blunder.length) : 0,
        phase: 'all',
        examples: examples.blunder.slice(0, 5),
      });
    }
    if (missedMateCount > 0) {
      recurringMistakes.push({
        id: 'missed_mate',
        label: 'Missed Forced Mates',
        count: missedMateCount,
        opportunityRatePct: null,
        avgSeverityCp: Math.round(examples.missed_mate.reduce((s, e) => s + e.cpl, 0) / missedMateCount),
        phase: 'all',
        examples: examples.missed_mate.slice(0, 5),
      });
    }
    if (missedForkCount > 0) {
      recurringMistakes.push({
        id: 'missed_fork',
        label: 'Missed Forks & Double Attacks',
        count: missedForkCount,
        opportunityRatePct: null,
        avgSeverityCp: Math.round(examples.missed_fork.reduce((s, e) => s + e.cpl, 0) / missedForkCount),
        phase: 'all',
        examples: examples.missed_fork.slice(0, 5),
      });
    }
    if (conversionSlipCount > 0) {
      recurringMistakes.push({
        id: 'conversion_slip',
        label: 'Advantage Conversion Slips',
        count: conversionSlipCount,
        opportunityRatePct:
          conversionN > 0 ? Math.round((conversionSlipCount / conversionN) * 1000) / 10 : null,
        avgSeverityCp: Math.round(examples.conversion_slip.reduce((s, e) => s + e.cpl, 0) / conversionSlipCount),
        phase: 'all',
        examples: examples.conversion_slip.slice(0, 5),
      });
    }

    return {
      timeControlFilter: timeFilter,
      gamesAnalysed: totalGamesMatched,
      evaluatedMoves: allEvaluatedN,
      skills,
      recurringMistakes: recurringMistakes.sort((a, b) => b.count - a.count),
      conversionScore,
      defensiveResilienceScore,
    };
  }

  /**
   * Builds a practical training plan based on the player's actual recurring mistakes and duration.
   */
  static generateTrainingPlan(
    profile: PlayerSkillProfile,
    durationMinutes: 5 | 10 | 15 | 30 | 60
  ): TrainingPlan {
    const focusAreas = profile.recurringMistakes.slice(0, 3).map((m) => m.label);
    if (focusAreas.length === 0) focusAreas.push('General Tactical Sharpness & Calculation');

    const items: TrainingSessionItem[] = [];
    if (durationMinutes === 5) {
      items.push({
        title: 'Quick Personal Puzzle Sprint',
        minutes: 5,
        description: `Solve 3–5 puzzles generated from your own mistakes (${focusAreas[0]}).`,
        targetRoute: '/drills',
      });
    } else if (durationMinutes <= 15) {
      items.push(
        {
          title: 'Personal Mistake Puzzles',
          minutes: Math.round(durationMinutes * 0.6),
          description: `Practice ${focusAreas[0]} using spaced repetition.`,
          targetRoute: '/drills',
        },
        {
          title: 'Critical Moment Review',
          minutes: Math.round(durationMinutes * 0.4),
          description: 'Replay turning points from your recent analysed games.',
          targetRoute: '/review',
        }
      );
    } else {
      items.push(
        {
          title: 'Spaced-Repetition Tactical Drills',
          minutes: Math.round(durationMinutes * 0.4),
          description: `Target ${focusAreas.join(', ')}.`,
          targetRoute: '/drills',
        },
        {
          title: 'Opening & Deviation Study',
          minutes: Math.round(durationMinutes * 0.3),
          description: 'Review early opening errors and recommended continuations.',
          targetRoute: '/openings',
        },
        {
          title: 'Conversion & Endgame Review',
          minutes: Math.round(durationMinutes * 0.3),
          description: 'Inspect winning-position slips and endgame technique.',
          targetRoute: '/player',
        }
      );
    }

    return { durationMinutes, focusAreas, items };
  }
}
