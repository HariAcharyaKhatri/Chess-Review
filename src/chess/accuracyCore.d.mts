import type {
  AccuracyMode,
  EngineScore,
  GamePhaseMetrics,
  MoveAnalysis,
  PerformanceEstimate,
  TournamentPerformanceResult,
} from '../types/chess';

export declare const ACCURACY_CORE_VERSION: string;
export declare function getAccuracyVersion(mode?: AccuracyMode): string;
export declare function isValidScore(score?: EngineScore | null): score is EngineScore;
export declare function formatPercent(value: number | null | undefined, unavailableLabel?: string): string;
export declare function formatPercentPointsDelta(value: number | null | undefined, unavailableLabel?: string): string;
export declare function formatRatioPercent(
  numerator: number | null | undefined,
  denominator: number | null | undefined,
  unavailableLabel?: string
): string;
export declare function formatAccuracy(value: number | null | undefined, unavailableLabel?: string): string;
export declare function scoreToCentipawns(score: EngineScore): number;
export declare function centipawnsToWinProb(cp: number): number;
export declare function getPlayerWinProbability(score: EngineScore, turn: 'w' | 'b'): number;
export declare function calculateCentipawnLoss(scoreBefore: EngineScore, scoreAfter: EngineScore, turn: 'w' | 'b'): number;
export declare function calculateMoveAccuracy(winProbBefore: number, winProbAfter: number, centipawnLoss?: number): number | null;
export declare function calculateLichessMoveAccuracy(winProbBefore: number, winProbAfter: number): number | null;
export declare function calculateBalancedMoveAccuracy(
  winProbBefore: number,
  winProbAfter: number,
  centipawnLoss?: number,
  evalBefore?: EngineScore | null,
  evalAfter?: EngineScore | null,
  turn?: 'w' | 'b'
): number | null;
export declare function computeSingleMoveAccuracy(
  mode: AccuracyMode,
  params: {
    winProbBefore: number;
    winProbAfter: number;
    centipawnLoss: number;
    evalBefore?: EngineScore | null;
    evalAfter?: EngineScore | null;
    turn?: 'w' | 'b';
    isBest?: boolean;
  }
): number | null;
export declare function calculateAggregateMetrics(
  moveAccuracies: Array<number | null | undefined>,
  centipawnLosses: Array<number | null | undefined>
): { accuracy: number | null; acpl: number | null };
export declare function calculateLichessAggregateMetrics(
  moveAccuracies: Array<number | null | undefined>,
  centipawnLosses: Array<number | null | undefined>,
  winProbsBefore: Array<number | null | undefined>
): { accuracy: number | null; acpl: number | null };
export declare function calculateBalancedAggregateMetrics(
  moveAccuracies: Array<number | null | undefined>,
  centipawnLosses: Array<number | null | undefined>,
  winProbsBefore: Array<number | null | undefined>
): { accuracy: number | null; acpl: number | null };
export declare function aggregateMetricsByMode(
  mode: AccuracyMode,
  moveAccuracies: Array<number | null | undefined>,
  centipawnLosses: Array<number | null | undefined>,
  winProbsBefore?: Array<number | null | undefined>
): { accuracy: number | null; acpl: number | null };
export declare function calculatePerformanceRating(
  accuracy: number | null,
  acpl: number | null,
  opponentElo?: number,
  accuracyMode?: AccuracyMode
): number | null;
export declare function estimatePerformanceRatingDetails(params: {
  accuracy: number | null;
  acpl: number | null;
  opponentElo?: number;
  evaluatedMoveCount: number;
  accuracyMode?: AccuracyMode;
}): PerformanceEstimate;
export declare function calculateTournamentPerformanceRating(
  games: Array<{ opponentRating?: number | null; score: 0 | 0.5 | 1 }>
): TournamentPerformanceResult;
export declare function calculatePhaseMetrics(moves: MoveAnalysis[], mode?: AccuracyMode): GamePhaseMetrics;
