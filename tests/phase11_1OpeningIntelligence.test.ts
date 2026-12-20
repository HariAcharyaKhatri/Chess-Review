import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  analyzeOpening,
  getOpeningDatabaseMetadata,
  getTranspositionContinuations,
  isOpeningBookMove,
  searchOpenings,
  traceOpeningLine,
} from '../src/chess/openings';
import {
  formatAccuracy,
  formatPercent,
  formatPercentPointsDelta,
  formatRatioPercent,
} from '../src/chess/accuracyCore.mjs';
import { ClassificationService } from '../src/chess/classification';
import {
  computeOpeningAccuracy,
  computeOpeningRecall,
  evaluateSingleGameOpeningDepth,
  type TrainerRecallAttempt,
} from '../src/services/openingMetricsService';
import { runAdaptiveBatchCoordinator } from '../src/analysis/workerPoolCoordinator';
import { AnalysisSession, GameAnalysisResult, GameMetadata, MoveAnalysis } from '../src/types/chess';

const examples = JSON.parse(
  readFileSync(resolve(process.cwd(), 'tools/openings/examples.json'), 'utf8')
) as Array<{
  case: string;
  moves: string;
  matchedPlies?: number;
  whiteMatched?: number;
  blackMatched?: number;
  firstOutside?: string;
  side?: 'w' | 'b';
  continuationsBeforeExit?: string[];
  equivalent?: string;
  lastIsUnnamed?: boolean;
  noContinuation?: boolean;
  reentryAtPly?: number;
  terminalNamed?: boolean;
  stopReason?: string;
}>;

