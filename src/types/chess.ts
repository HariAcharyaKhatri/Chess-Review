export type ChessPlatform = 'chesscom' | 'lichess' | 'pgn_upload' | 'manual';

export type TimeClass =
  | 'bullet'
  | 'blitz'
  | 'rapid'
  | 'classical'
  | 'daily'
  | 'correspondence'
  | 'unknown';

export type GameResult = '1-0' | '0-1' | '1/2-1/2' | '*';

export interface OpeningMetadataCache {
  openingName: string;
  openingFamily: string;
  variation?: string;
  eco: string;
  matchedPlies: number;
  whiteBookMoves: number;
  blackBookMoves: number;
  firstOutsidePly: number | null;
  firstOutsideMove: string | null;
  firstOutsideSide: 'w' | 'b' | null;
  reentryAtPly: number | null;
  coverageEndReason: 'unlisted-move' | 'coverage-ended' | 'game-ended' | 'custom-start' | 'unavailable';
  membershipByPly: boolean[];
  openingDatabaseVersion: string;
  moveSequenceVersion: string;
  initialFenKey: string;
  plyCount: number;
  updatedAt: string;
}

export interface GameMetadata {
  id: string;
  platform: ChessPlatform;
  url?: string;
  white: string;
  black: string;
  whiteElo?: number;
  blackElo?: number;
  whiteBeforeRating?: number;
  blackBeforeRating?: number;
  whiteRatingDiff?: number;
  blackRatingDiff?: number;
  whiteTitle?: string;
  blackTitle?: string;
  whiteFideId?: string;
  blackFideId?: string;
  whiteUuid?: string;
  blackUuid?: string;
  result: GameResult;
  date: string; // ISO date or YYYY.MM.DD
  event?: string;
  site?: string;
  timeControl?: string;
  timeClass: TimeClass;
  timeControlDisplay?: string;
  timeControlDescription?: string;
  round?: string;
  endTime?: number;
  importedAt?: string;
  sourceGameId?: string;
  eco?: string;
  openingName?: string;
  openingMetadata?: OpeningMetadataCache;
  initialFen?: string;
  pgn: string;
  plyCount: number;
  isPartial?: boolean;
  updatedAt?: string;
}

export type MoveClassification =
  | 'brilliant'
  | 'great'
  | 'best'
  | 'excellent'
  | 'good'
  | 'inaccuracy'
  | 'mistake'
  | 'blunder'
  | 'missed_win'
  | 'forced'
  | 'book'
  | 'unevaluated';

export type EngineVariant = 'auto' | 'lite' | 'full';

export type EngineRuntimeId =
  | 'stockfish-19-lite-single'
  | 'stockfish-19-single'
  | 'stockfish-19-asm'
  | 'stockfish-10';

export type AccuracyMode = 'standard' | 'lichess' | 'balanced';

export type WdlSource = 'stockfish_wdl' | 'maia3_value' | 'terminal' | 'unavailable';

export interface WdlProbability {
  white: number; // 0 to 100
  draw: number;  // 0 to 100
  black: number; // 0 to 100
  source: WdlSource;
  rawPerMille?: [number, number, number]; // [sideWin, draw, sideLoss] out of 1000
}

export interface EngineScore {
  type: 'cp' | 'mate';
  value: number; // centipawns or moves to mate (positive = white advantage)
}

export interface EngineLine {
  multipv: number;
  depth: number;
  score: EngineScore;
  pv: string[];
  pvSan?: string[];
  bestMove: string;
  wdl?: WdlProbability;
}

export interface PositionEvaluation {
  score: EngineScore;
  depth: number;
  seldepth?: number;
  bestMove: string; // UCI format e.g. "e2e4"
  bestMoveSan?: string;
  pv: string[]; // Principal variation UCI moves
  pvSan?: string[];
  topLines?: EngineLine[];
  nodes?: number;
  nps?: number;
  timeMs?: number;
  currmove?: string;
  currmovenumber?: number;
  hashfull?: number;
  wdl?: WdlProbability;
  isTerminal?: boolean;
  evalUnavailable?: boolean;
}

