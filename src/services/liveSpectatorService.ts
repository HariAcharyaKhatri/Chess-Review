import { Chess } from 'chess.js';
import {
  EngineScore,
  GameAnalysisResult,
  GameMetadata,
  GameResult,
  PositionEvaluation,
  WdlProbability,
} from '../types/chess';
import { GameAnalysisSummary } from '../types/playerIntelligence';
import { AccuracyService } from '../chess/accuracy';
import { ClassificationService } from '../chess/classification';
import { analyzeOpening, isOpeningBookMove } from '../chess/openings';
import { PgnParser } from '../chess/pgnParser';
import { PositionService } from '../chess/positionService';
import { getMoveDisplayMeta } from '../chess/fenUtils';
import { engineClient } from '../engine/engineClient';
import { storageService } from '../storage/indexedDb';
import { PlayerSummaryService } from './playerSummaryService';
import { LiveGameSnapshot } from './liveProvidersService';

export interface HistoryReconciliationResult {
  valid: boolean;
  changeType: 'unchanged' | 'extension' | 'correction_or_takeback' | 'initial';
  divergencePly: number; // 0-based index where cache must be invalidated
  reason?: string;
}

export interface LiveEvaluationRecord {
  ply: number;
  fen: string;
  evalPos: PositionEvaluation;
  wdl?: WdlProbability;
}

export class LiveSpectatorService {
  /**
   * Validates incoming SAN move sequence and reconciles with prior move sequence
   * so duplicates are ignored, extensions keep existing evaluations, and
   * broadcast corrections / takebacks cleanly invalidate downstream analysis.
   */
  static reconcileMoveHistory(
    previousMovesUci: string[],
    incomingMovesSanOrUci: string[],
    initialFen: string = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'
  ): HistoryReconciliationResult & { validatedUci: string[]; validatedSan: string[]; fens: string[] } {
    let chess: Chess;
    try {
      chess = new Chess(initialFen === 'startpos' ? undefined : initialFen);
    } catch {
      return {
        valid: false,
        changeType: 'unchanged',
        divergencePly: 0,
        reason: 'Invalid starting FEN.',
        validatedUci: [],
        validatedSan: [],
        fens: [],
      };
    }

    const validatedUci: string[] = [];
    const validatedSan: string[] = [];
    const fens: string[] = [chess.fen()];

    for (let i = 0; i < incomingMovesSanOrUci.length; i++) {
      const tok = incomingMovesSanOrUci[i];
      try {
        const mv =
          /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(tok)
            ? chess.move({ from: tok.slice(0, 2), to: tok.slice(2, 4), promotion: tok[4] })
            : chess.move(tok);
        if (!mv) {
          return {
            valid: false,
            changeType: 'unchanged',
            divergencePly: 0,
            reason: `Illegal move at ply ${i + 1}: "${tok}"`,
            validatedUci: [],
            validatedSan: [],
            fens: [],
          };
        }
        validatedSan.push(mv.san);
        validatedUci.push(`${mv.from}${mv.to}${mv.promotion || ''}`);
        fens.push(chess.fen());
      } catch {
        return {
          valid: false,
          changeType: 'unchanged',
          divergencePly: 0,
          reason: `Malformed move at ply ${i + 1}: "${tok}"`,
          validatedUci: [],
          validatedSan: [],
          fens: [],
        };
      }
    }

    if (previousMovesUci.length === 0) {
      return {
        valid: true,
        changeType: 'initial',
        divergencePly: 0,
        validatedUci,
        validatedSan,
        fens,
      };
    }

    const minLen = Math.min(previousMovesUci.length, validatedUci.length);
    let commonPrefix = 0;
    for (let i = 0; i < minLen; i++) {
      if (previousMovesUci[i] === validatedUci[i]) {
        commonPrefix++;
      } else {
        break;
      }
    }

    if (commonPrefix === previousMovesUci.length && validatedUci.length === previousMovesUci.length) {
      return {
        valid: true,
        changeType: 'unchanged',
        divergencePly: validatedUci.length,
        validatedUci,
        validatedSan,
        fens,
      };
    }

    if (commonPrefix === previousMovesUci.length && validatedUci.length > previousMovesUci.length) {
      return {
        valid: true,
        changeType: 'extension',
        divergencePly: previousMovesUci.length,
        validatedUci,
        validatedSan,
        fens,
      };
    }

    return {
      valid: true,
      changeType: 'correction_or_takeback',
      divergencePly: commonPrefix,
      reason: `Broadcast/stream history changed at ply ${commonPrefix + 1}; invalidated downstream evaluations.`,
      validatedUci,
      validatedSan,
      fens,
    };
  }