describe('Phase 11.1 — Expanded opening database & graph', () => {
  it('exposes exact paired manifest counts (no duplicate baseline)', () => {
    const meta = getOpeningDatabaseMetadata();
    expect(meta.isLoaded).toBe(true);
    expect(meta.totalEntries).toBe(12724);
    expect(meta.uniqueNames).toBe(10981);
    expect(meta.uniqueEcoCodes).toBe(500);
    expect(meta.namedPositions).toBe(12323);
    expect(meta.graphPositions).toBe(15980);
    expect(meta.legalContinuations).toBe(16515);
    expect(meta.pliesReplayed).toBe(149321);
  });

  it('searches across the full expanded catalogue past row 80', () => {
    const res = searchOpenings('Najdorf', { limit: 50, offset: 0 });
    expect(res.totalMatches).toBeGreaterThan(80);
    const page2 = searchOpenings('Najdorf', { limit: 50, offset: 80 });
    expect(page2.items.length).toBeGreaterThan(0);
    expect(page2.items[0].rowId).not.toBe(res.items[0].rowId);
  });

  it('passes all deterministic fixtures from examples.json', () => {
    for (const ex of examples) {
      const moves = ex.moves.split(' ').filter(Boolean);
      const trace = traceOpeningLine(moves);

      if (ex.case === 'first-outside') {
        expect(trace.matchedPlies).toBe(8);
        expect(trace.whiteMatchedPlies).toBe(4);
        expect(trace.blackMatchedPlies).toBe(4);
        expect(trace.firstOutside?.san).toBe('a3');
        expect(trace.firstOutside?.side).toBe('w');
        expect(trace.firstOutside?.recordedAlternatives.map((a) => a.move)).toEqual([
          'b4',
          'd3',
          'd4',
          'O-O',
        ]);
      }

      if (ex.case === 'opponent-outside') {
        const blackDepth = evaluateSingleGameOpeningDepth(moves, {
          focusSide: 'b',
          openingAccuracy: 92,
        });
        expect(blackDepth.focusMatchedMoves).toBe(4);
        expect(blackDepth.focusDepartedFirst).toBe(false);
        expect(blackDepth.compactSummary).toContain('Opening accuracy 92%');
        expect(blackDepth.compactSummary).toContain('4 moves followed');
        expect(blackDepth.compactSummary).toContain('5.a3');
      }

      if (ex.case === 'same-position' && ex.equivalent) {
        const a = traceOpeningLine(moves);
        const b = traceOpeningLine(ex.equivalent.split(' ').filter(Boolean));
        expect(a.terminalNodeEdges.map((e) => e.uci)).toEqual(
          b.terminalNodeEdges.map((e) => e.uci)
        );
        // Different side to move or castling rights must NOT collide
        const wFen = 'rnbqkbnr/ppp1pppp/8/3p4/3P4/5N2/PPP1PPPP/RNBQKB1R w KQkq - 0 3';
        const bFen = 'rnbqkbnr/ppp1pppp/8/3p4/3P4/5N2/PPP1PPPP/RNBQKB1R b KQkq - 0 3';
        expect(getTranspositionContinuations(wFen).map((e) => e.uci)).not.toEqual(
          getTranspositionContinuations(bFen).map((e) => e.uci)
        );
      }

      if (ex.case === 'beyond-20') {
        expect(trace.matchedPlies).toBe(21);
        expect(trace.finalPositionUnnamed).toBe(true);
        expect(isOpeningBookMove(moves)).toBe(true);
      }

      if (ex.case === 'terminal') {
        expect(trace.matchedPlies).toBe(8);
        expect(trace.terminalNodeEdges.length).toBe(0);
      }

      if (ex.case === 'transposed-mate') {
        expect(trace.matchedPlies).toBe(4);
        expect(trace.firstOutside?.san).toBe('Qh5');
        expect(trace.reentryAtPly).toBe(5);
        expect(trace.finalPositionInGraph).toBe(true);
        expect(trace.finalPositionUnnamed).toBe(false);
        const analyzed = analyzeOpening(moves);
        expect(analyzed?.opening.name).toBeTruthy();
      }

      if (ex.case === 'truncated-game') {
        expect(trace.matchedPlies).toBe(4);
        expect(trace.stopReason).toBe('game-ended');
      }
    }
  });

  it('never hides a blunder or forced mate behind a Book label (Fool’s Mate 2.g4)', () => {
    const verdict = ClassificationService.classifyMove({
      san: 'g4',
      uci: 'g2g4',
      bestMove: 'e2e4',
      bestMoveSan: 'e4',
      turn: 'w',
      evalBefore: { type: 'cp', value: -50 },
      evalAfter: { type: 'mate', value: -1 },
      centipawnLoss: 2450,
      winProbBefore: 45,
      winProbAfter: 0,
      legalMoveCount: 19,
      ply: 3,
      isCapture: false,
      isBook: true,
      phase: 'opening',
    });
    expect(verdict.classification).toBe('blunder');
    expect(verdict.classification).not.toBe('book');
  });

  it('does not infer earlier book depth on custom starting FENs', () => {
    const customFen = 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3';
    const trace = traceOpeningLine(['Bb5'], { startFen: customFen });
    expect(trace.startKind).toBe('custom');
    expect(trace.matchedPlies).toBe(0);
    expect(trace.stopReason).toBe('custom-start');
  });
});

describe('Phase 11.1 — Global percentage formatting', () => {
  it('formats 0-100 percentages cleanly with max 1 decimal and trims .0', () => {
    expect(formatPercent(84.493743297492)).toBe('84.5%');
    expect(formatPercent(97.83333333333333)).toBe('97.8%');
    expect(formatPercent(92)).toBe('92%');
    expect(formatPercent(0)).toBe('0%');
    expect(formatPercent(-0)).toBe('0%');
    expect(formatPercent(100)).toBe('100%');
    expect(formatPercent(null)).toBe('—');
    expect(formatPercent(undefined)).toBe('—');
    expect(formatPercent(NaN)).toBe('—');
    expect(formatPercent(Infinity)).toBe('—');
    expect(formatAccuracy(84.493743297492)).toBe('84.5%');
    expect(formatAccuracy(null, 'Not analysed')).toBe('Not analysed');
  });

  it('formats signed percentage points and ratios accurately', () => {
    expect(formatPercentPointsDelta(1.46)).toBe('+1.5 pp');
    expect(formatPercentPointsDelta(-2.34)).toBe('-2.3 pp');
    expect(formatPercentPointsDelta(-0.01)).toBe('0 pp');
    expect(formatPercentPointsDelta(0)).toBe('0 pp');
    expect(formatRatioPercent(3, 4)).toBe('75%');
    expect(formatRatioPercent(0, 0)).toBe('—');
  });
});

