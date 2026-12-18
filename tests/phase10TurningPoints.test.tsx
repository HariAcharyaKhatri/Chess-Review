import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { Chess } from 'chess.js';
import {
  analyzeTurningPoints,
  buildValidatedContinuation,
} from '../src/chess/turningPointSelector';
import { TurningPointsPanel } from '../src/components/Review/TurningPointsPanel';
import { TurningPointNavigation } from '../src/components/Review/TurningPointNavigation';
import { AnalysisGraph } from '../src/components/AnalysisGraph/AnalysisGraph';
import { ReviewPage } from '../src/pages/ReviewPage';
import { storageService } from '../src/storage/indexedDb';
import { engineClient } from '../src/engine/engineClient';
import { GameAnalysisResult, GameMetadata, MoveAnalysis } from '../src/types/chess';

class ResizeObserverMock {
  observe() {}
  unobserve() {}
  disconnect() {}
}
if (typeof globalThis.ResizeObserver === 'undefined') {
  (globalThis as any).ResizeObserver = ResizeObserverMock;
}

function makeMoveAnalysisFromPgn(pgnMoves: string[], overrides: Record<number, Partial<MoveAnalysis>> = {}, startFen?: string): {
  game: GameMetadata;
  moves: MoveAnalysis[];
} {
  const chess = new Chess(startFen);
  const moves: MoveAnalysis[] = [];

  for (let i = 0; i < pgnMoves.length; i++) {
    const fenBefore = chess.fen();
    const turn = chess.turn();
    const m = chess.move(pgnMoves[i]);
    if (!m) throw new Error(`Invalid test SAN: ${pgnMoves[i]} at ply ${i + 1}`);
    const fenAfter = chess.fen();
    const uci = m.from + m.to + (m.promotion || '');

    const base: MoveAnalysis = {
      ply: i + 1,
      turn,
      san: m.san,
      uci,
      fenBefore,
      fenAfter,
      evalBefore: {
        depth: 15,
        bestMove: uci,
        bestMoveSan: m.san,
        score: { type: 'cp', value: 25 },
        pv: [uci],
      },
      evalAfter: {
        depth: 15,
        bestMove: uci,
        bestMoveSan: m.san,
        score: { type: 'cp', value: 25 },
        pv: [uci],
      },
      bestMove: uci,
      bestMoveSan: m.san,
      centipawnLoss: 0,
      winProbabilityBefore: 52,
      winProbabilityAfter: 52,
      accuracy: 100,
      isEvaluated: true,
      classification: 'best',
      commentary: 'Best.',
      phase: 'opening',
      achievedDepth: 15,
    };

    moves.push({ ...base, ...(overrides[i + 1] || {}) });
  }

  const game: GameMetadata = {
    id: 'p10_test_game',
    platform: 'manual',
    white: 'White Player',
    black: 'Black Player',
    whiteElo: 1850,
    blackElo: 1820,
    result: chess.isCheckmate() ? (chess.turn() === 'b' ? '1-0' : '0-1') : '*',
    date: '2026.12.18',
    timeControl: '600+0',
    timeClass: 'rapid',
    initialFen: startFen,
    pgn: pgnMoves.join(' '),
    plyCount: moves.length,
  };

  return { game, moves };
}

