import { describe, it, expect, vi } from 'vitest';
import { AccuracyService } from '../src/chess/accuracy';
import { ClassificationService } from '../src/chess/classification';
import { ReviewPipeline } from '../src/analysis/reviewPipeline';
import { engineClient } from '../src/engine/engineClient';
import { GameAnalysisResult, GameMetadata } from '../src/types/chess';

describe('Phase 5: Balanced Accuracy & Dominant-Position Guard', () => {
  it('penalizes large centipawn conversion drops in already dominant positions', () => {
    // Example: +15.7 (wp ~99.7%) -> +8.5 (wp ~95.8%), cpl = 723
    const balanced = AccuracyService.calculateBalancedMoveAccuracy(
      99.7,
      95.8,
      723,
      { type: 'cp', value: 1571 },
      { type: 'cp', value: 848 },
      'w'
    );
    expect(balanced).not.toBeNull();
    expect(balanced!).toBeLessThan(70);

    // Example: +8.0 (wp ~99.9%) -> +3.0 (wp ~99.1%), cpl = 500
    const conversionDrop = AccuracyService.calculateBalancedMoveAccuracy(
      99.9,
      99.1,
      500,
      { type: 'cp', value: 800 },
      { type: 'cp', value: 300 },
      'w'
    );
    expect(conversionDrop).not.toBeNull();
    expect(conversionDrop!).toBeLessThan(80);
  });

  it('penalizes missing a forced mate into a non-mate advantage in balanced mode', () => {
    const missedMate = AccuracyService.calculateBalancedMoveAccuracy(
      100,
      99.5,
      350,
      { type: 'mate', value: 3 },
      { type: 'cp', value: 1800 },
      'w'
    );
    expect(missedMate).not.toBeNull();
    expect(missedMate!).toBeLessThan(75);
  });

  it('recalculates existing GameAnalysisResult across standard, balanced, and lichess modes', () => {
    const base: GameAnalysisResult = {
      gameId: 'recalc-1',
      analyzedAt: '2026-12-08T00:00:00Z',
      engineVersion: 'Stockfish 19',
      targetDepth: 12,
      whiteAccuracy: 95,
      blackAccuracy: 95,
      whiteAcpl: 20,
      blackAcpl: 20,
      totalPlies: 2,
      whiteClassifications: {
        brilliant: 0, great: 0, best: 1, excellent: 0, good: 0,
        inaccuracy: 0, mistake: 0, blunder: 0, missed_win: 0, forced: 0, book: 0,
      },
      blackClassifications: {
        brilliant: 0, great: 0, best: 0, excellent: 0, good: 0,
        inaccuracy: 0, mistake: 1, blunder: 0, missed_win: 0, forced: 0, book: 0,
      },
      moves: [
        {
          ply: 1, turn: 'w', san: 'e4', uci: 'e2e4',
          fenBefore: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
          fenAfter: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1',
          evalBefore: { score: { type: 'cp', value: 25 }, depth: 12, bestMove: 'e2e4', pv: ['e2e4'] },
          evalAfter: { score: { type: 'cp', value: 25 }, depth: 12, bestMove: 'e7e5', pv: ['e7e5'] },
          bestMove: 'e2e4', bestMoveSan: 'e4', centipawnLoss: 0,
          winProbabilityBefore: 52.3, winProbabilityAfter: 52.3, accuracy: 100, isEvaluated: true,
          classification: 'best', commentary: 'Best move',
        },
        {
          ply: 2, turn: 'b', san: 'a6', uci: 'a7a6',
          fenBefore: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1',
          fenAfter: 'rnbqkbnr/1ppppppp/p7/8/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2',
          evalBefore: { score: { type: 'cp', value: -900 }, depth: 12, bestMove: 'e7e5', pv: ['e7e5'] },
          evalAfter: { score: { type: 'cp', value: -350 }, depth: 12, bestMove: 'd2d4', pv: ['d2d4'] },
          playedMoveScore: { type: 'cp', value: -350 },
          bestMove: 'e7e5', bestMoveSan: 'e5', centipawnLoss: 550,
          winProbabilityBefore: 96.5, winProbabilityAfter: 78.4, accuracy: 85, isEvaluated: true,
          classification: 'mistake', commentary: 'Mistake',
        },
      ],
    };

    const balanced = AccuracyService.recalculateGameAccuracy(base, 'balanced');
    expect(balanced.accuracyMode).toBe('balanced');
    expect(balanced.whiteAccuracy).toBe(100);
    expect(balanced.blackAccuracy).toBeLessThan(70);

    const lichess = AccuracyService.recalculateGameAccuracy(base, 'lichess');
    expect(lichess.accuracyMode).toBe('lichess');
    expect(lichess.blackAccuracy).toBeLessThan(60);
  });
});

