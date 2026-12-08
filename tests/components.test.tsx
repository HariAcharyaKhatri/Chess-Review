import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ChessBoard } from '../src/components/ChessBoard/ChessBoard';
import { EvaluationBar } from '../src/components/EvaluationBar/EvaluationBar';
import { AccuracyCard } from '../src/components/AccuracyCard/AccuracyCard';
import { GameAnalysisResult } from '../src/types/chess';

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
});
