import { Chess, Square } from 'chess.js';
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
import { EngineClient, engineClient as defaultEngineClient } from '../engine/engineClient';
import { AccuracyService } from '../chess/accuracy';
import { ClassificationService } from '../chess/classification';
import { traceOpeningFromParsedMoves } from '../chess/openings';
import { SharedEvalCache } from './sharedEvalCache';
import { isLegacyOrOutdatedAnalysis } from '../storage/indexedDb';

export interface AnalysisPipelineOptions {
  depth: number;
  movetimeMs?: number;
  depthPriority?: boolean;
  nodeLimit?: number;
  isBatch?: boolean;
  accuracyMode?: AccuracyMode;
  multipv?: number;
  existingAnalysis?: GameAnalysisResult;
  engineClient?: EngineClient;
  resetEngineBeforeStart?: boolean;
  sharedEvalCache?: SharedEvalCache;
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
      nodeLimit = 0,
      isBatch = false,
      accuracyMode = 'standard',
      multipv = 1,
      existingAnalysis,
      engineClient: injectedEngineClient,
      resetEngineBeforeStart = false,
      sharedEvalCache,
      onProgress,
      onPositionStart,
      onTelemetry,
      signal,
    } = options;

    const activeEngine = injectedEngineClient || defaultEngineClient;
    await activeEngine.init();
    if (resetEngineBeforeStart) {
      await activeEngine.resetGameSearchState(signal);
    }
    const currentEngineId = activeEngine.getEngineId() || 'stockfish-19-lite-single';
    const engineBuild = activeEngine.getVersion();
    const nnueNetwork = activeEngine.getNnueNetwork();

    const parsed = PgnParser.parseGame(game.pgn, game.id);
    const moves = parsed.moves;
    const analyzedMoves: MoveAnalysis[] = [];

    // Compute opening trace and monotonic phase sequence ONCE per game (O(N), zero quadratic prefix replays!)
    const openingTrace = traceOpeningFromParsedMoves(moves, {
      startFen: game.initialFen || parsed.metadata.initialFen,
    });
    const phaseSequence = PositionService.classifyGamePhases(moves);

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
      unevaluated: 0,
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
      unevaluated: 0,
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
      const cacheKey = sharedEvalCache
        ? {
            fen,
            engineId: currentEngineId,
            engineBuild,
            nnueNetwork,
            depth,
            multipv,
            depthPriority,
            timeLimitMs: depthPriority ? 0 : movetimeMs,
            nodeLimit,
          }
        : null;
      if (sharedEvalCache && cacheKey) {
        const sharedHit = sharedEvalCache.get(cacheKey);
        if (sharedHit) {
          evalCache.set(fen, sharedHit);
          return sharedHit;
        }
      }
      const res = await activeEngine.evaluatePosition(fen, {
        depth,
        timeLimitMs: depthPriority ? 0 : movetimeMs,
        depthPriority,
        nodeLimit,
        multipv,
        onTelemetry,
        signal,
      });
      evalCache.set(fen, res);
      if (sharedEvalCache && cacheKey && !signal?.aborted) {
        sharedEvalCache.set(cacheKey, res);
      }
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
      let bestMoveSan = bestMoveUci;
      let legalMoveCount = 2;
      try {
        // Single Chess instance per ply for both forced-move check and bestMove UCI->SAN conversion
        const preChess = new Chess(move.fenBefore);
        legalMoveCount = preChess.moves().length;
        if (bestMoveUci && bestMoveUci.length >= 4 && bestMoveUci !== '(none)') {
          const bm = preChess.move({
            from: bestMoveUci.substring(0, 2) as Square,
            to: bestMoveUci.substring(2, 4) as Square,
            promotion: bestMoveUci.length > 4 ? bestMoveUci.substring(4, 5) : undefined,
          });
          if (bm) bestMoveSan = bm.san;
        }
      } catch {
        bestMoveSan = bestMoveUci
          ? PositionService.uciToSan(move.fenBefore, bestMoveUci) || bestMoveUci
          : '';
      }

      const isBestMove =
        Boolean(move.uci && bestMoveUci && move.uci.toLowerCase() === bestMoveUci.toLowerCase()) ||
        Boolean(bestMoveSan && move.san === bestMoveSan);

      const isForced = legalMoveCount === 1;

      // Root-position comparison: reuse bestMove or Multi-PV line when available;
      // otherwise run targeted root searchmoves for the played move when supported.
      let playedMoveScore = evalAfter?.score;
      let evaluationSource: MoveAnalysis['evaluationSource'] = 'post_move';

      if (isForced) {
        playedMoveScore = evalBefore?.score;
        evaluationSource = 'forced';
      } else if (isBestMove && AccuracyService.isValidScore(evalBefore?.score)) {
        playedMoveScore = evalBefore.score;
        evaluationSource = 'best_move';
      } else {
        const multiLine = evalBefore.topLines?.find(
          (l) => l.pv?.[0]?.toLowerCase() === move.uci.toLowerCase() && AccuracyService.isValidScore(l.score)
        );
        if (multiLine) {
          playedMoveScore = multiLine.score;
          evaluationSource = 'multipv';
        } else {
          const prelimValid =
            AccuracyService.isValidScore(evalBefore?.score) &&
            AccuracyService.isValidScore(evalAfter?.score);
          const prelimCpl = prelimValid
            ? AccuracyService.calculateCentipawnLoss(evalBefore.score, evalAfter.score, move.turn)
            : 0;
          const prelimDeltaWp = prelimValid
            ? Math.max(
                0,
                AccuracyService.getPlayerWinProbability(evalBefore.score, move.turn) -
                  AccuracyService.getPlayerWinProbability(evalAfter.score, move.turn)
              )
            : 0;
          const isMateTransition =
            evalBefore?.score?.type === 'mate' || evalAfter?.score?.type === 'mate';

          const needsRootSearch = isBatch
            ? isMateTransition || (prelimCpl >= 200 && prelimDeltaWp >= 18)
            : prelimCpl >= 15 || prelimDeltaWp >= 2 || isMateTransition;

          if (!evalAfter.isTerminal && move.uci && needsRootSearch) {
            try {
              const rootPlayed = await activeEngine.evaluatePosition(move.fenBefore, {
                depth,
                timeLimitMs: depthPriority ? 0 : movetimeMs,
                depthPriority,
                nodeLimit,
                multipv: 1,
                searchMoves: [move.uci],
                signal,
              });
              if (AccuracyService.isValidScore(rootPlayed?.score)) {
                playedMoveScore = rootPlayed.score;
                evaluationSource = 'root_searchmoves';
              }
            } catch (err: any) {
              if (err?.name === 'AbortError' || signal?.aborted) throw err;
              // Fallback gracefully to evalAfter.score if restricted search fails
            }
          }
        }
      }

      const hasValidScores =
        AccuracyService.isValidScore(evalBefore?.score) &&
        AccuracyService.isValidScore(playedMoveScore);

      const winProbBefore = hasValidScores
        ? AccuracyService.getPlayerWinProbability(evalBefore.score, move.turn)
        : 50;
      let winProbAfter = hasValidScores
        ? AccuracyService.getPlayerWinProbability(playedMoveScore!, move.turn)
        : 50;
      let cpl = hasValidScores
        ? AccuracyService.calculateCentipawnLoss(evalBefore.score, playedMoveScore!, move.turn)
        : 0;

      // O(1) lookup from precomputed per-game opening trace (ZERO quadratic prefix replay!)
      const isBook = Boolean(openingTrace.membershipByPly[i]);

      let moveAccuracy: number | null = null;

      if (hasValidScores) {
        if (isBestMove || isForced) {
          cpl = 0;
          moveAccuracy = 100;
          winProbAfter = Math.max(winProbBefore, winProbAfter);
        } else if (accuracyMode === 'lichess') {
          moveAccuracy = AccuracyService.calculateLichessMoveAccuracy(winProbBefore, winProbAfter);
        } else if (accuracyMode === 'balanced') {
          moveAccuracy = AccuracyService.calculateBalancedMoveAccuracy(
            winProbBefore,
            winProbAfter,
            cpl,
            evalBefore.score,
            playedMoveScore,
            move.turn
          );
        } else {
          moveAccuracy = AccuracyService.calculateMoveAccuracy(winProbBefore, winProbAfter, cpl);
        }
      }

      const isCapture = move.san.includes('x');
      const pieceType = move.san.match(/^[NBRQK]/)?.[0]?.toLowerCase() || 'p';
      const phase = phaseSequence[i];
      const isSacrifice =
        (isBestMove || cpl <= 10) && PositionService.isMaterialSacrifice(move.fenBefore, move.fenAfter, move.uci);

      const classificationResult = ClassificationService.classifyMove({
        san: move.san,
        uci: move.uci,
        bestMove: bestMoveUci,
        bestMoveSan,
        turn: move.turn,
        evalBefore: evalBefore.score,
        evalAfter: playedMoveScore || evalAfter.score,
        centipawnLoss: cpl,
        winProbBefore,
        winProbAfter,
        legalMoveCount,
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
        playedMoveScore,
        evaluationSource,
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
        isForced,
        isBook,
        classification: classificationResult.classification,
        commentary: classificationResult.commentary,
        phase,
        clockSeconds: move.clockSeconds,
        thinkTimeSeconds: move.thinkTimeSeconds,
      };

      analyzedMoves.push(moveAnalysis);

      // Exclude genuinely forced 1-legal-move decisions from aggregate player accuracy/ACPL
      const aggAcc = isForced ? null : moveAccuracy;
      const aggCpl = isForced ? null : (moveAccuracy !== null ? cpl : null);
      const aggWp = isForced ? null : (hasValidScores ? winProbBefore : null);

      if (move.turn === 'w') {
        whiteAccuracies.push(aggAcc);
        whiteCpls.push(aggCpl);
        whiteWinProbs.push(aggWp);
        if (moveAccuracy !== null && !isForced) whiteNonForcedEvalCount++;
        whiteClassifications[classificationResult.classification]++;
      } else {
        blackAccuracies.push(aggAcc);
        blackCpls.push(aggCpl);
        blackWinProbs.push(aggWp);
        if (moveAccuracy !== null && !isForced) blackNonForcedEvalCount++;
        blackClassifications[classificationResult.classification]++;
      }

      onProgress?.(i + 1, moves.length);
    }

    const whiteMetrics =
      accuracyMode === 'lichess'
        ? AccuracyService.calculateLichessAggregateMetrics(whiteAccuracies, whiteCpls, whiteWinProbs)
        : accuracyMode === 'balanced'
        ? AccuracyService.calculateBalancedAggregateMetrics(whiteAccuracies, whiteCpls, whiteWinProbs)
        : AccuracyService.calculateAggregateMetrics(whiteAccuracies, whiteCpls);

    const blackMetrics =
      accuracyMode === 'lichess'
        ? AccuracyService.calculateLichessAggregateMetrics(blackAccuracies, blackCpls, blackWinProbs)
        : accuracyMode === 'balanced'
        ? AccuracyService.calculateBalancedAggregateMetrics(blackAccuracies, blackCpls, blackWinProbs)
        : AccuracyService.calculateAggregateMetrics(blackAccuracies, blackCpls);

    const whiteNonForcedMoves = analyzedMoves.filter((m) => m.turn === 'w' && !m.isForced && m.isEvaluated);
    const blackNonForcedMoves = analyzedMoves.filter((m) => m.turn === 'b' && !m.isForced && m.isEvaluated);
    const whiteBestMatches = whiteNonForcedMoves.filter(
      (m) => m.uci && m.bestMove && m.uci.toLowerCase() === m.bestMove.toLowerCase()
    ).length;
    const blackBestMatches = blackNonForcedMoves.filter(
      (m) => m.uci && m.bestMove && m.uci.toLowerCase() === m.bestMove.toLowerCase()
    ).length;
    const whiteBestMoveRate =
      whiteNonForcedMoves.length > 0 ? Math.round((whiteBestMatches / whiteNonForcedMoves.length) * 1000) / 10 : null;
    const blackBestMoveRate =
      blackNonForcedMoves.length > 0 ? Math.round((blackBestMatches / blackNonForcedMoves.length) * 1000) / 10 : null;
    const whiteForcedCount = analyzedMoves.filter((m) => m.turn === 'w' && m.isForced).length;
    const blackForcedCount = analyzedMoves.filter((m) => m.turn === 'b' && m.isForced).length;
    const whiteBookCount = analyzedMoves.filter((m) => m.turn === 'w' && m.isBook).length;
    const blackBookCount = analyzedMoves.filter((m) => m.turn === 'b' && m.isBook).length;

    const whitePerformanceDetails = AccuracyService.estimatePerformanceRatingDetails({
      accuracy: whiteMetrics.accuracy,
      acpl: whiteMetrics.acpl,
      opponentElo: game.blackElo,
      evaluatedMoveCount: whiteNonForcedEvalCount,
      accuracyMode,
    });

    const blackPerformanceDetails = AccuracyService.estimatePerformanceRatingDetails({
      accuracy: blackMetrics.accuracy,
      acpl: blackMetrics.acpl,
      opponentElo: game.whiteElo,
      evaluatedMoveCount: blackNonForcedEvalCount,
      accuracyMode,
    });

    const phaseMetrics = AccuracyService.calculatePhaseMetrics(analyzedMoves, accuracyMode);
    const isPartialGame = parsed.metadata.result === '*' || game.result === '*' || analyzedMoves.length < moves.length;

    return {
      gameId: game.id,
      analyzedAt: new Date().toISOString(),
      engineVersion: engineBuild,
      engineId: currentEngineId,
      engineBuild,
      nnueNetwork,
      accuracyVersion: AccuracyService.getAccuracyVersion(accuracyMode),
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
      whiteBestMoveRate,
      blackBestMoveRate,
      whiteForcedCount,
      blackForcedCount,
      whiteBookCount,
      blackBookCount,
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
