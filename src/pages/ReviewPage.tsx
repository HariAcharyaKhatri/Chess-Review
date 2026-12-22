import { CoachCard } from "../coach/CoachCard";
import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { useSearchParams, useNavigate, Link } from 'react-router-dom';
import { Square } from 'chess.js';
import {
  GameMetadata,
  GameAnalysisResult,
  MoveAnalysis,
  PositionEvaluation,
  EngineTelemetry,
  MoveClassification,
  EngineDownloadProgress,
  HumanPredictionResult,
  WdlProbability,
} from '../types/chess';
import { storageService, isLegacyOrOutdatedAnalysis } from '../storage/indexedDb';
import { ReviewPipeline } from '../analysis/reviewPipeline';
import { PgnParser } from '../chess/pgnParser';
import {
  getMoveDisplayMeta,
  resolveGameInitialFen,
  STANDARD_START_FEN,
} from '../chess/fenUtils';
import { IncompatibleGameUpdateError, validateOngoingGameUpdate } from '../chess/gameCompatibility';
import { ChessBoard, AnnotationColor, ManualArrow, ManualHighlight } from '../components/ChessBoard/ChessBoard';
import { ChessPiece, PieceType } from '../components/ChessBoard/ChessPieces';
import { BoardThemeId, saveAppearancePreferences } from '../utils/appearancePreferences';
import { EvaluationBar } from '../components/EvaluationBar/EvaluationBar';
import { WdlBar } from '../components/WdlBar/WdlBar';
import { HumanPredictionPanel } from '../components/HumanPrediction/HumanPredictionPanel';
import { MoveList } from '../components/MoveList/MoveList';
import { AnalysisGraph } from '../components/AnalysisGraph/AnalysisGraph';
import { AccuracyCard } from '../components/AccuracyCard/AccuracyCard';
import { AnalysisControls } from '../components/AnalysisControls/AnalysisControls';
import { TurningPointsPanel } from '../components/Review/TurningPointsPanel';
import { ComparisonViewMode } from '../components/Review/MoveComparison';
import { analyzeTurningPoints, TurningPointItem } from '../chess/turningPointSelector';
import { MistakeTrainerModal } from '../components/MistakeTrainer/MistakeTrainerModal';
import { ImprovementPlanModal } from '../components/ImprovementPlan/ImprovementPlanModal';
import {
  analyzeOpening,
  formatPlayedMoveNotation,
  getOpeningDatabaseMetadata,
  getOpeningGuidance,
  OpeningAnalysisResult,
} from '../chess/openings';
import { ImprovementService, PersonalizedImprovementPlan } from '../services/improvementService';
import { CoachLevel } from '../services/coachService';
import { PlayerSummaryService } from '../services/playerSummaryService';
import { RadarMetricsService } from '../services/radarMetricsService';
import { RadarChart } from '../components/RadarChart/RadarChart';
import { buildDrillsRoute, buildPlayerRoute, buildReviewRoute } from '../utils/routes';
import { soundService } from '../services/soundService';
import { PositionService } from '../chess/positionService';
import { AccuracyService } from '../chess/accuracy';
import { ClassificationService } from '../chess/classification';
import { engineClient } from '../engine/engineClient';
import { UciParser } from '../engine/uciParser';
import { maiaHumanService, MaiaProgress } from '../human/maiaService';
import {
  Download,
  FileJson,
  ArrowLeft,
  Swords,
  BookOpen,
  Target,
  Award,
  ListFilter,
  BarChart2,
  Lightbulb,
  ChevronRight,
  RotateCcw,
  Eye,
  EyeOff,
  Volume2,
  VolumeX,
  Copy,
  Check,
  FileCode,
  Cpu,
  RefreshCw,
  Undo2,
  Play,
  GitBranch,
  Loader2,
  Square as StopIcon,
  Sparkles,
  Pencil,
  Eraser,
  ChevronsLeft,
  ChevronLeft,
  ChevronsRight,
  Brain,
  AlertTriangle,
  GitCompare,
} from 'lucide-react';

type ReviewTab = 'insight' | 'human' | 'moves' | 'report' | 'opening' | 'drills';

interface VariationMove {
  ply: number;
  turn: 'w' | 'b';
  san: string;
  uci: string;
  fenBefore: string;
  fenAfter: string;
  evalBefore?: PositionEvaluation;
  evalAfter?: PositionEvaluation;
  bestMove?: string;
  bestMoveSan?: string;
  centipawnLoss?: number;
  winProbabilityBefore?: number;
  winProbabilityAfter?: number;
  accuracy?: number | null;
  classification?: MoveClassification;
  commentary?: string;
  phase?: 'opening' | 'middlegame' | 'endgame';
  isAnalyzing: boolean;
}

