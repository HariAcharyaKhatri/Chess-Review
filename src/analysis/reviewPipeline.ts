import { GameMetadata, GameAnalysisResult, MoveAnalysis, MoveClassification, EngineTelemetry } from '../types/chess';
import { PgnParser } from '../chess/pgnParser';
import { PositionService } from '../chess/positionService';
import { engineClient } from '../engine/engineClient';
import { AccuracyService } from '../chess/accuracy';
import { ClassificationService } from '../chess/classification';
import { isOpeningBookMove } from '../chess/openings';

export interface AnalysisPipelineOptions {
  depth: number;
  movetimeMs?: number;
  onProgress?: (ply: number, totalPlies: number) => void;
  onPositionStart?: (ply: number, totalPlies: number, san: string, turn: 'w' | 'b', fen: string) => void;
  onTelemetry?: (telemetry: EngineTelemetry) => void;
  signal?: AbortSignal;
}

export class ReviewPipeline {
  /**
   * Runs complete game review pipeline on a game.
   */
  static async analyzeGame(
    game: GameMetadata,
    options: AnalysisPipelineOptions
  ): Promise<GameAnalysisResult> {
    const { depth, movetimeMs = 2000, onProgress, onPositionStart, onTelemetry, signal } = options;

    const parsed = PgnParser.parseGame(game.pgn, game.id);
    const moves = parsed.moves;
    const analyzedMoves: MoveAnalysis[] = [];

    const whiteAccuracies: Array<number | null> = [];
    const blackAccuracies: Array<number | null> = [];
    const whiteCpls: Array<number | null> = [];
    const blackCpls: Array<number | null> = [];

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

    // Cache position evaluations to avoid redundant engine searches for repeated FENs
    const evalCache = new Map<string, any>();

    const getEval = async (fen: string) => {
      if (evalCache.has(fen)) return evalCache.get(fen);
      const res = await engineClient.evaluatePosition(fen, {
        depth,
        timeLimitMs: movetimeMs,
        onTelemetry,
        signal,
      });
      evalCache.set(fen, res);
      return res;
    };

    for (let i = 0; i < moves.length; i++) {
      if (signal?.aborted) {
        throw new DOMException('Analysis was aborted', 'AbortError');
      }

      const move = moves[i];
      onPositionStart?.(i + 1, moves.length, move.san, move.turn, move.fenBefore);

      const evalBefore = await getEval(move.fenBefore);
      const evalAfter = await getEval(move.fenAfter);

      // Best move SAN
      const bestMoveUci = evalBefore.bestMove || '';
      const bestMoveSan = bestMoveUci
        ? PositionService.uciToSan(move.fenBefore, bestMoveUci) || bestMoveUci
        : '';

      const isBestMove =
        Boolean(move.uci && bestMoveUci && move.uci.toLowerCase() === bestMoveUci.toLowerCase()) ||
        Boolean(bestMoveSan && move.san === bestMoveSan);

      // Total legal moves across the whole board (strictly forced move test)
      const allLegalMoves = PositionService.getAllLegalMoves(move.fenBefore);
      const isForced = allLegalMoves.length === 1;

      const hasValidScores =
        AccuracyService.isValidScore(evalBefore?.score) &&
        AccuracyService.isValidScore(evalAfter?.score);

      let winProbBefore = hasValidScores
        ? AccuracyService.getPlayerWinProbability(evalBefore.score, move.turn)
        : 50;
      let winProbAfter = hasValidScores
        ? AccuracyService.getPlayerWinProbability(evalAfter.score, move.turn)
        : 50;
      let cpl = hasValidScores
        ? AccuracyService.calculateCentipawnLoss(evalBefore.score, evalAfter.score, move.turn)
        : 0;

      // Book move detection: up to 20 plies when matching openings theory and sound
      const currentSanPrefix = moves.slice(0, i + 1).map((m) => m.san);
      const isBook = hasValidScores && i < 20 && cpl <= 30 && isOpeningBookMove(currentSanPrefix);

      let moveAccuracy: number | null = null;

      if (hasValidScores) {
        if (isBestMove || isForced || isBook) {
          cpl = isBestMove || isForced ? 0 : cpl;
          moveAccuracy = 100;
          winProbAfter = Math.max(winProbBefore, winProbAfter);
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
        whiteClassifications[classificationResult.classification]++;
      } else {
        blackAccuracies.push(moveAccuracy);
        blackCpls.push(moveAccuracy !== null ? cpl : null);
        blackClassifications[classificationResult.classification]++;
      }

      onProgress?.(i + 1, moves.length);
    }

    const whiteMetrics = AccuracyService.calculateAggregateMetrics(whiteAccuracies, whiteCpls);
    const blackMetrics = AccuracyService.calculateAggregateMetrics(blackAccuracies, blackCpls);

    const whitePerf = AccuracyService.calculatePerformanceRating(whiteMetrics.accuracy, whiteMetrics.acpl, game.blackElo);
    const blackPerf = AccuracyService.calculatePerformanceRating(blackMetrics.accuracy, blackMetrics.acpl, game.whiteElo);
    const phaseMetrics = AccuracyService.calculatePhaseMetrics(analyzedMoves);

    return {
      gameId: game.id,
      analyzedAt: new Date().toISOString(),
      engineVersion: engineClient.getVersion(),
      targetDepth: depth,
      whiteAccuracy: whiteMetrics.accuracy,
      blackAccuracy: blackMetrics.accuracy,
      whiteAcpl: whiteMetrics.acpl,
      blackAcpl: blackMetrics.acpl,
      moves: analyzedMoves,
      whiteClassifications,
      blackClassifications,
      totalPlies: analyzedMoves.length,
      whitePerformanceRating: whitePerf,
      blackPerformanceRating: blackPerf,
      phaseMetrics,
    };
  }
}
