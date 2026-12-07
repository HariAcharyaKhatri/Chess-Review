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
} from '../types/chess';
import { storageService } from '../storage/indexedDb';
import { sessionManager } from '../analysis/sessionManager';
import { PgnParser } from '../chess/pgnParser';
import { ChessBoard } from '../components/ChessBoard/ChessBoard';
import { EvaluationBar } from '../components/EvaluationBar/EvaluationBar';
import { MoveList } from '../components/MoveList/MoveList';
import { AnalysisGraph } from '../components/AnalysisGraph/AnalysisGraph';
import { AccuracyCard } from '../components/AccuracyCard/AccuracyCard';
import { ReviewSummary } from '../components/ReviewSummary/ReviewSummary';
import { AnalysisControls } from '../components/AnalysisControls/AnalysisControls';
import { OpeningCoachModal } from '../components/OpeningCoach/OpeningCoachModal';
import { MistakeTrainerModal } from '../components/MistakeTrainer/MistakeTrainerModal';
import { ImprovementPlanModal } from '../components/ImprovementPlan/ImprovementPlanModal';
import { analyzeOpening, OpeningAnalysisResult } from '../chess/openings';
import { ImprovementService, PersonalizedImprovementPlan } from '../services/improvementService';
import { soundService } from '../services/soundService';
import { PositionService } from '../chess/positionService';
import { AccuracyService } from '../chess/accuracy';
import { ClassificationService } from '../chess/classification';
import { engineClient } from '../engine/engineClient';
import { UciParser } from '../engine/uciParser';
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
  ExternalLink,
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
} from 'lucide-react';

