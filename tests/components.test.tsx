import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ChessBoard } from '../src/components/ChessBoard/ChessBoard';
import { EvaluationBar } from '../src/components/EvaluationBar/EvaluationBar';
import { AccuracyCard } from '../src/components/AccuracyCard/AccuracyCard';
import { DrillsPage } from '../src/pages/DrillsPage';
import { storageService, DEFAULT_SETTINGS } from '../src/storage/indexedDb';
import { GameAnalysisResult, GameMetadata } from '../src/types/chess';

describe('UI Components', () => {
  it('renders ChessBoard with starting position', () => {
    const fen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
    render(<ChessBoard fen={fen} orientation="white" />);
    // Board should render 8 ranks and files
    expect(screen.getByText('1')).toBeInTheDocument();
    expect(screen.getByText('8')).toBeInTheDocument();
    expect(screen.getByText('a')).toBeInTheDocument();
    expect(screen.getByText('h')).toBeInTheDocument();
  });

  it('renders EvaluationBar with numeric score', () => {
    render(<EvaluationBar score={{ type: 'cp', value: 150 }} />);
    expect(screen.getByText('+1.5')).toBeInTheDocument();
  });

  it('renders EvaluationBar for mate scores', () => {
    render(<EvaluationBar score={{ type: 'mate', value: 2 }} />);
    expect(screen.getByText('M2')).toBeInTheDocument();
  });

  it('renders AccuracyCard with player accuracies', () => {
    const mockResult: GameAnalysisResult = {
      gameId: 'test_123',
      analyzedAt: '2023-10-20',
      engineVersion: 'Stockfish WASM',
      targetDepth: 12,
      whiteAccuracy: 88.4,
      blackAccuracy: 76.1,
      whiteAcpl: 24,
      blackAcpl: 48,
      moves: [],
      whiteClassifications: { brilliant: 0, great: 0, best: 4, excellent: 2, good: 1, inaccuracy: 1, mistake: 0, blunder: 0, missed_win: 0, forced: 0, book: 2 },
      blackClassifications: { brilliant: 0, great: 0, best: 2, excellent: 1, good: 2, inaccuracy: 2, mistake: 1, blunder: 1, missed_win: 0, forced: 0, book: 2 },
      totalPlies: 20,
    };

    render(
      <AccuracyCard
        result={mockResult}
        whitePlayer="Grandmaster White"
        blackPlayer="Grandmaster Black"
      />
    );

    expect(screen.getByText('88.4%')).toBeInTheDocument();
    expect(screen.getByText('76.1%')).toBeInTheDocument();
    expect(screen.getByText(/Grandmaster White/)).toBeInTheDocument();
    expect(screen.getByText(/Grandmaster Black/)).toBeInTheDocument();
  });

  it('renders Chess.com style classification badge on destination square when moveBadge is provided', () => {
    const fen = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
    render(
      <ChessBoard
        fen={fen}
        orientation="white"
        lastMove={{ from: 'e2', to: 'e4' }}
        moveBadge={{ square: 'e4', classification: 'great' }}
      />
    );
    expect(screen.getByTitle('Great')).toBeInTheDocument();
    expect(screen.getByText('!')).toBeInTheDocument();
  });

  it('renders manual analysis arrows and highlights cleanly on ChessBoard', () => {
    const fen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
    const { container } = render(
      <ChessBoard
        fen={fen}
        manualArrows={[{ from: 'e2', to: 'e4', color: 'blue' }]}
        manualHighlights={[{ square: 'd4', color: 'yellow' }]}
      />
    );
    expect(container.querySelector('line[stroke="#38bdf8"]')).toBeInTheDocument();
    expect(container.querySelector('.bg-amber-400\\/45')).toBeInTheDocument();
  });

  it('mounts DrillsPage cleanly when puzzles load asynchronously after empty initial render', async () => {
    const g: GameMetadata = {
      id: 'g_drills_1',
      white: 'White',
      black: 'Black',
      date: '2026.12.15',
      result: '1-0',
      timeClass: 'blitz',
      pgn: '1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 1-0',
      platform: 'chesscom',
      plyCount: 6,
    };
    const r: GameAnalysisResult = {
      gameId: 'g_drills_1',
      analyzedAt: '2026-12-15T00:00:00Z',
      engineVersion: 'Stockfish 19',
      targetDepth: 12,
      whiteAccuracy: 90,
      blackAccuracy: 60,
      whiteAcpl: 15,
      blackAcpl: 90,
      moves: [
        {
          ply: 2,
          san: 'e5',
          uci: 'e7e5',
          fenBefore: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1',
          fenAfter: 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2',
          turn: 'b',
          classification: 'blunder',
          accuracy: 25,
          centipawnLoss: 250,
          winProbabilityBefore: 50,
          winProbabilityAfter: 25,
          commentary: 'Hanging the central pawn.',
          bestMove: 'c7c5',
          bestMoveSan: 'c5',
          evalBefore: { score: { type: 'cp', value: 20 }, depth: 12, bestMove: 'c7c5', pv: ['c7c5'] },
          evalAfter: { score: { type: 'cp', value: 270 }, depth: 12, bestMove: 'd2d4', pv: ['d2d4'] },
          isEvaluated: true,
          phase: 'opening',
        },
      ],
      whiteClassifications: { brilliant: 0, great: 0, best: 0, excellent: 0, good: 0, inaccuracy: 0, mistake: 0, blunder: 0, missed_win: 0, forced: 0, book: 0 },
      blackClassifications: { brilliant: 0, great: 0, best: 0, excellent: 0, good: 0, inaccuracy: 0, mistake: 0, blunder: 1, missed_win: 0, forced: 0, book: 0 },
      totalPlies: 6,
    };

    const gSpy = vi.spyOn(storageService, 'getAllGames').mockResolvedValue([g]);
    const rSpy = vi.spyOn(storageService, 'getAllAnalysisResults').mockResolvedValue([r]);
    const sSpy = vi.spyOn(storageService, 'getSettings').mockResolvedValue(DEFAULT_SETTINGS);

    render(
      <MemoryRouter>
        <DrillsPage />
      </MemoryRouter>
    );

    expect(await screen.findByText('Personal Puzzle Trainer')).toBeInTheDocument();

    gSpy.mockRestore();
    rSpy.mockRestore();
    sSpy.mockRestore();
  });
});