export interface EngineTelemetry {
  depth: number;
  seldepth?: number;
  score: EngineScore;
  nodes: number;
  nps: number;
  timeMs: number;
  pv: string[];
  pvSan?: string[];
  topLines?: EngineLine[];
  bestMove?: string;
  currmove?: string;
  currmovenumber?: number;
  hashfull?: number;
  rawScoreString: string;
  wdl?: WdlProbability;
}

export interface PerformanceEstimate {
  rating: number | null;
  minRating: number | null;
  maxRating: number | null;
  confidence: 'insufficient' | 'low' | 'medium' | 'high';
  label: string;
  isExperimental: boolean;
  sufficientData: boolean;
  evaluatedMoveCount: number;
  method: 'acpl_calibrated_v2' | 'experimental_move_quality_v3' | 'fide_tpr';
  reason?: string;
}

export interface TournamentPerformanceResult {
  tpr: number | null;
  gamesCount: number;
  score: number;
  expectedScore: number | null;
  opponentAvgRating: number | null;
  sufficientData: boolean;
  reason?: string;
}

export type HumanSkillPreset =
  | 'beginner'
  | 'intermediate'
  | 'advanced'
  | 'expert'
  | 'master'
  | 'grandmaster'
  | 'custom';

export interface HumanMoveCandidate {
  uci: string;
  san: string;
  probability: number; // 0 to 1
  percentage: number;  // 0 to 100
  centipawnEval?: number;
  wdl?: WdlProbability;
}

export interface HumanPredictionComparison {
  humanTopMove: string;
  humanTopSan: string;
  engineBestMove: string;
  engineBestSan: string;
  agreesWithEngine: boolean;
  evalDifferenceCp: number | null;
  entropyBits: number;
  moveDiversityLabel: 'Sharp / Forced' | 'Focused' | 'Balanced' | 'Wide / Ambiguous';
  positionComplexity: 'Low' | 'Moderate' | 'High';
  humanMistakeRisk: number; // 0 to 100
}

export interface HumanPredictionResult {
  fen: string;
  turn: 'w' | 'b';
  selfElo: number;
  oppoElo: number;
  clampedSelfElo: number;
  clampedOppoElo: number;
  ratingScaleNote: string;
  modelId: string;
  modelName: string;
  topMoves: HumanMoveCandidate[];
  otherProbability: number;
  humanWdl: WdlProbability;
  inferenceTimeMs: number;
  comparison?: HumanPredictionComparison;
}

export interface MoveAnalysis {
  ply: number;
  turn: 'w' | 'b';
  san: string;
  uci: string;
  fenBefore: string;
  fenAfter: string;
  evalBefore: PositionEvaluation;
  evalAfter: PositionEvaluation;
  playedMoveScore?: EngineScore;
  evaluationSource?: 'root_searchmoves' | 'multipv' | 'post_move' | 'best_move' | 'forced';
  wdlBefore?: WdlProbability;
  wdlAfter?: WdlProbability;
  achievedDepth?: number;
  bestMove: string;
  bestMoveSan: string;
  centipawnLoss: number;
  winProbabilityBefore: number; // 0 to 100
  winProbabilityAfter: number;  // 0 to 100
  accuracy: number | null; // 0 to 100, or null if engine evaluation was unavailable
  isEvaluated?: boolean;
  isForced?: boolean;
  isBook?: boolean;
  classification: MoveClassification;
  commentary: string;
  phase?: 'opening' | 'middlegame' | 'endgame';
  clockSeconds?: number;
  thinkTimeSeconds?: number;
}

export interface PhaseAccuracy {
  whiteAccuracy: number | null;
  blackAccuracy: number | null;
  whiteAcpl: number | null;
  blackAcpl: number | null;
  plies: number;
  whitePlies?: number;
  blackPlies?: number;
}

export interface GamePhaseMetrics {
  opening: PhaseAccuracy;
  middlegame: PhaseAccuracy;
  endgame: PhaseAccuracy;
}