type ReviewTab = 'insight' | 'moves' | 'report' | 'opening' | 'drills';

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
  accuracy?: number;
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
  const [analysisResult, setAnalysisResult] = useState<GameAnalysisResult | null>(null);
  const [currentPly, setCurrentPly] = useState(0);
  const [orientation, setOrientation] = useState<'white' | 'black'>('white');
  const [boardTheme, setBoardTheme] = useState<'green' | 'blue' | 'brown' | 'slate'>('green');
  const [showArrows, setShowArrows] = useState(true);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [isFenCopied, setIsFenCopied] = useState(false);

  // Interactive Variation / "What-If" Explore Mode
  const [branchBasePly, setBranchBasePly] = useState<number | null>(null);
  const [variationMoves, setVariationMoves] = useState<VariationMove[]>([]);
  const [variationIndex, setVariationIndex] = useState<number>(-1);

  // Live Stockfish Analysis Engine state
  const [liveEngineEnabled, setLiveEngineEnabled] = useState<boolean>(false);
  const [isLiveSearching, setIsLiveSearching] = useState<boolean>(false);
  const [liveTelemetry, setLiveTelemetry] = useState<EngineTelemetry | null>(null);
  const [liveError, setLiveError] = useState<string | null>(null);

  const liveEvalCacheRef = useRef<Map<string, PositionEvaluation>>(new Map());
  const liveAbortRef = useRef<AbortController | null>(null);
  const searchGenRef = useRef<number>(0);

  // Active tab in review panel: 'insight' | 'moves' | 'report' | 'opening' | 'drills'
  const [activeTab, setActiveTab] = useState<ReviewTab>('insight');

  // Modals state
  const [isOpeningCoachOpen, setIsOpeningCoachOpen] = useState(false);
  const [isMistakeTrainerOpen, setIsMistakeTrainerOpen] = useState(false);
  const [isImprovementPlanOpen, setIsImprovementPlanOpen] = useState(false);

  // Derived analysis features
  const [openingAnalysis, setOpeningAnalysis] = useState<OpeningAnalysisResult | undefined>();
  const [improvementPlan, setImprovementPlan] = useState<PersonalizedImprovementPlan | undefined>();

  // Reset variation state cleanly
  const clearVariation = useCallback(() => {
    setBranchBasePly(null);
    setVariationMoves([]);
    setVariationIndex(-1);
    setLiveTelemetry(null);
    setLiveError(null);
  }, []);

  useEffect(() => {
    loadGamesAndSettings();
  }, [searchParams]);

  // Cleanup active live engine search on unmount
  useEffect(() => {
    return () => {
      if (liveAbortRef.current) {
        liveAbortRef.current.abort();
      }
    };
  }, []);

  const loadGamesAndSettings = async () => {
    const loadedGames = await storageService.getAllGames();
    const settings = await storageService.getSettings();
    setBoardTheme(settings.boardTheme || 'green');
    setGames(loadedGames);

    const paramGameId = searchParams.get('gameId');
    const paramSessionId = searchParams.get('sessionId');

    let targetGame = loadedGames.find((g) => g.id === paramGameId);
    if (!targetGame && paramSessionId) {
      const session = await storageService.getSession(paramSessionId);
      if (session && session.games.length > 0) {
        targetGame = session.games.find((g) => g.id === paramGameId) || session.games[0];
      }
    }
    if (!targetGame && loadedGames.length > 0) {
      targetGame = loadedGames[0];
    }

    if (targetGame) {
      setActiveGame(targetGame);
      const res = await storageService.getAnalysisResult(targetGame.id);
      setAnalysisResult(res || null);
      setCurrentPly(0);
      clearVariation();

      // Auto-enable live engine if game has not been analyzed yet so pasted PGNs have instant analysis
      setLiveEngineEnabled(!res);

      // Seed live eval cache from pre-computed analysis
      liveEvalCacheRef.current.clear();
      if (res) {
        res.moves.forEach((m) => {
          liveEvalCacheRef.current.set(m.fenBefore, m.evalBefore);
          liveEvalCacheRef.current.set(m.fenAfter, m.evalAfter);
        });
      }

      if (targetGame.black.toLowerCase().includes('hero')) {
        setOrientation('black');
      }

      try {
        const parsed = PgnParser.parseGame(targetGame.pgn);
        const sanList = parsed.moves.map((m) => m.san);
        const opRes = analyzeOpening(sanList);
        setOpeningAnalysis(opRes);
      } catch {
        // ignore
      }

      if (res) {
        const plan = ImprovementService.generatePlan(targetGame, res);
        setImprovementPlan(plan);
      } else {
        setImprovementPlan(undefined);
      }
    }
  };

  const handleSelectGame = async (gameId: string) => {
    const target = games.find((g) => g.id === gameId);
    if (target) {
      setActiveGame(target);
      setSearchParams({ gameId });
      const res = await storageService.getAnalysisResult(target.id);
      setAnalysisResult(res || null);
      setCurrentPly(0);
      clearVariation();
      setLiveEngineEnabled(!res);

      liveEvalCacheRef.current.clear();
      if (res) {
        res.moves.forEach((m) => {
          liveEvalCacheRef.current.set(m.fenBefore, m.evalBefore);
          liveEvalCacheRef.current.set(m.fenAfter, m.evalAfter);
        });
      }

      try {
        const parsed = PgnParser.parseGame(target.pgn);
        const sanList = parsed.moves.map((m) => m.san);
        const opRes = analyzeOpening(sanList);
        setOpeningAnalysis(opRes);
      } catch {
        // ignore
      }

      if (res) {
        const plan = ImprovementService.generatePlan(target, res);
        setImprovementPlan(plan);
      } else {
        setImprovementPlan(undefined);
      }
    }
  };

  // Parsed mainline fallback moves (works even before Stockfish full-game review is run)
  const parsedMainlineMoves = useMemo(() => {
    if (!activeGame) return [];
    try {
      return PgnParser.parseGame(activeGame.pgn).moves;
    } catch {
      return [];
    }
  }, [activeGame]);

  const totalMainlinePlies = analysisResult ? analysisResult.moves.length : parsedMainlineMoves.length;
  const isExploring = variationIndex >= 0 && variationIndex < variationMoves.length;
  const activeVarMove = isExploring ? variationMoves[variationIndex] : undefined;

  // Reconstruct current FEN, activeMove, lastMove, bestMove, and classification badge
  let currentFen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  let activeMove: MoveAnalysis | undefined;
  let lastMove: { from: string; to: string } | undefined;
  let bestMove: string | undefined;
  let activeMoveBadge: { square: string; classification: MoveClassification } | undefined;
  let currentScoreForBar = undefined as any;

  if (isExploring && activeVarMove) {
    currentFen = activeVarMove.fenAfter;
    lastMove = {
      from: activeVarMove.uci.substring(0, 2),
      to: activeVarMove.uci.substring(2, 4),
    };
    bestMove = liveTelemetry?.bestMove || activeVarMove.evalAfter?.bestMove;
    currentScoreForBar = liveTelemetry?.score || activeVarMove.evalAfter?.score;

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
          accuracy: activeVarMove.accuracy ?? 100,
          classification: activeVarMove.classification,
          commentary: activeVarMove.commentary || '',
          phase: activeVarMove.phase,
        };
      }
    }
  } else if (analysisResult && analysisResult.moves.length > 0) {
    if (currentPly > 0 && currentPly <= analysisResult.moves.length) {
      activeMove = analysisResult.moves[currentPly - 1];
      currentFen = activeMove.fenAfter;
      lastMove = {
        from: activeMove.uci.substring(0, 2),
        to: activeMove.uci.substring(2, 4),
      };
      bestMove = liveTelemetry?.bestMove || activeMove.evalAfter.bestMove;
      currentScoreForBar = liveTelemetry?.score || activeMove.evalAfter.score;
      activeMoveBadge = {
        square: activeMove.uci.substring(2, 4),
        classification: activeMove.classification,
      };
    } else if (currentPly === 0 && analysisResult.moves[0]) {
      currentFen = analysisResult.moves[0].fenBefore;
      bestMove = liveTelemetry?.bestMove || analysisResult.moves[0].evalBefore.bestMove;
      currentScoreForBar = liveTelemetry?.score || analysisResult.moves[0].evalBefore.score;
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
  }

  // Build synthetic MoveAnalysis grade for a custom variation move given evalBefore and evalAfter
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

      let moveAccuracy = 100;
      if (isBestMove || isForced) {
        cpl = 0;
        moveAccuracy = 100;
        winProbAfter = Math.max(winProbBefore, winProbAfter);
      } else {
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

  // Live Stockfish Engine evaluation effect (triggers on user move or Live Engine toggle)
  useEffect(() => {
    const shouldRunLive = isExploring || liveEngineEnabled;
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

      // Check terminal position (checkmate / stalemate)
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

      // If exploring a custom move that already has full classification cached, show cached telemetry quickly
      if (isExploring && activeVarMove && !activeVarMove.isAnalyzing && activeVarMove.evalAfter) {
        const cached = activeVarMove.evalAfter;
        setLiveTelemetry({
          depth: cached.depth,
          score: cached.score,
          nodes: cached.nodes || 0,
          nps: cached.nps || 0,
          timeMs: cached.timeMs || 0,
          pv: cached.pv || [],
          pvSan: PositionService.pvUciToSan(currentFen, cached.pv || [], 6),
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
              signal: abortController.signal,
            });
            if (gen !== searchGenRef.current || abortController.signal.aborted) return;
            liveEvalCacheRef.current.set(activeVarMove.fenBefore, resolvedEvalBefore);
          }
        }

        // Check if currentFen is already cached at good depth
        let evalAfter = liveEvalCacheRef.current.get(currentFen);
        if (!evalAfter || evalAfter.depth < 12) {
          evalAfter = await engineClient.evaluatePosition(currentFen, {
            depth: 14,
            timeLimitMs: 2500,
            signal: abortController.signal,
            onTelemetry: (telemetry) => {
              if (gen !== searchGenRef.current || abortController.signal.aborted) return;
              const pvSan = PositionService.pvUciToSan(currentFen, telemetry.pv, 6);
              setLiveTelemetry({ ...telemetry, pvSan });
            },
          });
          if (gen !== searchGenRef.current || abortController.signal.aborted) return;
          liveEvalCacheRef.current.set(currentFen, evalAfter);
        }

        const finalPvSan = PositionService.pvUciToSan(currentFen, evalAfter.pv || [], 6);
        setLiveTelemetry({
          depth: evalAfter.depth,
          score: evalAfter.score,
          nodes: evalAfter.nodes || 0,
          nps: evalAfter.nps || 0,
          timeMs: evalAfter.timeMs || 0,
          pv: evalAfter.pv || [],
          pvSan: finalPvSan,
          bestMove: evalAfter.bestMove,
          rawScoreString: UciParser.formatScore(evalAfter.score),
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
    variationIndex,
    activeGame?.id,
    classifyVariationMove,
  ]);

  // Handle user making a move directly on the chessboard (click or drag-drop)
  const handleUserMove = useCallback(
    (from: Square, to: Square, promotion?: string) => {
      const moveRes = PositionService.makeMove(currentFen, from, to, promotion);
      if (!moveRes.valid || !moveRes.newFen || !moveRes.san || !moveRes.uci) return;

      if (moveRes.san.includes('x')) {
        soundService.playCapture();
      } else {
        soundService.playMove();
      }

      const turn = currentFen.split(' ')[1] as 'w' | 'b';
      const basePly = isExploring && branchBasePly !== null ? branchBasePly : currentPly;
      const prefixHistory = isExploring ? variationMoves.slice(0, variationIndex + 1) : [];
      const nextPlyNum = basePly + prefixHistory.length + 1;

      // Look up evalBefore immediately if already known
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
    [currentFen, isExploring, branchBasePly, currentPly, variationMoves, variationIndex, analysisResult, activeVarMove]
  );

  // Play Stockfish's top suggested move right on the board
  const handlePlayBestMove = () => {
    const targetBestUci = bestMove;
    if (!targetBestUci || targetBestUci.length < 4) return;
    const from = targetBestUci.substring(0, 2) as Square;
    const to = targetBestUci.substring(2, 4) as Square;
    const promo = targetBestUci.length > 4 ? targetBestUci.substring(4, 5) : undefined;
    handleUserMove(from, to, promo);
  };

  // Unified stepper handler covering both mainline and custom variation
  const displayedCurrentPly =
    isExploring && branchBasePly !== null ? branchBasePly + variationIndex + 1 : currentPly;
  const displayedTotalPlies =
    branchBasePly !== null && variationMoves.length > 0
      ? branchBasePly + variationMoves.length
      : totalMainlinePlies;

  const handleControlSelectPly = (targetPly: number) => {
    if (branchBasePly !== null && variationMoves.length > 0) {
      if (targetPly > branchBasePly) {
        const varIdx = Math.min(variationMoves.length - 1, targetPly - branchBasePly - 1);
        setVariationIndex(varIdx);
        return;
      }
      if (targetPly === branchBasePly) {
        // Step back from variation[0] cleanly onto the branch mainline position
        setVariationIndex(-1);
        setCurrentPly(branchBasePly);
        return;
      }
      // Stepping earlier than branchBasePly exits variation
      clearVariation();
      setCurrentPly(targetPly);
      return;
    }

    setCurrentPly(targetPly);
  };

  // Audio feedback on mainline move navigation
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

  const handleRunFullReview = async (forceReanalyze: boolean = false) => {
    if (!activeGame) return;
    if (liveAbortRef.current) {
      liveAbortRef.current.abort();
    }
    setLiveEngineEnabled(false);

    if (forceReanalyze) {
      await storageService.deleteAnalysisResult(activeGame.id);
    }

    const settings = await storageService.getSettings();
    const session = await sessionManager.createSession(
      [activeGame],
      settings,
      `Review: ${activeGame.white} vs ${activeGame.black}`
    );
    sessionManager.startSession(session.id);
    navigate(`/analysis/session/${encodeURIComponent(session.id)}`);
  };

  const handleCopyFen = () => {
    navigator.clipboard.writeText(currentFen);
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

  if (!activeGame) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-20 text-center space-y-4">
        <Swords className="h-12 w-12 text-slate-600 mx-auto" />
        <h2 className="text-xl font-bold text-white">No Game Selected for Review</h2>
        <p className="text-sm text-slate-400">
          Import or select a game in the Analysis dashboard to begin reviewing.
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

  return (
    <div className="max-w-7xl mx-auto px-2 sm:px-4 lg:px-6 py-3 lg:py-4 space-y-3 lg:h-[calc(100vh-4.25rem)] lg:flex lg:flex-col lg:overflow-hidden">
      {/* Top Header & Fast Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 bg-slate-900/95 border border-slate-800 rounded-xl px-3.5 py-2 shadow-md shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            onClick={() => navigate('/analysis')}
            className="p-1.5 rounded-lg bg-slate-950 border border-slate-800 text-slate-400 hover:text-white transition-colors cursor-pointer shrink-0"
            title="Back to games"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <div className="min-w-0">
            <h1 className="text-sm sm:text-base font-bold text-white flex items-center gap-1.5 truncate">
              <span className="truncate">{activeGame.white}</span>
              <span className="text-slate-500 font-normal">vs</span>
              <span className="truncate">{activeGame.black}</span>
              <span className="text-xs font-mono font-bold text-emerald-400 ml-1">({activeGame.result})</span>
            </h1>
            <p className="text-[11px] text-slate-400 truncate hidden sm:block">
              {openingAnalysis?.opening.name || activeGame.openingName || activeGame.eco || 'Chess Game'} • {activeGame.date}
            </p>
          </div>
        </div>

        {/* Action Controls & Navigation Links */}
        <div className="flex items-center gap-1.5 flex-wrap shrink-0">
          {games.length > 1 && (
            <select
              value={activeGame.id}
              onChange={(e) => handleSelectGame(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-200 font-medium focus:outline-none focus:border-emerald-500 max-w-[140px] sm:max-w-[180px] truncate"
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
              onClick={() => handleRunFullReview(true)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-700 text-slate-300 hover:text-white text-xs font-semibold transition-colors cursor-pointer"
              title="Re-analyze this game cleanly with Stockfish"
            >
              <RefreshCw className="h-3.5 w-3.5 text-emerald-400" />
              <span className="hidden md:inline">Re-analyze</span>
            </button>
          ) : (
            <button
              onClick={() => handleRunFullReview(false)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition-colors cursor-pointer shadow-sm"
              title="Analyze full game with Stockfish"
            >
              <Cpu className="h-3.5 w-3.5" />
              <span>Run Game Review</span>
            </button>
          )}

          <Link
            to={`/report?gameId=${encodeURIComponent(activeGame.id)}`}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-emerald-300 text-xs font-bold transition-colors"
            title="View dedicated full game report"
          >
            <Award className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Full Report</span>
          </Link>

          <Link
            to={`/drills?gameId=${encodeURIComponent(activeGame.id)}`}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-600/20 hover:bg-rose-600/30 border border-rose-500/40 text-rose-300 text-xs font-bold transition-colors"
            title="Practice mistakes in dedicated drill trainer"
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

      {/* Main Review Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch flex-1 min-h-0">
        {/* Left Column: Board + Eval Bar + Live Engine Strip + Navigation Controls + Graph */}
        <div className="lg:col-span-7 flex flex-col items-center justify-between gap-2 min-h-0">
          {/* Interactive Board Utility Bar */}
          <div className="w-full max-w-[500px] flex items-center justify-between text-xs px-2.5 py-1.5 bg-slate-900/90 border border-slate-800 rounded-xl shrink-0">
            <div className="flex items-center gap-1.5">
              {/* Flip */}
              <button
                onClick={() => setOrientation((prev) => (prev === 'white' ? 'black' : 'white'))}
                className="px-2 py-1 rounded-lg bg-slate-950 hover:bg-slate-800 text-slate-300 hover:text-white transition-colors flex items-center gap-1 cursor-pointer"
                title="Flip Board Orientation"
              >
                <RotateCcw className="h-3 w-3" />
                <span className="text-[11px]">Flip</span>
              </button>

              {/* Toggle Arrows */}
              <button
                onClick={() => setShowArrows((v) => !v)}
                className={`px-2 py-1 rounded-lg transition-colors flex items-center gap-1 cursor-pointer ${
                  showArrows ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30' : 'bg-slate-950 text-slate-500'
                }`}
                title="Toggle Stockfish Best Move & Mistake Arrows"
              >
                {showArrows ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
                <span className="text-[11px] hidden sm:inline">Arrows</span>
              </button>

              {/* Live Engine Toggle */}
              <button
                onClick={() => setLiveEngineEnabled((v) => !v)}
                className={`px-2 py-1 rounded-lg transition-colors flex items-center gap-1 cursor-pointer ${
                  liveEngineEnabled || isExploring
                    ? 'bg-indigo-500/25 text-indigo-300 border border-indigo-500/40'
                    : 'bg-slate-950 text-slate-400 hover:text-white'
                }`}
                title="Toggle live Stockfish evaluation for current position & custom moves"
              >
                <Cpu className={`h-3 w-3 ${isLiveSearching ? 'animate-pulse text-emerald-400' : ''}`} />
                <span className="text-[11px] font-semibold">Live Engine</span>
              </button>

              {/* Sound Toggle */}
              <button
                onClick={() => {
                  const next = !soundEnabled;
                  setSoundEnabled(next);
                  soundService.setEnabled(next);
                }}
                className={`p-1.5 rounded-lg transition-colors flex items-center cursor-pointer ${
                  soundEnabled ? 'bg-slate-950 text-emerald-400' : 'bg-slate-950 text-slate-500'
                }`}
                title={soundEnabled ? 'Mute Sound Effects' : 'Enable Sound Effects'}
              >
                {soundEnabled ? <Volume2 className="h-3 w-3" /> : <VolumeX className="h-3 w-3" />}
              </button>

              {/* Theme Picker */}
              <select
                value={boardTheme}
                onChange={(e) => setBoardTheme(e.target.value as any)}
                className="bg-slate-950 border border-slate-800 rounded-lg px-2 py-0.5 text-[11px] text-slate-300 cursor-pointer"
                title="Board Visual Theme"
              >
                <option value="green">Green</option>
                <option value="blue">Blue</option>
                <option value="brown">Brown</option>
                <option value="slate">Midnight</option>
              </select>
            </div>

            <div className="flex items-center gap-1.5">
              {/* Copy FEN */}
              <button
                onClick={handleCopyFen}
                className="px-2 py-1 rounded-lg bg-slate-950 hover:bg-slate-800 text-slate-300 hover:text-white transition-colors flex items-center gap-1 cursor-pointer"
                title="Copy current position FEN to clipboard"
              >
                {isFenCopied ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                <span className="text-[11px]">{isFenCopied ? 'Copied!' : 'FEN'}</span>
              </button>

              {/* Export Annotated PGN */}
              {analysisResult && (
                <button
                  onClick={handleExportAnnotatedPgn}
                  className="px-2 py-1 rounded-lg bg-slate-950 hover:bg-slate-800 text-emerald-400 hover:text-emerald-300 transition-colors flex items-center gap-1 cursor-pointer"
                  title="Download Annotated PGN with NAGs & Stockfish evaluations"
                >
                  <FileCode className="h-3 w-3" />
                  <span className="text-[11px] hidden sm:inline">Annotated PGN</span>
                </button>
              )}
            </div>
          </div>

          {/* Board Container with Side Eval Bar */}
          <div className="w-full flex items-stretch justify-center gap-2.5 min-h-0">
            {/* Vertical Eval Bar (Tablet / PC) */}
            <div className="hidden sm:flex shrink-0">
              <EvaluationBar score={currentScoreForBar} orientation={orientation} />
            </div>

            {/* Interactive Chessboard (Click or Drag any piece to explore lines!) */}
            <div className="flex-1 flex justify-center items-center min-h-0">
              <div className="w-full max-w-[460px] max-h-[min(52vh,460px)] aspect-square flex items-center justify-center">
                <ChessBoard
                  fen={currentFen}
                  orientation={orientation}
                  lastMove={lastMove}
                  bestMove={showArrows ? bestMove : undefined}
                  playedErrorMove={
                    showArrows &&
                    activeMove &&
                    ['inaccuracy', 'mistake', 'blunder', 'missed_win'].includes(activeMove.classification)
                      ? activeMove.uci
                      : undefined
                  }
                  moveBadge={activeMoveBadge}
                  theme={boardTheme}
                  showBestMoveArrow={showArrows}
                  interactive={true}
                  onMove={handleUserMove}
                />
              </div>
            </div>
          </div>

          {/* Mobile Horizontal Eval Bar */}
          <div className="w-full sm:hidden">
            <EvaluationBar
              score={currentScoreForBar}
              orientation={orientation}
              horizontal={true}
            />
          </div>

          {/* Live Engine Line & Variation Explorer Strip */}
          {(liveEngineEnabled || isExploring || variationMoves.length > 0) && (
            <div className="w-full max-w-[500px] bg-slate-900/95 border border-indigo-500/30 rounded-xl px-3 py-2 text-xs space-y-1.5 shrink-0">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  {isLiveSearching ? (
                    <Loader2 className="h-3.5 w-3.5 text-emerald-400 animate-spin shrink-0" />
                  ) : (
                    <Cpu className="h-3.5 w-3.5 text-indigo-400 shrink-0" />
                  )}
                  <span className="font-mono font-bold text-white shrink-0">
                    {liveTelemetry?.rawScoreString ||
                      (currentScoreForBar ? UciParser.formatScore(currentScoreForBar) : '0.00')}
                  </span>
                  {liveTelemetry && (
                    <span className="text-[11px] font-mono text-slate-400 shrink-0">
                      d{liveTelemetry.depth}
                    </span>
                  )}
                  <span className="font-mono text-[11px] text-emerald-300 truncate">
                    {liveTelemetry?.pvSan && liveTelemetry.pvSan.length > 0
                      ? liveTelemetry.pvSan.join(' ')
                      : isLiveSearching
                      ? 'Stockfish thinking...'
                      : liveError || 'Move any piece on the board to analyze'}
                  </span>
                </div>

                {bestMove && (
                  <button
                    onClick={handlePlayBestMove}
                    className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-600/20 hover:bg-emerald-600/40 border border-emerald-500/40 text-emerald-300 font-semibold text-[11px] cursor-pointer"
                    title="Play Stockfish's top move on the board"
                  >
                    <Play className="h-2.5 w-2.5" />
                    <span>Play Best</span>
                  </button>
                )}
              </div>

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
                        !isExploring
                          ? 'bg-slate-700 text-white font-bold'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      Ply {branchBasePly}
                    </button>
                    {variationMoves.map((vm, idx) => {
                      const moveNum = Math.floor((vm.ply - 1) / 2) + 1;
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
                              : 'bg-slate-950 text-slate-300 hover:bg-slate-800'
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
                        title="Undo last custom move"
                      >
                        <Undo2 className="h-3 w-3" />
                        <span>Undo</span>
                      </button>
                    )}
                    <button
                      onClick={clearVariation}
                      className="px-2 py-0.5 rounded bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/40 text-rose-300 text-[10px] font-bold cursor-pointer"
                      title="Return to original game mainline"
                    >
                      Back to Game
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Navigation Stepper Controls */}
          <div className="w-full max-w-[500px] shrink-0">
            <AnalysisControls
              currentPly={displayedCurrentPly}
              totalPlies={displayedTotalPlies}
              onSelectPly={handleControlSelectPly}
              onFlipBoard={() => setOrientation((prev) => (prev === 'white' ? 'black' : 'white'))}
            />
          </div>

          {/* Mini Advantage Graph (PC / Tablet) */}
          {analysisResult && (
            <div className="w-full max-w-[500px] shrink-0 hidden sm:block">
              <AnalysisGraph
                moves={analysisResult.moves}
                currentPly={currentPly}
                onSelectPly={(ply) => {
                  clearVariation();
                  setCurrentPly(ply);
                }}
              />
            </div>
          )}
        </div>

        {/* Right Column: Tabbed Multi-Page Analysis Workspace */}
        <div className="lg:col-span-5 flex flex-col bg-slate-900/90 border border-slate-800 rounded-2xl overflow-hidden shadow-xl min-h-[380px] lg:h-full">
          {/* Tab Selection Bar */}
          <div className="flex items-center border-b border-slate-800 bg-slate-950/70 p-1 gap-1 text-xs font-semibold shrink-0">
            <button
              onClick={() => setActiveTab('insight')}
              className={`flex-1 py-2 px-2 text-center rounded-lg transition-colors flex items-center justify-center gap-1.5 cursor-pointer ${
                activeTab === 'insight'
                  ? 'bg-slate-800 text-emerald-400 font-bold shadow-sm'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Lightbulb className="h-3.5 w-3.5" />
              <span>Insight</span>
            </button>

            <button
              onClick={() => setActiveTab('moves')}
              className={`flex-1 py-2 px-2 text-center rounded-lg transition-colors flex items-center justify-center gap-1.5 cursor-pointer ${
                activeTab === 'moves'
                  ? 'bg-slate-800 text-emerald-400 font-bold shadow-sm'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <ListFilter className="h-3.5 w-3.5" />
              <span>Moves</span>
            </button>

            <button
              onClick={() => setActiveTab('report')}
              className={`flex-1 py-2 px-2 text-center rounded-lg transition-colors flex items-center justify-center gap-1.5 cursor-pointer ${
                activeTab === 'report'
                  ? 'bg-slate-800 text-emerald-400 font-bold shadow-sm'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <BarChart2 className="h-3.5 w-3.5" />
              <span>Report</span>
            </button>

            <button
              onClick={() => setActiveTab('opening')}
              className={`flex-1 py-2 px-2 text-center rounded-lg transition-colors flex items-center justify-center gap-1.5 cursor-pointer ${
                activeTab === 'opening'
                  ? 'bg-slate-800 text-emerald-400 font-bold shadow-sm'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <BookOpen className="h-3.5 w-3.5" />
              <span>Theory</span>
            </button>

            <button
              onClick={() => setActiveTab('drills')}
              className={`flex-1 py-2 px-2 text-center rounded-lg transition-colors flex items-center justify-center gap-1.5 cursor-pointer ${
                activeTab === 'drills'
                  ? 'bg-slate-800 text-rose-400 font-bold shadow-sm'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Target className="h-3.5 w-3.5" />
              <span>Drills</span>
            </button>
          </div>

          {/* Tab Content Panes */}
          <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4">
            {/* TAB 1: INSIGHT (Move commentary & tactical lesson) */}
            {activeTab === 'insight' && (
              <div className="space-y-4">
                {!analysisResult && !isExploring && (
                  <div className="bg-emerald-950/30 border border-emerald-500/40 rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-0.5">
                      <span className="text-xs font-bold text-emerald-300 block">
                        Full Game Review Not Run Yet
                      </span>
                      <p className="text-[11px] text-slate-300">
                        Run Stockfish Game Review for complete move classifications &amp; accuracy, or move pieces directly on the board to explore lines live!
                      </p>
                    </div>
                    <button
                      onClick={() => handleRunFullReview(false)}
                      className="shrink-0 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs shadow transition-colors cursor-pointer"
                    >
                      Analyze Full Game
                    </button>
                  </div>
                )}

                {isExploring && activeVarMove?.isAnalyzing ? (
                  <div className="bg-slate-900 border border-indigo-500/30 rounded-xl p-4 shadow-md space-y-2.5">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Loader2 className="h-4 w-4 text-emerald-400 animate-spin" />
                        <span className="font-mono font-bold text-white text-sm">
                          Evaluating {Math.floor((activeVarMove.ply - 1) / 2) + 1}
                          {activeVarMove.turn === 'w' ? '.' : '...'}
                          {activeVarMove.san}
                        </span>
                      </div>
                      <span className="text-[11px] font-mono text-indigo-300">
                        {liveTelemetry ? `Depth ${liveTelemetry.depth} • ${liveTelemetry.rawScoreString}` : 'Starting Stockfish...'}
                      </span>
                    </div>
                    <p className="text-xs text-slate-400">
                      Computing move classification, accuracy, and engine best responses...
                    </p>
                  </div>
                ) : (
                  <ReviewSummary game={activeGame} activeMove={activeMove} isVariation={isExploring} />
                )}

                {/* Hint box for interactive play */}
                {!isExploring && (
                  <div className="px-3 py-2 rounded-xl bg-slate-950/70 border border-slate-800 text-[11px] text-slate-400 flex items-center gap-2">
                    <GitBranch className="h-3.5 w-3.5 text-indigo-400 shrink-0" />
                    <span>
                      <strong className="text-slate-200">Tip:</strong> Drag or click any piece on the board (e.g. play <code className="text-emerald-400">d5</code>) to test your own moves with live Stockfish evaluation.
                    </span>
                  </div>
                )}

                {/* Mobile Advantage Graph when Insight tab is open */}
                {analysisResult && (
                  <div className="w-full sm:hidden">
                    <AnalysisGraph
                      moves={analysisResult.moves}
                      currentPly={currentPly}
                      onSelectPly={(ply) => {
                        clearVariation();
                        setCurrentPly(ply);
                      }}
                    />
                  </div>
                )}

                {/* Quick actions row */}
                <div className="flex items-center justify-between text-xs pt-1">
                  <button
                    onClick={() => setActiveTab('moves')}
                    className="text-emerald-400 hover:underline flex items-center gap-1 cursor-pointer"
                  >
                    <span>View all moves</span>
                    <ChevronRight className="h-3 w-3" />
                  </button>
                  <Link
                    to={`/report?gameId=${encodeURIComponent(activeGame.id)}`}
                    className="text-slate-400 hover:text-white flex items-center gap-1"
                  >
                    <span>Full game report</span>
                    <ExternalLink className="h-3 w-3" />
                  </Link>
                </div>
              </div>
            )}

            {/* TAB 2: MOVES LIST */}
            {activeTab === 'moves' && (
              <div className="h-full min-h-[320px]">
                {analysisResult ? (
                  <MoveList
                    moves={analysisResult.moves}
                    currentPly={currentPly}
                    onSelectPly={(ply) => {
                      clearVariation();
                      setCurrentPly(ply);
                    }}
                  />
                ) : parsedMainlineMoves.length > 0 ? (
                  <div className="flex flex-col h-full space-y-3">
                    <div className="p-3 rounded-xl bg-emerald-950/25 border border-emerald-500/30 flex items-center justify-between text-xs">
                      <span className="text-slate-300">Click moves to jump or run full Stockfish review</span>
                      <button
                        onClick={() => handleRunFullReview(false)}
                        className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold cursor-pointer"
                      >
                        Analyze
                      </button>
                    </div>
                    <div className="grid grid-cols-2 gap-1 overflow-y-auto p-1 bg-slate-950/60 border border-slate-800 rounded-xl">
                      {parsedMainlineMoves.map((m) => {
                        const moveNum = Math.floor((m.ply - 1) / 2) + 1;
                        const active = m.ply === currentPly && !isExploring;
                        return (
                          <button
                            key={m.ply}
                            onClick={() => {
                              clearVariation();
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
                {analysisResult ? (
                  <>
                    <AccuracyCard
                      result={analysisResult}
                      whitePlayer={activeGame.white}
                      blackPlayer={activeGame.black}
                      whiteElo={activeGame.whiteElo}
                      blackElo={activeGame.blackElo}
                    />

                    <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <button
                        onClick={() => handleRunFullReview(true)}
                        className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold transition-colors inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <RefreshCw className="h-3.5 w-3.5 text-emerald-400" />
                        <span>Recalculate Accuracy</span>
                      </button>
                      <Link
                        to={`/report?gameId=${encodeURIComponent(activeGame.id)}`}
                        className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold transition-colors inline-flex items-center gap-1"
                      >
                        <span>Open Report Page</span>
                        <ChevronRight className="h-3 w-3" />
                      </Link>
                    </div>
                  </>
                ) : (
                  <div className="text-center py-8 space-y-3">
                    <p className="text-xs text-slate-400">Analysis pending for this game.</p>
                    <button
                      onClick={() => handleRunFullReview(false)}
                      className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition-colors cursor-pointer"
                    >
                      Analyse with Stockfish WASM
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* TAB 4: OPENING THEORY */}
            {activeTab === 'opening' && (
              <div className="space-y-3.5">
                {openingAnalysis ? (
                  <>
                    <div className="bg-slate-950 p-3.5 rounded-xl border border-slate-800">
                      <div className="flex items-center justify-between mb-1">
                        <span className="px-2 py-0.5 rounded text-[11px] font-mono font-bold bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
                          ECO {openingAnalysis.opening.eco}
                        </span>
                        <span className="text-[11px] font-mono text-slate-500">
                          {openingAnalysis.matchedPlies} book plies
                        </span>
                      </div>
                      <h3 className="text-sm font-bold text-white mt-1">
                        {openingAnalysis.opening.name}
                      </h3>
                      <p className="text-xs font-mono text-slate-400 mt-1 truncate">
                        {openingAnalysis.opening.moves}
                      </p>
                    </div>

                    {openingAnalysis.deviation ? (
                      <div className="bg-amber-950/20 border border-amber-500/30 p-3 rounded-xl text-xs space-y-1">
                        <span className="font-bold text-amber-300 block">Out of Book Deviation:</span>
                        <p className="text-slate-300">
                          At ply {openingAnalysis.deviation.ply}, <strong className="text-white">{openingAnalysis.deviation.playedMove}</strong> was played. Mainline book theory recommends <strong className="text-emerald-400">{openingAnalysis.deviation.theoreticalMove}</strong>.
                        </p>
                      </div>
                    ) : (
                      <div className="bg-emerald-950/20 border border-emerald-500/30 p-3 rounded-xl text-xs text-emerald-300">
                        Game moves fully conformed with established opening book theory!
                      </div>
                    )}

                    <div className="flex items-center justify-between pt-1">
                      <button
                        onClick={() => setIsOpeningCoachOpen(true)}
                        className="py-2 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition-colors cursor-pointer"
                      >
                        Replay Opening Line
                      </button>
                      <Link
                        to="/openings"
                        className="text-xs text-slate-400 hover:text-white flex items-center gap-1"
                      >
                        <span>Browse 3,865 openings</span>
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

            {/* TAB 5: DRILLS & MISTAKE PRACTICE */}
            {activeTab === 'drills' && (
              <div className="space-y-3.5">
                {improvementPlan && improvementPlan.practicePositions.length > 0 ? (
                  <>
                    <div className="bg-slate-950 p-3.5 rounded-xl border border-slate-800 space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-rose-400">Game Mistake Replay</span>
                        <span className="text-xs font-mono text-slate-400">
                          {improvementPlan.practicePositions.length} positions
                        </span>
                      </div>
                      <p className="text-xs text-slate-300">
                        Practice critical moments where blunders or mistakes occurred to train tactical intuition.
                      </p>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <button
                        onClick={() => setIsMistakeTrainerOpen(true)}
                        className="py-2.5 px-3 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-bold text-xs transition-colors flex items-center justify-center gap-1.5 cursor-pointer shadow-md"
                      >
                        <Target className="h-3.5 w-3.5" />
                        <span>Interactive Replay</span>
                      </button>

                      <Link
                        to={`/drills?gameId=${encodeURIComponent(activeGame.id)}`}
                        className="py-2.5 px-3 rounded-xl bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-300 hover:text-white font-bold text-xs transition-colors flex items-center justify-center gap-1.5"
                      >
                        <Award className="h-3.5 w-3.5 text-amber-400" />
                        <span>Drills Page</span>
                      </Link>
                    </div>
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

      {/* Interactive Modals */}
      <OpeningCoachModal
        isOpen={isOpeningCoachOpen}
        onClose={() => setIsOpeningCoachOpen(false)}
        openingAnalysis={openingAnalysis}
        theme={boardTheme}
      />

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
          onLaunchOpeningCoach={() => setIsOpeningCoachOpen(true)}
        />
      )}
    </div>
  );
};
