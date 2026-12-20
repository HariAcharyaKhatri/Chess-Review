import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { PgnParser } from '../src/chess/pgnParser';
import {
  buildOpeningMetadataCache,
  traceOpeningFromParsedMoves,
  traceOpeningLine,
} from '../src/chess/openings';
import { PositionService } from '../src/chess/positionService';
import { SharedEvalCache } from '../src/analysis/sharedEvalCache';
import {
  computeAdaptiveWorkerBounds,
  runAdaptiveBatchCoordinator,
} from '../src/analysis/workerPoolCoordinator';
import { ReviewPipeline } from '../src/analysis/reviewPipeline';
import { engineClient } from '../src/engine/engineClient';
import { storageService } from '../src/storage/indexedDb';
import { buildPracticalOpeningKnowledgeReport } from '../src/services/openingKnowledgeService';
import { AnalysisSession, GameAnalysisResult, GameMetadata, MoveAnalysis } from '../src/types/chess';

const mockRunningSession: AnalysisSession = {
  id: 'sess_11_2_running',
  title: 'Move-Only Test Batch',
  platform: 'chesscom',
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  status: 'running',
  settings: {
    preset: 'balanced',
    depth: 12,
    movetimeMs: 0,
    threads: 1,
    hashMb: 32,
    sessionTimeLimitMinutes: 0,
    engineVariant: 'lite',
    boardTheme: 'green',
    soundEnabled: true,
  },
  gameIds: ['g150', 'g151', 'g152'],
  games: [
    {
      id: 'g150',
      platform: 'chesscom',
      white: 'Alice',
      black: 'Bob',
      result: '*',
      date: '2026.12.20',
      pgn: '1. e4 e5',
      plyCount: 40,
      timeClass: 'blitz',
    },
    {
      id: 'g151',
      platform: 'chesscom',
      white: 'Carol',
      black: 'Dave',
      result: '*',
      date: '2026.12.20',
      pgn: '1. d4 d5',
      plyCount: 38,
      timeClass: 'blitz',
    },
    {
      id: 'g152',
      platform: 'chesscom',
      white: 'Eve',
      black: 'Frank',
      result: '*',
      date: '2026.12.20',
      pgn: '1. c4 e5',
      plyCount: 30,
      timeClass: 'blitz',
    },
  ],
  completedGameIds: ['g152'],
  currentGameIndex: 0,
  currentPly: 47,
  totalPliesInCurrentGame: 40,
  currentPositionFen: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1',
  completedResults: {},
  gameAccuracies: {},
  workerStats: {
    busyWorkers: 2,
    readyWorkers: 2,
    targetWorkers: 2,
    maxWorkers: 2,
    gamesPerMinute: 12,
    avgPliesPerSec: 8,
    observedSamples: 2,
    estimatedSecondsRemaining: 34200,
    activeWorkers: [
      {
        workerIndex: 0,
        gameId: 'g150',
        gameTitle: 'Alice vs Bob',
        attempt: 1,
        currentPly: 47,
        totalPlies: 60,
        moveNumber: 24,
        turn: 'w',
        moveSan: 'Qxd5',
        pv: ['d5e6', 'f7e6'],
      },
      {
        workerIndex: 1,
        gameId: 'g151',
        gameTitle: 'Carol vs Dave',
        attempt: 1,
        currentPly: 32,
        totalPlies: 50,
        moveNumber: 16,
        turn: 'b',
        moveSan: 'Nf6',
        pv: ['c4c5'],
      },
    ],
  },
};

vi.mock('../src/analysis/sessionManager', () => ({
  sessionManager: {
    subscribe: (_id: string, cb: (s: AnalysisSession) => void) => {
      cb(mockRunningSession);
      return () => {};
    },
    pauseSession: vi.fn(),
    startSession: vi.fn(),
    stopAfterCurrentGame: vi.fn(),
    cancelSession: vi.fn(),
    cancelCurrentSearch: vi.fn(),
    restartSession: vi.fn(),
  },
}));

import { SessionAnalysisPage } from '../src/pages/SessionAnalysisPage';