export type ClassificationCounts = Record<Exclude<MoveClassification, 'unevaluated'>, number> & {
  unevaluated?: number;
};

export interface GameAnalysisResult {
  gameId: string;
  analyzedAt: string;
  engineVersion: string;
  engineId?: EngineRuntimeId | string;
  engineBuild?: string;
  nnueNetwork?: string;
  accuracyVersion?: string;
  accuracyMode?: AccuracyMode;
  targetDepth: number;
  achievedDepthAvg?: number;
  hasRealWdl?: boolean;
  isPartialGame?: boolean;
  analyzedPlies?: number;
  whiteAccuracy: number | null;
  blackAccuracy: number | null;
  whiteAcpl: number | null; // Average Centipawn Loss
  blackAcpl: number | null;
  moves: MoveAnalysis[];
  whiteClassifications: ClassificationCounts;
  blackClassifications: ClassificationCounts;
  totalPlies: number;
  whitePerformanceRating?: number | null;
  blackPerformanceRating?: number | null;
  whitePerformanceDetails?: PerformanceEstimate;
  blackPerformanceDetails?: PerformanceEstimate;
  phaseMetrics?: GamePhaseMetrics;
  whiteBestMoveRate?: number | null;
  blackBestMoveRate?: number | null;
  whiteForcedCount?: number;
  blackForcedCount?: number;
  whiteBookCount?: number;
  blackBookCount?: number;
  whiteConversionQuality?: number | null;
  blackConversionQuality?: number | null;
  previousAnalysis?: GameAnalysisResult;
}

export interface AnalysisQueueItem {
  game: GameMetadata;
  status: 'queued' | 'running' | 'paused' | 'completed' | 'failed' | 'cancelled';
  progress: number; // 0 to 100
  currentPly?: number;
  totalPlies?: number;
  error?: string;
  result?: GameAnalysisResult;
  startedAt?: number;
  finishedAt?: number;
}

export type EnginePreset = 'fast' | 'balanced' | 'deep' | 'custom';

export interface EngineSettings {
  preset: EnginePreset;
  depth: number;
  movetimeMs?: number;
  threads: number;
  hashMb: number;
  sessionTimeLimitMinutes: number; // 0 = unlimited
  boardTheme: 'green' | 'blue' | 'brown' | 'slate' | 'tournament' | 'minimal';
  pieceStyle?: 'chessnut' | 'cburnett' | 'merida' | 'fantasy';
  themeMode?: 'dark' | 'light' | 'system';
  showCoordinates?: boolean;
  animationSpeed?: 'fast' | 'normal' | 'none';
  showLegalMoveMarkers?: boolean;
  showLastMoveHighlight?: boolean;
  soundEnabled: boolean;
  engineVariant?: EngineVariant;
  accuracyMode?: AccuracyMode;
  showWdl?: boolean;
  humanPredictionEnabled?: boolean;
  humanSelfElo?: number;
  humanOppoElo?: number;
  showHumanArrow?: boolean;
  autoAnalyze?: boolean;
  multipv?: number;
  retentionMode?: 'full' | 'summary_only' | 'temporary';
  fairPlayUsername?: string;
}

export type EngineInitStage =
  | 'idle'
  | 'checking_cache'
  | 'downloading_wasm'
  | 'initializing_worker'
  | 'loading_nnue'
  | 'ready'
  | 'fallback_asm'
  | 'error';

export interface EngineDownloadProgress {
  stage: EngineInitStage;
  variant: EngineRuntimeId;
  loadedBytes: number;
  totalBytes: number;
  percentage: number | null;
  message: string;
}

export interface EngineDiagnostics {
  engineId: EngineRuntimeId | null;
  engineBuild: string;
  nnueNetwork: string;
  supportsWdl: boolean;
  threads: number;
  hashMb: number;
  wasmSupported: boolean;
  crossOriginIsolated: boolean;
  assetUrl?: string;
  fallbackReason?: string;
  measuredNps?: number;
  lastInitMs?: number;
}

