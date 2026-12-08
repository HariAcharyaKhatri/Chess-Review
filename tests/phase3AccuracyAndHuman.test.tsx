import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { AccuracyService } from '../src/chess/accuracy';
import { PgnParser } from '../src/chess/pgnParser';
import { isLegacyOrOutdatedAnalysis } from '../src/storage/indexedDb';
import { ReviewPipeline } from '../src/analysis/reviewPipeline';
import { engineClient } from '../src/engine/engineClient';
import {
  clampMaiaElo,
  extractTopHumanMoves,
  buildHumanEngineComparison,
} from '../src/human/maiaService';
import { WdlBar } from '../src/components/WdlBar/WdlBar';
import { HumanPredictionPanel } from '../src/components/HumanPrediction/HumanPredictionPanel';
import { GameAnalysisResult } from '../src/types/chess';

describe('Phase 3 Accuracy, Performance TPR, Legacy & Ongoing PGN', () => {
  it('computes Lichess-compatible volatility-weighted + harmonic mean game accuracy', () => {
    const perfect = AccuracyService.calculateLichessAggregateMetrics([100, 100, 100], [0, 0, 0], [50, 52, 55]);
    expect(perfect.accuracy).toBe(100);
    expect(perfect.acpl).toBe(0);

    // One sharp blunder pulls harmonic mean down compared to unweighted arithmetic average
    const withBlunder = AccuracyService.calculateLichessAggregateMetrics(
      [100, 99, 98, 12],
      [0, 5, 8, 450],
      [50, 52, 65, 80]
    );
    expect(withBlunder.accuracy).not.toBeNull();
    expect(withBlunder.accuracy!).toBeLessThan(70);

    const empty = AccuracyService.calculateLichessAggregateMetrics([], [], []);
    expect(empty.accuracy).toBeNull();
    expect(empty.acpl).toBeNull();
  });

  it('gates performance estimation strictly when fewer than 10 evaluated non-forced moves exist', () => {
    const insufficient = AccuracyService.estimatePerformanceRatingDetails({
      accuracy: 95,
      acpl: 10,
      opponentElo: 2000,
      evaluatedMoveCount: 6,
    });
    expect(insufficient.sufficientData).toBe(false);
    expect(insufficient.rating).toBeNull();
    expect(insufficient.confidence).toBe('insufficient');
    expect(insufficient.reason).toContain('Insufficient data for performance estimation');

    const sufficientLow = AccuracyService.estimatePerformanceRatingDetails({
      accuracy: 92,
      acpl: 22,
      opponentElo: 2200,
      evaluatedMoveCount: 12,
    });
    const sufficientHigh = AccuracyService.estimatePerformanceRatingDetails({
      accuracy: 92,
      acpl: 22,
      opponentElo: 2200,
      evaluatedMoveCount: 40,
    });
    expect(sufficientLow.sufficientData).toBe(true);
    expect(sufficientLow.rating).not.toBeNull();
    expect(sufficientLow.minRating!).toBeLessThan(sufficientLow.rating!);
    expect(sufficientLow.maxRating!).toBeGreaterThan(sufficientLow.rating!);
    // More moves strictly narrows confidence band width
    expect(sufficientHigh.maxRating! - sufficientHigh.minRating!).toBeLessThan(
      sufficientLow.maxRating! - sufficientLow.minRating!
    );
  });

  it('calculates genuine FIDE multi-game Tournament Performance Rating (TPR)', () => {
    const fiftyPct = AccuracyService.calculateTournamentPerformanceRating([
      { opponentRating: 2200, score: 1 },
      { opponentRating: 2200, score: 0 },
      { opponentRating: 2200, score: 0.5 },
      { opponentRating: 2200, score: 0.5 },
    ]);
    expect(fiftyPct.tpr).toBe(2200);
    expect(fiftyPct.sufficientData).toBe(true);

    const sweep = AccuracyService.calculateTournamentPerformanceRating([
      { opponentRating: 2000, score: 1 },
      { opponentRating: 2000, score: 1 },
      { opponentRating: 2000, score: 1 },
    ]);
    expect(sweep.tpr).toBe(2800);

    const zero = AccuracyService.calculateTournamentPerformanceRating([
      { opponentRating: 2000, score: 0 },
      { opponentRating: 2000, score: 0 },
      { opponentRating: 2000, score: 0 },
    ]);
    expect(zero.tpr).toBe(1200);

    const unratedOnly = AccuracyService.calculateTournamentPerformanceRating([
      { opponentRating: null, score: 1 },
    ]);
    expect(unratedOnly.tpr).toBeNull();
    expect(unratedOnly.sufficientData).toBe(false);
  });

  it('detects legacy Stockfish 10 analyses while preserving Stockfish 19 NNUE analyses', () => {
    const sf10Result = {
      gameId: 'g1',
      analyzedAt: '2026-10-01T00:00:00Z',
      engineVersion: 'Stockfish 2019-08-15 Multi-Variant (Stockfish 10 WASM)',
      targetDepth: 12,
    } as GameAnalysisResult;
    expect(isLegacyOrOutdatedAnalysis(sf10Result)).toBe(true);

    const sf19Result = {
      gameId: 'g1',
      analyzedAt: '2026-12-08T00:00:00Z',
      engineVersion: 'Stockfish 19 Lite WASM',
      engineId: 'stockfish-19-lite-single',
      targetDepth: 12,
    } as GameAnalysisResult;
    expect(isLegacyOrOutdatedAnalysis(sf19Result)).toBe(false);
  });

  it('validates ongoing (*) PGN compatible extension without false positives on diverging moves', () => {
    const pgnBase = `[White "Gukesh D"]\n[Black "Sindarov"]\n[Result "*"]\n\n1. e4 e5 2. Nf3 Nc6 *`;
    const pgnExtended = `[White "Gukesh D"]\n[Black "Sindarov"]\n[Result "*"]\n\n1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 *`;
    const pgnDiverged = `[White "Gukesh D"]\n[Black "Sindarov"]\n[Result "1-0"]\n\n1. d4 d5 2. c4 1-0`;

    const parsedBase = PgnParser.parseGame(pgnBase, 'ongoing-1');
    expect(parsedBase.metadata.isPartial).toBe(true);

    const ext = PgnParser.checkOngoingExtension(pgnBase, pgnExtended);
    expect(ext.isValidUpdatedPgn).toBe(true);
    expect(ext.isExtension).toBe(true);
    expect(ext.existingPlies).toBe(4);
    expect(ext.updatedPlies).toBe(6);
    expect(ext.addedPlies).toBe(2);

    const div = PgnParser.checkOngoingExtension(pgnBase, pgnDiverged);
    expect(div.isValidUpdatedPgn).toBe(true);
    expect(div.isExtension).toBe(false);
  });

  it('reuses compatible Stockfish 19 prefix evals when extending ongoing (*) games and skips legacy cache', async () => {
    const pgnBase = `[White "A"]\n[Black "B"]\n[Result "*"]\n\n1. e4 e5 *`;
    const pgnExt = `[White "A"]\n[Black "B"]\n[Result "*"]\n\n1. e4 e5 2. Nf3 *`;
    const gameBase = PgnParser.parseGame(pgnBase, 'inc-test').metadata;
    const gameExt = PgnParser.parseGame(pgnExt, 'inc-test').metadata;

    const initSpy = vi.spyOn(engineClient, 'init').mockResolvedValue();
    const idSpy = vi.spyOn(engineClient, 'getEngineId').mockReturnValue('stockfish-19-lite-single');
    const verSpy = vi.spyOn(engineClient, 'getVersion').mockReturnValue('Stockfish 19 Lite WASM');
    const nnueSpy = vi.spyOn(engineClient, 'getNnueNetwork').mockReturnValue('nn-61e7af4bb97d.nnue');
    const evalSpy = vi.spyOn(engineClient, 'evaluatePosition').mockImplementation(async () => ({
      depth: 12,
      score: { type: 'cp', value: 25 },
      bestMove: 'g1f3',
      pv: ['g1f3'],
      wdl: { white: 15, draw: 75, black: 10, source: 'stockfish_wdl' },
    }));

    try {
      const baseRes = await ReviewPipeline.analyzeGame(gameBase, { depth: 12 });
      expect(baseRes.isPartialGame).toBe(true);
      expect(baseRes.hasRealWdl).toBe(true);
      expect(evalSpy).toHaveBeenCalledTimes(3); // startpos, after e4, after e5

      evalSpy.mockClear();
      const extRes = await ReviewPipeline.analyzeGame(gameExt, {
        depth: 12,
        existingAnalysis: baseRes,
      });
      // Only after 2. Nf3 needs fresh Stockfish evaluation; previous 3 FENs were reused!
      expect(evalSpy).toHaveBeenCalledTimes(1);
      expect(extRes.analyzedPlies).toBe(3);

      // Legacy Stockfish 10 previous analysis must NEVER be reused
      evalSpy.mockClear();
      const sf10Legacy = {
        ...baseRes,
        engineId: 'stockfish-10',
        engineVersion: 'Stockfish 10 WASM',
      };
      await ReviewPipeline.analyzeGame(gameExt, {
        depth: 12,
        existingAnalysis: sf10Legacy,
      });
      expect(evalSpy).toHaveBeenCalledTimes(4);
    } finally {
      initSpy.mockRestore();
      idSpy.mockRestore();
      verSpy.mockRestore();
      nnueSpy.mockRestore();
      evalSpy.mockRestore();
    }
  });
});