export const ReviewPage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();

  const [games, setGames] = useState<GameMetadata[]>([]);
  const [activeGame, setActiveGame] = useState<GameMetadata | null>(null);
  const [notFoundGameId, setNotFoundGameId] = useState<string | null>(null);
  const [analysisResult, setAnalysisResult] = useState<GameAnalysisResult | null>(null);
  const [currentPly, setCurrentPly] = useState(0);
  const [orientation, setOrientation] = useState<'white' | 'black'>('white');
  const [boardTheme, setBoardTheme] = useState<BoardThemeId>('green');
  const [showArrows, setShowArrows] = useState(true);
  const [showErrorArrow, setShowErrorArrow] = useState(true);
  const [showTheoryArrow, setShowTheoryArrow] = useState(true);
  const [showHumanArrow, setShowHumanArrow] = useState(true);
  const [showWdlBar, setShowWdlBar] = useState(true);
  const [boardToolsOpen, setBoardToolsOpen] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [isFenCopied, setIsFenCopied] = useState(false);
  const [isPgnCopied, setIsPgnCopied] = useState(false);

  // Engine download / initialization progress
  const [engineProgress, setEngineProgress] = useState<EngineDownloadProgress>(() => engineClient.getProgress());

  // Legacy & Ongoing (*) PGN workflow states
  const [viewingOriginalLegacy, setViewingOriginalLegacy] = useState(false);
  const [showCompareLegacy, setShowCompareLegacy] = useState(false);
  const [isUpdatePgnOpen, setIsUpdatePgnOpen] = useState(false);
  const [updatePgnText, setUpdatePgnText] = useState('');
  const [updatePgnError, setUpdatePgnError] = useState<string | null>(null);
  const [updatePgnCompatibilityReasons, setUpdatePgnCompatibilityReasons] = useState<string[]>([]);
  const [updatePgnCanImportSeparate, setUpdatePgnCanImportSeparate] = useState(false);

  // Lazy Maia-3 Human Move Prediction states
  const [humanEnabled, setHumanEnabled] = useState(false);
  const humanOptedOutRef = useRef(false);
  const [humanSelfElo, setHumanSelfElo] = useState(1500);
  const [humanOppoElo, setHumanOppoElo] = useState(1500);
  const [humanPrediction, setHumanPrediction] = useState<HumanPredictionResult | null>(null);
  const [isHumanPredicting, setIsHumanPredicting] = useState(false);
  const [humanError, setHumanError] = useState<string | null>(null);
  const [maiaProgress, setMaiaProgress] = useState<MaiaProgress>(() => maiaHumanService.getProgress());

  // Manual board annotations (per-position storage)
  const [annotationMode, setAnnotationMode] = useState(false);
  const [annotationColor, setAnnotationColor] = useState<AnnotationColor>('green');
  const [manualAnnotations, setManualAnnotations] = useState<
    Record<string, { arrows: ManualArrow[]; highlights: ManualHighlight[] }>
  >({});

  // Interactive Opening Theory replay directly on main board
  const [theoryReplayPly, setTheoryReplayPly] = useState<number | null>(null);
  const [isTheoryAutoPlaying, setIsTheoryAutoPlaying] = useState(false);

  // Interactive Mistake Drill directly on main board
  const [activeDrillIndex, setActiveDrillIndex] = useState<number | null>(null);
  const [drillFen, setDrillFen] = useState<string>('');
  const [drillFeedback, setDrillFeedback] = useState<{ isCorrect: boolean; text: string } | null>(null);

  // In-page Full Game Review runner (Chess.com / Chessis style)
  const [reviewDepth, setReviewDepth] = useState<number>(12);
  const [isRunningFullReview, setIsRunningFullReview] = useState<boolean>(false);
  const [fullReviewProgress, setFullReviewProgress] = useState<{
    ply: number;
    total: number;
    san: string;
    moveNumber?: number;
    turn?: 'w' | 'b';
    score?: string;
  } | null>(null);
  const [fullReviewError, setFullReviewError] = useState<string | null>(null);
  const fullReviewAbortRef = useRef<AbortController | null>(null);

  // Interactive Variation / "What-If" Explore Mode
  const [branchBasePly, setBranchBasePly] = useState<number | null>(null);
  const [variationMoves, setVariationMoves] = useState<VariationMove[]>([]);
  const [variationIndex, setVariationIndex] = useState<number>(-1);

  // Live Stockfish Multi-PV Analysis Engine state
  const [liveEngineEnabled, setLiveEngineEnabled] = useState<boolean>(false);
  const [isLiveSearching, setIsLiveSearching] = useState<boolean>(false);
  const [liveTelemetry, setLiveTelemetry] = useState<EngineTelemetry | null>(null);
  const [liveError, setLiveError] = useState<string | null>(null);

  // Phase 6 & Phase 10: Intelligent Coach & Turning Points Comparison
  const [coachLevel, setCoachLevel] = useState<CoachLevel>('intermediate');
  const [selectedTurningPointPly, setSelectedTurningPointPly] = useState<number | null>(null);
  const [comparisonMode, setComparisonMode] = useState<ComparisonViewMode>('before');
  const [isTurningPointBranch, setIsTurningPointBranch] = useState<boolean>(false);
  const explicitNavRef = useRef<boolean>(false);

  const liveEvalCacheRef = useRef<Map<string, PositionEvaluation>>(new Map());
  const liveAbortRef = useRef<AbortController | null>(null);
  const searchGenRef = useRef<number>(0);
  const autoReviewTriggeredRef = useRef<string | null>(null);

  // Active tab in review panel
  const [activeTab, setActiveTab] = useState<ReviewTab>('insight');
  const [reviewRadarView, setReviewRadarView] = useState<'both' | 'white' | 'black'>('both');

  // Modals state
  const [isMistakeTrainerOpen, setIsMistakeTrainerOpen] = useState(false);
  const [isImprovementPlanOpen, setIsImprovementPlanOpen] = useState(false);

  // Derived analysis features
  const [openingAnalysis, setOpeningAnalysis] = useState<OpeningAnalysisResult | undefined>();
  const [improvementPlan, setImprovementPlan] = useState<PersonalizedImprovementPlan | undefined>();

  const clearVariation = useCallback(() => {
    setBranchBasePly(null);
    setVariationMoves([]);
    setVariationIndex(-1);
    setTheoryReplayPly(null);
    setIsTheoryAutoPlaying(false);
    setActiveDrillIndex(null);
    setDrillFeedback(null);
    setLiveTelemetry(null);
    setLiveError(null);
  }, []);

  useEffect(() => {
    loadGamesAndSettings();
  }, [searchParams]);

  // Cleanup active searches & subscribe to engine / Maia-3 progress
  useEffect(() => {
    const unsubEngine = engineClient.onProgress(setEngineProgress);
    const unsubMaia = maiaHumanService.onProgress(setMaiaProgress);
    return () => {
      unsubEngine();
      unsubMaia();
      if (liveAbortRef.current) liveAbortRef.current.abort();
      if (fullReviewAbortRef.current) fullReviewAbortRef.current.abort();
    };
  }, []);

  const seedCacheFromResult = (res?: GameAnalysisResult | null) => {
    liveEvalCacheRef.current.clear();
    if (res) {
      res.moves.forEach((m) => {
        liveEvalCacheRef.current.set(m.fenBefore, m.evalBefore);
        liveEvalCacheRef.current.set(m.fenAfter, m.evalAfter);
      });
    }
  };

  const loadGamesAndSettings = async () => {
    const loadedGames = await storageService.getAllGames();
    const settings = await storageService.getSettings();
    setBoardTheme(settings.boardTheme || 'green');
    setReviewDepth(settings.depth || 12);
    setShowWdlBar(settings.showWdl !== false);
    setShowHumanArrow(settings.showHumanArrow !== false);
    setHumanSelfElo(settings.humanSelfElo ?? 1500);
    setHumanOppoElo(settings.humanOppoElo ?? 1500);
    setGames(loadedGames);

    const paramGameId = searchParams.get('gameId');
    const paramSessionId = searchParams.get('sessionId');

    let targetGame = paramGameId ? loadedGames.find((g) => g.id === paramGameId) : undefined;
    if (!targetGame && paramSessionId) {
      const session = await storageService.getSession(paramSessionId);
      if (session && session.games.length > 0) {
        targetGame = paramGameId
          ? session.games.find((g) => g.id === paramGameId)
          : session.games[0];
      }
    }

    // Never silently fall back to an unrelated game when an explicit gameId was requested
    if (paramGameId && !targetGame) {
      setActiveGame(null);
      setNotFoundGameId(paramGameId);
      return;
    }

    setNotFoundGameId(null);
    if (!targetGame && !paramGameId && loadedGames.length > 0) {
      targetGame = loadedGames[0];
    }

    if (targetGame) {
      setActiveGame(targetGame);
      const res = await storageService.getAnalysisResult(targetGame.id);
      setAnalysisResult(res || null);
      clearVariation();
      setFullReviewError(null);
      setLiveEngineEnabled(!res);
      seedCacheFromResult(res);

      let resolvedPly = 0;
      let resolvedTpPly: number | null = null;
      const paramPlyRaw = searchParams.get('ply');
      const sourceParam = searchParams.get('source');
      const tabParam = searchParams.get('tab');
      const hasExplicitTarget =
        paramPlyRaw !== null ||
        sourceParam === 'drill' ||
        sourceParam === 'skill' ||
        sourceParam === 'theory' ||
        tabParam === 'opening';

      try {
        const parsed = PgnParser.parseGame(targetGame.pgn);
        const sanList = parsed.moves.map((m) => m.san);
        setOpeningAnalysis(analyzeOpening(sanList));

        if (paramPlyRaw !== null) {
          const parsedPly = parseInt(paramPlyRaw, 10);
          if (Number.isFinite(parsedPly)) {
            resolvedPly = Math.max(0, Math.min(parsed.moves.length, parsedPly));
          }
        }
        if (hasExplicitTarget) {
          explicitNavRef.current = true;
          if (res && res.moves.length > 0) {
            const tpData = analyzeTurningPoints(targetGame, res, coachLevel);
            const matchedTp =
              tpData.allMistakes.find((m) => m.preMovePly === resolvedPly || m.ply === resolvedPly) ||
              tpData.featured[0] ||
              null;
            resolvedTpPly = matchedTp ? matchedTp.ply : null;
          }
        } else if (res && res.moves.length > 0) {
          const tpData = analyzeTurningPoints(targetGame, res, coachLevel);
          if (tpData.featured.length > 0) {
            resolvedTpPly = tpData.featured[0].ply;
            resolvedPly = tpData.featured[0].preMovePly;
          }
          explicitNavRef.current = false;
        }

        if (sourceParam === 'drill' && parsed.moves[resolvedPly]) {
          setOrientation(parsed.moves[resolvedPly].turn === 'b' ? 'black' : 'white');
        } else if (targetGame.black.toLowerCase().includes('hero')) {
          setOrientation('black');
        }
      } catch {
        setOpeningAnalysis(undefined);
      }

      setSelectedTurningPointPly(resolvedTpPly);
      setComparisonMode(hasExplicitTarget ? 'played' : 'before');
      setIsTurningPointBranch(false);
      setCurrentPly(resolvedPly);

      if (res) {
        setImprovementPlan(ImprovementService.generatePlan(targetGame, res));
      } else {
        setImprovementPlan(undefined);
      }

      const wantsAutoReview = searchParams.get('autoReview') === '1';
      const wantsForceReanalyse = searchParams.get('forceReanalyse') === '1';
      const triggerKey = `${targetGame.id}:${wantsForceReanalyse ? 'force' : 'auto'}`;

      if (
        (wantsForceReanalyse || (wantsAutoReview && !res)) &&
        autoReviewTriggeredRef.current !== triggerKey
      ) {
        const depthParam = parseInt(searchParams.get('depth') || '', 10);
        const targetDepth =
          Number.isFinite(depthParam) && depthParam >= 6 && depthParam <= 22
            ? depthParam
            : settings.depth || 12;
        setReviewDepth(targetDepth);
        autoReviewTriggeredRef.current = triggerKey;
        // Start directly after game metadata, settings, and PGN are loaded (no setTimeout/setSearchParams race)
        void handleRunInPageReview(wantsForceReanalyse, targetGame, targetDepth);
      }
    }
  };

  const handleSelectGame = async (gameId: string) => {
    const target = games.find((g) => g.id === gameId);
    if (target) {
      if (fullReviewAbortRef.current) fullReviewAbortRef.current.abort();
      setIsRunningFullReview(false);
      setActiveGame(target);
      setSearchParams({ gameId });
      const res = await storageService.getAnalysisResult(target.id);
      setAnalysisResult(res || null);
      clearVariation();
      setIsTurningPointBranch(false);
      setComparisonMode('before');
      explicitNavRef.current = false;
      setFullReviewError(null);
      setLiveEngineEnabled(!res);
      seedCacheFromResult(res);

      let nextPly = 0;
      let nextTpPly: number | null = null;
      if (res && res.moves.length > 0) {
        const tpData = analyzeTurningPoints(target, res, coachLevel);
        if (tpData.featured.length > 0) {
          nextTpPly = tpData.featured[0].ply;
          nextPly = tpData.featured[0].preMovePly;
        }
      }
      setSelectedTurningPointPly(nextTpPly);
      setCurrentPly(nextPly);

      try {
        const parsed = PgnParser.parseGame(target.pgn);
        const sanList = parsed.moves.map((m) => m.san);
        setOpeningAnalysis(analyzeOpening(sanList));
      } catch {
        setOpeningAnalysis(undefined);
      }

      if (res) {
        setImprovementPlan(ImprovementService.generatePlan(target, res));
      } else {
        setImprovementPlan(undefined);
      }
    }
  };

  const parsedGameResult = useMemo(() => {
    if (!activeGame) {
      return {
        moves: [] as ReturnType<typeof PgnParser.parseGame>['moves'],
        initialFen: STANDARD_START_FEN,
        isCustomStart: false,
        fenError: null as string | null,
      };
    }
    try {
      const parsed = PgnParser.parseGame(activeGame.pgn, activeGame.id);
      const resolved = resolveGameInitialFen(activeGame, parsed.moves);
      return {
        moves: parsed.moves,
        initialFen: resolved.fen,
        isCustomStart: resolved.isCustomStart,
        fenError: resolved.error || null,
      };
    } catch (err: any) {
      const resolved = resolveGameInitialFen(activeGame);
      return {
        moves: [] as ReturnType<typeof PgnParser.parseGame>['moves'],
        initialFen: resolved.fen,
        isCustomStart: resolved.isCustomStart,
        fenError:
          resolved.error || err?.message || 'Saved game contains an invalid or corrupted starting FEN.',
      };
    }
  }, [activeGame]);

  const parsedMainlineMoves = parsedGameResult.moves;
  const gameInitialFen = parsedGameResult.initialFen;
  const gameFenError = parsedGameResult.fenError;

  const activeAnalysisResult =
    viewingOriginalLegacy && analysisResult?.previousAnalysis
      ? analysisResult.previousAnalysis
      : analysisResult;

  const totalMainlinePlies = activeAnalysisResult ? activeAnalysisResult.moves.length : parsedMainlineMoves.length;
  const isExploring = variationIndex >= 0 && variationIndex < variationMoves.length;
  const activeVarMove = isExploring ? variationMoves[variationIndex] : undefined;
  const theoryMovesList = useMemo(
    () => (openingAnalysis ? openingAnalysis.opening.moves.split(' ').filter(Boolean) : []),
    [openingAnalysis]
  );
  const isTheoryMode = theoryReplayPly !== null && theoryMovesList.length > 0;
  const activeDrill =
    activeDrillIndex !== null && improvementPlan?.practicePositions[activeDrillIndex]
      ? improvementPlan.practicePositions[activeDrillIndex]
      : null;

  // Theory auto-play effect
  useEffect(() => {
    if (!isTheoryAutoPlaying || !isTheoryMode) return;
    const timer = setInterval(() => {
      setTheoryReplayPly((prev) => {
        if (prev === null || prev >= theoryMovesList.length) {
          setIsTheoryAutoPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [isTheoryAutoPlaying, isTheoryMode, theoryMovesList.length]);

  // Phase 10: Deterministic Turning Points & Selected Mistake Memo (before board overlays)
  const turningPointsAnalysis = useMemo(() => {
    if (!activeGame) {
      return analyzeTurningPoints(
        {
          id: '',
          platform: 'manual',
          white: 'White',
          black: 'Black',
          result: '*',
          date: '',
          timeClass: 'unknown',
          pgn: '',
          plyCount: 0,
        },
        null,
        coachLevel
      );
    }
    return analyzeTurningPoints(activeGame, activeAnalysisResult, coachLevel);
  }, [activeGame, activeAnalysisResult, coachLevel]);

  const selectedTurningPoint = useMemo(() => {
    if (!turningPointsAnalysis.summary.hasMajorTurningPoints) return null;
    if (selectedTurningPointPly !== null) {
      const match = turningPointsAnalysis.allMistakes.find(
        (m) => m.ply === selectedTurningPointPly
      );
      if (match) return match;
    }
    return turningPointsAnalysis.featured[0] || null;
  }, [turningPointsAnalysis, selectedTurningPointPly]);

  // Reconstruct current FEN, activeMove, lastMove, bestMove, theoryMove, and badge
  let currentFen = gameInitialFen;
  let activeMove: MoveAnalysis | undefined;
  let lastMove: { from: string; to: string } | undefined;
  let bestMove: string | undefined;
  let theoryArrowUci: string | undefined;
  let activeMoveBadge: { square: string; classification: MoveClassification } | undefined;
  let currentScoreForBar = undefined as any;
  let currentWdlForBar: WdlProbability | undefined = undefined;
  let currentEngineEvalForHuman: PositionEvaluation | undefined = undefined;

  if (activeDrill) {
    currentFen = drillFen || activeDrill.fenBefore;
    bestMove = drillFeedback?.isCorrect ? activeDrill.bestMoveUci : undefined;
  } else if (isTheoryMode && theoryReplayPly !== null) {
    const subMoves = theoryMovesList.slice(0, theoryReplayPly);
    currentFen = PositionService.getFenFromSanMoves(subMoves);
    if (theoryReplayPly > 0) {
      const prevFen = PositionService.getFenFromSanMoves(theoryMovesList.slice(0, theoryReplayPly - 1));
      const uci = PositionService.sanToUci(prevFen, theoryMovesList[theoryReplayPly - 1]);
      if (uci && uci.length >= 4) {
        lastMove = { from: uci.substring(0, 2), to: uci.substring(2, 4) };
      }
    }
    if (theoryReplayPly < theoryMovesList.length) {
      theoryArrowUci = PositionService.sanToUci(currentFen, theoryMovesList[theoryReplayPly]) || undefined;
    }
    const cachedEval = liveEvalCacheRef.current.get(currentFen);
    bestMove = liveTelemetry?.bestMove || cachedEval?.bestMove;
    currentScoreForBar = liveTelemetry?.score || cachedEval?.score;
    currentWdlForBar = liveTelemetry?.wdl || cachedEval?.wdl;
    currentEngineEvalForHuman = cachedEval;
  } else if (isExploring && activeVarMove) {
    currentFen = activeVarMove.fenAfter;
    lastMove = {
      from: activeVarMove.uci.substring(0, 2),
      to: activeVarMove.uci.substring(2, 4),
    };
    bestMove = liveTelemetry?.bestMove || activeVarMove.evalAfter?.bestMove;
    currentScoreForBar =
      liveTelemetry?.score ||
      activeVarMove.evalAfter?.score ||
      (isTurningPointBranch ? selectedTurningPoint?.evalBefore : undefined);
    currentWdlForBar =
      liveTelemetry?.wdl ||
      activeVarMove.evalAfter?.wdl ||
      (isTurningPointBranch && selectedTurningPoint?.wdlBefore?.source !== 'unavailable'
        ? selectedTurningPoint?.wdlBefore || undefined
        : undefined);
    currentEngineEvalForHuman = activeVarMove.evalAfter;

    if (activeVarMove.classification) {
      activeMoveBadge = {
        square: activeVarMove.uci.substring(2, 4),
        classification: activeVarMove.classification,
      };
      if (activeVarMove.evalBefore && activeVarMove.evalAfter) {
        activeMove = {
          ply: activeVarMove.ply,
          turn: activeVarMove.turn,
          san: activeVarMove.san,
          uci: activeVarMove.uci,
          fenBefore: activeVarMove.fenBefore,
          fenAfter: activeVarMove.fenAfter,
          evalBefore: activeVarMove.evalBefore,
          evalAfter: activeVarMove.evalAfter,
          bestMove: activeVarMove.bestMove || '',
          bestMoveSan: activeVarMove.bestMoveSan || '',
          centipawnLoss: activeVarMove.centipawnLoss ?? 0,
          winProbabilityBefore: activeVarMove.winProbabilityBefore ?? 50,
          winProbabilityAfter: activeVarMove.winProbabilityAfter ?? 50,
          accuracy: activeVarMove.accuracy ?? null,
          classification: activeVarMove.classification,
          commentary: activeVarMove.commentary || '',
          phase: activeVarMove.phase,
        };
      }
    }
  } else if (activeAnalysisResult && activeAnalysisResult.moves.length > 0) {
    if (currentPly > 0 && currentPly <= activeAnalysisResult.moves.length) {
      activeMove = activeAnalysisResult.moves[currentPly - 1];
      currentFen = activeMove.fenAfter;
      lastMove = {
        from: activeMove.uci.substring(0, 2),
        to: activeMove.uci.substring(2, 4),
      };
      bestMove = liveTelemetry?.bestMove || activeMove.evalAfter.bestMove;
      currentScoreForBar = liveTelemetry?.score || activeMove.evalAfter.score;
      currentWdlForBar = liveTelemetry?.wdl || activeMove.wdlAfter || activeMove.evalAfter.wdl;
      currentEngineEvalForHuman = activeMove.evalAfter;
      activeMoveBadge = {
        square: activeMove.uci.substring(2, 4),
        classification: activeMove.classification,
      };
    } else if (currentPly === 0 && activeAnalysisResult.moves[0]) {
      currentFen = activeAnalysisResult.moves[0].fenBefore;
      bestMove = liveTelemetry?.bestMove || activeAnalysisResult.moves[0].evalBefore.bestMove;
      currentScoreForBar = liveTelemetry?.score || activeAnalysisResult.moves[0].evalBefore.score;
      currentWdlForBar =
        liveTelemetry?.wdl ||
        activeAnalysisResult.moves[0].wdlBefore ||
        activeAnalysisResult.moves[0].evalBefore.wdl;
      currentEngineEvalForHuman = activeAnalysisResult.moves[0].evalBefore;
    }
  } else if (parsedMainlineMoves.length > 0) {
    if (currentPly > 0 && currentPly <= parsedMainlineMoves.length) {
      const m = parsedMainlineMoves[currentPly - 1];
      currentFen = m.fenAfter;
      lastMove = { from: m.uci.substring(0, 2), to: m.uci.substring(2, 4) };
    } else if (parsedMainlineMoves[0]) {
      currentFen = parsedMainlineMoves[0].fenBefore;
    }
    const cachedEval = liveEvalCacheRef.current.get(currentFen);
    bestMove = liveTelemetry?.bestMove || cachedEval?.bestMove;
    currentScoreForBar = liveTelemetry?.score || cachedEval?.score;
    currentWdlForBar = liveTelemetry?.wdl || cachedEval?.wdl;
    currentEngineEvalForHuman = cachedEval;
  }

  // Phase 10: Derived Comparison Mode & Pre-Move / Better-Move Overlays
  const derivedComparisonMode: ComparisonViewMode =
    isExploring && isTurningPointBranch
      ? 'better'
      : selectedTurningPoint && currentPly === selectedTurningPoint.preMovePly
      ? 'before'
      : 'played';

  const isViewingTpPreMove =
    activeTab === 'insight' &&
    !isExploring &&
    !isTheoryMode &&
    !activeDrill &&
    selectedTurningPoint !== null &&
    currentPly === selectedTurningPoint.preMovePly;

  let comparisonPlayedErrorUci: string | undefined;
  let comparisonCorrectMoveSquares: { from: string; to: string } | undefined;

  if (isViewingTpPreMove && selectedTurningPoint) {
    bestMove = liveTelemetry?.bestMove || selectedTurningPoint.bestUci;
    comparisonPlayedErrorUci = selectedTurningPoint.playedUci;
    currentScoreForBar = liveTelemetry?.score || selectedTurningPoint.evalBefore;
    if (selectedTurningPoint.wdlBefore && selectedTurningPoint.wdlBefore.source !== 'unavailable') {
      currentWdlForBar = selectedTurningPoint.wdlBefore;
    }
    if (activeAnalysisResult && selectedTurningPoint.ply > 0) {
      const upcomingMoveObj = activeAnalysisResult.moves[selectedTurningPoint.ply - 1];
      if (upcomingMoveObj) {
        currentEngineEvalForHuman = upcomingMoveObj.evalBefore;
      }
    }
  } else if (
    activeTab === 'insight' &&
    isExploring &&
    isTurningPointBranch &&
    activeVarMove &&
    activeVarMove.uci.length >= 4
  ) {
    comparisonCorrectMoveSquares = {
      from: activeVarMove.uci.slice(0, 2),
      to: activeVarMove.uci.slice(2, 4),
    };
    const nextBetterStep = variationMoves[variationIndex + 1];
    bestMove = liveTelemetry?.bestMove || nextBetterStep?.uci;
  }

  const materialBalance = useMemo(() => PositionService.getMaterialBalance(currentFen), [currentFen]);
  const sideToMove = currentFen.split(' ')[1] as 'w' | 'b';

  const priorFensForHuman = useMemo(() => {
    const out: string[] = [];
    const basePly = isExploring && branchBasePly !== null ? branchBasePly : currentPly;
    if (parsedMainlineMoves.length > 0) {
      const start = Math.max(0, basePly - 7);
      for (let i = start; i < Math.min(basePly, parsedMainlineMoves.length); i++) {
        out.push(parsedMainlineMoves[i].fenBefore);
      }
    }
    if (isExploring && variationMoves.length > 0) {
      for (let i = 0; i < Math.min(variationIndex + 1, variationMoves.length); i++) {
        out.push(variationMoves[i].fenBefore);
      }
    }
    return out.slice(-7);
  }, [parsedMainlineMoves, currentPly, isExploring, branchBasePly, variationMoves, variationIndex]);

  const classifyVariationMove = useCallback(
    (varMove: VariationMove, evalBefore: PositionEvaluation, evalAfter: PositionEvaluation): VariationMove => {
      const gameStatus = PositionService.getGameStatus(varMove.fenAfter);
      const allLegalMoves = PositionService.getAllLegalMoves(varMove.fenBefore);
      const isForced = allLegalMoves.length === 1;

      const bestMoveUci = evalBefore.bestMove || '';
      const bestMoveSan = bestMoveUci
        ? PositionService.uciToSan(varMove.fenBefore, bestMoveUci) || bestMoveUci
        : '';

      if (gameStatus.isOver && gameStatus.reason === 'checkmate') {
        const mateScore =
          varMove.turn === 'w'
            ? { type: 'mate' as const, value: 1 }
            : { type: 'mate' as const, value: -1 };
        return {
          ...varMove,
          evalBefore,
          evalAfter: { ...evalAfter, score: mateScore },
          bestMove: bestMoveUci || varMove.uci,
          bestMoveSan: bestMoveSan || varMove.san,
          centipawnLoss: 0,
          winProbabilityBefore: AccuracyService.getPlayerWinProbability(evalBefore.score, varMove.turn),
          winProbabilityAfter: 100,
          accuracy: 100,
          classification: 'best',
          commentary: `Checkmate! ${varMove.san} wins the game immediately.`,
          isAnalyzing: false,
        };
      }

      const isBestMove =
        Boolean(varMove.uci && bestMoveUci && varMove.uci.toLowerCase() === bestMoveUci.toLowerCase()) ||
        Boolean(bestMoveSan && varMove.san === bestMoveSan);

      const winProbBefore = AccuracyService.getPlayerWinProbability(evalBefore.score, varMove.turn);
      let winProbAfter = AccuracyService.getPlayerWinProbability(evalAfter.score, varMove.turn);
      let cpl = AccuracyService.calculateCentipawnLoss(evalBefore.score, evalAfter.score, varMove.turn);

      let moveAccuracy: number | null = null;
      if (isBestMove || isForced) {
        cpl = 0;
        moveAccuracy = 100;
        winProbAfter = Math.max(winProbBefore, winProbAfter);
      } else if (
        AccuracyService.isValidScore(evalBefore?.score) &&
        AccuracyService.isValidScore(evalAfter?.score)
      ) {
        moveAccuracy = AccuracyService.calculateMoveAccuracy(winProbBefore, winProbAfter, cpl);
      }

      const isCapture = varMove.san.includes('x');
      const pieceType = varMove.san.match(/^[NBRQK]/)?.[0]?.toLowerCase() || 'p';
      const phase = PositionService.getGamePhase(varMove.fenBefore, varMove.ply);
      const isSacrifice =
        (isBestMove || cpl <= 10) &&
        PositionService.isMaterialSacrifice(varMove.fenBefore, varMove.fenAfter, varMove.uci);

      const cls = ClassificationService.classifyMove({
        san: varMove.san,
        uci: varMove.uci,
        bestMove: bestMoveUci,
        bestMoveSan,
        turn: varMove.turn,
        evalBefore: evalBefore.score,
        evalAfter: evalAfter.score,
        centipawnLoss: cpl,
        winProbBefore,
        winProbAfter,
        legalMoveCount: allLegalMoves.length,
        ply: varMove.ply,
        isCapture,
        pieceType,
        isBook: false,
        isSacrifice,
        phase,
      });

      return {
        ...varMove,
        evalBefore,
        evalAfter,
        bestMove: bestMoveUci,
        bestMoveSan,
        centipawnLoss: cpl,
        winProbabilityBefore: Math.round(winProbBefore * 10) / 10,
        winProbabilityAfter: Math.round(winProbAfter * 10) / 10,
        accuracy: moveAccuracy,
        classification: cls.classification,
        commentary: cls.commentary,
        phase,
        isAnalyzing: false,
      };
    },
    []
  );

  // Live Multi-PV Stockfish Engine evaluation effect
  useEffect(() => {
    const shouldRunLive = ((isExploring && !isTurningPointBranch) || liveEngineEnabled) && !isRunningFullReview && !gameFenError;
    if (!shouldRunLive || !activeGame) {
      if (liveAbortRef.current) {
        liveAbortRef.current.abort();
        liveAbortRef.current = null;
      }
      setIsLiveSearching(false);
      return;
    }

    const gen = ++searchGenRef.current;
    if (liveAbortRef.current) {
      liveAbortRef.current.abort();
    }
    const abortController = new AbortController();
    liveAbortRef.current = abortController;

    const run = async () => {
      setLiveError(null);

      const status = PositionService.getGameStatus(currentFen);
      if (status.isOver) {
        setIsLiveSearching(false);
        if (isExploring && activeVarMove && activeVarMove.isAnalyzing) {
          const evBefore =
            activeVarMove.evalBefore ||
            liveEvalCacheRef.current.get(activeVarMove.fenBefore) || {
              score: { type: 'cp' as const, value: 0 },
              depth: 12,
              bestMove: activeVarMove.uci,
              pv: [activeVarMove.uci],
            };
          const terminalEval: PositionEvaluation = {
            score:
              status.reason === 'checkmate'
                ? { type: 'mate', value: activeVarMove.turn === 'w' ? 1 : -1 }
                : { type: 'cp', value: 0 },
            depth: 12,
            bestMove: '',
            pv: [],
          };
          const graded = classifyVariationMove(activeVarMove, evBefore, terminalEval);
          setVariationMoves((prev) =>
            prev.map((m, idx) => (idx === variationIndex ? graded : m))
          );
        }
        return;
      }

      // Reuse already-computed MultiPV cached result when exploring back/forth
      if (isExploring && activeVarMove && !activeVarMove.isAnalyzing && activeVarMove.evalAfter?.topLines) {
        const cached = activeVarMove.evalAfter;
        const enrichedLines = cached.topLines!.map((line) => ({
          ...line,
          pvSan: PositionService.pvUciToSan(currentFen, line.pv, 6),
        }));
        setLiveTelemetry({
          depth: cached.depth,
          score: cached.score,
          nodes: cached.nodes || 0,
          nps: cached.nps || 0,
          timeMs: cached.timeMs || 0,
          pv: cached.pv || [],
          pvSan: PositionService.pvUciToSan(currentFen, cached.pv || [], 6),
          topLines: enrichedLines,
          bestMove: cached.bestMove,
          rawScoreString: UciParser.formatScore(cached.score),
        });
        setIsLiveSearching(false);
        return;
      }

      setIsLiveSearching(true);
      setLiveTelemetry(null);

      try {
        let resolvedEvalBefore: PositionEvaluation | undefined;

        if (isExploring && activeVarMove) {
          resolvedEvalBefore =
            activeVarMove.evalBefore || liveEvalCacheRef.current.get(activeVarMove.fenBefore);

          if (!resolvedEvalBefore) {
            resolvedEvalBefore = await engineClient.evaluatePosition(activeVarMove.fenBefore, {
              depth: 12,
              timeLimitMs: 1400,
              multipv: 1,
              signal: abortController.signal,
            });
            if (gen !== searchGenRef.current || abortController.signal.aborted) return;
            liveEvalCacheRef.current.set(activeVarMove.fenBefore, resolvedEvalBefore);
          }
        }

        let evalAfter = liveEvalCacheRef.current.get(currentFen);
        if (!evalAfter || evalAfter.depth < 12 || !evalAfter.topLines || evalAfter.topLines.length < 2) {
          evalAfter = await engineClient.evaluatePosition(currentFen, {
            depth: 14,
            timeLimitMs: 2600,
            multipv: 3,
            signal: abortController.signal,
            onTelemetry: (telemetry) => {
              if (gen !== searchGenRef.current || abortController.signal.aborted) return;
              const pvSan = PositionService.pvUciToSan(currentFen, telemetry.pv, 6);
              const topLines = telemetry.topLines?.map((line) => ({
                ...line,
                pvSan: PositionService.pvUciToSan(currentFen, line.pv, 6),
              }));
              setLiveTelemetry({ ...telemetry, pvSan, topLines });
            },
          });
          if (gen !== searchGenRef.current || abortController.signal.aborted) return;
          liveEvalCacheRef.current.set(currentFen, evalAfter);
        }

        const finalPvSan = PositionService.pvUciToSan(currentFen, evalAfter.pv || [], 6);
        const finalTopLines = evalAfter.topLines?.map((line) => ({
          ...line,
          pvSan: PositionService.pvUciToSan(currentFen, line.pv, 6),
        }));

        setLiveTelemetry({
          depth: evalAfter.depth,
          score: evalAfter.score,
          nodes: evalAfter.nodes || 0,
          nps: evalAfter.nps || 0,
          timeMs: evalAfter.timeMs || 0,
          pv: evalAfter.pv || [],
          pvSan: finalPvSan,
          topLines: finalTopLines,
          bestMove: evalAfter.bestMove,
          rawScoreString: UciParser.formatScore(evalAfter.score),
          wdl: evalAfter.wdl,
        });

        if (isExploring && activeVarMove && resolvedEvalBefore) {
          const graded = classifyVariationMove(activeVarMove, resolvedEvalBefore, evalAfter);
          setVariationMoves((prev) =>
            prev.map((m, idx) => (idx === variationIndex ? graded : m))
          );
        }
      } catch (err: any) {
        if (err?.name !== 'AbortError') {
          setLiveError(err?.message || 'Live Stockfish evaluation interrupted');
        }
      } finally {
        if (gen === searchGenRef.current) {
          setIsLiveSearching(false);
        }
      }
    };

    run();

    return () => {
      abortController.abort();
    };
  }, [
    currentFen,
    isExploring,
    liveEngineEnabled,
    isRunningFullReview,
    variationIndex,
    activeGame?.id,
    classifyVariationMove,
  ]);

  // Lazy Maia-3 Human Move Prediction effect (only activates after user enables/opens Human tab)
  const humanRunTokenRef = useRef(0);
  const triggerHumanPrediction = useCallback(async () => {
    if (!humanEnabled || !activeGame || isRunningFullReview) return;
    const token = ++humanRunTokenRef.current;
    setIsHumanPredicting(true);
    setHumanError(null);
    try {
      const effectiveEngineEval =
        liveTelemetry && liveTelemetry.bestMove
          ? {
              depth: liveTelemetry.depth,
              score: liveTelemetry.score,
              bestMove: liveTelemetry.bestMove,
              pv: liveTelemetry.pv,
              topLines: liveTelemetry.topLines,
              wdl: liveTelemetry.wdl,
            }
          : currentEngineEvalForHuman;

      const res = await maiaHumanService.predictHumanMoves({
        fen: currentFen,
        priorFens: priorFensForHuman,
        selfElo: humanSelfElo,
        oppoElo: humanOppoElo,
        topN: 5,
        engineEval: effectiveEngineEval,
      });
      if (humanRunTokenRef.current === token) {
        setHumanPrediction(res);
      }
    } catch (err: any) {
      if (humanRunTokenRef.current === token) {
        setHumanError(err?.message || 'Human move prediction failed');
      }
    } finally {
      if (humanRunTokenRef.current === token) {
        setIsHumanPredicting(false);
      }
    }
  }, [
    humanEnabled,
    activeGame,
    isRunningFullReview,
    currentFen,
    priorFensForHuman,
    humanSelfElo,
    humanOppoElo,
    liveTelemetry,
    currentEngineEvalForHuman,
  ]);

  useEffect(() => {
    if (humanEnabled) {
      triggerHumanPrediction();
    }
  }, [humanEnabled, triggerHumanPrediction]);

  // Handle user making a move directly on the board
  const handleUserMove = useCallback(
    (from: Square, to: Square, promotion?: string) => {
      if (isRunningFullReview) return;
      const moveRes = PositionService.makeMove(currentFen, from, to, promotion);
      if (!moveRes.valid || !moveRes.newFen || !moveRes.san || !moveRes.uci) return;

      // If practicing a mistake drill on the main board
      if (activeDrill) {
        const playedUci = moveRes.uci.toLowerCase();
        const bestUci = activeDrill.bestMoveUci.toLowerCase();
        const isCorrect =
          playedUci === bestUci ||
          moveRes.san === activeDrill.bestMoveSan ||
          moveRes.san.replace(/[+#]/g, '') === activeDrill.bestMoveSan.replace(/[+#]/g, '');

        if (isCorrect) {
          soundService.playSuccess();
          setDrillFen(moveRes.newFen);
          setDrillFeedback({
            isCorrect: true,
            text: `Correct! ${moveRes.san} is the engine's top move.`,
          });
        } else {
          soundService.playMistake();
          setDrillFeedback({
            isCorrect: false,
            text: `Not quite! You played ${moveRes.san}. Try finding a stronger move.`,
          });
        }
        return;
      }

      if (moveRes.san.includes('x')) {
        soundService.playCapture();
      } else {
        soundService.playMove();
      }

      // If user moves while previewing theory or Better Move branch, enter manual variation mode
      setIsTurningPointBranch(false);
      if (isTheoryMode) {
        setTheoryReplayPly(null);
        setIsTheoryAutoPlaying(false);
      }

      const turn = currentFen.split(' ')[1] as 'w' | 'b';
      const basePly = isExploring && branchBasePly !== null ? branchBasePly : currentPly;
      const prefixHistory = isExploring ? variationMoves.slice(0, variationIndex + 1) : [];
      const nextPlyNum = basePly + prefixHistory.length + 1;

      let knownEvalBefore: PositionEvaluation | undefined = liveEvalCacheRef.current.get(currentFen);
      if (!knownEvalBefore && !isExploring && analysisResult) {
        if (currentPly === 0 && analysisResult.moves[0]) {
          knownEvalBefore = analysisResult.moves[0].evalBefore;
        } else if (currentPly > 0 && analysisResult.moves[currentPly - 1]) {
          knownEvalBefore = analysisResult.moves[currentPly - 1].evalAfter;
        }
      } else if (!knownEvalBefore && isExploring && activeVarMove?.evalAfter) {
        knownEvalBefore = activeVarMove.evalAfter;
      }

      const newVarMove: VariationMove = {
        ply: nextPlyNum,
        turn,
        san: moveRes.san,
        uci: moveRes.uci,
        fenBefore: currentFen,
        fenAfter: moveRes.newFen,
        evalBefore: knownEvalBefore,
        phase: PositionService.getGamePhase(currentFen, nextPlyNum),
        isAnalyzing: true,
      };

      const nextList = [...prefixHistory, newVarMove];
      setBranchBasePly(basePly);
      setVariationMoves(nextList);
      setVariationIndex(nextList.length - 1);
      setLiveEngineEnabled(true);
      setActiveTab('insight');
    },
    [
      isRunningFullReview,
      activeDrill,
      isTheoryMode,
      currentFen,
      isExploring,
      branchBasePly,
      currentPly,
      variationMoves,
      variationIndex,
      analysisResult,
      activeVarMove,
    ]
  );

  // Per-position manual arrow & highlight handlers
  const annotationPosKey = `${currentFen}::${isExploring ? `v${variationIndex}` : isTheoryMode ? `t${theoryReplayPly}` : `m${currentPly}`}`;
  const currentPosAnnotations = manualAnnotations[annotationPosKey] || { arrows: [], highlights: [] };

  const handleToggleManualArrow = useCallback(
    (arrow: ManualArrow) => {
      setManualAnnotations((prev) => {
        const cur = prev[annotationPosKey] || { arrows: [], highlights: [] };
        const exists = cur.arrows.some(
          (a) => a.from === arrow.from && a.to === arrow.to && a.color === arrow.color
        );
        const nextArrows = exists
          ? cur.arrows.filter(
              (a) => !(a.from === arrow.from && a.to === arrow.to && a.color === arrow.color)
            )
          : [...cur.arrows.filter((a) => !(a.from === arrow.from && a.to === arrow.to)), arrow];
        return { ...prev, [annotationPosKey]: { ...cur, arrows: nextArrows } };
      });
    },
    [annotationPosKey]
  );

  const handleToggleManualHighlight = useCallback(
    (highlight: ManualHighlight) => {
      setManualAnnotations((prev) => {
        const cur = prev[annotationPosKey] || { arrows: [], highlights: [] };
        const exists = cur.highlights.some(
          (h) => h.square === highlight.square && h.color === highlight.color
        );
        const nextHighlights = exists
          ? cur.highlights.filter(
              (h) => !(h.square === highlight.square && h.color === highlight.color)
            )
          : [...cur.highlights.filter((h) => h.square !== highlight.square), highlight];
        return { ...prev, [annotationPosKey]: { ...cur, highlights: nextHighlights } };
      });
    },
    [annotationPosKey]
  );

  const handleClearAnnotations = () => {
    setManualAnnotations((prev) => {
      const next = { ...prev };
      delete next[annotationPosKey];
      return next;
    });
  };

  const handleCopyPgn = () => {
    if (!activeGame) return;
    navigator.clipboard?.writeText(activeGame.pgn).catch(() => {});
    setIsPgnCopied(true);
    setTimeout(() => setIsPgnCopied(false), 2000);
  };

  const handlePlayUciMove = (uci?: string) => {
    if (!uci || uci.length < 4) return;
    const from = uci.substring(0, 2) as Square;
    const to = uci.substring(2, 4) as Square;
    const promo = uci.length > 4 ? uci.substring(4, 5) : undefined;
    handleUserMove(from, to, promo);
  };

  // Phase 10: Turning Points Navigation & Comparison Handlers
  const handleSelectTurningPoint = useCallback(
    (tp: TurningPointItem) => {
      clearVariation();
      setIsTurningPointBranch(false);
      setSelectedTurningPointPly(tp.ply);
      setComparisonMode('before');
      setCurrentPly(tp.preMovePly);
      explicitNavRef.current = true;
    },
    [clearVariation]
  );

  const handleCompareBeforeMove = useCallback(
    (tp: TurningPointItem) => {
      clearVariation();
      setIsTurningPointBranch(false);
      setSelectedTurningPointPly(tp.ply);
      setComparisonMode('before');
      setCurrentPly(tp.preMovePly);
      explicitNavRef.current = true;
    },
    [clearVariation]
  );

  const handleComparePlayedMove = useCallback(
    (tp: TurningPointItem) => {
      clearVariation();
      setIsTurningPointBranch(false);
      setSelectedTurningPointPly(tp.ply);
      setComparisonMode('played');
      setCurrentPly(tp.ply);
      explicitNavRef.current = true;
    },
    [clearVariation]
  );

  const handleStepPlayedMove = useCallback(
    (delta: -1 | 1) => {
      clearVariation();
      setIsTurningPointBranch(false);
      const nextPly = Math.max(0, Math.min(totalMainlinePlies, currentPly + delta));
      setCurrentPly(nextPly);
      if (selectedTurningPoint && nextPly === selectedTurningPoint.preMovePly) {
        setComparisonMode('before');
      } else {
        setComparisonMode('played');
      }
      explicitNavRef.current = true;
    },
    [clearVariation, totalMainlinePlies, currentPly, selectedTurningPoint]
  );

  const handleCompareBetterMove = useCallback(
    (tp: TurningPointItem) => {
      if (tp.betterContinuation.length === 0) return;
      const vars: VariationMove[] = tp.betterContinuation.map((step, idx) => ({
        ply: tp.preMovePly + idx + 1,
        turn: step.turn,
        san: step.san,
        uci: step.uci,
        fenBefore: step.fenBefore,
        fenAfter: step.fenAfter,
        evalBefore: idx === 0 ? activeAnalysisResult?.moves[tp.ply - 1]?.evalBefore : undefined,
        bestMove: idx === 0 ? tp.bestUci : undefined,
        bestMoveSan: idx === 0 ? tp.bestSan : undefined,
        isAnalyzing: false,
      }));
      setIsTurningPointBranch(true);
      setSelectedTurningPointPly(tp.ply);
      setComparisonMode('better');
      setCurrentPly(tp.preMovePly);
      setBranchBasePly(tp.preMovePly);
      setVariationMoves(vars);
      setVariationIndex(0);
      explicitNavRef.current = true;
    },
    [activeAnalysisResult]
  );

  const handleStepBetterMove = useCallback(
    (index: number) => {
      if (index < 0 || index >= variationMoves.length) return;
      setVariationIndex(index);
      const step = variationMoves[index];
      if (step && soundEnabled) {
        soundService.playMove();
      }
    },
    [variationMoves, soundEnabled]
  );

  const handleResetTurningPoint = useCallback(
    (tp: TurningPointItem) => {
      clearVariation();
      setIsTurningPointBranch(false);
      setSelectedTurningPointPly(tp.ply);
      setComparisonMode('before');
      setCurrentPly(tp.preMovePly);
    },
    [clearVariation]
  );

  const handleAnalyseDeeperForTp = useCallback(() => {
    setIsTurningPointBranch(false);
    setLiveEngineEnabled(true);
  }, []);

  // Phase 10 keyboard shortcuts: N = Next Mistake, P = Previous Mistake, Escape = Reset Comparison
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        !target ||
        ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) ||
        target.isContentEditable
      ) {
        return;
      }

      const mistakes = turningPointsAnalysis.allMistakes;
      if (e.key === 'n' || e.key === 'N') {
        if (mistakes.length === 0 || isRunningFullReview) return;
        e.preventDefault();
        const curIdx = selectedTurningPoint
          ? mistakes.findIndex((m) => m.ply === selectedTurningPoint.ply)
          : -1;
        if (curIdx === -1) {
          handleSelectTurningPoint(mistakes[0]);
        } else if (curIdx < mistakes.length - 1) {
          handleSelectTurningPoint(mistakes[curIdx + 1]);
        }
      } else if (e.key === 'p' || e.key === 'P') {
        if (mistakes.length === 0 || isRunningFullReview) return;
        e.preventDefault();
        const curIdx = selectedTurningPoint
          ? mistakes.findIndex((m) => m.ply === selectedTurningPoint.ply)
          : -1;
        if (curIdx > 0) {
          handleSelectTurningPoint(mistakes[curIdx - 1]);
        } else if (curIdx === -1) {
          handleSelectTurningPoint(mistakes[0]);
        }
      } else if (e.key === 'Escape') {
        if (selectedTurningPoint && (comparisonMode !== 'before' || isExploring)) {
          e.preventDefault();
          handleResetTurningPoint(selectedTurningPoint);
        } else if (isExploring) {
          e.preventDefault();
          clearVariation();
          setIsTurningPointBranch(false);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    turningPointsAnalysis.allMistakes,
    selectedTurningPoint,
    comparisonMode,
    isExploring,
    isRunningFullReview,
    handleSelectTurningPoint,
    handleResetTurningPoint,
    clearVariation,
  ]);

  // Run full Stockfish 19 Game Review directly inside ReviewPage (preserving prior results)
  const handleRunInPageReview = async (
    forceReanalyze: boolean = false,
    gameOverride?: GameMetadata,
    depthOverride?: number,
    existingForIncremental?: GameAnalysisResult | null
  ) => {
    const targetGame = gameOverride || activeGame;
    if (!targetGame || isRunningFullReview) return;

    const targetResolved = resolveGameInitialFen(targetGame);
    if (targetResolved.error) {
      setFullReviewError(targetResolved.error);
      return;
    }
    try {
      const parsedTarget = PgnParser.parseGame(targetGame.pgn, targetGame.id);
      if (parsedTarget.moves.length === 0) {
        setLiveEngineEnabled(true);
        setActiveTab('insight');
        return;
      }
    } catch (parseErr: any) {
      setFullReviewError(parseErr?.message || 'Cannot analyse invalid PGN/FEN.');
      return;
    }

    // Abort live engine search first
    if (liveAbortRef.current) {
      liveAbortRef.current.abort();
      liveAbortRef.current = null;
    }
    setLiveEngineEnabled(false);
    clearVariation();
    setFullReviewError(null);
    setViewingOriginalLegacy(false);
    setIsRunningFullReview(true);

    const abortController = new AbortController();
    fullReviewAbortRef.current = abortController;

    try {
      const settings = await storageService.getSettings();
      const targetDepth = depthOverride || reviewDepth || settings.depth || 12;

      await engineClient.configureVariant(settings.engineVariant || 'auto', {
        targetDepth,
      });
      if (engineClient.getStatus() === 'error') {
        engineClient.destroy();
      }
      await engineClient.init();
      engineClient.applySettings(settings.threads, settings.hashMb);
      const reusableAnalysis = existingForIncremental || (!forceReanalyze ? analysisResult || undefined : undefined);
      // Full analyses should not depend on searches from a previous run.
      if (reusableAnalysis) {
        await engineClient.waitUntilReady(3000, false, abortController.signal);
      } else {
        await engineClient.resetGameSearchState(abortController.signal);
      }

      const totalPlies = targetGame.plyCount || parsedMainlineMoves.length || 40;
      setFullReviewProgress({ ply: 0, total: totalPlies, san: '' });
      let lastUiProgressAt = 0;

      const singleNodeLimit = targetDepth <= 12 ? 0 : targetDepth <= 15 ? 120000 : 200000;

      const result = await ReviewPipeline.analyzeGame(targetGame, {
        depth: targetDepth,
        movetimeMs: settings.movetimeMs,
        depthPriority: true,
        nodeLimit: singleNodeLimit,
        accuracyMode: settings.accuracyMode || 'standard',
        multipv: settings.multipv || 1,
        existingAnalysis: reusableAnalysis,
        signal: abortController.signal,
        onPositionStart: (ply, total, san, turn, fen) => {
          const now = Date.now();
          if (now - lastUiProgressAt < 180 && ply < total) return;
          lastUiProgressAt = now;
          let moveNumber = Math.floor(Math.max(0, ply - 1) / 2) + 1;
          try {
            const parts = fen.trim().split(/\s+/);
            const fm = parseInt(parts[5] || '', 10);
            if (Number.isFinite(fm) && fm > 0) moveNumber = fm;
          } catch {}
          setFullReviewProgress({ ply, total, san, moveNumber, turn });
        },
        onProgress: (ply, total) => {
          const now = Date.now();
          if (now - lastUiProgressAt < 180 && ply < total) return;
          lastUiProgressAt = now;
          setFullReviewProgress((prev) => (prev ? { ...prev, ply, total } : null));
        },
      });

      const saved = await storageService.saveAnalysisResultWithHistory(result, true);
      setAnalysisResult(saved);
      seedCacheFromResult(saved);
      setImprovementPlan(ImprovementService.generatePlan(targetGame, saved));
      const tpData = analyzeTurningPoints(targetGame, saved, coachLevel);
      if (tpData.featured.length > 0 && searchParams.get('ply') === null) {
        setSelectedTurningPointPly(tpData.featured[0].ply);
        setComparisonMode('before');
        setIsTurningPointBranch(false);
        setCurrentPly(tpData.featured[0].preMovePly);
      } else {
        setSelectedTurningPointPly(null);
        setComparisonMode('before');
        setCurrentPly(0);
      }
      setActiveTab('insight');
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        setFullReviewError(err?.message || 'Stockfish Game Review interrupted');
      }
    } finally {
      setIsRunningFullReview(false);
      setFullReviewProgress(null);
      fullReviewAbortRef.current = null;
    }
  };

  const handleOpenUpdateOngoingPgn = () => {
    if (!activeGame) return;
    setUpdatePgnText(activeGame.pgn);
    setUpdatePgnError(null);
    setUpdatePgnCompatibilityReasons([]);
    setUpdatePgnCanImportSeparate(false);
    setIsUpdatePgnOpen(true);
  };

  const handleImportUpdatedPgnAsSeparate = async () => {
    try {
      const parsed = PgnParser.parseGame(updatePgnText);
      await storageService.saveGamesIdempotent([parsed.metadata]);
      const refreshed = await storageService.getAllGames();
      setGames(refreshed);
      setIsUpdatePgnOpen(false);
      setUpdatePgnError(null);
      setUpdatePgnCompatibilityReasons([]);
      setUpdatePgnCanImportSeparate(false);
      navigate(buildReviewRoute(parsed.metadata.id));
    } catch (err: any) {
      setUpdatePgnError(err?.message || 'Failed to import PGN as a separate game.');
    }
  };

  const handleSubmitOngoingPgnUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeGame) return;
    setUpdatePgnCompatibilityReasons([]);
    setUpdatePgnCanImportSeparate(false);

    let candidateMeta: GameMetadata;
    try {
      candidateMeta = PgnParser.parseGame(updatePgnText).metadata;
    } catch (err: any) {
      setUpdatePgnError(err?.message || 'Updated text is not a valid PGN.');
      return;
    }

    const compat = validateOngoingGameUpdate(activeGame, candidateMeta);
    if (!compat.compatible) {
      setUpdatePgnError(
        'This PGN does not match the currently selected game. Your existing game has not been modified.'
      );
      setUpdatePgnCompatibilityReasons(compat.reasons);
      setUpdatePgnCanImportSeparate(compat.isValidUpdatedPgn);
      return;
    }

    try {
      const mergedCandidate: GameMetadata = {
        ...candidateMeta,
        id: activeGame.id,
        sourceGameId: activeGame.sourceGameId || candidateMeta.sourceGameId,
        url: activeGame.url || candidateMeta.url,
        platform: activeGame.platform,
      };
      const savedGame = await storageService.updateOngoingGame(mergedCandidate);
      setActiveGame(savedGame);
      setGames((prev) => prev.map((g) => (g.id === savedGame.id ? savedGame : g)));
      setIsUpdatePgnOpen(false);
      setUpdatePgnError(null);
      setUpdatePgnCompatibilityReasons([]);
      setUpdatePgnCanImportSeparate(false);
      await handleRunInPageReview(false, savedGame, reviewDepth, compat.isExtension ? analysisResult : null);
    } catch (err: any) {
      if (err instanceof IncompatibleGameUpdateError) {
        setUpdatePgnError(
          'This PGN does not match the currently selected game. Your existing game has not been modified.'
        );
        setUpdatePgnCompatibilityReasons(err.reasons);
        setUpdatePgnCanImportSeparate(err.compatibility.isValidUpdatedPgn);
      } else {
        setUpdatePgnError(err?.message || 'Failed to update game PGN');
      }
    }
  };

  const handleStopInPageReview = () => {
    if (fullReviewAbortRef.current) {
      fullReviewAbortRef.current.abort();
      engineClient.stop();
    }
  };

  // Unified stepper handler
  const displayedCurrentPly =
    isExploring && branchBasePly !== null ? branchBasePly + variationIndex + 1 : currentPly;
  const displayedTotalPlies =
    branchBasePly !== null && variationMoves.length > 0
      ? branchBasePly + variationMoves.length
      : totalMainlinePlies;

  const handleControlSelectPly = (targetPly: number) => {
    setComparisonMode('played');
    if (branchBasePly !== null && variationMoves.length > 0) {
      if (targetPly > branchBasePly) {
        const varIdx = Math.min(variationMoves.length - 1, targetPly - branchBasePly - 1);
        setVariationIndex(varIdx);
        return;
      }
      if (targetPly === branchBasePly) {
        setVariationIndex(-1);
        setCurrentPly(branchBasePly);
        return;
      }
      clearVariation();
      setCurrentPly(targetPly);
      return;
    }
    setCurrentPly(targetPly);
  };

  const prevPlyRef = useRef(currentPly);
  useEffect(() => {
    if (prevPlyRef.current !== currentPly) {
      prevPlyRef.current = currentPly;
      if (currentPly > 0 && !isExploring) {
        const san =
          analysisResult?.moves[currentPly - 1]?.san ||
          parsedMainlineMoves[currentPly - 1]?.san ||
          '';
        if (san.includes('x')) {
          soundService.playCapture();
        } else if (san) {
          soundService.playMove();
        }
      }
    }
  }, [currentPly, analysisResult, parsedMainlineMoves, isExploring]);

  const handleCopyFen = () => {
    navigator.clipboard?.writeText(currentFen).catch(() => {});
    setIsFenCopied(true);
    setTimeout(() => setIsFenCopied(false), 2000);
  };

  const handleExportAnnotatedPgn = () => {
    if (!activeGame || !analysisResult) return;
    const annotated = PositionService.generateAnnotatedPgn(activeGame, analysisResult);
    const blob = new Blob([annotated], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${activeGame.white}_vs_${activeGame.black}_annotated.pgn`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleExportPgn = () => {
    if (!activeGame) return;
    const blob = new Blob([activeGame.pgn], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${activeGame.white}_vs_${activeGame.black}_${activeGame.date}.pgn`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleExportJson = () => {
    if (!activeGame || !analysisResult) return;
    const data = {
      game: activeGame,
      analysis: analysisResult,
      opening: openingAnalysis,
      improvementPlan,
    };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `analysis_${activeGame.id}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const singleGameIntelligence = useMemo(() => {
    if (!activeGame || !analysisResult) return null;
    const sum = PlayerSummaryService.buildSummary(activeGame, analysisResult);
    return {
      summary: sum,
      whiteRadar: RadarMetricsService.computeSingleGameRadar(sum.whitePerformance, sum),
      blackRadar: RadarMetricsService.computeSingleGameRadar(sum.blackPerformance, sum),
    };
  }, [activeGame, analysisResult]);

  if (!activeGame) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-20 text-center space-y-4">
        <Swords className="h-12 w-12 text-slate-600 mx-auto" />
        <h2 className="text-xl font-bold text-white">
          {notFoundGameId ? 'Requested Game Not Found' : 'No Game Selected for Review'}
        </h2>
        <p className="text-sm text-slate-400">
          {notFoundGameId
            ? `Could not find game "${notFoundGameId}" in your local library. It may have been cleared or never saved.`
            : 'Import or select a game in the Analysis dashboard to begin reviewing.'}
        </p>
        <div className="flex justify-center gap-3 pt-2">
          <Link
            to="/import"
            className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-sm transition-colors cursor-pointer"
          >
            Import Games
          </Link>
          <Link
            to="/analysis"
            className="px-5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold text-sm transition-colors cursor-pointer"
          >
            Go to Analysis
          </Link>
        </div>
      </div>
    );
  }

  const mistakesCount = improvementPlan?.practicePositions.length || 0;

  // Determine top & bottom player bar metadata based on board orientation
  const topColor: 'w' | 'b' = orientation === 'white' ? 'b' : 'w';
  const bottomColor: 'w' | 'b' = orientation === 'white' ? 'w' : 'b';

  const renderPlayerBar = (color: 'w' | 'b') => {
    const isWhite = color === 'w';
    const name = isWhite ? activeGame.white : activeGame.black;
    const elo = isWhite ? activeGame.whiteElo : activeGame.blackElo;
    const accuracy = analysisResult
      ? isWhite
        ? analysisResult.whiteAccuracy
        : analysisResult.blackAccuracy
      : undefined;
    const captured = isWhite ? materialBalance.capturedByWhite : materialBalance.capturedByBlack;
    const adv = isWhite ? materialBalance.whiteAdvantage : materialBalance.blackAdvantage;
    const isTurn = sideToMove === color;

    return (
      <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-slate-900/95 border border-slate-800/90 text-xs w-full">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className={`w-3.5 h-3.5 rounded-sm border shrink-0 flex items-center justify-center ${
              isWhite ? 'bg-slate-100 border-slate-300' : 'bg-slate-800 border-slate-600'
            }`}
          >
            {isTurn && <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />}
          </span>
          <span className="font-bold text-slate-100 truncate">{name}</span>
          {elo && <span className="text-[11px] font-mono text-slate-400 shrink-0">({elo})</span>}
          {captured.length > 0 && (
            <span className="hidden sm:inline-flex items-center gap-0.5 text-xs text-ink-secondary truncate">
              {captured.slice(0, 8).map((p, idx) => (
                <ChessPiece
                  key={idx}
                  color={isWhite ? 'b' : 'w'}
                  type={p as PieceType}
                  size={15}
                  className="shrink-0"
                />
              ))}
              {adv > 0 && <span className="ml-1 font-mono font-bold text-accent">+{adv}</span>}
            </span>
          )}
        </div>

        {accuracy !== undefined && (
          <span
            className={`px-2 py-0.5 rounded-md font-mono font-extrabold text-[11px] shrink-0 ${
              accuracy === null
                ? 'bg-slate-800 text-slate-400 border border-slate-700'
                : accuracy >= 90
                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                : accuracy >= 75
                ? 'bg-teal-500/15 text-teal-300 border border-teal-500/30'
                : 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
            }`}
          >
            {AccuracyService.formatAccuracy(accuracy)}
          </span>
        )}
      </div>
    );
  };

  return (
    <div className="max-w-7xl mx-auto px-2 sm:px-4 lg:px-6 py-2.5 lg:py-3 flex flex-col gap-2.5 min-h-[calc(100vh-4rem)] overflow-x-hidden">
      {/* Compact Game Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-900/95 border border-slate-800 rounded-xl px-3 py-2 shadow-md shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          {searchParams.get('source') === 'drill' && (
            <button
              type="button"
              data-testid="return-to-puzzle-btn"
              onClick={() => navigate(buildDrillsRoute({ puzzleId: searchParams.get('puzzleId') || undefined }))}
              className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition-colors cursor-pointer shrink-0 flex items-center gap-1"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Return to Puzzle</span>
            </button>
          )}
          <button
            onClick={() => navigate('/analysis')}
            className="p-1.5 rounded-lg bg-slate-950 border border-slate-800 text-slate-400 hover:text-white transition-colors cursor-pointer shrink-0"
            title="Back to games"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <div className="min-w-0">
            <h1 className="text-xs sm:text-sm font-bold text-white flex items-center gap-1.5 truncate">
              <span className="truncate">{activeGame.white}</span>
              <span className="text-slate-500 font-normal">vs</span>
              <span className="truncate">{activeGame.black}</span>
              <span className="text-[11px] font-mono font-bold text-emerald-400 shrink-0">
                ({activeGame.result})
              </span>
              {(activeGame.result === '*' || analysisResult?.isPartialGame) && (
                <span className="px-1.5 py-0.5 rounded bg-indigo-500/20 text-indigo-300 border border-indigo-500/35 text-[10px] font-bold shrink-0">
                  Ongoing
                </span>
              )}
              {analysisResult && isLegacyOrOutdatedAnalysis(analysisResult) && (
                <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/35 text-[10px] font-bold shrink-0">
                  Legacy SF10
                </span>
              )}
            </h1>
            <p className="text-[11px] text-slate-400 truncate hidden sm:block">
              {openingAnalysis?.opening.name || activeGame.openingName || activeGame.eco || 'Chess Game'} •{' '}
              {activeGame.date}
              {analysisResult && !isLegacyOrOutdatedAnalysis(analysisResult) && (
                <span className="ml-2 text-slate-500 font-mono">
                  • {analysisResult.engineBuild || analysisResult.engineVersion}
                </span>
              )}
            </p>
          </div>
        </div>

        {/* Fast Actions */}
        <div className="flex items-center gap-1.5 flex-wrap shrink-0">
          {games.length > 1 && (
            <select
              value={activeGame.id}
              onChange={(e) => handleSelectGame(e.target.value)}
              className="px-2 py-1 rounded-lg bg-slate-950 border border-slate-800 text-[11px] text-slate-200 font-medium focus:outline-none focus:border-emerald-500 max-w-[130px] sm:max-w-[170px] truncate"
            >
              {games.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.white} vs {g.black}
                </option>
              ))}
            </select>
          )}

          {analysisResult ? (
            <button
              onClick={() => handleRunInPageReview(true)}
              disabled={isRunningFullReview}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-700 text-slate-200 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
              title="Re-analyze this game cleanly with Stockfish"
            >
              <RefreshCw className={`h-3.5 w-3.5 text-emerald-400 ${isRunningFullReview ? 'animate-spin' : ''}`} />
              <span className="hidden md:inline">Re-analyze</span>
            </button>
          ) : (
            <button
              onClick={() => handleRunInPageReview(false)}
              disabled={isRunningFullReview}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition-colors cursor-pointer shadow-sm disabled:opacity-50"
              title="Analyze full game right here with Stockfish"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>{isRunningFullReview ? 'Analyzing...' : 'Game Review'}</span>
            </button>
          )}

          {analysisResult && (
            <button
              type="button"
              onClick={() => setActiveTab('report')}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-600/15 hover:bg-indigo-600/25 border border-indigo-500/35 text-indigo-300 text-xs font-bold transition-colors cursor-pointer"
              title="Open 12-axis single-game Skill Radar & Accuracy Report"
            >
              <BarChart2 className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Skill Radar</span>
            </button>
          )}

          <Link
            to={`/report?gameId=${encodeURIComponent(activeGame.id)}`}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600/15 hover:bg-emerald-600/25 border border-emerald-500/35 text-emerald-300 text-xs font-bold transition-colors"
          >
            <Award className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Report</span>
          </Link>

          <Link
            to={`/drills?gameId=${encodeURIComponent(activeGame.id)}`}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-600/15 hover:bg-rose-600/25 border border-rose-500/35 text-rose-300 text-xs font-bold transition-colors"
          >
            <Target className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Drills ({mistakesCount})</span>
          </Link>

          <button
            onClick={handleExportPgn}
            className="p-1.5 rounded-lg bg-slate-950 border border-slate-800 text-slate-300 hover:text-white transition-colors cursor-pointer"
            title="Download PGN"
          >
            <Download className="h-3.5 w-3.5 text-emerald-400" />
          </button>
          {analysisResult && (
            <button
              onClick={handleExportJson}
              className="p-1.5 rounded-lg bg-slate-950 border border-slate-800 text-slate-300 hover:text-white transition-colors cursor-pointer"
              title="Download JSON Analysis"
            >
              <FileJson className="h-3.5 w-3.5 text-emerald-400" />
            </button>
          )}
        </div>
      </div>

      {/* Phase 11.2: Strict Move-Only Processing UI while automatic full-game analysis runs.
          Completely unmounts ChessBoard, EvaluationBar, WdlBar, arrows, and graphs! */}
      {isRunningFullReview ? (
        <div
          className="max-w-lg mx-auto w-full px-4 py-12"
          data-testid="single-move-only-processing"
        >
          <section className="bg-surface border border-edge rounded-2xl p-5 sm:p-6 space-y-5">
            <div>
              <h1 className="text-lg font-bold text-ink">Analysing Game</h1>
              <p className="text-sm text-ink-secondary truncate mt-0.5">
                {activeGame.white} vs {activeGame.black}
              </p>
            </div>

            <div className="flex items-center justify-between gap-4 px-4 py-3.5 rounded-xl bg-app border border-edge">
              <span className="text-xs font-medium text-ink-muted">Current played move</span>
              <span className="font-mono text-base font-bold text-accent tabular-nums">
                {fullReviewProgress?.san
                  ? formatPlayedMoveNotation(
                      fullReviewProgress.moveNumber ??
                        Math.floor(Math.max(0, fullReviewProgress.ply - 1) / 2) + 1,
                      fullReviewProgress.turn ||
                        (fullReviewProgress.ply % 2 === 1 ? 'w' : 'b'),
                      fullReviewProgress.san
                    )
                  : 'Starting…'}
              </span>
            </div>

            <div className="space-y-2">
              <div className="w-full h-2.5 bg-app rounded-full overflow-hidden border border-edge">
                <div
                  className="h-full bg-accent transition-[width] duration-200"
                  style={{
                    width: `${
                      fullReviewProgress && fullReviewProgress.total > 0
                        ? Math.min(100, Math.round((fullReviewProgress.ply / fullReviewProgress.total) * 100))
                        : 0
                    }%`,
                  }}
                />
              </div>
              <div className="flex items-center justify-between text-xs text-ink-secondary tabular-nums">
                <span>
                  {fullReviewProgress
                    ? `${fullReviewProgress.ply} / ${fullReviewProgress.total} moves`
                    : 'Preparing engine…'}
                </span>
                <span>
                  {fullReviewProgress && fullReviewProgress.total > 0
                    ? `${Math.min(100, Math.round((fullReviewProgress.ply / fullReviewProgress.total) * 100))}%`
                    : '0%'}
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => fullReviewAbortRef.current?.abort()}
              className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 min-h-[44px] rounded-xl bg-danger/10 border border-danger/30 hover:bg-danger/20 text-sm font-semibold text-danger cursor-pointer"
            >
              <span>Stop</span>
            </button>
          </section>
        </div>
      ) : (
      /* Main 12-Column Responsive Workspace (~60/40 Desktop Proportions) */
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 items-start flex-1 min-h-0">
        {/* LEFT COLUMN: Dominant Chessboard Studio + Desktop Timeline */}
        <div className="lg:col-span-7 flex flex-col items-center justify-start min-h-0 min-w-0">
          <div className="flex flex-col items-center gap-1.5 w-full max-w-[465px] 2xl:max-w-[550px]">
            {/* Mobile Horizontal Eval Bar */}
            <div className="w-full sm:hidden">
              <EvaluationBar score={currentScoreForBar} orientation={orientation} horizontal={true} />
            </div>

            {/* Top Opponent Bar */}
            {renderPlayerBar(topColor)}

            {/* Tightly Coupled [Eval Bar] + [ChessBoard] Unit */}
            <div className="flex items-stretch justify-center gap-2 w-full">
              <div className="hidden sm:flex shrink-0">
                <EvaluationBar score={currentScoreForBar} orientation={orientation} />
              </div>

              <div className="w-[min(88vw,460px)] sm:w-[min(78vw,490px)] lg:w-[min(100%,520px,calc(100vh-270px))] aspect-square shrink-0">
                {gameFenError ? (
                  <div
                    role="alert"
                    className="w-full h-full rounded-xl bg-rose-950/30 border border-rose-500/40 p-6 flex flex-col items-center justify-center text-center space-y-3"
                  >
                    <span className="text-sm font-bold text-rose-300">Invalid Starting FEN Position</span>
                    <p className="text-xs text-slate-300 max-w-sm">{gameFenError}</p>
                    <Link
                      to="/import"
                      className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold"
                    >
                      Return to Import
                    </Link>
                  </div>
                ) : (
                  <ChessBoard
                    fen={currentFen}
                    orientation={orientation}
                    lastMove={lastMove}
                    bestMove={showArrows ? bestMove : undefined}
                    playedErrorMove={
                      showArrows && showErrorArrow
                        ? isViewingTpPreMove && comparisonPlayedErrorUci
                          ? comparisonPlayedErrorUci
                          : !isExploring &&
                            activeMove &&
                            ['inaccuracy', 'mistake', 'blunder', 'missed_win'].includes(activeMove.classification)
                          ? activeMove.uci
                          : undefined
                        : undefined
                    }
                    correctMove={comparisonCorrectMoveSquares || null}
                    theoryMove={showTheoryArrow && isTheoryMode ? theoryArrowUci : undefined}
                    humanMove={
                      showArrows && humanEnabled && showHumanArrow
                        ? humanPrediction?.topMoves[0]?.uci
                        : undefined
                    }
                    moveBadge={activeMoveBadge}
                    theme={boardTheme}
                    showBestMoveArrow={showArrows}
                    showPlayedErrorArrow={showArrows && showErrorArrow}
                    showTheoryArrow={showArrows && showTheoryArrow}
                    showHumanMoveArrow={showArrows && humanEnabled && showHumanArrow}
                    manualArrows={currentPosAnnotations.arrows}
                    manualHighlights={currentPosAnnotations.highlights}
                    annotationMode={annotationMode}
                    annotationColor={annotationColor}
                    onToggleManualArrow={handleToggleManualArrow}
                    onToggleManualHighlight={handleToggleManualHighlight}
                    interactive={!isRunningFullReview && !gameFenError}
                    onMove={handleUserMove}
                  />
                )}
              </div>
            </div>

            {/* Bottom Player Bar */}
            {renderPlayerBar(bottomColor)}

            {/* Compact Board Utility + Collapsible Secondary Tools */}
            <div className="w-full space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-1.5 text-xs px-2.5 py-1.5 bg-surface border border-edge rounded-xl">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setOrientation((prev) => (prev === 'white' ? 'black' : 'white'))}
                    className="px-2.5 py-1 rounded-lg bg-surface-subtle hover:bg-surface-hover text-ink-secondary hover:text-ink transition-colors flex items-center gap-1 cursor-pointer"
                    title="Flip Board (F)"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">Flip</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setLiveEngineEnabled((v) => !v)}
                    disabled={isRunningFullReview}
                    className={`px-2.5 py-1 rounded-lg transition-colors flex items-center gap-1 cursor-pointer disabled:opacity-50 ${
                      liveEngineEnabled || (isExploring && !isTurningPointBranch)
                        ? 'bg-surface-selected text-accent border border-accent/40 font-semibold'
                        : 'bg-surface-subtle text-ink-secondary hover:text-ink'
                    }`}
                    title="Toggle Live Multi-Line Stockfish Engine"
                  >
                    <Cpu className={`h-3.5 w-3.5 ${isLiveSearching ? 'animate-pulse text-accent' : ''}`} />
                    <span>Engine</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowArrows((v) => !v)}
                    className={`px-2.5 py-1 rounded-lg transition-colors flex items-center gap-1 cursor-pointer ${
                      showArrows
                        ? 'bg-surface-selected text-accent border border-accent/30 font-semibold'
                        : 'bg-surface-subtle text-ink-muted hover:text-ink'
                    }`}
                    title="Toggle Move Arrows"
                  >
                    {showArrows ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                    <span className="hidden sm:inline">Arrows</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      const next = !soundEnabled;
                      setSoundEnabled(next);
                      soundService.setEnabled(next);
                    }}
                    className={`p-1.5 rounded-lg transition-colors flex items-center cursor-pointer ${
                      soundEnabled ? 'bg-surface-subtle text-accent' : 'bg-surface-subtle text-ink-muted'
                    }`}
                    title={soundEnabled ? 'Mute' : 'Unmute'}
                  >
                    {soundEnabled ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
                  </button>
                </div>

                <div className="flex items-center gap-1.5">
                  <select
                    value={boardTheme}
                    onChange={(e) => {
                      const next = e.target.value as BoardThemeId;
                      setBoardTheme(next);
                      saveAppearancePreferences({ boardTheme: next });
                    }}
                    className="bg-surface-subtle border border-edge rounded-lg px-2 py-1 text-xs text-ink cursor-pointer"
                    title="Board Theme"
                    aria-label="Board Theme"
                  >
                    <option value="green">Green</option>
                    <option value="brown">Brown</option>
                    <option value="blue">Blue</option>
                    <option value="slate">Gray</option>
                    <option value="tournament">Tournament</option>
                  </select>

                  <button
                    type="button"
                    onClick={() => setBoardToolsOpen((v) => !v)}
                    aria-expanded={boardToolsOpen}
                    className={`px-2.5 py-1 rounded-lg border text-xs font-semibold cursor-pointer ${
                      boardToolsOpen
                        ? 'bg-surface-selected border-accent text-ink'
                        : 'bg-surface-subtle border-edge text-ink-secondary hover:text-ink'
                    }`}
                  >
                    {boardToolsOpen ? 'Tools ▴' : 'Tools ▾'}
                  </button>
                </div>
              </div>

              {boardToolsOpen && (
                <div className="flex flex-wrap items-center justify-between gap-1.5 text-xs px-2.5 py-1.5 bg-surface-subtle border border-edge rounded-xl">
                  <div className="flex flex-wrap items-center gap-1">
                    {showArrows && (
                      <>
                        <button
                          type="button"
                          onClick={() => setShowErrorArrow((v) => !v)}
                          className={`px-2 py-0.5 rounded font-semibold cursor-pointer border ${
                            showErrorArrow
                              ? 'bg-rose-500/20 text-rose-400 border-rose-500/35'
                              : 'bg-surface text-ink-muted border-edge'
                          }`}
                        >
                          Error Arrow
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowTheoryArrow((v) => !v)}
                          className={`px-2 py-0.5 rounded font-semibold cursor-pointer border ${
                            showTheoryArrow
                              ? 'bg-cyan-500/20 text-cyan-400 border-cyan-500/35'
                              : 'bg-surface text-ink-muted border-edge'
                          }`}
                        >
                          Book Arrow
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const next = !showHumanArrow;
                            setShowHumanArrow(next);
                            if (next && !humanEnabled) setHumanEnabled(true);
                          }}
                          className={`px-2 py-0.5 rounded font-semibold cursor-pointer border ${
                            showHumanArrow && humanEnabled
                              ? 'bg-purple-500/20 text-purple-400 border-purple-500/35'
                              : 'bg-surface text-ink-muted border-edge'
                          }`}
                        >
                          Human Arrow
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => setAnnotationMode((v) => !v)}
                      className={`px-2 py-0.5 rounded font-semibold cursor-pointer border inline-flex items-center gap-1 ${
                        annotationMode
                          ? 'bg-amber-500/20 text-amber-400 border-amber-500/40'
                          : 'bg-surface text-ink-secondary border-edge'
                      }`}
                    >
                      <Pencil className="h-3 w-3" />
                      <span>Draw</span>
                    </button>
                    {annotationMode && (
                      <div className="inline-flex items-center gap-1 px-1">
                        {(['green', 'red', 'blue', 'yellow'] as AnnotationColor[]).map((c) => (
                          <button
                            key={c}
                            type="button"
                            onClick={() => setAnnotationColor(c)}
                            className={`w-3.5 h-3.5 rounded-full cursor-pointer border ${
                              annotationColor === c ? 'border-white scale-110' : 'border-transparent opacity-60'
                            } ${
                              c === 'green'
                                ? 'bg-emerald-500'
                                : c === 'red'
                                ? 'bg-rose-500'
                                : c === 'blue'
                                ? 'bg-sky-500'
                                : 'bg-amber-400'
                            }`}
                            title={`Draw ${c} arrows`}
                          />
                        ))}
                      </div>
                    )}
                    {(currentPosAnnotations.arrows.length > 0 || currentPosAnnotations.highlights.length > 0) && (
                      <button
                        type="button"
                        onClick={handleClearAnnotations}
                        className="p-1 rounded bg-surface text-rose-400 border border-edge cursor-pointer"
                        title="Clear manual arrows & highlights"
                      >
                        <Eraser className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={handleCopyFen}
                      className="px-2 py-0.5 rounded bg-surface border border-edge text-ink-secondary hover:text-ink inline-flex items-center gap-1 cursor-pointer"
                    >
                      {isFenCopied ? <Check className="h-3 w-3 text-accent" /> : <Copy className="h-3 w-3" />}
                      <span>{isFenCopied ? 'Copied' : 'FEN'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleCopyPgn}
                      className="px-2 py-0.5 rounded bg-surface border border-edge text-ink-secondary hover:text-ink inline-flex items-center gap-1 cursor-pointer"
                    >
                      {isPgnCopied ? <Check className="h-3 w-3 text-accent" /> : <Copy className="h-3 w-3" />}
                      <span>{isPgnCopied ? 'Copied!' : 'PGN'}</span>
                    </button>
                    {analysisResult && (
                      <button
                        type="button"
                        onClick={handleExportAnnotatedPgn}
                        className="px-2 py-0.5 rounded bg-surface border border-edge text-accent inline-flex items-center gap-1 cursor-pointer"
                      >
                        <FileCode className="h-3 w-3" />
                        <span>PGN+</span>
                      </button>
                    )}
                  </div>
                </div>
              )}

              <AnalysisControls
                currentPly={displayedCurrentPly}
                totalPlies={displayedTotalPlies}
                onSelectPly={handleControlSelectPly}
                onFlipBoard={() => setOrientation((prev) => (prev === 'white' ? 'black' : 'white'))}
              />

              {showWdlBar && (
                <WdlBar
                  engineWdl={currentWdlForBar}
                  humanWdl={humanEnabled ? humanPrediction?.humanWdl : undefined}
                  depth={liveTelemetry?.depth ?? activeMove?.achievedDepth ?? activeAnalysisResult?.targetDepth}
                  isLegacyAnalysis={Boolean(activeAnalysisResult && isLegacyOrOutdatedAnalysis(activeAnalysisResult))}
                  compact={true}
                />
              )}

              {activeAnalysisResult && (
                <div className="hidden lg:block w-full pt-0.5">
                  <AnalysisGraph
                    moves={activeAnalysisResult.moves}
                    currentPly={currentPly}
                    onSelectPly={(ply) => {
                      clearVariation();
                      setIsTurningPointBranch(false);
                      setCurrentPly(ply);
                      const matchTp = turningPointsAnalysis.allMistakes.find(
                        (m) => m.preMovePly === ply || m.ply === ply
                      );
                      if (matchTp) {
                        setSelectedTurningPointPly(matchTp.ply);
                        setComparisonMode(ply === matchTp.preMovePly ? 'before' : 'played');
                      }
                    }}
                    turningPoints={turningPointsAnalysis.featured}
                    activeTurningPointPly={selectedTurningPoint?.ply ?? null}
                    onSelectTurningPoint={handleSelectTurningPoint}
                    startingFen={gameInitialFen}
                    compact={true}
                  />
                </div>
              )}
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN: Analysis Inspector */}
        <div className="lg:col-span-5 flex flex-col bg-surface border border-edge rounded-2xl overflow-hidden shadow-md min-h-[420px] min-w-0 lg:h-[calc(100vh-8.5rem)]">
          {/* Stockfish 19 WASM Download / Initialization Banner */}
          {(engineProgress.stage === 'checking_cache' ||
            engineProgress.stage === 'downloading_wasm' ||
            engineProgress.stage === 'initializing_worker' ||
            engineProgress.stage === 'loading_nnue' ||
            engineProgress.stage === 'fallback_asm') && (
            <div className="bg-slate-950/90 border-b border-emerald-500/30 px-3.5 py-2 space-y-1 shrink-0">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-emerald-300 font-semibold flex items-center gap-1.5">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  <span>{engineProgress.message}</span>
                </span>
                {engineProgress.percentage !== null && (
                  <span className="font-mono text-emerald-400">{engineProgress.percentage}%</span>
                )}
              </div>
              <div className="w-full h-1 bg-slate-900 rounded-full overflow-hidden">
                <div
                  className="h-full bg-emerald-500 transition-all duration-150"
                  style={{ width: `${engineProgress.percentage ?? 50}%` }}
                />
              </div>
            </div>
          )}

          {/* Legacy Stockfish 10 Migration Banner OR History Switcher */}
          {analysisResult &&
            (isLegacyOrOutdatedAnalysis(analysisResult) || analysisResult.previousAnalysis) && (
              <div className="bg-amber-950/35 border-b border-amber-500/30 px-3.5 py-2 space-y-1.5 shrink-0 text-[11px]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-amber-200 font-semibold">
                    <AlertTriangle className="h-3.5 w-3.5 text-amber-400 shrink-0" />
                    <span>
                      {isLegacyOrOutdatedAnalysis(analysisResult)
                        ? 'Legacy analysis — Stockfish 10 (Classical eval, no WDL)'
                        : viewingOriginalLegacy
                        ? 'Viewing Original Analysis (Preserved)'
                        : `Upgraded to ${analysisResult.engineBuild || 'Stockfish 19 NNUE'}`}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {isLegacyOrOutdatedAnalysis(analysisResult) && (
                      <button
                        type="button"
                        onClick={() => handleRunInPageReview(true)}
                        disabled={isRunningFullReview}
                        className="px-2 py-0.5 rounded bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold cursor-pointer disabled:opacity-50"
                      >
                        Reanalyse with Stockfish 19
                      </button>
                    )}
                    {analysisResult.previousAnalysis && (
                      <>
                        <button
                          type="button"
                          onClick={() => setViewingOriginalLegacy((v) => !v)}
                          className="px-2 py-0.5 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 font-semibold cursor-pointer"
                        >
                          {viewingOriginalLegacy ? 'View New SF19' : 'View Original'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowCompareLegacy((v) => !v)}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-emerald-300 font-semibold cursor-pointer"
                        >
                          <GitCompare className="h-3 w-3" />
                          <span>Compare</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {showCompareLegacy && analysisResult.previousAnalysis && (
                  <div className="grid grid-cols-2 gap-2 pt-1 text-[10px] font-mono">
                    <div className="bg-slate-950/90 border border-slate-800 rounded-lg p-2">
                      <div className="text-amber-300 font-bold mb-0.5">
                        Previous ({analysisResult.previousAnalysis.engineVersion})
                      </div>
                      <div className="text-slate-300">
                        W: {AccuracyService.formatAccuracy(analysisResult.previousAnalysis.whiteAccuracy)} ({analysisResult.previousAnalysis.whiteAcpl ?? '-'} cp)
                      </div>
                      <div className="text-slate-300">
                        B: {AccuracyService.formatAccuracy(analysisResult.previousAnalysis.blackAccuracy)} ({analysisResult.previousAnalysis.blackAcpl ?? '-'} cp)
                      </div>
                    </div>
                    <div className="bg-slate-950/90 border border-emerald-500/30 rounded-lg p-2">
                      <div className="text-emerald-300 font-bold mb-0.5">
                        Current ({analysisResult.engineBuild || analysisResult.engineVersion})
                      </div>
                      <div className="text-slate-100">
                        W: {AccuracyService.formatAccuracy(analysisResult.whiteAccuracy)} ({analysisResult.whiteAcpl ?? '-'} cp)
                      </div>
                      <div className="text-slate-100">
                        B: {AccuracyService.formatAccuracy(analysisResult.blackAccuracy)} ({analysisResult.blackAcpl ?? '-'} cp)
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

          {/* Ongoing Game (*) Provisional Badge & Live Incremental Updater */}
          {(activeGame.result === '*' || analysisResult?.isPartialGame) && (
            <div className="bg-indigo-950/35 border-b border-indigo-500/30 px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] shrink-0">
              <div className="text-indigo-200">
                <strong className="text-indigo-300">Ongoing / Partial Game (*):</strong> Provisional review (
                {analysisResult ? `${analysisResult.analyzedPlies ?? analysisResult.moves.length}/${parsedMainlineMoves.length}` : `${parsedMainlineMoves.length}`}{' '}
                plies).
              </div>
              <button
                type="button"
                onClick={handleOpenUpdateOngoingPgn}
                className="px-2.5 py-0.5 rounded bg-indigo-600 hover:bg-indigo-500 text-white font-bold cursor-pointer"
              >
                Update Ongoing PGN
              </button>
            </div>
          )}
          {/* In-Page Stockfish Game Review Progress OR Quick Launch Bar */}
          {isRunningFullReview && fullReviewProgress ? (
            <div className="bg-emerald-950/50 border-b border-emerald-500/30 px-3.5 py-2.5 space-y-1.5 shrink-0">
              <div className="flex items-center justify-between text-xs">
                <div className="flex items-center gap-2">
                  <Loader2 className="h-3.5 w-3.5 text-emerald-400 animate-spin" />
                  <span className="font-bold text-white">
                    Reviewing Game ({Math.round((fullReviewProgress.ply / Math.max(1, fullReviewProgress.total)) * 100)}%)
                  </span>
                  <span className="font-mono text-[11px] text-emerald-300">
                    {fullReviewProgress.ply}/{fullReviewProgress.total} • {fullReviewProgress.san}
                  </span>
                </div>
                <button
                  onClick={handleStopInPageReview}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/40 text-rose-300 text-[11px] font-semibold cursor-pointer"
                >
                  <StopIcon className="h-2.5 w-2.5" />
                  <span>Stop</span>
                </button>
              </div>
              <div className="w-full h-1.5 bg-slate-950 rounded-full overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-emerald-500 to-teal-400 transition-all duration-200"
                  style={{
                    width: `${Math.min(100, Math.round((fullReviewProgress.ply / Math.max(1, fullReviewProgress.total)) * 100))}%`,
                  }}
                />
              </div>
            </div>
          ) : !analysisResult ? (
            <div className="bg-gradient-to-r from-emerald-950/60 via-slate-900 to-slate-900 border-b border-emerald-500/30 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 shrink-0">
              <div className="space-y-0.5">
                <span className="text-xs font-bold text-emerald-300 flex items-center gap-1.5">
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>Chess.com-Style Game Review Ready</span>
                </span>
                <p className="text-[11px] text-slate-400">
                  Run Stockfish review for accuracy &amp; move badges, or drag pieces now.
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                <select
                  value={reviewDepth}
                  onChange={(e) => setReviewDepth(Number(e.target.value))}
                  className="px-2 py-1 rounded-lg bg-slate-950 border border-slate-700 text-[11px] font-mono text-slate-200"
                  title="Stockfish Analysis Depth"
                >
                  <option value={10}>Fast (d10)</option>
                  <option value={12}>Balanced (d12)</option>
                  <option value={15}>Deep (d15)</option>
                </select>
                <button
                  onClick={() => handleRunInPageReview(false)}
                  className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs shadow transition-colors cursor-pointer"
                >
                  Analyze Game
                </button>
              </div>
            </div>
          ) : null}

          {fullReviewError && (
            <div className="bg-rose-950/40 border-b border-rose-500/30 px-3.5 py-2 text-xs text-rose-300 shrink-0">
              {fullReviewError}
            </div>
          )}

          {/* Live Stockfish Multi-PV Engine Strip (shown when user enables Live Engine or custom manual variation) */}
          {(liveEngineEnabled || (isExploring && !isTurningPointBranch)) && !isRunningFullReview && (
            <div className="bg-slate-950/85 border-b border-indigo-500/30 px-3.5 py-2 space-y-1.5 shrink-0">
              <div className="flex items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2">
                  {isLiveSearching ? (
                    <Loader2 className="h-3.5 w-3.5 text-emerald-400 animate-spin shrink-0" />
                  ) : (
                    <Cpu className="h-3.5 w-3.5 text-indigo-400 shrink-0" />
                  )}
                  <span className="font-bold text-slate-200 text-[11px] uppercase tracking-wider">
                    Stockfish Live
                  </span>
                  {liveTelemetry && (
                    <span className="text-[11px] font-mono text-slate-400">
                      d{liveTelemetry.depth}
                      {liveTelemetry.nps > 0 ? ` • ${Math.round(liveTelemetry.nps / 1000)}k n/s` : ''}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1.5">
                  {bestMove && (
                    <button
                      onClick={() => handlePlayUciMove(bestMove)}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-600/20 hover:bg-emerald-600/40 border border-emerald-500/40 text-emerald-300 font-semibold text-[11px] cursor-pointer"
                    >
                      <Play className="h-2.5 w-2.5" />
                      <span>Play Best</span>
                    </button>
                  )}
                  <button
                    onClick={() => setLiveEngineEnabled((v) => !v)}
                    className="text-[11px] text-slate-400 hover:text-white px-1.5 py-0.5 rounded bg-slate-900 border border-slate-800 cursor-pointer"
                  >
                    {liveEngineEnabled ? 'Hide' : 'On'}
                  </button>
                </div>
              </div>

              {/* Multi-PV Top Lines */}
              {liveTelemetry?.topLines && liveTelemetry.topLines.length > 0 ? (
                <div className="space-y-1">
                  {liveTelemetry.topLines.slice(0, 3).map((line, i) => {
                    const scoreStr = UciParser.formatScore(line.score);
                    const isPositive = line.score.value >= 0;
                    const pvTxt =
                      line.pvSan && line.pvSan.length > 0 ? line.pvSan.join(' ') : line.pv.slice(0, 5).join(' ');
                    return (
                      <button
                        key={line.multipv}
                        onClick={() => handlePlayUciMove(line.bestMove || line.pv[0])}
                        className="w-full min-w-0 overflow-hidden text-left flex items-center gap-2 px-2 py-1 rounded-md bg-slate-900/90 hover:bg-slate-800 border border-slate-800/80 transition-colors cursor-pointer group"
                        title="Click to play this engine line on the board"
                      >
                        <span
                          className={`px-1.5 py-0.5 rounded font-mono font-bold text-[10px] w-12 text-center shrink-0 ${
                            isPositive
                              ? 'bg-slate-100 text-slate-950'
                              : 'bg-slate-800 text-slate-200 border border-slate-700'
                          }`}
                        >
                          {scoreStr}
                        </span>
                        <span
                          className={`font-mono text-[11px] truncate ${
                            i === 0 ? 'text-emerald-300 font-semibold' : 'text-slate-300'
                          } group-hover:text-white`}
                        >
                          {pvTxt}
                        </span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="text-[11px] font-mono text-slate-400 px-1">
                  {liveError || (isLiveSearching ? 'Calculating top engine lines...' : 'Make a move on the board to analyze')}
                </div>
              )}

              {/* Custom Variation Breadcrumb */}
              {variationMoves.length > 0 && (
                <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-800/80">
                  <div className="flex items-center gap-1 overflow-x-auto scrollbar-none min-w-0">
                    <GitBranch className="h-3 w-3 text-indigo-400 shrink-0" />
                    <button
                      onClick={() => {
                        if (branchBasePly !== null) {
                          setVariationIndex(-1);
                          setCurrentPly(branchBasePly);
                        }
                      }}
                      className={`px-1.5 py-0.5 rounded text-[11px] font-mono shrink-0 cursor-pointer ${
                        !isExploring ? 'bg-slate-700 text-white font-bold' : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      Ply {branchBasePly}
                    </button>
                    {variationMoves.map((vm, idx) => {
                      const moveMeta = getMoveDisplayMeta(vm.ply, gameInitialFen);
                      const moveNum = moveMeta.moveNumber;
                      const badge = vm.classification
                        ? ClassificationService.getBadgeDetails(vm.classification)
                        : null;
                      return (
                        <button
                          key={`${vm.ply}-${vm.uci}-${idx}`}
                          onClick={() => setVariationIndex(idx)}
                          className={`px-1.5 py-0.5 rounded text-[11px] font-mono shrink-0 inline-flex items-center gap-1 cursor-pointer ${
                            idx === variationIndex
                              ? 'bg-indigo-600/40 border border-indigo-400/50 text-white font-bold'
                              : 'bg-slate-900 text-slate-300 hover:bg-slate-800'
                          }`}
                        >
                          <span>
                            {moveNum}
                            {vm.turn === 'w' ? '.' : '...'}
                            {vm.san}
                          </span>
                          {badge && <span className={badge.textClass}>{badge.icon}</span>}
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {isExploring && (
                      <button
                        onClick={() => {
                          if (variationIndex > 0) {
                            setVariationMoves((prev) => prev.slice(0, variationIndex));
                            setVariationIndex(variationIndex - 1);
                          } else {
                            clearVariation();
                          }
                        }}
                        className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-[10px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Undo2 className="h-3 w-3" />
                        <span>Undo</span>
                      </button>
                    )}
                    <button
                      onClick={clearVariation}
                      className="px-2 py-0.5 rounded bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/40 text-rose-300 text-[10px] font-bold cursor-pointer"
                    >
                      Back to Game
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Tab Bar: Review, Moves, Report, Human, Openings, Drills */}
          <div className="flex items-center border-b border-edge bg-surface-subtle p-1 gap-1 text-xs font-semibold shrink-0 overflow-x-auto scrollbar-none">
            <button
              type="button"
              onClick={() => setActiveTab('insight')}
              className={`flex-1 min-w-[66px] min-h-[38px] py-1.5 px-2 text-center rounded-lg transition-colors flex items-center justify-center gap-1 cursor-pointer shrink-0 ${
                activeTab === 'insight'
                  ? 'bg-surface text-success font-bold shadow-sm border border-edge'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              <Lightbulb className="h-3.5 w-3.5 shrink-0" />
              <span>Review</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('moves')}
              className={`flex-1 min-w-[64px] min-h-[38px] py-1.5 px-2 text-center rounded-lg transition-colors flex items-center justify-center gap-1 cursor-pointer shrink-0 ${
                activeTab === 'moves'
                  ? 'bg-surface text-success font-bold shadow-sm border border-edge'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              <ListFilter className="h-3.5 w-3.5 shrink-0" />
              <span>Moves</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('report')}
              className={`flex-1 min-w-[64px] min-h-[38px] py-1.5 px-2 text-center rounded-lg transition-colors flex items-center justify-center gap-1 cursor-pointer shrink-0 ${
                activeTab === 'report'
                  ? 'bg-surface text-success font-bold shadow-sm border border-edge'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              <BarChart2 className="h-3.5 w-3.5 shrink-0" />
              <span>Report</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveTab('human');
                if (!humanEnabled && !humanOptedOutRef.current) {
                  setHumanEnabled(true);
                }
              }}
              className={`flex-1 min-w-[64px] min-h-[38px] py-1.5 px-2 text-center rounded-lg transition-colors flex items-center justify-center gap-1 cursor-pointer shrink-0 ${
                activeTab === 'human'
                  ? 'bg-surface text-purple-500 dark:text-purple-400 font-bold shadow-sm border border-edge'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              <Brain className="h-3.5 w-3.5 shrink-0" />
              <span>Human</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('opening')}
              className={`flex-1 min-w-[74px] min-h-[38px] py-1.5 px-2 text-center rounded-lg transition-colors flex items-center justify-center gap-1 cursor-pointer shrink-0 ${
                activeTab === 'opening'
                  ? 'bg-surface text-success font-bold shadow-sm border border-edge'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              <BookOpen className="h-3.5 w-3.5 shrink-0" />
              <span>Openings</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('drills')}
              className={`flex-1 min-w-[60px] min-h-[38px] py-1.5 px-2 text-center rounded-lg transition-colors flex items-center justify-center gap-1 cursor-pointer shrink-0 ${
                activeTab === 'drills'
                  ? 'bg-surface text-rose-500 dark:text-rose-400 font-bold shadow-sm border border-edge'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              <Target className="h-3.5 w-3.5 shrink-0" />
              <span>Drills</span>
            </button>
          </div>

          {/* Tab Content Panes */}
          <div className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-4 space-y-3">
            {activeAnalysisResult && !isExploring && !isTheoryMode && !activeDrill && !isRunningFullReview &&
              (activeTab === 'insight' || activeTab === 'moves') && (
              <CoachCard result={activeAnalysisResult}
                ply={isViewingTpPreMove && comparisonMode==='before' && selectedTurningPoint ? selectedTurningPoint.ply : Math.max(1,currentPly)}
                before={(isViewingTpPreMove && comparisonMode==='before') || currentPly===0} />
            )}
            {/* TAB 1: REVIEW — TURNING POINTS WORKSPACE */}
            {activeTab === 'insight' && (
              <div className="space-y-3">
                {isExploring && !isTurningPointBranch && activeVarMove && (
                  <div className="rounded-xl bg-surface-subtle border border-edge p-3 space-y-1.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-bold text-ink">
                        Exploring{' '}
                        {getMoveDisplayMeta(activeVarMove.ply, gameInitialFen).prefix}{' '}
                        {activeVarMove.san}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          clearVariation();
                          setIsTurningPointBranch(false);
                        }}
                        className="text-[11px] font-semibold text-success hover:underline cursor-pointer"
                      >
                        Back to game
                      </button>
                    </div>
                    <p className="text-ink-secondary">
                      {activeVarMove.isAnalyzing
                        ? liveTelemetry
                          ? `Evaluating at depth ${liveTelemetry.depth} (${liveTelemetry.rawScoreString})...`
                          : 'Evaluating your variation with Stockfish...'
                        : activeVarMove.commentary || 'Variation evaluated.'}
                    </p>
                  </div>
                )}

                <TurningPointsPanel
                  game={activeGame}
                  analysisResult={activeAnalysisResult}
                  turningPoints={turningPointsAnalysis}
                  selectedTurningPoint={selectedTurningPoint}
                  comparisonMode={derivedComparisonMode}
                  activeMainlinePly={currentPly}
                  totalMainlinePlies={totalMainlinePlies}
                  activeVariationIndex={variationIndex}
                  coachLevel={coachLevel}
                  onChangeCoachLevel={setCoachLevel}
                  isRunningFullReview={isRunningFullReview}
                  fullReviewProgress={fullReviewProgress}
                  isLiveSearching={isLiveSearching}
                  onRunAnalysis={() => handleRunInPageReview(false)}
                  onSelectTurningPoint={handleSelectTurningPoint}
                  onSelectBeforeMove={handleCompareBeforeMove}
                  onSelectPlayedMove={handleComparePlayedMove}
                  onStepPlayedMove={handleStepPlayedMove}
                  onSelectBetterMove={handleCompareBetterMove}
                  onStepBetterMove={handleStepBetterMove}
                  onResetPosition={handleResetTurningPoint}
                  onAnalyseDeeper={handleAnalyseDeeperForTp}
                  onOpenMovesTab={() => setActiveTab('moves')}
                  activeWdl={currentWdlForBar}
                  mobileTimelineSlot={
                    activeAnalysisResult ? (
                      <AnalysisGraph
                        moves={activeAnalysisResult.moves}
                        currentPly={currentPly}
                        onSelectPly={(ply) => {
                          clearVariation();
                          setIsTurningPointBranch(false);
                          setCurrentPly(ply);
                          const matchTp = turningPointsAnalysis.allMistakes.find(
                            (m) => m.preMovePly === ply || m.ply === ply
                          );
                          if (matchTp) {
                            setSelectedTurningPointPly(matchTp.ply);
                          }
                        }}
                        turningPoints={turningPointsAnalysis.featured}
                        activeTurningPointPly={selectedTurningPoint?.ply ?? null}
                        onSelectTurningPoint={handleSelectTurningPoint}
                        startingFen={gameInitialFen}
                        compact={true}
                      />
                    ) : undefined
                  }
                />
              </div>
            )}

            {/* TAB 1B: HUMAN MOVE PREDICTION (MAIA-3 5M ONNX) */}
            {activeTab === 'human' && (
              <HumanPredictionPanel
                game={activeGame}
                turn={sideToMove}
                enabled={humanEnabled}
                onToggleEnabled={(next) => {
                  humanOptedOutRef.current = !next;
                  setHumanEnabled(next);
                }}
                showArrow={showHumanArrow}
                onToggleArrow={setShowHumanArrow}
                selfElo={humanSelfElo}
                oppoElo={humanOppoElo}
                onChangeElos={(s, o) => {
                  setHumanSelfElo(s);
                  setHumanOppoElo(o);
                }}
                prediction={humanPrediction}
                isPredicting={isHumanPredicting}
                progress={maiaProgress}
                error={humanError}
                engineEval={
                  liveTelemetry?.bestMove
                    ? {
                        depth: liveTelemetry.depth,
                        score: liveTelemetry.score,
                        bestMove: liveTelemetry.bestMove,
                        pv: liveTelemetry.pv,
                        topLines: liveTelemetry.topLines,
                        wdl: liveTelemetry.wdl,
                      }
                    : currentEngineEvalForHuman
                }
                onPlayMove={handlePlayUciMove}
                onRetry={triggerHumanPrediction}
                onUnloadModel={async () => {
                  humanOptedOutRef.current = true;
                  setHumanEnabled(false);
                  setHumanPrediction(null);
                  await maiaHumanService.clearCacheAndUnload();
                }}
              />
            )}

            {/* TAB 2: MOVES LIST */}
            {activeTab === 'moves' && (
              <div className="h-full min-h-[300px]">
                {activeAnalysisResult ? (
                  <MoveList
                    moves={activeAnalysisResult.moves}
                    currentPly={currentPly}
                    initialFen={gameInitialFen}
                    onSelectPly={(ply) => {
                      clearVariation();
                      setIsTurningPointBranch(false);
                      setCurrentPly(ply);
                      const matchTp = turningPointsAnalysis.allMistakes.find(
                        (m) => m.preMovePly === ply || m.ply === ply
                      );
                      if (matchTp) {
                        setSelectedTurningPointPly(matchTp.ply);
                      }
                    }}
                  />
                ) : parsedMainlineMoves.length > 0 ? (
                  <div className="flex flex-col h-full space-y-2.5">
                    <div className="p-2.5 rounded-xl bg-emerald-950/25 border border-emerald-500/30 flex items-center justify-between text-xs">
                      <span className="text-slate-300">Click any move to jump or run Game Review</span>
                      <button
                        onClick={() => handleRunInPageReview(false)}
                        className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold cursor-pointer"
                      >
                        Analyze
                      </button>
                    </div>
                    <div className="grid grid-cols-2 gap-1 overflow-y-auto p-1.5 bg-slate-950/60 border border-slate-800 rounded-xl">
                      {parsedMainlineMoves.map((m) => {
                        const moveNum = getMoveDisplayMeta(m.ply, gameInitialFen).moveNumber;
                        const active = m.ply === currentPly && !isExploring;
                        return (
                          <button
                            key={m.ply}
                            onClick={() => {
                              clearVariation();
                              setIsTurningPointBranch(false);
                              setCurrentPly(m.ply);
                            }}
                            className={`text-left px-2.5 py-1.5 rounded-lg text-xs font-mono transition-colors cursor-pointer ${
                              active
                                ? 'bg-emerald-600/30 text-emerald-300 font-bold border border-emerald-500/40'
                                : 'text-slate-300 hover:bg-slate-800'
                            }`}
                          >
                            <span className="text-slate-500 mr-1.5">
                              {moveNum}
                              {m.turn === 'w' ? '.' : '...'}
                            </span>
                            <span>{m.san}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-slate-400 text-center py-10">
                    Run Stockfish analysis to view detailed move classifications and evaluations.
                  </p>
                )}
              </div>
            )}

            {/* TAB 3: REPORT & ACCURACY */}
            {activeTab === 'report' && (
              <div className="space-y-4">
                {activeAnalysisResult ? (
                  <>
                    <AccuracyCard
                      result={activeAnalysisResult}
                      whitePlayer={activeGame.white}
                      blackPlayer={activeGame.black}
                      whiteElo={activeGame.whiteElo}
                      blackElo={activeGame.blackElo}
                    />

                    <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex flex-wrap items-center gap-2">
                        <label className="text-[11px] text-slate-400">Formula:</label>
                        <select
                          value={activeAnalysisResult.accuracyMode || 'standard'}
                          onChange={async (e) => {
                            const nextMode = e.target.value as 'standard' | 'balanced' | 'lichess';
                            const updated = AccuracyService.recalculateGameAccuracy(activeAnalysisResult, nextMode);
                            const saved = await storageService.saveAnalysisResultWithHistory(updated, true);
                            setAnalysisResult(saved);
                            seedCacheFromResult(saved);
                          }}
                          disabled={isRunningFullReview || viewingOriginalLegacy}
                          className="px-2 py-1 rounded-lg bg-slate-900 border border-slate-700 text-slate-200 text-[11px] focus:outline-none focus:border-emerald-500"
                          title="Recalculate accuracy from existing engine evaluations"
                        >
                          <option value="standard">Standard</option>
                          <option value="balanced">Balanced (Phase 5)</option>
                          <option value="lichess">Lichess-Inspired</option>
                        </select>
                        <button
                          onClick={() => handleRunInPageReview(true)}
                          disabled={isRunningFullReview}
                          className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold transition-colors inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          <RefreshCw className="h-3.5 w-3.5 text-emerald-400" />
                          <span>Reanalyse Engine</span>
                        </button>
                      </div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <Link
                          to={buildPlayerRoute({ username: activeGame.white, tab: 'overview' })}
                          className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold transition-colors inline-flex items-center gap-1"
                        >
                          <span>{activeGame.white} Profile</span>
                        </Link>
                        <Link
                          to={`/report?gameId=${encodeURIComponent(activeGame.id)}`}
                          className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold transition-colors inline-flex items-center gap-1"
                        >
                          <span>Open Report Page</span>
                          <ChevronRight className="h-3 w-3" />
                        </Link>
                      </div>
                    </div>

                    {singleGameIntelligence && (
                      <div className="space-y-2.5 pt-1">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span className="font-bold text-slate-200">Single-Game Skill Radar</span>
                          <div className="flex items-center gap-1">
                            {([
                              ['both', 'Both Overlay'],
                              ['white', 'White'],
                              ['black', 'Black'],
                            ] as const).map(([mode, label]) => (
                              <button
                                key={mode}
                                type="button"
                                onClick={() => setReviewRadarView(mode)}
                                className={`px-2 py-0.5 rounded text-[10px] font-bold cursor-pointer border ${
                                  reviewRadarView === mode
                                    ? 'bg-emerald-600 text-white border-emerald-500'
                                    : 'bg-slate-900 text-slate-300 border-slate-700'
                                }`}
                              >
                                {label}
                              </button>
                            ))}
                          </div>
                        </div>

                        <RadarChart
                          title="Single-Game Ability Profile"
                          scopeLabel="Single-Game Scope"
                          methodologyLabel={singleGameIntelligence.summary.methodology.formulaLabel}
                          versionLabel={`Depth ${singleGameIntelligence.summary.methodology.targetDepth}`}
                          compact={true}
                          primaryName={
                            reviewRadarView === 'black'
                              ? `${activeGame.black} (Black)`
                              : `${activeGame.white} (White)`
                          }
                          primaryColor={reviewRadarView === 'black' ? '#3b82f6' : '#10b981'}
                          primaryMetrics={
                            reviewRadarView === 'black'
                              ? singleGameIntelligence.blackRadar
                              : singleGameIntelligence.whiteRadar
                          }
                          secondaryName={
                            reviewRadarView === 'both' ? `${activeGame.black} (Black)` : undefined
                          }
                          secondaryColor="#3b82f6"
                          secondaryMetrics={
                            reviewRadarView === 'both' ? singleGameIntelligence.blackRadar : undefined
                          }
                        />
                      </div>
                    )}
                  </>
                ) : (
                  <div className="text-center py-8 space-y-3">
                    <p className="text-xs text-slate-400">Analysis pending for this game.</p>
                    <button
                      onClick={() => handleRunInPageReview(false)}
                      disabled={isRunningFullReview}
                      className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition-colors cursor-pointer"
                    >
                      Analyse with Stockfish WASM
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* TAB 4: INTERACTIVE OPENING THEORY ON MAIN BOARD */}
            {activeTab === 'opening' && (
              <div className="space-y-3.5">
                {openingAnalysis ? (
                  <>
                    <div className="bg-slate-950 p-3.5 rounded-xl border border-slate-800 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="px-2 py-0.5 rounded text-[11px] font-mono font-bold bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
                          ECO {openingAnalysis.opening.eco}
                        </span>
                        <span className="text-[11px] font-mono text-slate-400">
                          {openingAnalysis.matchedPlies} book plies
                        </span>
                      </div>

                      <h3 className="text-sm font-bold text-white">
                        {openingAnalysis.opening.name}
                      </h3>

                      {/* Clickable Theory Moves (updates main chessboard directly!) */}
                      <div className="flex flex-wrap gap-1 pt-1">
                        {theoryMovesList.map((san, idx) => {
                          const plyNum = idx + 1;
                          const moveNum = Math.floor(idx / 2) + 1;
                          const isWhite = idx % 2 === 0;
                          const isSelected = isTheoryMode && theoryReplayPly === plyNum;
                          return (
                            <button
                              key={`${plyNum}-${san}`}
                              onClick={() => {
                                setActiveDrillIndex(null);
                                setIsTheoryAutoPlaying(false);
                                setTheoryReplayPly(plyNum);
                              }}
                              className={`px-2 py-1 rounded-md text-xs font-mono transition-colors cursor-pointer ${
                                isSelected
                                  ? 'bg-cyan-600 text-white font-bold shadow'
                                  : 'bg-slate-900 hover:bg-slate-800 text-slate-200 border border-slate-800'
                              }`}
                            >
                              {isWhite ? `${moveNum}. ` : ''}
                              {san}
                            </button>
                          );
                        })}
                      </div>

                      {/* Inline Theory Replay Controls on Main Board */}
                      <div className="flex items-center justify-between gap-1 pt-2 border-t border-slate-800/80">
                        <div className="flex items-center gap-1">
                          <button
                            onClick={() => {
                              setIsTheoryAutoPlaying(false);
                              setTheoryReplayPly(0);
                            }}
                            title="Start opening"
                            className="p-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-300 cursor-pointer"
                          >
                            <ChevronsLeft className="h-3.5 w-3.5" />
                          </button>
                          <button
                            onClick={() => {
                              setIsTheoryAutoPlaying(false);
                              setTheoryReplayPly((p) => Math.max(0, (p ?? 1) - 1));
                            }}
                            title="Previous theory move"
                            className="p-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-300 cursor-pointer"
                          >
                            <ChevronLeft className="h-3.5 w-3.5" />
                          </button>
                          <button
                            onClick={() => {
                              if (!isTheoryMode) setTheoryReplayPly(0);
                              setIsTheoryAutoPlaying((v) => !v);
                            }}
                            title="Auto-play theory"
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                              isTheoryAutoPlaying
                                ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                                : 'bg-emerald-600 hover:bg-emerald-500 text-white'
                            }`}
                          >
                            {isTheoryAutoPlaying ? 'Pause' : 'Auto-Play'}
                          </button>
                          <button
                            onClick={() => {
                              setIsTheoryAutoPlaying(false);
                              setTheoryReplayPly((p) =>
                                Math.min(theoryMovesList.length, (p ?? 0) + 1)
                              );
                            }}
                            title="Next theory move"
                            className="p-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-300 cursor-pointer"
                          >
                            <ChevronRight className="h-3.5 w-3.5" />
                          </button>
                          <button
                            onClick={() => {
                              setIsTheoryAutoPlaying(false);
                              setTheoryReplayPly(theoryMovesList.length);
                            }}
                            title="End opening"
                            className="p-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-300 cursor-pointer"
                          >
                            <ChevronsRight className="h-3.5 w-3.5" />
                          </button>
                        </div>

                        {isTheoryMode && (
                          <button
                            onClick={() => {
                              setTheoryReplayPly(null);
                              setIsTheoryAutoPlaying(false);
                            }}
                            className="px-2 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/40 text-rose-300 text-[11px] font-bold cursor-pointer"
                          >
                            Return to Game
                          </button>
                        )}
                      </div>
                    </div>

                    {openingAnalysis.deviation ? (
                      <div className="bg-amber-950/20 border border-amber-500/30 p-3 rounded-xl text-xs space-y-1">
                        <span className="font-bold text-amber-300 block">
                          Line Branch / Novelty at Ply {openingAnalysis.deviation.ply}:
                        </span>
                        <p className="text-slate-300">
                          Game played <strong className="text-white">{openingAnalysis.deviation.playedMove}</strong>; one common book mainline is{' '}
                          <strong className="text-emerald-400">
                            {openingAnalysis.deviation.theoreticalMove}
                          </strong>
                          . (Deviating from one database line is not automatically an error.)
                        </p>
                      </div>
                    ) : (
                      <div className="bg-emerald-950/20 border border-emerald-500/30 p-3 rounded-xl text-xs text-emerald-300">
                        Game moves matched established opening book theory!
                      </div>
                    )}

                    {/* Candidate Continuations (clickable to explore on main board) */}
                    {openingAnalysis.candidateContinuations.length > 0 && (
                      <div className="bg-slate-950 p-3 rounded-xl border border-slate-800 space-y-2">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 block">
                          Book Continuations (Click to Explore)
                        </span>
                        <div className="flex flex-wrap gap-1.5">
                          {openingAnalysis.candidateContinuations.map((c) => (
                            <button
                              key={`${c.eco}-${c.move}`}
                              onClick={() => {
                                const uci = PositionService.sanToUci(currentFen, c.move);
                                if (uci) handlePlayUciMove(uci);
                              }}
                              className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-emerald-600/20 border border-slate-700 hover:border-emerald-500/40 text-xs font-mono text-emerald-300 cursor-pointer"
                              title={c.openingName}
                            >
                              {c.move} <span className="text-[10px] text-slate-500">({c.eco})</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Strategic Plans & Typical Mistakes */}
                    {(() => {
                      const guide = getOpeningGuidance(
                        openingAnalysis.opening.eco,
                        openingAnalysis.opening.name
                      );
                      return (
                        <div className="bg-slate-950 p-3 rounded-xl border border-slate-800 space-y-2 text-xs">
                          <div>
                            <span className="font-bold text-emerald-400 block mb-1">Strategic Plans</span>
                            <ul className="list-disc list-inside text-slate-300 space-y-0.5 text-[11px]">
                              {guide.plans.map((p, idx) => (
                                <li key={idx}>{p}</li>
                              ))}
                            </ul>
                          </div>
                          <div>
                            <span className="font-bold text-amber-400 block mb-1">Typical Mistakes to Avoid</span>
                            <ul className="list-disc list-inside text-slate-400 space-y-0.5 text-[11px]">
                              {guide.typicalMistakes.map((m, idx) => (
                                <li key={idx}>{m}</li>
                              ))}
                            </ul>
                          </div>
                        </div>
                      );
                    })()}

                    <div className="flex justify-end">
                      <Link
                        to="/openings"
                        className="text-xs text-slate-400 hover:text-white flex items-center gap-1"
                      >
                        <span>Browse {getOpeningDatabaseMetadata().totalEntries > 0 ? getOpeningDatabaseMetadata().totalEntries.toLocaleString() : 'opening'} lines</span>
                        <ChevronRight className="h-3 w-3" />
                      </Link>
                    </div>
                  </>
                ) : (
                  <p className="text-xs text-slate-400 text-center py-8">
                    No verified opening recognized for this move sequence.
                  </p>
                )}
              </div>
            )}

            {/* TAB 5: DRILLS & MISTAKE PRACTICE ON MAIN BOARD */}
            {activeTab === 'drills' && (
              <div className="space-y-3">
                {improvementPlan && improvementPlan.practicePositions.length > 0 ? (
                  <>
                    {activeDrill && (
                      <div className="bg-slate-950 border border-rose-500/40 rounded-xl p-3 space-y-2 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-rose-300">
                            Main-Board Drill ({activeDrillIndex! + 1}/{improvementPlan.practicePositions.length})
                          </span>
                          <button
                            onClick={() => {
                              setActiveDrillIndex(null);
                              setDrillFeedback(null);
                            }}
                            className="text-[11px] text-slate-400 hover:text-white cursor-pointer"
                          >
                            Exit Drill
                          </button>
                        </div>
                        <p className="text-slate-300">
                          Move {activeDrill.moveNumber} ({activeDrill.playerColor}): Game played{' '}
                          <strong className="text-rose-400 font-mono">{activeDrill.playedSan}</strong>. Find the best move on the board!
                        </p>
                        {drillFeedback && (
                          <div
                            className={`p-2 rounded-lg text-xs font-medium ${
                              drillFeedback.isCorrect
                                ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                                : 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                            }`}
                          >
                            {drillFeedback.text}
                          </div>
                        )}
                      </div>
                    )}

                    <div className="space-y-1.5">
                      {improvementPlan.practicePositions.map((pos, idx) => (
                        <button
                          key={pos.id}
                          onClick={() => {
                            clearVariation();
                            setActiveDrillIndex(idx);
                            setDrillFen(pos.fenBefore);
                            setDrillFeedback(null);
                          }}
                          className={`w-full text-left p-2.5 rounded-xl border text-xs flex items-center justify-between transition-colors cursor-pointer ${
                            activeDrillIndex === idx
                              ? 'bg-rose-950/30 border-rose-500/50 text-white'
                              : 'bg-slate-950/70 border-slate-800 hover:bg-slate-800/60 text-slate-300'
                          }`}
                        >
                          <div>
                            <span className="font-mono font-bold text-rose-400 mr-2">
                              {pos.moveNumber}{pos.turn === 'w' ? '.' : '...'} {pos.playedSan}
                            </span>
                            <span className="text-[11px] text-slate-400 capitalize">({pos.classification})</span>
                          </div>
                          <span className="font-mono text-[11px] text-emerald-400">Practice →</span>
                        </button>
                      ))}
                    </div>

                    <Link
                      to={`/drills?gameId=${encodeURIComponent(activeGame.id)}`}
                      className="w-full py-2.5 px-3 rounded-xl bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-300 hover:text-white font-bold text-xs transition-colors flex items-center justify-center gap-1.5"
                    >
                      <Award className="h-3.5 w-3.5 text-amber-400" />
                      <span>Open Full Drills Trainer</span>
                    </Link>
                  </>
                ) : (
                  <div className="text-center py-8 space-y-2">
                    <p className="text-xs text-slate-300 font-bold">No blunders recorded in this game!</p>
                    <p className="text-xs text-slate-400">You played solidly throughout.</p>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
      )}

      {/* Update Ongoing (*) PGN Modal */}
      {isUpdatePgnOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setIsUpdatePgnOpen(false)}
        >
          <form
            onSubmit={handleSubmitOngoingPgnUpdate}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xl bg-slate-900 border border-slate-700 rounded-2xl p-5 shadow-2xl space-y-3 text-xs"
          >
            <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
              <h3 className="font-bold text-white text-sm">Update Ongoing PGN</h3>
              <button
                type="button"
                onClick={() => setIsUpdatePgnOpen(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                Close
              </button>
            </div>
            <p className="text-slate-400">
              Paste the updated PGN text for this ongoing game. Compatible prefix evaluations from Stockfish 19 are reused automatically and no duplicate game entry is created.
            </p>
            <textarea
              rows={8}
              value={updatePgnText}
              onChange={(e) => setUpdatePgnText(e.target.value)}
              className="w-full p-3 rounded-xl bg-slate-950 border border-slate-800 text-slate-100 font-mono text-xs focus:outline-none focus:border-emerald-500"
            />
            {updatePgnError && (
              <div
                role="alert"
                className="p-3 rounded-lg bg-rose-950/50 border border-rose-500/40 text-rose-200 space-y-1.5"
              >
                <div className="font-bold text-rose-300">{updatePgnError}</div>
                {updatePgnCompatibilityReasons.length > 0 && (
                  <ul className="list-disc pl-4 space-y-0.5 text-[11px] text-rose-200/90">
                    {updatePgnCompatibilityReasons.map((reason, idx) => (
                      <li key={idx}>{reason}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}
            <div className="flex flex-wrap justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setIsUpdatePgnOpen(false)}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-semibold cursor-pointer"
              >
                Cancel
              </button>
              {updatePgnCanImportSeparate && (
                <button
                  type="button"
                  onClick={handleImportUpdatedPgnAsSeparate}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold cursor-pointer"
                >
                  Import as Separate Game
                </button>
              )}
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold cursor-pointer"
              >
                Update &amp; Analyse New Moves
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Interactive Modals */}
      {improvementPlan && (
        <MistakeTrainerModal
          isOpen={isMistakeTrainerOpen}
          onClose={() => setIsMistakeTrainerOpen(false)}
          positions={improvementPlan.practicePositions}
          theme={boardTheme}
        />
      )}

      {improvementPlan && (
        <ImprovementPlanModal
          isOpen={isImprovementPlanOpen}
          onClose={() => setIsImprovementPlanOpen(false)}
          plan={improvementPlan}
          onLaunchMistakeTrainer={() => setIsMistakeTrainerOpen(true)}
          onLaunchOpeningCoach={() => {
            setIsImprovementPlanOpen(false);
            setActiveTab('opening');
            setTheoryReplayPly(0);
          }}
        />
      )}
    </div>
  );
};