export interface PlayerStats {
  username: string;
  platform: ChessPlatform;
  totalGames: number;
  analyzedGames: number;
  wins: number;
  losses: number;
  draws: number;
  winRate: number;
  averageWhiteAccuracy: number | null;
  averageBlackAccuracy: number | null;
  averageAccuracy: number | null;
  averageAcpl: number | null;
  blundersPerGame: number | null;
  mistakesPerGame: number | null;
  inaccuraciesPerGame: number | null;
  openings: {
    eco: string;
    name: string;
    games: number;
    wins: number;
    losses: number;
    draws: number;
    winRate: number;
    averageAccuracy: number | null;
  }[];
  timeControls: {
    timeClass: TimeClass;
    games: number;
    wins: number;
    losses: number;
    draws: number;
    winRate: number;
    averageAccuracy: number | null;
  }[];
  ratingHistory: {
    date: string;
    rating: number;
    gameId: string;
  }[];
}

export interface ComparisonSample {
  label: string;
  gameCount: number;
  analyzedGames: number;
  dateRange: { from: string; to: string };
  avgAccuracy: number | null;
  avgAcpl: number | null;
  blundersPerGame: number | null;
  mistakesPerGame: number | null;
  inaccuraciesPerGame: number | null;
  winRate: number;
  wins: number;
  losses: number;
  draws: number;
  whiteAccuracy: number | null;
  blackAccuracy: number | null;
}

export type SessionStatus = 'pending' | 'running' | 'paused' | 'stopped' | 'completed' | 'cancelled' | 'error';

export interface ActiveWorkerSnapshot {
  runtimeId?: EngineRuntimeId;
  workerIndex: number;
  gameId: string;
  gameTitle: string;
  attempt: number;
  currentPly: number;
  totalPlies: number;
  positionFen?: string;
  moveSan?: string;
  moveNumber?: number;
  turn?: 'w' | 'b';
  nps?: number;
  depth?: number;
  pv?: string[];
  telemetry?: EngineTelemetry;
}

export interface BatchWorkerStats {
  busyWorkers: number;
  readyWorkers: number;
  targetWorkers: number;
  maxWorkers: number;
  workerReason?: string;
  gamesPerMinute: number | null;
  avgPliesPerSec: number | null;
  estimatedSecondsRemaining?: number | null;
  observedSamples?: number;
  cacheHits?: number;
  cacheMisses?: number;
  activeWorkers: ActiveWorkerSnapshot[];
}

export interface AnalysisSession {
  id: string;
  title: string;
  player?: string;
  focusPlayerId?: string;
  focusPlatform?: ChessPlatform | 'local' | 'mixed';
  selectionRef?: string;
  weightMode?: 'game' | 'decision';
  excludedFromPersonalCount?: number;
  platform: ChessPlatform;
  createdAt: string;
  updatedAt: string;
  status: SessionStatus;
  settings: EngineSettings;
  gameIds: string[];
  games: GameMetadata[];
  completedGameIds: string[];
  failedGameIds?: string[];
  currentGameIndex: number; // 0-based
  currentPly: number;
  totalPliesInCurrentGame: number;
  currentMoveSan?: string;
  currentTurn?: 'w' | 'b';
  currentPositionFen?: string;
  telemetry?: EngineTelemetry;
  workerStats?: BatchWorkerStats;
  runningAverageAccuracy?: number;
  completedResults: Record<string, GameAnalysisResult>;
  gameAccuracies: Record<string, number>;
  error?: string;
  stopAfterCurrent?: boolean;
  engineVariant?: EngineVariant;
  accuracyMode?: AccuracyMode;
}

export interface DeviceCapabilities {
  hardwareConcurrency: number;
  deviceMemoryGb?: number;
  isWasmSupported: boolean;
  storageUsageBytes?: number;
  storageQuotaBytes?: number;
  measuredNps?: number;
  recommendedPreset: EnginePreset;
  recommendedDepth: number;
}

export interface BenchmarkResult {
  date: string;
  positionsAnalyzed: number;
  totalNodes: number;
  elapsedMs: number;
  measuredNps: number;
  depth: number;
  deviceCores: number;
  deviceMemoryGb?: number;
}