describe('Phase 3 Maia-3 Human Move Prediction & UI Components', () => {
  it('clamps Elo bounds and extracts legal candidate probabilities summing with other moves to 1.0', () => {
    expect(clampMaiaElo(200)).toBe(600);
    expect(clampMaiaElo(3100)).toBe(2600);
    expect(clampMaiaElo(1840)).toBe(1840);

    const startFen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
    const rawMap = new Map<string, number>([
      ['e2e4', 0.45],
      ['d2d4', 0.3],
      ['g1f3', 0.1],
      ['c2c4', 0.08],
      ['e2e3', 0.04],
      ['b1c3', 0.03],
    ]);

    const { topMoves, otherProbability, entropyBits } = extractTopHumanMoves(startFen, rawMap, 5);
    expect(topMoves).toHaveLength(5);
    expect(topMoves[0].san).toBe('e4');
    expect(topMoves[1].san).toBe('d4');
    expect(otherProbability).toBeCloseTo(0.03, 3);
    const total = topMoves.reduce((s, m) => s + m.probability, 0) + otherProbability;
    expect(total).toBeCloseTo(1.0, 3);
    expect(entropyBits).toBeGreaterThan(1.5);
  });

  it('builds honest Human-vs-Engine divergence metrics using exact searched scores', () => {
    const fen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
    const topMoves = [
      { uci: 'd2d4', san: 'd4', probability: 0.55, percentage: 55 },
      { uci: 'e2e4', san: 'e4', probability: 0.35, percentage: 35 },
    ];
    const engineEval = {
      depth: 12,
      score: { type: 'cp' as const, value: 35 },
      bestMove: 'e2e4',
      bestMoveSan: 'e4',
      pv: ['e2e4'],
      topLines: [
        { multipv: 1, depth: 12, score: { type: 'cp' as const, value: 35 }, bestMove: 'e2e4', pv: ['e2e4'] },
        { multipv: 2, depth: 12, score: { type: 'cp' as const, value: 25 }, bestMove: 'd2d4', pv: ['d2d4'] },
      ],
    };

    const cmp = buildHumanEngineComparison(fen, 'w', topMoves, 1.4, engineEval);
    expect(cmp?.agreesWithEngine).toBe(false);
    expect(cmp?.evalDifferenceCp).toBe(10);
    expect(cmp?.moveDiversityLabel).toBe('Focused');
  });

  it('renders WdlBar and HumanPredictionPanel cleanly', () => {
    render(
      <WdlBar
        engineWdl={{ white: 45, draw: 40, black: 15, source: 'stockfish_wdl' }}
        humanWdl={{ white: 48, draw: 25, black: 27, source: 'maia3_value' }}
        depth={15}
      />
    );
    expect(screen.getByTestId('wdl-bar')).toHaveTextContent('W 45%');
    expect(screen.getByTestId('wdl-bar')).toHaveTextContent('D 40%');
    expect(screen.getByTestId('wdl-bar')).toHaveTextContent('B 15%');

    render(
      <HumanPredictionPanel
        game={{
          id: 'g1',
          platform: 'manual',
          white: 'Gukesh',
          black: 'Sindarov',
          whiteElo: 2710,
          blackElo: 2782,
          result: '*',
          date: '2026-12-08',
          timeClass: 'classical',
          pgn: '1. e4 e5 *',
          plyCount: 2,
        }}
        turn="w"
        enabled={true}
        onToggleEnabled={vi.fn()}
        showArrow={true}
        onToggleArrow={vi.fn()}
        selfElo={1600}
        oppoElo={1600}
        onChangeElos={vi.fn()}
        prediction={{
          fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
          turn: 'w',
          selfElo: 1600,
          oppoElo: 1600,
          clampedSelfElo: 1600,
          clampedOppoElo: 1600,
          ratingScaleNote: 'Lichess rating scale',
          modelId: 'maia3-5m',
          modelName: 'Maia-3 5M (ONNX)',
          topMoves: [{ uci: 'e2e4', san: 'e4', probability: 0.62, percentage: 62 }],
          otherProbability: 0.38,
          humanWdl: { white: 52, draw: 20, black: 28, source: 'maia3_value' },
          inferenceTimeMs: 38,
        }}
        isPredicting={false}
        progress={{ stage: 'ready', loadedBytes: 1, totalBytes: 1, percentage: 100, message: 'Ready' }}
        error={null}
        onPlayMove={vi.fn()}
        onRetry={vi.fn()}
        onUnloadModel={vi.fn()}
      />
    );
    expect(screen.getByTestId('human-prediction-panel')).toHaveTextContent('Most Human (1600)');
    expect(screen.getByTestId('human-prediction-panel')).toHaveTextContent('62.0%');
    expect(screen.getByTestId('human-prediction-panel')).toHaveTextContent('Other legal moves');
  });
});
