import {
  AccuracyMode,
  ChessPlatform,
  GameMetadata,
  GameResult,
  TimeClass,
} from './chess';

export type DataRetentionMode = 'full' | 'summary_only' | 'temporary';

export interface AnalysisMethodologyVersion {
  engineId: string;
  engineBuild: string;
  nnueNetwork?: string;
  targetDepth: number;
  accuracyVersion: string;
  accuracyMode: AccuracyMode | 'unknown';
  formulaLabel: string;
}

export interface MoveClassificationTotals {
  brilliant: number;
  great: number;
  best: number;
  excellent: number;
  good: number;
  book: number;
  inaccuracy: number;
  mistake: number;
  missed_win: number;
  blunder: number;
  forced: number;
  unevaluated: number;
}

export interface PlayerGamePerformance {
  gameId: string;
  side: 'w' | 'b';
  playerName: string;
  normalizedName: string;
  ratingAtGame?: number;
  ratingBefore?: number;
  ratingAfter?: number;
  ratingDelta?: number;
  opponentName: string;
  opponentRating?: number;
  outcome: 'win' | 'draw' | 'loss' | 'ongoing';
  accuracy: number | null;
  accuracySum: number;
  accuracyStdDev?: number | null;
  acpl: number | null;
  totalCplSum: number;
  medianCpl: number | null;
  cpls: number[];
  bestMoveRate: number | null;
  bestMoveCount: number;
  meaningfulDecisionCount: number;
  evaluatedMoveCount: number;
  forcedCount: number;
  bookCount: number;
  openingAccuracy: number | null;
  openingAccuracySum: number;
  openingEvaluatedCount: number;
  middlegameAccuracy: number | null;
  middlegameAccuracySum: number;
  middlegameEvaluatedCount: number;
  endgameAccuracy: number | null;
  endgameAccuracySum: number;
  endgameEvaluatedCount: number;
  tacticalAccuracy: number | null;
  tacticalOpportunityCount: number;
  tacticalAccuracySum: number;
  attackingAccuracySum?: number;
  attackingMoveCount?: number;
  positionalAccuracySum?: number;
  positionalMoveCount?: number;
  calculationAccuracySum?: number;
  calculationMoveCount?: number;
  conversionScore: number | null;
  winningPositionMovesCount: number;
  winningPositionAccuracySum: number;
  defensiveScore: number | null;
  defensivePositionMovesCount: number;
  defensivePositionAccuracySum: number;
  criticalMistakesCount: number;
  hasClockData: boolean;
  clockMovesCount: number;
  totalThinkTimeSec: number;
  avgThinkTimeSec: number | null;
  timeTroubleMovesCount: number;
  timeTroubleErrorsCount: number;
  classifications: MoveClassificationTotals;
}

export interface GameAnalysisSummary {
  gameId: string;
  sourceGameId?: string;
  platform: ChessPlatform;
  url?: string;
  date: string;
  endTime?: number;
  white: string;
  black: string;
  whitePlayerId?: string;
  blackPlayerId?: string;
  whiteElo?: number;
  blackElo?: number;
  result: GameResult;
  timeClass: TimeClass;
  timeControl?: string;
  timeControlDisplay?: string;
  eco?: string;
  openingName?: string;
  plyCount: number;
  analyzedPlies: number;
  retentionMode: DataRetentionMode;
  hasRawPgn: boolean;
  hasDetailedAnalysis: boolean;
  methodology: AnalysisMethodologyVersion;
  analyzedAt: string;
  summaryUpdatedAt: string;
  whitePerformance: PlayerGamePerformance;
  blackPerformance: PlayerGamePerformance;
}

export interface FormatRatingEntry {
  platform: 'chesscom' | 'lichess' | 'fide';
  format: string;
  label: string;
  currentRating: number | null;
  peakRating?: number | null;
  peakDate?: string;
  lowestObservedRating?: number | null;
  rd?: number | null;
  gamesCount?: number | null;
  wins?: number;
  losses?: number;
  draws?: number;
  sourceType: 'platform_api' | 'game_history' | 'fide_profile';
  updatedAt: string;
}

export interface PlayerRatingSnapshot {
  id: string;
  playerId: string;
  capturedAt: string;
  source: 'platform_api' | 'chess_review_game_sample';
  platform: ChessPlatform | 'fide';
  ratings: Record<string, FormatRatingEntry>;
}

export interface GameIdentity {
  gameId: string;
  platform: ChessPlatform;
  sourceGameId?: string;
  url?: string;
  whitePlayerId?: string;
  blackPlayerId?: string;
  canonicalHash?: string;
}