describe('Phase 11.2 — Move-Only Processing UI', () => {
  it('completely unmounts ChessBoard and renders ONLY active played moves per worker', () => {
    render(
      <MemoryRouter initialEntries={['/analysis/session/sess_11_2_running']}>
        <Routes>
          <Route path="/analysis/session/:sessionId" element={<SessionAnalysisPage />} />
        </Routes>
      </MemoryRouter>
    );

    expect(screen.getByTestId('move-only-processing-screen')).toBeInTheDocument();
    expect(screen.getByText('Analysing Games')).toBeInTheDocument();
    expect(screen.getByText('~9h 30m left')).toBeInTheDocument();
    expect(screen.getByTestId('processing-completed-count')).toHaveTextContent('1 / 3 completed');

    // Worker rows strictly isolate game ID + own played move (never PV moves!)
    const row0 = screen.getByTestId('worker-row-0');
    const row1 = screen.getByTestId('worker-row-1');
    expect(row0).toHaveAttribute('data-game-id', 'g150');
    expect(row0).toHaveTextContent('Alice vs Bob');
    expect(row0).toHaveTextContent('24. Qxd5');
    expect(row0).not.toHaveTextContent('d5e6');

    expect(row1).toHaveAttribute('data-game-id', 'g151');
    expect(row1).toHaveTextContent('Carol vs Dave');
    expect(row1).toHaveTextContent('16... Nf6');
    expect(row1).not.toHaveTextContent('c4c5');

    // Zero chessboards, zero evaluation bars, zero WDL bars, zero radar charts in DOM!
    expect(document.querySelector('[data-testid="chess-board"]')).toBeNull();
    expect(document.querySelector('[data-testid="radar-chart"]')).toBeNull();
    expect(screen.queryByText(/Best Move/i)).toBeNull();
    expect(screen.queryByText(/WDL/i)).toBeNull();
  });
});

describe('Phase 11.2 — O(N) Opening Trace, Metadata Cache & Monotonic Phases', () => {
  it('matches traceOpeningLine identically using already parsed moves and builds cache', () => {
    const pgn = '1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. c3 Nf6 5. a3 *';
    const parsed = PgnParser.parseGame(pgn, 'it_1');
    const fast = traceOpeningFromParsedMoves(parsed.moves);
    const replay = traceOpeningLine(parsed.moves.map((m) => m.san));

    expect(fast.matchedPlies).toBe(replay.matchedPlies);
    expect(fast.matchedPlies).toBe(8);
    expect(fast.whiteMatchedPlies).toBe(4);
    expect(fast.blackMatchedPlies).toBe(4);
    expect(fast.firstOutside?.san).toBe('a3');
    expect(fast.membershipByPly).toEqual(replay.membershipByPly);

    const cache = buildOpeningMetadataCache(fast, '');
    expect(cache).not.toBeNull();
    expect(cache!.eco).toBe('C54');
    expect(cache!.matchedPlies).toBe(8);
    expect(cache!.firstOutsideMove).toBe('5. a3');
    expect(cache!.firstOutsideSide).toBe('w');
    expect(cache!.openingDatabaseVersion).toBeTruthy();
  });

  it('produces monotonic phases and respects early custom FEN endgames', () => {
    const endgameFen = '8/8/4k3/8/8/4K3/4P3/8 w - - 0 40';
    expect(PositionService.getGamePhase(endgameFen, 1)).toBe('endgame');

    const parsed = PgnParser.parseGame(
      '1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. d3 Nf6 5. O-O O-O 6. c3 d6 7. Bb3 a6 8. h3 Ba7 9. Re1 h6 10. Nbd2',
      'mono'
    );
    const phases = PositionService.classifyGamePhases(parsed.moves);
    const rank = { opening: 0, middlegame: 1, endgame: 2 };
    for (let i = 1; i < phases.length; i++) {
      expect(rank[phases[i]]).toBeGreaterThanOrEqual(rank[phases[i - 1]]);
    }
  });
});