describe('Phase 5: Classification & Root Searchmoves Pipeline', () => {
  it('classifies missing a forced mate as missed_win and invalid scores as unevaluated', () => {
    const missedMate = ClassificationService.classifyMove({
      san: 'Qd1+',
      uci: 'h5d1',
      bestMove: 'f2f1q',
      bestMoveSan: 'f1=Q#',
      turn: 'b',
      evalBefore: { type: 'mate', value: -3 },
      evalAfter: { type: 'cp', value: -1800 },
      centipawnLoss: 500,
      winProbBefore: 100,
      winProbAfter: 99.8,
      legalMoveCount: 12,
      ply: 60,
      isCapture: false,
    });
    expect(missedMate.classification).toBe('missed_win');

    const uneval = ClassificationService.classifyMove({
      san: 'Nf3',
      uci: 'g1f3',
      bestMove: 'g1f3',
      turn: 'w',
      evalBefore: { type: 'cp', value: NaN },
      evalAfter: { type: 'cp', value: 20 },
      centipawnLoss: 0,
      winProbBefore: 50,
      winProbAfter: 50,
      legalMoveCount: 20,
      ply: 3,
      isCapture: false,
    });
    expect(uneval.classification).toBe('unevaluated');
  });

  it('does not blindly classify non-book early moves as book', () => {
    const res = ClassificationService.classifyMove({
      san: 'h3',
      uci: 'h2h3',
      bestMove: 'e2e4',
      bestMoveSan: 'e4',
      turn: 'w',
      evalBefore: { type: 'cp', value: 25 },
      evalAfter: { type: 'cp', value: 10 },
      centipawnLoss: 15,
      winProbBefore: 52.3,
      winProbAfter: 50.9,
      legalMoveCount: 20,
      ply: 1,
      isCapture: false,
      isBook: false,
    });
    expect(res.classification).not.toBe('book');
  });

  it('triggers targeted root searchmoves when evalAfter shows >= 15 cp preliminary loss', async () => {
    vi.spyOn(engineClient, 'init').mockResolvedValue(undefined);
    vi.spyOn(engineClient, 'getEngineId').mockReturnValue('stockfish-19-lite-single');
    vi.spyOn(engineClient, 'getVersion').mockReturnValue('Stockfish 19 NNUE Lite');
    vi.spyOn(engineClient, 'getNnueNetwork').mockReturnValue('nn-61e7af4bb97d.nnue');

    const evalSpy = vi.spyOn(engineClient, 'evaluatePosition').mockImplementation(async (_fen, opts) => {
      const searchMoves = typeof opts === 'object' ? opts.searchMoves : undefined;
      if (searchMoves && searchMoves.length > 0) {
        return { score: { type: 'cp', value: -45 }, depth: 12, bestMove: searchMoves[0], pv: searchMoves };
      }
      if (_fen.includes('4P3')) {
        // After 1. e4, evalAfter shows -35 (60cp drop from +25)
        return { score: { type: 'cp', value: -35 }, depth: 12, bestMove: 'e7e5', pv: ['e7e5'] };
      }
      return { score: { type: 'cp', value: 25 }, depth: 12, bestMove: 'd2d4', pv: ['d2d4'] };
    });

    const game: GameMetadata = {
      id: 'sm-test',
      white: 'W',
      black: 'B',
      date: '2026.12.08',
      result: '*',
      timeClass: 'blitz',
      pgn: '1. e4 *',
      platform: 'manual',
      plyCount: 1,
    };

    const res = await ReviewPipeline.analyzeGame(game, { depth: 12, accuracyMode: 'balanced' });
    expect(res.moves[0].evaluationSource).toBe('root_searchmoves');
    expect(res.moves[0].playedMoveScore?.value).toBe(-45);
    expect(evalSpy).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ searchMoves: ['e2e4'] })
    );
    vi.restoreAllMocks();
  });
});