describe('Phase 11.1 — Opening Accuracy vs Line Depth vs Recall', () => {
  it('computes Opening Accuracy from finite non-forced opening-phase decisions', () => {
    const mkMove = (ply: number, accuracy: number | null, isForced = false): MoveAnalysis =>
      ({
        ply,
        turn: 'w',
        san: 'e4',
        uci: 'e2e4',
        fenBefore: '',
        fenAfter: '',
        evalBefore: { score: { type: 'cp', value: 0 }, depth: 12, bestMove: 'e2e4', pv: ['e2e4'], topLines: [] },
        evalAfter: { score: { type: 'cp', value: 0 }, depth: 12, bestMove: 'e7e5', pv: ['e7e5'], topLines: [] },
        bestMove: 'e2e4',
        bestMoveSan: 'e4',
        centipawnLoss: 0,
        winProbabilityBefore: 50,
        winProbabilityAfter: 50,
        accuracy,
        isEvaluated: accuracy !== null,
        isForced,
        classification: isForced ? 'forced' : 'excellent',
        commentary: '',
        phase: 'opening',
      } as MoveAnalysis);

    const summary = computeOpeningAccuracy(
      [mkMove(1, 96), mkMove(3, 88), mkMove(5, 94), mkMove(7, 90), mkMove(9, 100, true), mkMove(11, null)],
      { scope: 'single-game', side: 'w' }
    );
    expect(summary.eligibleMoves).toBe(4);
    expect(summary.accuracy).toBe(92);
    expect(summary.displayValue).toBe('92%');
  });

  it('enforces Not tested -> building (9) -> ready (10) on unassisted first recall attempts', () => {
    expect(computeOpeningRecall([]).status).toBe('not-tested');
    expect(computeOpeningRecall([]).displayValue).toBe('Not tested');

    const makeAttempt = (i: number, overrides?: Partial<TrainerRecallAttempt>): TrainerRecallAttempt => ({
      positionKey: `pos-${i}`,
      color: 'w',
      repertoireVersion: 'v1',
      attemptedAt: `2026-12-20T00:00:0${i % 10}Z`,
      unassistedFirstAttempt: true,
      usedHintOrReveal: false,
      correct: i < 8,
      ...overrides,
    });

    const nine = Array.from({ length: 9 }, (_, i) => makeAttempt(i));
    // Add hint/retry attempts that must NOT count toward recall
    nine.push(makeAttempt(9, { usedHintOrReveal: true, correct: true }));
    nine.push(makeAttempt(0, { attemptIndex: 2, correct: true }));

    const r9 = computeOpeningRecall(nine);
    expect(r9.status).toBe('building');
    expect(r9.distinctTestedPositions).toBe(9);
    expect(r9.recallPercent).toBeNull();

    const ten = [...nine, makeAttempt(10, { correct: true })];
    const r10 = computeOpeningRecall(ten);
    expect(r10.status).toBe('ready');
    expect(r10.distinctTestedPositions).toBe(10);
    expect(r10.correctCount).toBe(9);
    expect(r10.displayValue).toBe('9/10 (90%)');
  });
});