describe('Phase 11.2 — SharedEvalCache compatibility & eviction', () => {
  const baseEval = {
    score: { type: 'cp' as const, value: 35 },
    depth: 12,
    bestMove: 'e2e4',
    pv: ['e2e4'],
    topLines: [],
  };

  it('enforces 50-move clock, depth, multipv, and searchMoves safety', () => {
    const cache = new SharedEvalCache(100);
    const keyBase = {
      fen: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1',
      engineId: 'sf19',
      engineBuild: '19',
      nnueNetwork: 'nn-1',
      depth: 12,
      multipv: 1,
      depthPriority: true,
      timeLimitMs: 0,
    };

    cache.set(keyBase, baseEval);
    expect(cache.get(keyBase)?.depth).toBe(12);
    // Different halfmove clock (50-move rule) -> MUST miss!
    expect(
      cache.get({ ...keyBase, fen: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 10 1' })
    ).toBeUndefined();
    // Higher requested depth -> MUST miss!
    expect(cache.get({ ...keyBase, depth: 15 })).toBeUndefined();
    // Higher requested multipv -> MUST miss!
    expect(cache.get({ ...keyBase, multipv: 3 })).toBeUndefined();
    // Restricted searchMoves -> NEVER cached or returned!
    expect(cache.get({ ...keyBase, hasSearchMovesRestriction: true })).toBeUndefined();
    cache.set({ ...keyBase, hasSearchMovesRestriction: true, fen: 'other fen 0 1' }, baseEval);
    expect(cache.getStats().stores).toBe(1);
  });

  it('evicts oldest entries cleanly when capacity is exceeded', () => {
    const cache = new SharedEvalCache(100);
    for (let i = 0; i < 105; i++) {
      cache.set(
        {
          fen: `8/8/8/8/8/8/8/K1k5 w - - ${i} 1`,
          engineId: 'sf19',
          depth: 10,
          multipv: 1,
          depthPriority: true,
          timeLimitMs: 0,
        },
        { ...baseEval, depth: 10 }
      );
    }
    const stats = cache.getStats();
    expect(stats.size).toBe(100);
    expect(stats.evictions).toBe(5);
  });
});

describe('Phase 11.2 — Practical Opening Knowledge Report', () => {
  it('separates theory depth, opening accuracy, good-or-better, independent play, and recall', () => {
    const pgn = '1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. c3 Nf6 5. a3 d6 *';
    const parsed = PgnParser.parseGame(pgn, 'ok_1');
    const game: GameMetadata = {
      ...parsed.metadata,
      id: 'ok_1',
    };

    const mkEvalMove = (
      idx: number,
      accuracy: number,
      classification: MoveAnalysis['classification'],
      cpl: number,
      isBook: boolean
    ): MoveAnalysis => ({
      ply: parsed.moves[idx].ply,
      turn: parsed.moves[idx].turn,
      san: parsed.moves[idx].san,
      uci: parsed.moves[idx].uci,
      fenBefore: parsed.moves[idx].fenBefore,
      fenAfter: parsed.moves[idx].fenAfter,
      evalBefore: { score: { type: 'cp', value: 20 }, depth: 12, bestMove: parsed.moves[idx].uci, pv: [], topLines: [] },
      evalAfter: { score: { type: 'cp', value: 20 }, depth: 12, bestMove: parsed.moves[idx].uci, pv: [], topLines: [] },
      bestMove: parsed.moves[idx].uci,
      bestMoveSan: parsed.moves[idx].san,
      centipawnLoss: cpl,
      winProbabilityBefore: 52,
      winProbabilityAfter: 52,
      accuracy,
      isEvaluated: true,
      isForced: false,
      isBook,
      classification,
      commentary: '',
      phase: 'opening',
    });

    const analysis: GameAnalysisResult = {
      gameId: 'ok_1',
      analyzedAt: new Date().toISOString(),
      engineVersion: 'Stockfish 19',
      targetDepth: 12,
      whiteAccuracy: 92,
      blackAccuracy: 94,
      whiteAcpl: 12,
      blackAcpl: 10,
      whiteClassifications: {} as any,
      blackClassifications: {} as any,
      totalPlies: parsed.moves.length,
      moves: [
        mkEvalMove(0, 96, 'best', 0, true),
        mkEvalMove(1, 95, 'best', 0, true),
        mkEvalMove(2, 92, 'best', 5, true),
        mkEvalMove(3, 94, 'excellent', 10, true),
        mkEvalMove(4, 90, 'excellent', 12, true),
        mkEvalMove(5, 93, 'good', 18, true),
        mkEvalMove(6, 90, 'good', 20, true),
        mkEvalMove(7, 94, 'best', 5, true),
        mkEvalMove(8, 70, 'mistake', 140, false), // 5. a3 (White departed!)
        mkEvalMove(9, 95, 'best', 5, false), // 5... d6 (Black played accurately after White's departure!)
      ],
    };

    const blackReport = buildPracticalOpeningKnowledgeReport({
      game,
      side: 'b',
      analysis,
    });

    expect(blackReport.eco).toBe('C54');
    expect(blackReport.playerMatchedMoves).toBe(4);
    expect(blackReport.firstUnlistedMove).toBe('5. a3');
    expect(blackReport.focusDepartedFirst).toBe(false);
    expect(blackReport.goodOrBetterCount).toBe(5);
    expect(blackReport.goodOrBetterTotal).toBe(5);
    expect(blackReport.independentMovesCount).toBe(1);
    expect(blackReport.independentAccuracyLabel).toBe('95%');
    expect(blackReport.recall.status).toBe('not-tested');
    expect(blackReport.recall.displayValue).toBe('Not tested');
    expect(blackReport.explanation).toContain('opponent made the first unlisted move');
  });
});

describe('Phase 11.2 — Batch analysis speedup guards', () => {
  it('allows 3 Lite workers on 4GB-hint multi-core laptops and passes smart movetime cap + isBatch=true', async () => {
    const laptop4gb = computeAdaptiveWorkerBounds({
      hardwareConcurrency: 8,
      deviceMemoryGb: 4,
      engineVariant: 'lite',
      threadsPerWorker: 1,
      hashMbPerWorker: 32,
      remainingGames: 20,
    });
    expect(laptop4gb.maxWorkers).toBe(3);

    vi.spyOn(storageService, 'getAnalysisResult').mockResolvedValue(undefined);
    vi.spyOn(storageService, 'saveAnalysisResultWithHistory').mockImplementation(async (r) => r);

    const capturedOpts: Array<{
      depthPriority?: boolean;
      isBatch?: boolean;
      movetimeMs?: number;
      nodeLimit?: number;
    }> = [];
    const mkGame = (id: string): GameMetadata => ({
      id,
      platform: 'manual',
      white: 'W',
      black: 'B',
      result: '*',
      date: '2026.12.20',
      pgn: '1. e4 e5 *',
      plyCount: 2,
      timeClass: 'blitz',
    });
    const session: AnalysisSession = {
      ...mockRunningSession,
      id: 'sess_speed_guard',
      status: 'pending',
      games: [mkGame('sg1'), mkGame('sg2')],
      gameIds: ['sg1', 'sg2'],
      completedGameIds: [],
      settings: {
        ...mockRunningSession.settings,
        depth: 15,
        movetimeMs: 1500,
      },
    };

    await runAdaptiveBatchCoordinator({
      session,
      runToken: 1,
      capabilities: {
        hardwareConcurrency: 8,
        deviceMemoryGb: 4,
        isWasmSupported: true,
        recommendedPreset: 'balanced',
        recommendedDepth: 15,
      },
      signal: new AbortController().signal,
      isCurrentRun: () => true,
      createEngineClient: () => ({
        init: async () => {},
        configureVariant: async () => 'lite',
        applySettings: () => {},
        resetGameSearchState: async () => {},
        stop: () => {},
        destroy: () => {},
      }),
      analyzeGameFn: async (g, opts) => {
        capturedOpts.push({
          depthPriority: opts.depthPriority,
          isBatch: opts.isBatch,
          movetimeMs: opts.movetimeMs,
          nodeLimit: opts.nodeLimit,
        });
        return {
          gameId: g.id,
          analyzedAt: new Date().toISOString(),
          engineVersion: 'Stockfish 19',
          targetDepth: 15,
          whiteAccuracy: 90,
          blackAccuracy: 90,
          whiteAcpl: 10,
          blackAcpl: 10,
          moves: [],
          whiteClassifications: {} as any,
          blackClassifications: {} as any,
          totalPlies: 2,
        };
      },
      onRecordCompletion: (s, g) => {
        s.completedGameIds.push(g.id);
      },
      onNotify: () => {},
    });

    expect(capturedOpts.length).toBe(2);
    for (const o of capturedOpts) {
      expect(o.isBatch).toBe(true);
      expect(o.depthPriority).toBe(false);
      expect(o.movetimeMs).toBeLessThanOrEqual(450);
      expect(o.nodeLimit).toBe(45000);
    }
    vi.restoreAllMocks();
  });

  it('skips redundant root_searchmoves on minor 40cp drops in batch mode while keeping post_move eval', async () => {
    vi.spyOn(engineClient, 'init').mockResolvedValue(undefined);
    vi.spyOn(engineClient, 'getEngineId').mockReturnValue('stockfish-19-lite-single');
    vi.spyOn(engineClient, 'getVersion').mockReturnValue('Stockfish 19 NNUE Lite');
    vi.spyOn(engineClient, 'getNnueNetwork').mockReturnValue('nn-61e7af4bb97d.nnue');

    const evalSpy = vi.spyOn(engineClient, 'evaluatePosition').mockImplementation(async (fen, opts) => {
      const searchMoves = typeof opts === 'object' ? opts.searchMoves : undefined;
      if (searchMoves && searchMoves.length > 0) {
        return { score: { type: 'cp', value: -20 }, depth: 15, bestMove: searchMoves[0], pv: searchMoves };
      }
      if (fen.includes('4P3')) {
        return { score: { type: 'cp', value: -15 }, depth: 15, bestMove: 'e7e5', pv: ['e7e5'] };
      }
      return { score: { type: 'cp', value: 25 }, depth: 15, bestMove: 'd2d4', pv: ['d2d4'] };
    });

    const res = await ReviewPipeline.analyzeGame(
      {
        id: 'batch-skip-sm',
        white: 'W',
        black: 'B',
        date: '2026.12.20',
        result: '*',
        timeClass: 'blitz',
        pgn: '1. e4 *',
        platform: 'manual',
        plyCount: 1,
      },
      { depth: 15, movetimeMs: 450, depthPriority: false, isBatch: true, accuracyMode: 'standard' }
    );

    expect(res.moves[0].evaluationSource).toBe('post_move');
    expect(evalSpy).not.toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ searchMoves: expect.any(Array) })
    );
    vi.restoreAllMocks();
  });
});