  /**
   * Checks Fair Play Guard: disables live engine recommendations if `participantUsername` matches
   * either player in an ongoing (`*`) game.
   */
  static isFairPlayRestricted(
    white: string,
    black: string,
    status: GameResult,
    participantUsername?: string
  ): boolean {
    if (status !== '*') return false;
    const target = (participantUsername || '').trim().toLowerCase();
    if (!target) return false;
    return white.trim().toLowerCase() === target || black.trim().toLowerCase() === target;
  }

  /**
   * Computes provisional accuracies & evaluation summary cleanly from whatever FEN evaluations
   * have already completed in `evalByFen`. Does NOT invent values for unevaluated plies.
   */
  static computeProvisionalMetrics(
    snapshot: LiveGameSnapshot,
    evalByFen: Map<string, PositionEvaluation>
  ): {
    whiteProvisionalAcc: number | null;
    blackProvisionalAcc: number | null;
    evaluatedPlies: number;
    totalPlies: number;
    evalCurve: Array<{ ply: number; label: string; cpPawns: number }>;
    openingLabel?: string;
    criticalMoments: Array<{ ply: number; san: string; swingCp: number }>;
  } {
    const whiteAccs: number[] = [];
    const blackAccs: number[] = [];
    const criticalMoments: Array<{ ply: number; san: string; swingCp: number }> = [];
    let evaluatedPlies = 0;

    const evalCurve: Array<{ ply: number; label: string; cpPawns: number }> = [
      { ply: 0, label: 'Start', cpPawns: 0 },
    ];

    for (let i = 0; i < snapshot.movesSan.length; i++) {
      const ply = i + 1;
      const moveMeta = getMoveDisplayMeta(ply, snapshot.initialFen);
      const turn: 'w' | 'b' = moveMeta.turn;
      const san = snapshot.movesSan[i];
      const uci = snapshot.movesUci[i];
      const fenBefore = snapshot.fens[i];
      const fenAfter = snapshot.fens[i + 1];

      const eb = evalByFen.get(fenBefore);
      const ea = evalByFen.get(fenAfter);

      if (ea && AccuracyService.isValidScore(ea.score)) {
        const cp = Math.max(-1000, Math.min(1000, AccuracyService.scoreToCentipawns(ea.score)));
        evalCurve.push({
          ply,
          label: `${moveMeta.prefix}${san}`,
          cpPawns: Math.round((cp / 100) * 100) / 100,
        });
      }

      if (eb && ea && AccuracyService.isValidScore(eb.score) && AccuracyService.isValidScore(ea.score)) {
        evaluatedPlies++;
        const legal = PositionService.getAllLegalMoves(fenBefore);
        if (legal.length <= 1) continue; // skip forced moves

        const playedScore = uci && eb.bestMove?.toLowerCase() === uci.toLowerCase() ? eb.score : ea.score;
        const cpl = AccuracyService.calculateCentipawnLoss(eb.score, playedScore, turn);
        const wpB = AccuracyService.getPlayerWinProbability(eb.score, turn);
        const wpA = AccuracyService.getPlayerWinProbability(playedScore, turn);
        const acc = AccuracyService.calculateMoveAccuracy(wpB, wpA, cpl);
        if (acc !== null) {
          if (turn === 'w') whiteAccs.push(acc);
          else blackAccs.push(acc);
        }
        if (cpl >= 150) {
          criticalMoments.push({ ply, san, swingCp: Math.round(cpl) });
        }
      }
    }

    const avg = (arr: number[]) =>
      arr.length > 0 ? Math.round((arr.reduce((s, v) => s + v, 0) / arr.length) * 10) / 10 : null;

    const op = analyzeOpening(snapshot.movesSan, snapshot.fens[snapshot.fens.length - 1]);

    return {
      whiteProvisionalAcc: avg(whiteAccs),
      blackProvisionalAcc: avg(blackAccs),
      evaluatedPlies,
      totalPlies: snapshot.movesSan.length,
      evalCurve,
      openingLabel: snapshot.openingName || (op ? `${op.opening.eco} ${op.opening.name}` : undefined),
      criticalMoments,
    };
  }

  /**
   * Evaluates a single live FEN prioritizing lowest queue latency safely.
   */
  static async evaluateLivePosition(
    fen: string,
    options?: { depth?: number; movetimeMs?: number; multipv?: number; signal?: AbortSignal }
  ): Promise<PositionEvaluation> {
    await engineClient.init();
    return engineClient.evaluatePosition(fen, {
      depth: options?.depth ?? 10,
      timeLimitMs: options?.movetimeMs ?? 800,
      depthPriority: false,
      multipv: options?.multipv ?? 2,
      signal: options?.signal,
    });
  }

