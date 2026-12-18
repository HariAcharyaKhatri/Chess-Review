import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { DrillsPage } from '../src/pages/DrillsPage';
import { ImportPage } from '../src/pages/ImportPage';
import { OpeningsPage } from '../src/pages/OpeningsPage';
import { DEFAULT_SETTINGS, storageService } from '../src/storage/indexedDb';
import { RepertoireService } from '../src/services/repertoireService';
import { GameAnalysisResult, GameMetadata } from '../src/types/chess';

describe('Phase 9.5 — CR-951 Solved Unsolved-Filter, CR-953 Preview No-Write, CR-969 Trainer Complete', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    cleanup();
    localStorage.clear();
  });

  it('clears old import actions when a replacement PGN file is invalid', async () => {
    vi.spyOn(storageService, 'getAllGames').mockResolvedValue([]);
    vi.spyOn(storageService, 'getAllAnalysisResults').mockResolvedValue([]);
    const save = vi.spyOn(storageService, 'saveGamesIdempotent');
    const { container } = render(<MemoryRouter><ImportPage /></MemoryRouter>);
    const fileInput = container.querySelector('input[accept=".pgn"]')!;
    const file = (moves: string, name: string) =>
      new File(['[Event "Replacement preview test"]\n[Result "*"]\n\n' + moves], name);

    fireEvent.change(fileInput, { target: { files: [file('1. e4 e5 *', 'valid.pgn')] } });
    expect(await screen.findByRole('button', { name: 'Import Selected (1)' })).toBeInTheDocument();

    fireEvent.change(fileInput, { target: { files: [file('1. e5 *', 'invalid.pgn')] } });
    expect((await screen.findAllByText(/Failed to parse PGN/)).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: /^Import Selected/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Import & Analyse Selected/ })).not.toBeInTheDocument();
    expect(save).not.toHaveBeenCalled();
  });

  it('CR-951: Solving a puzzle under Unsolved filter keeps card visible, persists solve, and advances cleanly to p2 on Next', async () => {
    const g: GameMetadata = {
      id: 'drill_game_1',
      platform: 'pgn_upload',
      white: 'DrillHero',
      black: 'DrillOpp',
      result: '0-1',
      date: '2026.12.16',
      timeClass: 'blitz',
      pgn: '1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 0-1',
      plyCount: 6,
    };

    // Two distinct blunder puzzles in one game: puzzle 1 (Queen blunder -> Qxf7# missing), puzzle 2 (Rook blunder)
    const fenP1 = 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4';
    const fenP2 = '6k1/5ppp/8/8/8/8/8/3R2K1 w - - 0 1';

    const res: GameAnalysisResult = {
      gameId: 'drill_game_1',
      analyzedAt: '2026-12-16T10:00:00Z',
      engineVersion: 'Stockfish 19 NNUE',
      targetDepth: 12,
      whiteAccuracy: 50,
      blackAccuracy: 50,
      whiteAcpl: 200,
      blackAcpl: 200,
      totalPlies: 2,
      whiteClassifications: {
        brilliant: 0, great: 0, best: 0, excellent: 0, good: 0, book: 0,
        inaccuracy: 0, mistake: 0, blunder: 2, missed_win: 0, forced: 0, unevaluated: 0,
      },
      blackClassifications: {
        brilliant: 0, great: 0, best: 0, excellent: 0, good: 0, book: 0,
        inaccuracy: 0, mistake: 0, blunder: 0, missed_win: 0, forced: 0, unevaluated: 0,
      },
      moves: [
        {
          ply: 7, turn: 'w', san: 'a3', uci: 'a2a3',
          fenBefore: fenP1,
          fenAfter: 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/P7/1PPP1PPP/RNB1K1NR b KQkq - 0 4',
          evalBefore: { depth: 12, bestMove: 'h5f7', score: { type: 'mate', value: 1 }, pv: ['h5f7'], pvSan: ['Qxf7#'] },
          evalAfter: { depth: 12, bestMove: 'f6h5', score: { type: 'cp', value: -300 }, pv: ['f6h5'] },
          bestMove: 'h5f7', bestMoveSan: 'Qxf7#', centipawnLoss: 450,
          winProbabilityBefore: 99, winProbabilityAfter: 25,
          accuracy: 10, isEvaluated: true, classification: 'blunder', commentary: 'Missed mate!', phase: 'opening',
        },
        {
          ply: 31, turn: 'w', san: 'Kf1', uci: 'g1f1',
          fenBefore: fenP2,
          fenAfter: '6k1/5ppp/8/8/8/8/8/3R1K2 b - - 1 16',
          evalBefore: { depth: 12, bestMove: 'd1d8', score: { type: 'mate', value: 1 }, pv: ['d1d8'], pvSan: ['Rd8#'] },
          evalAfter: { depth: 12, bestMove: 'g8f8', score: { type: 'cp', value: 0 }, pv: ['g8f8'] },
          bestMove: 'd1d8', bestMoveSan: 'Rd8#', centipawnLoss: 300,
          winProbabilityBefore: 99, winProbabilityAfter: 50,
          accuracy: 20, isEvaluated: true, classification: 'missed_win', commentary: 'Missed Rd8#!', phase: 'endgame',
        },
      ],
    };

    vi.spyOn(storageService, 'getAllGames').mockResolvedValue([g]);
    vi.spyOn(storageService, 'getAllAnalysisResults').mockResolvedValue([res]);
    vi.spyOn(storageService, 'getSettings').mockResolvedValue(DEFAULT_SETTINGS);

    render(
      <MemoryRouter initialEntries={['/drills']}>
        <Routes>
          <Route path="/drills" element={<DrillsPage />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => expect(screen.getByText(/Puzzle 1 of 2/i)).toBeInTheDocument());

    // Switch filter to Unsolved
    fireEvent.change(screen.getByLabelText('Filter by puzzle status'), { target: { value: 'unsolved' } });
    await waitFor(() => expect(screen.getByTestId('chessboard-grid')).toBeInTheDocument());

    // Solve puzzle 1 (highest CPL = 450, h5 -> f7 Qxf7#) via click-to-move
    const grid = screen.getByTestId('chessboard-grid');
    fireEvent.click(grid.querySelector('[data-square="h5"]')!);
    fireEvent.click(grid.querySelector('[data-square="f7"]')!);

    await waitFor(() => expect(screen.getByTestId('puzzle-feedback').textContent).toMatch(/Correct!/i));
    // Must stay visible (NOT jump away or show "No puzzles match") AND show Solved badge & Open Puzzle Position button!
    expect(screen.queryByText(/No puzzles match/i)).not.toBeInTheDocument();
    expect(screen.getByTestId('puzzle-solved-badge')).toBeInTheDocument();
    expect(screen.getByTestId('open-puzzle-position-btn')).toBeInTheDocument();

    // Persistence verified in localStorage immediately
    const savedProg = JSON.parse(localStorage.getItem('chess_review_puzzle_srs_v1') || '{}');
    expect(savedProg['puz_drill_game_1_7']?.solvedCount).toBe(1);

    // Clicking Next advances to puzzle 2 (Rd8#) rather than skipping it
    fireEvent.click(screen.getByRole('button', { name: /Next/i }));
    await waitFor(() =>
      expect(
        screen.getByText((_c, el) => el?.tagName === 'P' && /In the game, .*Kf1/i.test(el.textContent || ''))
      ).toBeInTheDocument()
    );

    // Solve puzzle 2 (the last remaining unsolved puzzle: d1 -> d8 Rd8#)
    const grid2 = screen.getByTestId('chessboard-grid');
    fireEvent.click(grid2.querySelector('[data-square="d1"]')!);
    fireEvent.click(grid2.querySelector('[data-square="d8"]')!);

    await waitFor(() => expect(screen.getByTestId('puzzle-feedback').textContent).toMatch(/Correct!/i));
    expect(screen.getByTestId('puzzle-solved-badge')).toBeInTheDocument();
    expect(screen.getByTestId('open-puzzle-position-btn')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Done$/i })).toBeInTheDocument();

    // Reload DrillsPage and confirm saved solves + streak=2 persisted across reload
    const savedStreak = JSON.parse(localStorage.getItem('chess_review_drill_streak_v1') || '{}');
    expect(savedStreak.streak).toBe(2);
    cleanup();
    render(
      <MemoryRouter initialEntries={['/drills']}>
        <Routes>
          <Route path="/drills" element={<DrillsPage />} />
        </Routes>
      </MemoryRouter>
    );
    await waitFor(() => expect(screen.getByText('2')).toBeInTheDocument());
  });

  it('CR-953 Fixture D: Parse & Preview PGN writes ZERO games to IndexedDB until explicit Import Selected confirmation', async () => {
    const dbGames: GameMetadata[] = [];
    vi.spyOn(storageService, 'getAllGames').mockImplementation(async () => [...dbGames]);
    vi.spyOn(storageService, 'getAllAnalysisResults').mockResolvedValue([]);
    vi.spyOn(storageService, 'findPossibleDuplicates').mockReturnValue([]);
    const saveSpy = vi.spyOn(storageService, 'saveGamesIdempotent').mockImplementation(async (incoming) => {
      dbGames.push(...incoming);
      return { savedCount: incoming.length, skippedDuplicates: 0, savedGames: incoming };
    });

    render(
      <MemoryRouter initialEntries={['/import']}>
        <Routes>
          <Route path="/import" element={<ImportPage />} />
        </Routes>
      </MemoryRouter>
    );

    const multiPgn = `[Event "Game 1"]
[White "PreviewW1"]
[Black "PreviewB1"]
[Result "1-0"]

1. e4 e5 1-0

[Event "Game 2"]
[White "PreviewW2"]
[Black "PreviewB2"]
[Result "0-1"]

1. d4 d5 0-1`;

    const textarea = document.querySelector('textarea') as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: multiPgn } });
    fireEvent.click(screen.getByRole('button', { name: /Parse & Preview PGN/i }));

    await waitFor(() => expect(screen.getByTestId('pending-pgn-preview')).toBeInTheDocument());
    expect(screen.getByText(/Preview \(Not Yet Saved\) — 2 parsed/i)).toBeInTheDocument();
    expect(saveSpy).not.toHaveBeenCalled();
    expect(dbGames.length).toBe(0);

    // Uncheck the 2nd game so only 1/2 are selected, then test Cancel Preview first
    const checkboxes = screen.getByTestId('pending-pgn-preview').querySelectorAll('input[type="checkbox"]');
    expect(checkboxes.length).toBe(2);
    fireEvent.click(checkboxes[1]);
    expect(screen.getByRole('button', { name: 'Import Selected (1)' })).toBeInTheDocument();

    // Cancel Preview -> ZERO DB writes
    fireEvent.click(screen.getByRole('button', { name: 'Cancel Preview' }));
    await waitFor(() => expect(screen.queryByTestId('pending-pgn-preview')).not.toBeInTheDocument());
    expect(saveSpy).not.toHaveBeenCalled();
    expect(dbGames.length).toBe(0);

    // Re-preview and explicitly commit ONLY 1 selected game
    fireEvent.click(screen.getByRole('button', { name: /Parse & Preview PGN/i }));
    await waitFor(() => expect(screen.getByTestId('pending-pgn-preview')).toBeInTheDocument());
    const checkboxes2 = screen.getByTestId('pending-pgn-preview').querySelectorAll('input[type="checkbox"]');
    fireEvent.click(checkboxes2[1]);
    fireEvent.click(screen.getByRole('button', { name: 'Import Selected (1)' }));

    await waitFor(() => expect(saveSpy).toHaveBeenCalledTimes(1));
    expect(dbGames.length).toBe(1);
    expect(dbGames[0].white).toBe('PreviewW1');
  });

  it('CR-969: Completed Opening Trainer shows Training Complete card and hides move prompt', async () => {
    const rep = RepertoireService.createRepertoire({ name: 'Opening Complete Test', side: 'w' });
    RepertoireService.addLineFromSanMoves(rep.id, ['e4'], { tag: 'main' });

    vi.spyOn(storageService, 'getAllGames').mockResolvedValue([]);
    vi.spyOn(storageService, 'getAllAnalysisResults').mockResolvedValue([]);
    vi.spyOn(storageService, 'getSettings').mockResolvedValue(DEFAULT_SETTINGS);

    render(
      <MemoryRouter initialEntries={['/openings?tab=trainer']}>
        <Routes>
          <Route path="/openings" element={<OpeningsPage />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() =>
      expect(screen.getByRole('button', { name: /Start \/ Restart Session/i })).toBeInTheDocument()
    );
    fireEvent.click(screen.getByRole('button', { name: /Start \/ Restart Session/i }));

    await waitFor(() =>
      expect(screen.getByText(/Play your White repertoire move on the board!/i)).toBeInTheDocument()
    );

    const grid = screen.getByTestId('chessboard-grid');
    fireEvent.click(grid.querySelector('[data-square="e2"]')!);
    fireEvent.click(grid.querySelector('[data-square="e4"]')!);

    await waitFor(() => expect(screen.getByTestId('trainer-complete-banner')).toBeInTheDocument());
    expect(screen.getByText('Training Complete!')).toBeInTheDocument();
    expect(screen.getByText('1 / 1 Solved')).toBeInTheDocument();
    expect(
      screen.queryByText(/Play your White repertoire move on the board!/i)
    ).not.toBeInTheDocument();

    // Restart Session resets completion cleanly
    fireEvent.click(screen.getAllByRole('button', { name: /Restart Session/i })[1]);
    await waitFor(() =>
      expect(screen.getByText(/Play your White repertoire move on the board!/i)).toBeInTheDocument()
    );
  });
});
