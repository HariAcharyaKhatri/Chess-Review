import {
  GameMetadata,
  GameAnalysisResult,
  MoveAnalysis,
  MoveClassification,
  EngineTelemetry,
  AccuracyMode,
  PositionEvaluation,
} from '../types/chess';
import { PgnParser } from '../chess/pgnParser';
import { PositionService } from '../chess/positionService';
import { engineClient } from '../engine/engineClient';
import { AccuracyService } from '../chess/accuracy';
import { ClassificationService } from '../chess/classification';
import { isOpeningBookMove } from '../chess/openings';
import { isLegacyOrOutdatedAnalysis } from '../storage/indexedDb';

export interface AnalysisPipelineOptions {
  depth: number;
  movetimeMs?: number;
  depthPriority?: boolean;
  accuracyMode?: AccuracyMode;
  multipv?: number;
  existingAnalysis?: GameAnalysisResult;
  onProgress?: (ply: number, totalPlies: number) => void;
  onPositionStart?: (ply: number, totalPlies: number, san: string, turn: 'w' | 'b', fen: string) => void;
  onTelemetry?: (telemetry: EngineTelemetry) => void;
  signal?: AbortSignal;
}

export class ReviewPipeline {
  /**
   * Runs complete game review pipeline on a game using modern Stockfish 19 NNUE WASM.
   * Supports depth-priority evaluation, real UCI_ShowWDL extraction, Standard & Lichess
   * accuracy modes, ongoing partial (*) game prefix reuse, and engine metadata versioning.
   */
  static async analyzeGame(
    game: GameMetadata,
    options: AnalysisPipelineOptions
  ): Promise<GameAnalysisResult> {
    const {
      depth,
      movetimeMs = 0,
      depthPriority = true,
      accuracyMode = 'standard',
      multipv = 1,
      existingAnalysis,
      onProgress,
      onPositionStart,
      onTelemetry,
      signal,
    } = options;

    await engineClient.init();
    const currentEngineId = engineClient.getEngineId() || 'stockfish-19-lite-single';
    const engineBuild = engineClient.getVersion();
    const nnueNetwork = engineClient.getNnueNetwork();

    const parsed = PgnParser.parseGame(game.pgn, game.id);
    const moves = parsed.moves;
    const analyzedMoves: MoveAnalysis[] = [];

    const whiteAccuracies: Array<number | null> = [];
    const blackAccuracies: Array<number | null> = [];
    const whiteCpls: Array<number | null> = [];
    const blackCpls: Array<number | null> = [];
    const whiteWinProbs: Array<number | null> = [];
    const blackWinProbs: Array<number | null> = [];

    let whiteNonForcedEvalCount = 0;
    let blackNonForcedEvalCount = 0;

    const whiteClassifications: Record<MoveClassification, number> = {
      brilliant: 0,
      great: 0,
      best: 0,
      excellent: 0,
      good: 0,
      inaccuracy: 0,
      mistake: 0,
      blunder: 0,
      missed_win: 0,
      forced: 0,
      book: 0,
    };

    const blackClassifications: Record<MoveClassification, number> = {
      brilliant: 0,
      great: 0,
      best: 0,
      excellent: 0,
      good: 0,
      inaccuracy: 0,
      mistake: 0,
      blunder: 0,
      missed_win: 0,
      forced: 0,
      book: 0,
    };

    // Cache position evaluations across adjacent plies AND seed compatible prefix evaluations
    // when incrementally extending an ongoing (*) PGN with the same modern Stockfish 19 depth.
    const evalCache = new Map<string, PositionEvaluation>();

    if (
      existingAnalysis &&
      !isLegacyOrOutdatedAnalysis(existingAnalysis) &&
      existingAnalysis.targetDepth === depth &&
      existingAnalysis.engineId === currentEngineId
    ) {
      for (let i = 0; i < Math.min(existingAnalysis.moves.length, moves.length); i++) {
        const prevMove = existingAnalysis.moves[i];
        const currMove = moves[i];
        if (
          prevMove.uci === currMove.uci &&
          prevMove.fenBefore === currMove.fenBefore &&
          prevMove.fenAfter === currMove.fenAfter
        ) {
          if (prevMove.evalBefore) evalCache.set(currMove.fenBefore, prevMove.evalBefore);
          if (prevMove.evalAfter) evalCache.set(currMove.fenAfter, prevMove.evalAfter);
        } else {
          // Prefix diverged cleanly — stop seeding cached evaluations from here onward
          break;
        }
      }
    }

    const getEval = async (fen: string): Promise<PositionEvaluation> => {
      if (evalCache.has(fen)) return evalCache.get(fen)!;
      const res = await engineClient.evaluatePosition(fen, {
        depth,
        timeLimitMs: depthPriority ? 0 : movetimeMs,
        depthPriority,
        multipv,
        onTelemetry,
        signal,
      });
      evalCache.set(fen, res);
      return res;
    };

    let achievedDepthSum = 0;
    let achievedDepthCount = 0;
    let hasAnyRealWdl = false;

    for (let i = 0; i < moves.length; i++) {
      if (signal?.aborted) {
        throw new DOMException('Analysis was aborted', 'AbortError');
      }

      const move = moves[i];
      onPositionStart?.(i + 1, moves.length, move.san, move.turn, move.fenBefore);

      const evalBefore = await getEval(move.fenBefore);
      const evalAfter = await getEval(move.fenAfter);

      if (evalBefore.depth > 0) {
        achievedDepthSum += evalBefore.depth;
        achievedDepthCount++;
      }
      if (evalBefore.wdl || evalAfter.wdl) {
        hasAnyRealWdl = true;
      }

      const bestMoveUci = evalBefore.bestMove || '';
      const bestMoveSan = bestMoveUci
        ? PositionService.uciToSan(move.fenBefore, bestMoveUci) || bestMoveUci
        : '';

      const isBestMove =
        Boolean(move.uci && bestMoveUci && move.uci.toLowerCase() === bestMoveUci.toLowerCase()) ||
        Boolean(bestMoveSan && move.san === bestMoveSan);

      const allLegalMoves = PositionService.getAllLegalMoves(move.fenBefore);
      const isForced = allLegalMoves.length === 1;

      const hasValidScores =
        AccuracyService.isValidScore(evalBefore?.score) &&
        AccuracyService.isValidScore(evalAfter?.score);

      const winProbBefore = hasValidScores
        ? AccuracyService.getPlayerWinProbability(evalBefore.score, move.turn)
        : 50;
      let winProbAfter = hasValidScores
        ? AccuracyService.getPlayerWinProbability(evalAfter.score, move.turn)
        : 50;
      let cpl = hasValidScores
        ? AccuracyService.calculateCentipawnLoss(evalBefore.score, evalAfter.score, move.turn)
        : 0;

      const currentSanPrefix = moves.slice(0, i + 1).map((m) => m.san);
      const isBook = hasValidScores && i < 20 && cpl <= 30 && isOpeningBookMove(currentSanPrefix);

      let moveAccuracy: number | null = null;

      if (hasValidScores) {
        if (isBestMove || isForced || isBook) {
          cpl = isBestMove || isForced ? 0 : cpl;
          moveAccuracy = 100;
          winProbAfter = Math.max(winProbBefore, winProbAfter);
        } else if (accuracyMode === 'lichess') {
          moveAccuracy = AccuracyService.calculateLichessMoveAccuracy(winProbBefore, winProbAfter);
        } else {
          moveAccuracy = AccuracyService.calculateMoveAccuracy(winProbBefore, winProbAfter, cpl);
        }
      }

      const isCapture = move.san.includes('x');
      const pieceType = move.san.match(/^[NBRQK]/)?.[0]?.toLowerCase() || 'p';
      const phase = PositionService.getGamePhase(move.fenBefore, move.ply);
      const isSacrifice =
        (isBestMove || cpl <= 10) && PositionService.isMaterialSacrifice(move.fenBefore, move.fenAfter, move.uci);

      const classificationResult = ClassificationService.classifyMove({
        san: move.san,
        uci: move.uci,
        bestMove: bestMoveUci,
        bestMoveSan,
        turn: move.turn,
        evalBefore: evalBefore.score,
        evalAfter: evalAfter.score,
        centipawnLoss: cpl,
        winProbBefore,
        winProbAfter,
        legalMoveCount: allLegalMoves.length,
        ply: move.ply,
        isCapture,
        pieceType,
        isBook,
        isSacrifice,
        phase,
      });

      const moveAnalysis: MoveAnalysis = {
        ply: move.ply,
        turn: move.turn,
        san: move.san,
        uci: move.uci,
        fenBefore: move.fenBefore,
        fenAfter: move.fenAfter,
        evalBefore,
        evalAfter,
        wdlBefore: evalBefore.wdl,
        wdlAfter: evalAfter.wdl,
        achievedDepth: evalBefore.depth,
        bestMove: bestMoveUci,
        bestMoveSan,
        centipawnLoss: cpl,
        winProbabilityBefore: Math.round(winProbBefore * 10) / 10,
        winProbabilityAfter: Math.round(winProbAfter * 10) / 10,
        accuracy: moveAccuracy,
        isEvaluated: moveAccuracy !== null,
        classification: classificationResult.classification,
        commentary: classificationResult.commentary,
        phase,
      };

      analyzedMoves.push(moveAnalysis);

      if (move.turn === 'w') {
        whiteAccuracies.push(moveAccuracy);
        whiteCpls.push(moveAccuracy !== null ? cpl : null);
        whiteWinProbs.push(hasValidScores ? winProbBefore : null);
        if (moveAccuracy !== null && !isForced) whiteNonForcedEvalCount++;
        whiteClassifications[classificationResult.classification]++;
      } else {
        blackAccuracies.push(moveAccuracy);
        blackCpls.push(moveAccuracy !== null ? cpl : null);
        blackWinProbs.push(hasValidScores ? winProbBefore : null);
        if (moveAccuracy !== null && !isForced) blackNonForcedEvalCount++;
        blackClassifications[classificationResult.classification]++;
      }

      onProgress?.(i + 1, moves.length);
    }

    const whiteMetrics =
      accuracyMode === 'lichess'
        ? AccuracyService.calculateLichessAggregateMetrics(whiteAccuracies, whiteCpls, whiteWinProbs)
        : AccuracyService.calculateAggregateMetrics(whiteAccuracies, whiteCpls);

    const blackMetrics =
      accuracyMode === 'lichess'
        ? AccuracyService.calculateLichessAggregateMetrics(blackAccuracies, blackCpls, blackWinProbs)
        : AccuracyService.calculateAggregateMetrics(blackAccuracies, blackCpls);

    const whitePerformanceDetails = AccuracyService.estimatePerformanceRatingDetails({
      accuracy: whiteMetrics.accuracy,
      acpl: whiteMetrics.acpl,
      opponentElo: game.blackElo,
      evaluatedMoveCount: whiteNonForcedEvalCount,
    });

    const blackPerformanceDetails = AccuracyService.estimatePerformanceRatingDetails({
      accuracy: blackMetrics.accuracy,
      acpl: blackMetrics.acpl,
      opponentElo: game.whiteElo,
      evaluatedMoveCount: blackNonForcedEvalCount,
    });

    const phaseMetrics = AccuracyService.calculatePhaseMetrics(analyzedMoves);
    const isPartialGame = parsed.metadata.result === '*' || game.result === '*' || analyzedMoves.length < moves.length;

    return {
      gameId: game.id,
      analyzedAt: new Date().toISOString(),
      engineVersion: engineBuild,
      engineId: currentEngineId,
      engineBuild,
      nnueNetwork,
      accuracyVersion: accuracyMode === 'lichess' ? 'v3-sf19-lichess' : 'v3-sf19-standard',
      accuracyMode,
      targetDepth: depth,
      achievedDepthAvg:
        achievedDepthCount > 0 ? Math.round((achievedDepthSum / achievedDepthCount) * 10) / 10 : depth,
      hasRealWdl: hasAnyRealWdl,
      isPartialGame,
      analyzedPlies: analyzedMoves.length,
      whiteAccuracy: whiteMetrics.accuracy,
      blackAccuracy: blackMetrics.accuracy,
      whiteAcpl: whiteMetrics.acpl,
      blackAcpl: blackMetrics.acpl,
      moves: analyzedMoves,
      whiteClassifications,
      blackClassifications,
      totalPlies: analyzedMoves.length,
      whitePerformanceRating: whitePerformanceDetails.rating,
      blackPerformanceRating: blackPerformanceDetails.rating,
      whitePerformanceDetails,
      blackPerformanceDetails,
      phaseMetrics,
    };
  }
}