export interface PlayerIdentity {
  playerId: string;
  canonicalKey: string;
  platform: ChessPlatform | 'fide' | 'local';
  platformAccountId?: string;
  username: string;
  usernameHistory: string[];
  displayName?: string;
  country?: string;
  title?: string;
  federation?: string;
  fideId?: string;
  avatarUrl?: string;
  profileUrl?: string;
  firstRecordedAt: string;
  lastSyncedAt?: string;
  followed?: boolean;
  bookmarked?: boolean;
  linkedPlayerIds?: string[];
  importedGameCount: number;
  analysedGameCount: number;
  summaryCount?: number;
  platformLifetimeStats?: Record<string, { games: number; wins: number; draws: number; losses: number }>;
  currentRatings: Record<string, FormatRatingEntry>;
  latestSnapshotId?: string;
  notes?: string;
}

export type RadarDimensionKey =
  | 'opening'
  | 'middlegame'
  | 'endgame'
  | 'tactical'
  | 'attacking'
  | 'defensive'
  | 'positional'
  | 'conversion'
  | 'consistency'
  | 'calculation'
  | 'time_management'
  | 'mistake_avoidance';

export interface RadarDimensionScore {
  key: RadarDimensionKey;
  label: string;
  score: number | null; // 0-100 or null when unavailable
  sampleSize: number;
  formula: string;
  evidence: string;
  scope: 'single_game' | 'career_profile' | 'batch_profile';
  unavailableReason?: string;
}

export interface CareerOpeningStat {
  eco: string;
  name: string;
  games: number;
  analysedGames: number;
  wins: number;
  draws: number;
  losses: number;
  winRate: number;
  averageAccuracy: number | null;
  averageAcpl: number | null;
}

export interface CareerTimeControlStat {
  timeClass: TimeClass;
  games: number;
  analysedGames: number;
  wins: number;
  draws: number;
  losses: number;
  winRate: number;
  averageAccuracy: number | null;
  averageAcpl: number | null;
}

export interface CareerAggregate {
  playerName: string;
  playerId?: string;
  totalImportedGames: number;
  analysedGames: number;
  summaryOnlyGames: number;
  platformLifetimeGames?: number | null;
  analysisCoveragePct: number | null;
  wins: number;
  draws: number;
  losses: number;
  ongoingGames?: number;
  winRate: number | null;
  whiteRecord: { games: number; analysed: number; wins: number; draws: number; losses: number; winRate: number | null; avgAccuracy: number | null };
  blackRecord: { games: number; analysed: number; wins: number; draws: number; losses: number; winRate: number | null; avgAccuracy: number | null };
  timeControls: CareerTimeControlStat[];
  averageAccuracy: number | null;
  accuracyDistribution: Array<{ label: string; min: number; max: number; count: number }>;
  averageAcpl: number | null;
  medianCpl: number | null;
  bestMoveRate: number | null;
  totalEvaluatedDecisions: number;
  totalForcedMoves: number;
  classifications: MoveClassificationTotals;
  classificationRatesPct: Record<keyof MoveClassificationTotals, number | null>;
  brilliantPer100Decisions: number | null;
  blundersPerGame: number | null;
  mistakesPerGame?: number | null;
  inaccuraciesPerGame?: number | null;
  blundersPer100Decisions: number | null;
  averageGameLengthPlies: number | null;
  longestGame: { gameId: string; title: string; plies: number; date: string } | null;
  shortestGame: { gameId: string; title: string; plies: number; date: string } | null;
  currentStreak: { type: 'win' | 'loss' | 'draw' | 'none'; count: number };
  longestWinStreak: number;
  longestLossStreak: number;
  highestAccuracyGame: { gameId: string; title: string; accuracy: number; date: string } | null;
  lowestAccuracyGame: { gameId: string; title: string; accuracy: number; date: string } | null;
  strongestOpenings: CareerOpeningStat[];
  weakestOpenings: CareerOpeningStat[];
  allOpenings?: CareerOpeningStat[];
  phasePerformance: {
    opening: number | null;
    middlegame: number | null;
    endgame: number | null;
    tactical: number | null;
    conversion: number | null;
    defensive: number | null;
  };
  opponentRatingDistribution: Array<{ band: string; games: number; wins: number; draws: number; losses: number }>;
  bestPerformanceGame: { gameId: string; title: string; accuracy: number; opponentRating?: number; estimatedPerf?: number | null; date: string } | null;
  worstPerformanceGame: { gameId: string; title: string; accuracy: number; opponentRating?: number; date: string } | null;
  monthlyActivity: Array<{ month: string; games: number; wins: number; draws: number; losses: number; avgAccuracy: number | null }>;
  clockSummary: {
    gamesWithClocks: number;
    totalTrackedMinutes: number | null;
    avgThinkTimeSec: number | null;
    timeTroubleErrorRatePct: number | null;
  };
  methodologyBreakdown: Record<string, number>;
  ratingPoints: Array<{ date: string; rating: number; gameId: string; format: TimeClass; platform: ChessPlatform }>;
}