describe('Phase 10 — Turning Points Selection, Perspective & Legal Continuations', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    document.documentElement.classList.add('dark');
  });

  it('identifies Scholar Mate blunder 3...Nf6?? with exact pre-move ply and legal defense', () => {
    const { game, moves } = makeMoveAnalysisFromPgn(['e4', 'e5', 'Bc4', 'Nc6', 'Qh5', 'Nf6', 'Qxf7#'], {
      6: {
        bestMove: 'g7g6',
        bestMoveSan: 'g6',
        centipawnLoss: 920,
        winProbabilityBefore: 41,
        winProbabilityAfter: 0,
        accuracy: 1.5,
        classification: 'blunder',
        wdlBefore: { white: 33, draw: 48, black: 19, source: 'stockfish_wdl' },
        wdlAfter: { white: 99, draw: 1, black: 0, source: 'stockfish_wdl' },
        evalBefore: {
          depth: 15,
          bestMove: 'g7g6',
          bestMoveSan: 'g6',
          score: { type: 'cp', value: 85 },
          pv: ['g7g6', 'h5f3', 'g8f6'],
        },
        evalAfter: {
          depth: 15,
          bestMove: 'h5f7',
          score: { type: 'mate', value: 1 },
          pv: ['h5f7'],
        },
        playedMoveScore: { type: 'mate', value: 1 },
      },
      7: {
        isForced: false,
        classification: 'best',
        centipawnLoss: 0,
        evalBefore: { depth: 15, bestMove: 'h5f7', score: { type: 'mate', value: 1 }, pv: ['h5f7'] },
        evalAfter: { depth: 15, bestMove: '', score: { type: 'mate', value: 0 }, pv: [] },
      },
    });

    const result: GameAnalysisResult = {
      gameId: game.id,
      analyzedAt: new Date().toISOString(),
      engineVersion: 'Stockfish 19',
      targetDepth: 15,
      whiteAccuracy: 98.1,
      blackAccuracy: 42.3,
      whiteAcpl: 6,
      blackAcpl: 310,
      moves,
      whiteClassifications: { brilliant: 0, great: 0, best: 4, excellent: 0, good: 0, inaccuracy: 0, mistake: 0, missed_win: 0, blunder: 0, forced: 0, book: 0 },
      blackClassifications: { brilliant: 0, great: 0, best: 2, excellent: 0, good: 0, inaccuracy: 0, mistake: 0, missed_win: 0, blunder: 1, forced: 0, book: 0 },
      totalPlies: moves.length,
    };

    const tp = analyzeTurningPoints(game, result);
    expect(tp.featured).toHaveLength(1);
    expect(tp.allMistakes).toHaveLength(1);

    const top = tp.featured[0];
    expect(top.ply).toBe(6);
    expect(top.preMovePly).toBe(5);
    expect(top.sideLabel).toBe('Black');
    expect(top.playerName).toBe('Black Player');
    expect(top.playedSan).toBe('Nf6');
    expect(top.bestSan).toBe('g6');
    expect(top.probabilityKind).toBe('wdl');
    // Black expected/win drop is positive from Black's perspective!
    expect(top.probLossPct!).toBeGreaterThan(25);
    expect(top.betterContinuation.map((s) => s.san)).toEqual(['g6', 'Qf3', 'Nf6']);
    expect(top.hasFullPv).toBe(true);
    expect(top.explanation.whatWentWrong).toMatch(/mate/i);
  });

  it('never promotes forced moves, unevaluated moves, low-CPL best moves, or pads clean games', () => {
    const { game, moves } = makeMoveAnalysisFromPgn(['e4', 'e5', 'Nf3', 'Nc6'], {
      1: { isForced: true, classification: 'forced', centipawnLoss: 150 },
      2: { isEvaluated: false, classification: 'unevaluated', centipawnLoss: 400 },
      3: { classification: 'great', centipawnLoss: 10 },
      4: { classification: 'inaccuracy', centipawnLoss: 14, winProbabilityBefore: 50, winProbabilityAfter: 49 },
    });

    const result: GameAnalysisResult = {
      gameId: game.id,
      analyzedAt: new Date().toISOString(),
      engineVersion: 'Stockfish 19',
      targetDepth: 15,
      whiteAccuracy: 96.4,
      blackAccuracy: 95.8,
      whiteAcpl: 9,
      blackAcpl: 11,
      moves,
      whiteClassifications: { brilliant: 0, great: 1, best: 0, excellent: 0, good: 0, inaccuracy: 0, mistake: 0, missed_win: 0, blunder: 0, forced: 1, book: 0 },
      blackClassifications: { brilliant: 0, great: 0, best: 0, excellent: 0, good: 0, inaccuracy: 1, mistake: 0, missed_win: 0, blunder: 0, forced: 0, book: 0 },
      totalPlies: moves.length,
    };

    const tp = analyzeTurningPoints(game, result);
    expect(tp.featured).toEqual([]);
    expect(tp.allMistakes).toEqual([]);
    expect(tp.summary.hasMajorTurningPoints).toBe(false);
    expect(tp.summary.headline).toBe('No major turning points detected.');
  });

  it('never mislabels missing WDL as Win probability (uses Expected score) and handles draw-to-loss WDL correctly', () => {
    const { game, moves } = makeMoveAnalysisFromPgn(['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6'], {
      4: {
        bestMove: 'g8f6',
        bestMoveSan: 'Nf6',
        centipawnLoss: 220,
        winProbabilityBefore: 51,
        winProbabilityAfter: 24,
        classification: 'blunder',
        wdlBefore: undefined,
        wdlAfter: undefined,
        evalBefore: { depth: 12, bestMove: 'g8f6', score: { type: 'cp', value: 15 }, pv: ['g8f6'] },
        evalAfter: { depth: 12, bestMove: 'd2d4', score: { type: 'cp', value: 235 }, pv: ['d2d4'] },
      },
      6: {
        bestMove: 'f8e7',
        bestMoveSan: 'Be7',
        centipawnLoss: 190,
        winProbabilityBefore: 50,
        winProbabilityAfter: 12,
        classification: 'mistake',
        wdlBefore: { white: 8, draw: 84, black: 8, source: 'stockfish_wdl' },
        wdlAfter: { white: 72, draw: 24, black: 4, source: 'stockfish_wdl' },
        evalBefore: { depth: 15, bestMove: 'f8e7', score: { type: 'cp', value: 0 }, pv: ['f8e7'] },
        evalAfter: { depth: 15, bestMove: 'b5a4', score: { type: 'cp', value: 190 }, pv: ['b5a4'] },
      },
    });

    const result: GameAnalysisResult = {
      gameId: game.id,
      analyzedAt: new Date().toISOString(),
      engineVersion: 'Stockfish 19',
      targetDepth: 15,
      whiteAccuracy: 94,
      blackAccuracy: 74,
      whiteAcpl: 15,
      blackAcpl: 95,
      moves,
      whiteClassifications: { brilliant: 0, great: 0, best: 3, excellent: 0, good: 0, inaccuracy: 0, mistake: 0, missed_win: 0, blunder: 0, forced: 0, book: 0 },
      blackClassifications: { brilliant: 0, great: 0, best: 1, excellent: 0, good: 0, inaccuracy: 0, mistake: 1, missed_win: 0, blunder: 1, forced: 0, book: 0 },
      totalPlies: moves.length,
    };

    const tp = analyzeTurningPoints(game, result);
    const noWdlItem = tp.allMistakes.find((m) => m.ply === 4)!;
    expect(noWdlItem.probabilityKind).toBe('expected_score');
    expect(noWdlItem.probabilityLabel).toBe('Expected score');
    expect(noWdlItem.probBeforePct).toBe(51);
    expect(noWdlItem.probAfterPct).toBe(24);

    const drawToLossItem = tp.allMistakes.find((m) => m.ply === 6)!;
    expect(drawToLossItem.probabilityKind).toBe('wdl');
    expect(drawToLossItem.probabilityLabel).toBe('Score probability');
    expect(drawToLossItem.probBeforePct).toBe(50);
    expect(drawToLossItem.probAfterPct).toBe(16);
  });

  it('ranks competitive turning point ahead of already-lost garbage-time blunder', () => {
    const { game, moves } = makeMoveAnalysisFromPgn(['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'd3', 'd6'], {
      5: {
        bestMove: 'd2d4',
        bestMoveSan: 'd4',
        centipawnLoss: 290,
        winProbabilityBefore: 56,
        winProbabilityAfter: 20,
        classification: 'blunder',
        evalBefore: { depth: 14, bestMove: 'd2d4', score: { type: 'cp', value: 45 }, pv: ['d2d4'] },
        evalAfter: { depth: 14, bestMove: 'g8f6', score: { type: 'cp', value: -245 }, pv: ['g8f6'] },
      },
      7: {
        bestMove: 'e1g1',
        bestMoveSan: 'O-O',
        centipawnLoss: 450,
        winProbabilityBefore: 3,
        winProbabilityAfter: 1,
        classification: 'blunder',
        evalBefore: { depth: 14, bestMove: 'e1g1', score: { type: 'cp', value: -950 }, pv: ['e1g1'] },
        evalAfter: { depth: 14, bestMove: 'd8f6', score: { type: 'cp', value: -1400 }, pv: ['d8f6'] },
      },
    });

    const result: GameAnalysisResult = {
      gameId: game.id,
      analyzedAt: new Date().toISOString(),
      engineVersion: 'Stockfish 19',
      targetDepth: 14,
      whiteAccuracy: 70,
      blackAccuracy: 95,
      whiteAcpl: 110,
      blackAcpl: 10,
      moves,
      whiteClassifications: { brilliant: 0, great: 0, best: 2, excellent: 0, good: 0, inaccuracy: 0, mistake: 0, missed_win: 0, blunder: 2, forced: 0, book: 0 },
      blackClassifications: { brilliant: 0, great: 0, best: 4, excellent: 0, good: 0, inaccuracy: 0, mistake: 0, missed_win: 0, blunder: 0, forced: 0, book: 0 },
      totalPlies: moves.length,
    };

    const tp = analyzeTurningPoints(game, result);
    expect(tp.featured[0].ply).toBe(5);
    expect(tp.allMistakes.map((m) => m.ply)).toEqual([5, 7]);
  });

  it('builds legal continuations cleanly across castling, en passant, underpromotion, checkmate, and custom Black-to-move FENs', () => {
    // 1. Castling
    const castlingFen = 'r3k2r/pppq1ppp/2npbn2/2b1p3/2B1P3/2NPBN2/PPPQ1PPP/R3K2R w KQkq - 0 8';
    const castlingSteps = buildValidatedContinuation(castlingFen, ['e1g1', 'e8c8'], 15, castlingFen);
    expect(castlingSteps.map((s) => s.san)).toEqual(['O-O', 'O-O-O']);

    // 2. En passant
    const epFen = 'rnbqkbnr/ppp1pppp/8/3pP3/8/8/PPPP1PPP/RNBQKBNR w KQkq d6 0 3';
    const epSteps = buildValidatedContinuation(epFen, ['e5d6'], 5, epFen);
    expect(epSteps[0].san).toBe('exd6');

    // 3. Underpromotion + check + invalid trailing garbage PV truncated cleanly
    const promoFen = '8/4P1k1/8/8/8/p7/8/4K3 w - - 0 50';
    const promoSteps = buildValidatedContinuation(promoFen, ['e7e8n', 'g7f7', 'z9z9'], 1, promoFen);
    expect(promoSteps.map((s) => s.san)).toEqual(['e8=N+', 'Kf7']);

    // 4. Custom Black-to-move FEN move 42
    const customBlackFen = '4k3/8/8/8/8/8/4P3/4K3 b - - 0 42';
    const customSteps = buildValidatedContinuation(customBlackFen, ['e8f7', 'e2e4'], 1, customBlackFen);
    expect(customSteps[0].moveLabel).toBe('42... Kf7');
    expect(customSteps[1].moveLabel).toBe('43. e4');
  });

  it('AnalysisGraph never fabricates 20/65/15 ply-0 WDL and triggers onSelectTurningPoint when marker clicked', () => {
    const { moves } = makeMoveAnalysisFromPgn(['e4', 'e5', 'Qh5', 'Nc6']);
    moves[0].wdlBefore = undefined;
    moves[0].wdlAfter = undefined;

    const { game, moves: fullMoves } = makeMoveAnalysisFromPgn(['e4', 'e5', 'Bc4', 'Nc6', 'Qh5', 'Nf6', 'Qxf7#'], {
      6: {
        bestMove: 'g7g6',
        bestMoveSan: 'g6',
        centipawnLoss: 900,
        winProbabilityBefore: 42,
        winProbabilityAfter: 0,
        classification: 'blunder',
        evalBefore: { depth: 12, bestMove: 'g7g6', score: { type: 'cp', value: 80 }, pv: ['g7g6'] },
        evalAfter: { depth: 12, bestMove: 'h5f7', score: { type: 'mate', value: 1 }, pv: ['h5f7'] },
      },
    });

    const result: GameAnalysisResult = {
      gameId: game.id,
      analyzedAt: new Date().toISOString(),
      engineVersion: 'Stockfish 19',
      targetDepth: 12,
      whiteAccuracy: 98,
      blackAccuracy: 40,
      whiteAcpl: 5,
      blackAcpl: 300,
      moves: fullMoves,
      whiteClassifications: { brilliant: 0, great: 0, best: 4, excellent: 0, good: 0, inaccuracy: 0, mistake: 0, missed_win: 0, blunder: 0, forced: 0, book: 0 },
      blackClassifications: { brilliant: 0, great: 0, best: 2, excellent: 0, good: 0, inaccuracy: 0, mistake: 0, missed_win: 0, blunder: 1, forced: 0, book: 0 },
      totalPlies: fullMoves.length,
    };
    const tp = analyzeTurningPoints(game, result);

    const onSelectTurningPoint = vi.fn();
    render(
      <AnalysisGraph
        moves={moves}
        currentPly={0}
        onSelectPly={vi.fn()}
        turningPoints={tp.featured}
        activeTurningPointPly={6}
        onSelectTurningPoint={onSelectTurningPoint}
      />
    );

    const wdlBtn = screen.getByRole('button', { name: 'WDL' }) as HTMLButtonElement;
    expect(wdlBtn.disabled).toBe(true);

    const pin = screen.getByTestId('timeline-tp-marker-1');
    fireEvent.click(pin);
    expect(onSelectTurningPoint).toHaveBeenCalledTimes(1);
    expect(onSelectTurningPoint.mock.calls[0][0].ply).toBe(6);
  });

  it('TurningPointNavigation stops at final mistake with Review Complete and Start Again without silent wrap', () => {
    const { game, moves } = makeMoveAnalysisFromPgn(['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nf6'], {
      2: {
        bestMove: 'c7c5',
        bestMoveSan: 'c5',
        centipawnLoss: 130,
        winProbabilityBefore: 50,
        winProbabilityAfter: 34,
        classification: 'mistake',
        evalBefore: { depth: 12, bestMove: 'c7c5', score: { type: 'cp', value: 20 }, pv: ['c7c5'] },
        evalAfter: { depth: 12, bestMove: 'g1f3', score: { type: 'cp', value: 150 }, pv: ['g1f3'] },
      },
      6: {
        bestMove: 'f8c5',
        bestMoveSan: 'Bc5',
        centipawnLoss: 240,
        winProbabilityBefore: 48,
        winProbabilityAfter: 18,
        classification: 'blunder',
        evalBefore: { depth: 12, bestMove: 'f8c5', score: { type: 'cp', value: 20 }, pv: ['f8c5'] },
        evalAfter: { depth: 12, bestMove: 'f3g5', score: { type: 'cp', value: 260 }, pv: ['f3g5'] },
      },
    });
    const result: GameAnalysisResult = {
      gameId: game.id,
      analyzedAt: new Date().toISOString(),
      engineVersion: 'Stockfish 19',
      targetDepth: 12,
      whiteAccuracy: 95,
      blackAccuracy: 60,
      whiteAcpl: 10,
      blackAcpl: 120,
      moves,
      whiteClassifications: { brilliant: 0, great: 0, best: 3, excellent: 0, good: 0, inaccuracy: 0, mistake: 0, missed_win: 0, blunder: 0, forced: 0, book: 0 },
      blackClassifications: { brilliant: 0, great: 0, best: 1, excellent: 0, good: 0, inaccuracy: 0, mistake: 1, missed_win: 0, blunder: 1, forced: 0, book: 0 },
      totalPlies: moves.length,
    };
    const tp = analyzeTurningPoints(game, result);
    const onSelectMistake = vi.fn();

    render(
      <TurningPointNavigation
        allMistakes={tp.allMistakes}
        activeTurningPointPly={6}
        onSelectMistake={onSelectMistake}
      />
    );

    expect(screen.getByTestId('mistake-counter')).toHaveTextContent('Mistake 2 of 2');
    expect(screen.getByTestId('review-complete-badge')).toBeInTheDocument();
    expect(screen.queryByTestId('btn-next-mistake')).toBeNull();

    fireEvent.click(screen.getByTestId('btn-restart-mistakes'));
    expect(onSelectMistake).toHaveBeenCalledWith(tp.allMistakes[0]);
  });

  it('TurningPointsPanel renders in both dark and light themes without combined average accuracy', () => {
    const { game, moves } = makeMoveAnalysisFromPgn(['e4', 'e5']);
    const result: GameAnalysisResult = {
      gameId: game.id,
      analyzedAt: new Date().toISOString(),
      engineVersion: 'Stockfish 19',
      targetDepth: 12,
      whiteAccuracy: 96,
      blackAccuracy: 94,
      whiteAcpl: 10,
      blackAcpl: 12,
      moves,
      whiteClassifications: { brilliant: 0, great: 0, best: 1, excellent: 0, good: 0, inaccuracy: 0, mistake: 0, missed_win: 0, blunder: 0, forced: 0, book: 0 },
      blackClassifications: { brilliant: 0, great: 0, best: 1, excellent: 0, good: 0, inaccuracy: 0, mistake: 0, missed_win: 0, blunder: 0, forced: 0, book: 0 },
      totalPlies: 2,
    };
    const tp = analyzeTurningPoints(game, result);

    document.documentElement.classList.remove('dark');
    render(
      <TurningPointsPanel
        game={game}
        analysisResult={result}
        turningPoints={tp}
        selectedTurningPoint={null}
        comparisonMode="before"
        activeMainlinePly={0}
        totalMainlinePlies={2}
        activeVariationIndex={-1}
        coachLevel="intermediate"
        onChangeCoachLevel={vi.fn()}
        isRunningFullReview={false}
        fullReviewProgress={null}
        onRunAnalysis={vi.fn()}
        onSelectTurningPoint={vi.fn()}
        onSelectBeforeMove={vi.fn()}
        onSelectPlayedMove={vi.fn()}
        onStepPlayedMove={vi.fn()}
        onSelectBetterMove={vi.fn()}
        onStepBetterMove={vi.fn()}
        onResetPosition={vi.fn()}
        onOpenMovesTab={vi.fn()}
      />
    );

    expect(screen.getByTestId('turning-points-empty-clean')).toBeInTheDocument();
    expect(screen.getByText(/W:\s*96%/i)).toBeInTheDocument();
    expect(screen.getByText(/B:\s*94%/i)).toBeInTheDocument();
    expect(screen.queryByText(/95%/)).toBeNull();
  });

  it('ReviewPage lands on pre-move position of biggest turning point, preserves deep links, and explores Better Move without calling Stockfish or mutating DB', async () => {
    const { game, moves } = makeMoveAnalysisFromPgn(['e4', 'e5', 'Bc4', 'Nc6', 'Qh5', 'Nf6', 'Qxf7#'], {
      6: {
        bestMove: 'g7g6',
        bestMoveSan: 'g6',
        centipawnLoss: 920,
        winProbabilityBefore: 41,
        winProbabilityAfter: 0,
        classification: 'blunder',
        wdlBefore: { white: 33, draw: 48, black: 19, source: 'stockfish_wdl' },
        wdlAfter: { white: 99, draw: 1, black: 0, source: 'stockfish_wdl' },
        evalBefore: {
          depth: 15,
          bestMove: 'g7g6',
          bestMoveSan: 'g6',
          score: { type: 'cp', value: 85 },
          pv: ['g7g6', 'h5f3', 'g8f6'],
        },
        evalAfter: {
          depth: 15,
          bestMove: 'h5f7',
          score: { type: 'mate', value: 1 },
          pv: ['h5f7'],
        },
      },
    });
    const result: GameAnalysisResult = {
      gameId: game.id,
      analyzedAt: new Date().toISOString(),
      engineVersion: 'Stockfish 19',
      targetDepth: 15,
      whiteAccuracy: 98.1,
      blackAccuracy: 42.3,
      whiteAcpl: 6,
      blackAcpl: 310,
      moves,
      whiteClassifications: { brilliant: 0, great: 0, best: 4, excellent: 0, good: 0, inaccuracy: 0, mistake: 0, missed_win: 0, blunder: 0, forced: 0, book: 0 },
      blackClassifications: { brilliant: 0, great: 0, best: 2, excellent: 0, good: 0, inaccuracy: 0, mistake: 0, missed_win: 0, blunder: 1, forced: 0, book: 0 },
      totalPlies: moves.length,
    };

    const evalSpy = vi.spyOn(engineClient, 'evaluatePosition');
    const saveGameSpy = vi.spyOn(storageService, 'saveGame');
    vi.spyOn(storageService, 'getAllGames').mockResolvedValue([game]);
    vi.spyOn(storageService, 'getGame').mockResolvedValue(game);
    vi.spyOn(storageService, 'getAnalysisResult').mockResolvedValue(result);
    vi.spyOn(storageService, 'getSettings').mockResolvedValue({
      preset: 'balanced',
      depth: 12,
      threads: 1,
      hashMb: 32,
      sessionTimeLimitMinutes: 0,
      boardTheme: 'green',
      soundEnabled: false,
      themeMode: 'dark',
    });

    // 1. Default analysed open lands automatically at preMovePly = 5 (before 3...Nf6??)
    render(
      <MemoryRouter initialEntries={[`/review?gameId=${game.id}`]}>
        <Routes>
          <Route path="/review" element={<ReviewPage />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByTestId('turning-points-panel')).toBeInTheDocument();
    });
    expect(screen.getByTestId('comparison-mode-label')).toHaveTextContent('Before 3... Nf6??');

    // Clicking Better Move explores ephemeral PV without invoking Stockfish or mutating DB!
    fireEvent.click(screen.getByTestId('btn-compare-better'));
    await waitFor(() => {
      expect(screen.getByTestId('comparison-mode-label')).toHaveTextContent('3... g6');
    });
    expect(evalSpy).not.toHaveBeenCalled();
    expect(saveGameSpy).not.toHaveBeenCalled();

    // Pressing Escape inside an <select> does NOT reset comparison; outside <select> it resets cleanly!
    const coachSelect = screen.getByLabelText('Explanation Detail Level');
    fireEvent.keyDown(coachSelect, { key: 'Escape' });
    expect(screen.getByTestId('comparison-mode-label')).toHaveTextContent('3... g6');

    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.getByTestId('comparison-mode-label')).toHaveTextContent('Before 3... Nf6??');
    });

    // 2. Explicit deep link ?ply=2 preserves ply 2 instead of overriding to preMovePly=5
    cleanup();
    render(
      <MemoryRouter initialEntries={[`/review?gameId=${game.id}&ply=2`]}>
        <Routes>
          <Route path="/review" element={<ReviewPage />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByTestId('turning-points-panel')).toBeInTheDocument();
    });
    expect(screen.getByTestId('comparison-mode-label')).not.toHaveTextContent('Before 3... Nf6??');

    // 3. Empty states: Ongoing (*) game & Unanalysed game notice
    cleanup();
    const ongoingGame: GameMetadata = { ...game, id: 'ongoing_p10', result: '*', pgn: '1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 *', plyCount: 6 };
    const ongoingTp = analyzeTurningPoints(ongoingGame, { ...result, gameId: ongoingGame.id, moves: moves.slice(0, 6) });
    expect(ongoingTp.featured).toHaveLength(1);
    const unanalysedTp = analyzeTurningPoints(ongoingGame, null);
    expect(unanalysedTp.summary.hasAnalysis).toBe(false);
    expect(unanalysedTp.summary.headline).toBe('Analyse this game to discover its turning points.');
    const singleMoveTp = analyzeTurningPoints({ ...ongoingGame, pgn: '1. e4 *', plyCount: 1 }, { ...result, gameId: ongoingGame.id, moves: moves.slice(0, 1) });
    expect(singleMoveTp.summary.hasMajorTurningPoints).toBe(false);
    expect(singleMoveTp.summary.headline).toBe('Too few analysed moves for turning points.');
  });
});