  /**
   * Finalizes a completed live game (`1-0`, `0-1`, `1/2-1/2`) cleanly into IndexedDB `games`,
   * optional `analysisResults` (if any plies evaluated), and idempotent permanent `GameAnalysisSummary`
   * without inflating totals on duplicate finalization calls.
   */
  static async finalizeLiveGame(
    snapshot: LiveGameSnapshot,
    evalByFen: Map<string, PositionEvaluation>,
    options?: { depth?: number }
  ): Promise<{ savedGame: GameMetadata; summary: GameAnalysisSummary | null }> {
    if (snapshot.status === '*') {
      throw new Error('Cannot finalize an ongoing (*) game into lifetime career results until a final result is confirmed.');
    }

    const parsed = PgnParser.parseGame(snapshot.pgn, `live_${snapshot.gameId}`);
    const gameMeta: GameMetadata = {
      ...parsed.metadata,
      id: `live_${snapshot.gameId}`,
      platform: snapshot.provider === 'lichess_game' ? 'lichess' : 'pgn_upload',
      sourceGameId: snapshot.gameId,
      url: snapshot.url,
      white: snapshot.white,
      black: snapshot.black,
      whiteElo: snapshot.whiteElo ?? parsed.metadata.whiteElo,
      blackElo: snapshot.blackElo ?? parsed.metadata.blackElo,
      whiteTitle: snapshot.whiteTitle ?? parsed.metadata.whiteTitle,
      blackTitle: snapshot.blackTitle ?? parsed.metadata.blackTitle,
      result: snapshot.status,
      isPartial: false,
      plyCount: snapshot.movesSan.length,
      updatedAt: new Date().toISOString(),
    };

    const savedGame = await storageService.updateOngoingGame(gameMeta, {
      allowBroadcastCorrection: true,
    });
    const engineSettings = await storageService.getSettings().catch(() => undefined);
    const mode = engineSettings?.accuracyMode || 'standard';

    // Construct full GameAnalysisResult if sufficient evaluations exist in evalByFen
    let summary: GameAnalysisSummary | null = null;
    const movesOut: any[] = [];
    const wAccs: Array<number | null> = [];
    const bAccs: Array<number | null> = [];
    const wCpls: Array<number | null> = [];
    const bCpls: Array<number | null> = [];
    const wWps: Array<number | null> = [];
    const bWps: Array<number | null> = [];
    const wClass: any = { brilliant: 0, great: 0, best: 0, excellent: 0, good: 0, inaccuracy: 0, mistake: 0, blunder: 0, missed_win: 0, forced: 0, book: 0, unevaluated: 0 };
    const bClass: any = { brilliant: 0, great: 0, best: 0, excellent: 0, good: 0, inaccuracy: 0, mistake: 0, blunder: 0, missed_win: 0, forced: 0, book: 0, unevaluated: 0 };

    let anyEvaluated = false;
    for (let i = 0; i < snapshot.movesSan.length; i++) {
      const ply = i + 1;
      const turn: 'w' | 'b' = i % 2 === 0 ? 'w' : 'b';
      const san = snapshot.movesSan[i];
      const uci = snapshot.movesUci[i];
      const fenBefore = snapshot.fens[i];
      const fenAfter = snapshot.fens[i + 1];
      const eb = evalByFen.get(fenBefore) || {
        score: { type: 'cp', value: 0 } as EngineScore,
        depth: 0,
        bestMove: '',
        pv: [],
        evalUnavailable: true,
      };
      const ea = evalByFen.get(fenAfter) || {
        score: { type: 'cp', value: 0 } as EngineScore,
        depth: 0,
        bestMove: '',
        pv: [],
        evalUnavailable: true,
      };

      const valid = !eb.evalUnavailable && !ea.evalUnavailable && AccuracyService.isValidScore(eb.score) && AccuracyService.isValidScore(ea.score);
      if (valid) anyEvaluated = true;

      const legal = PositionService.getAllLegalMoves(fenBefore);
      const isForced = legal.length === 1;
      const bestMoveUci = eb.bestMove || '';
      const isBest = Boolean(uci && bestMoveUci && uci.toLowerCase() === bestMoveUci.toLowerCase());
      const playedScore = isBest ? eb.score : ea.score;
      const cpl = valid ? AccuracyService.calculateCentipawnLoss(eb.score, playedScore, turn) : 0;
      const wpB = valid ? AccuracyService.getPlayerWinProbability(eb.score, turn) : 50;
      const wpA = valid ? AccuracyService.getPlayerWinProbability(playedScore, turn) : 50;
      const acc = valid
        ? isBest || isForced
          ? 100
          : mode === 'lichess'
          ? AccuracyService.calculateLichessMoveAccuracy(wpB, wpA)
          : mode === 'balanced'
          ? AccuracyService.calculateBalancedMoveAccuracy(wpB, wpA, cpl, eb.score, playedScore, turn)
          : AccuracyService.calculateMoveAccuracy(wpB, wpA, cpl)
        : null;
      const isBook = valid && i < 20 && isOpeningBookMove(snapshot.movesSan.slice(0, i + 1));
      const phase = PositionService.getGamePhase(fenBefore, ply);

      const cls = valid
        ? ClassificationService.classifyMove({
            san,
            uci,
            bestMove: bestMoveUci,
            bestMoveSan: PositionService.uciToSan(fenBefore, bestMoveUci) || bestMoveUci,
            turn,
            evalBefore: eb.score,
            evalAfter: playedScore,
            centipawnLoss: cpl,
            winProbBefore: wpB,
            winProbAfter: wpA,
            legalMoveCount: legal.length,
            ply,
            isCapture: san.includes('x'),
            pieceType: san.match(/^[NBRQK]/)?.[0]?.toLowerCase() || 'p',
            isBook,
            isSacrifice: false,
            phase,
          })
        : { classification: 'unevaluated' as const, commentary: 'Not evaluated during live broadcast.' };

      movesOut.push({
        ply,
        turn,
        san,
        uci,
        fenBefore,
        fenAfter,
        evalBefore: eb,
        evalAfter: ea,
        playedMoveScore: playedScore,
        wdlBefore: eb.wdl,
        wdlAfter: ea.wdl,
        achievedDepth: eb.depth,
        bestMove: bestMoveUci,
        bestMoveSan: eb.bestMoveSan || PositionService.uciToSan(fenBefore, bestMoveUci) || bestMoveUci,
        centipawnLoss: cpl,
        winProbabilityBefore: Math.round(wpB * 10) / 10,
        winProbabilityAfter: Math.round(wpA * 10) / 10,
        accuracy: acc,
        isEvaluated: acc !== null,
        isForced,
        isBook,
        classification: cls.classification,
        commentary: cls.commentary,
        phase,
        clockSeconds: turn === 'w' ? snapshot.clocksWhiteSec[i] : snapshot.clocksBlackSec[i],
      });

      if (turn === 'w') {
        wAccs.push(isForced ? null : acc);
        wCpls.push(isForced || acc === null ? null : cpl);
        wWps.push(isForced || acc === null ? null : wpB);
        wClass[cls.classification]++;
      } else {
        bAccs.push(isForced ? null : acc);
        bCpls.push(isForced || acc === null ? null : cpl);
        bWps.push(isForced || acc === null ? null : wpB);
        bClass[cls.classification]++;
      }
    }

    if (anyEvaluated) {
      const wm =
        mode === 'lichess'
          ? AccuracyService.calculateLichessAggregateMetrics(wAccs, wCpls, wWps)
          : mode === 'balanced'
          ? AccuracyService.calculateBalancedAggregateMetrics(wAccs, wCpls, wWps)
          : AccuracyService.calculateAggregateMetrics(wAccs, wCpls);
      const bm =
        mode === 'lichess'
          ? AccuracyService.calculateLichessAggregateMetrics(bAccs, bCpls, bWps)
          : mode === 'balanced'
          ? AccuracyService.calculateBalancedAggregateMetrics(bAccs, bCpls, bWps)
          : AccuracyService.calculateAggregateMetrics(bAccs, bCpls);
      const res: GameAnalysisResult = {
        gameId: savedGame.id,
        analyzedAt: new Date().toISOString(),
        engineVersion: engineClient.getVersion() || 'Stockfish 19 NNUE',
        engineId: engineClient.getEngineId() || 'stockfish-19-lite-single',
        accuracyVersion: AccuracyService.getAccuracyVersion(mode),
        accuracyMode: mode,
        targetDepth: options?.depth ?? 10,
        isPartialGame: false,
        analyzedPlies: movesOut.length,
        whiteAccuracy: wm.accuracy,
        blackAccuracy: bm.accuracy,
        whiteAcpl: wm.acpl,
        blackAcpl: bm.acpl,
        moves: movesOut,
        whiteClassifications: wClass,
        blackClassifications: bClass,
        totalPlies: movesOut.length,
        phaseMetrics: AccuracyService.calculatePhaseMetrics(movesOut, mode),
      };
      await storageService.saveAnalysisResult(res, { gameOverride: savedGame });
      summary = PlayerSummaryService.buildSummary(savedGame, res, 'full', true, true);
    }

    return { savedGame, summary };
  }
}