export interface ProfileSnapshot {
  id: string;
  playerId: string;
  createdAt: string;
  label: string;
  reason: 'sync' | 'analysis_session' | 'manual' | 'training_checkpoint';
  gameIdsIncluded: string[];
  analysedCount: number;
  methodologyKey: string;
  aggregate: CareerAggregate;
  radarMetrics: RadarDimensionScore[];
}

export interface SynchronizationCheckpoint {
  playerId: string;
  platform: ChessPlatform;
  username: string;
  lastSyncAt: string;
  newestEndTimeMs?: number;
  totalSyncedGames: number;
  pendingAnalysisIds: string[];
  completedAnalysisIds: string[];
  failedAnalysisIds: string[];
  status: 'idle' | 'running' | 'paused' | 'cancelled' | 'completed' | 'error';
  lastError?: string;
}

export type SyncImportPreset =
  | 'latest_10'
  | 'latest_50'
  | 'latest_100'
  | 'latest_500'
  | 'full_history'
  | 'since_last_sync';

export interface SyncRequestOptions {
  preset: SyncImportPreset;
  dateFrom?: string;
  dateTo?: string;
  timeClasses?: TimeClass[];
  autoAnalyseNewGames?: boolean;
  retentionMode?: DataRetentionMode;
  targetDepth?: number;
}

export interface LiveBoard {
  id: string;
  roundId: string;
  name: string;
  white: string;
  black: string;
  whiteTitle?: string;
  blackTitle?: string;
  whiteFideId?: string;
  blackFideId?: string;
  whiteFed?: string;
  blackFed?: string;
  whiteElo?: number;
  blackElo?: number;
  whiteClockSec?: number;
  blackClockSec?: number;
  fen: string;
  lastMoveUci?: string;
  thinkTimeSec?: number;
  status: GameResult;
  pgn?: string;
  evalCp?: number | null;
  evalMate?: number | null;
  evalDepth?: number;
  analysisStatus: 'idle' | 'analysing' | 'current' | 'behind' | 'unavailable';
}

export interface LiveRound {
  id: string;
  eventId: string;
  name: string;
  slug?: string;
  ongoing?: boolean;
  finished?: boolean;
  startsAt?: number;
  finishedAt?: number;
  url?: string;
  boards: LiveBoard[];
  lastFetchedAt?: string;
}

export interface LiveEvent {
  id: string;
  provider: 'lichess_broadcast' | 'lichess_tv' | 'lichess_game' | 'chesscom_public' | 'custom_pgn_feed' | 'manual_pgn';
  name: string;
  group?: string;
  format?: string;
  timeControl?: string;
  fideTC?: string;
  location?: string;
  playersSummary?: string;
  url?: string;
  standingsUrl?: string;
  websiteUrl?: string;
  tier?: number;
  dates?: number[];
  status: 'active' | 'upcoming' | 'completed';
  activeRoundId?: string;
  rounds: Array<{ id: string; name: string; ongoing?: boolean; finished?: boolean; startsAt?: number; url?: string }>;
  savedAt?: string;
}

export interface StorageUsageSummary {
  gamesCount: number;
  analysisResultsCount: number;
  gameSummariesCount: number;
  summaryOnlyCount: number;
  playerIdentitiesCount: number;
  ratingSnapshotsCount: number;
  profileSnapshotsCount: number;
  liveBroadcastsCount: number;
  estimatedUsageBytes?: number;
  estimatedQuotaBytes?: number;
}

export interface StorageRepository {
  readonly kind: 'indexeddb_local' | 'cloud_sync_stub';
  readonly supportsCrossDeviceSync: boolean;
  listGames(): Promise<GameMetadata[]>;
  listGameSummaries(): Promise<GameAnalysisSummary[]>;
  listPlayers(): Promise<PlayerIdentity[]>;
  exportBackup(): Promise<string>;
}