describe('Phase 11.1 — Parallel worker per-slot snapshot isolation', () => {
  it('keeps FEN/title/ply/SAN together per slot and clears stale boards on idle', async () => {
    const mkGame = (id: string, white: string, black: string): GameMetadata => ({
      id,
      white,
      black,
      result: '*',
      date: '2026.12.20',
      pgn: '1. e4 e5',
      plyCount: 2,
      timeClass: 'blitz',
      platform: 'manual',
    } as GameMetadata);

    const g1 = mkGame('g1', 'Alpha', 'Beta');
    const g2 = mkGame('g2', 'Gamma', 'Delta');
    const session: AnalysisSession = {
      id: 's1',
      title: 'Isolation test',
      platform: 'manual',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      status: 'running',
      games: [g1, g2],
      gameIds: ['g1', 'g2'],
      completedGameIds: [],
      completedResults: {},
      gameAccuracies: {},
      currentGameIndex: 0,
      currentPly: 0,
      totalPliesInCurrentGame: 2,
      accuracyMode: 'standard',
      settings: {
        depth: 10,
        movetimeMs: 0,
        threads: 1,
        hashMb: 16,
        sessionTimeLimitMinutes: 0,
        engineVariant: 'lite',
      } as any,
    };

    const snapshots: Array<{ gameId?: string; fen?: string; san?: string }> = [];
    const ctrl = new AbortController();

    await runAdaptiveBatchCoordinator({
      session,
      runToken: 1,
      capabilities: {
        hardwareConcurrency: 8,
        deviceMemoryGb: 8,
        crossOriginIsolated: false,
        recommendedVariant: 'lite',
        recommendedDepth: 10,
        recommendedThreads: 1,
        recommendedHashMb: 16,
      } as any,
      signal: ctrl.signal,
      isCurrentRun: () => true,
      createEngineClient: () => ({
        init: async () => {},
        configureVariant: async () => 'lite',
        applySettings: () => {},
        resetGameSearchState: async () => {},
        stop: () => {},
        destroy: () => {},
      }),
      analyzeGameFn: async (game, opts) => {
        const fen = game.id === 'g1' ? 'fen-g1-ply1' : 'fen-g2-ply1';
        const san = game.id === 'g1' ? 'e4' : 'd4';
        opts.onPositionStart?.(1, 2, san, 'w', fen);
        await new Promise((r) => setTimeout(r, game.id === 'g1' ? 30 : 10));
        return {
          gameId: game.id,
          analyzedAt: new Date().toISOString(),
          engineVersion: 'Stockfish 19',
          targetDepth: 10,
          whiteAccuracy: 90,
          blackAccuracy: 90,
          whiteAcpl: 10,
          blackAcpl: 10,
          moves: [],
          whiteClassifications: {} as any,
          blackClassifications: {} as any,
          totalPlies: 2,
        } as GameAnalysisResult;
      },
      onRecordCompletion: (s, g) => {
        s.completedGameIds.push(g.id);
      },
      onNotify: () => {
        const primary = session.workerStats?.activeWorkers?.[0];
        if (primary) {
          snapshots.push({
            gameId: primary.gameId,
            fen: primary.positionFen,
            san: primary.moveSan,
          });
        }
      },
    });

    // Every captured snapshot must pair its gameId with its OWN FEN and SAN (zero cross-slot bleeding)
    for (const snap of snapshots) {
      if (snap.gameId === 'g1') {
        expect(snap.fen).toBe('fen-g1-ply1');
        expect(snap.san).toBe('e4');
      } else if (snap.gameId === 'g2') {
        expect(snap.fen).toBe('fen-g2-ply1');
        expect(snap.san).toBe('d4');
      }
    }

    // Idle state must clear stale board fields completely
    expect(session.currentPositionFen).toBeUndefined();
    expect(session.currentMoveSan).toBeUndefined();
    expect(session.workerStats?.busyWorkers).toBe(0);
    expect(session.workerStats?.readyWorkers).toBe(0);
  });
});
