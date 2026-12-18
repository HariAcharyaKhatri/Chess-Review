import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, waitFor, cleanup } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { PgnParser } from '../src/chess/pgnParser';
import {
  STANDARD_START_FEN,
  formatMoveLabel,
  resolveGameInitialFen,
  validateLegalFen,
} from '../src/chess/fenUtils';
import { ReviewPage } from '../src/pages/ReviewPage';
import { DEFAULT_SETTINGS, storageService } from '../src/storage/indexedDb';
import { engineClient } from '../src/engine/engineClient';
import { GameMetadata } from '../src/types/chess';

describe('Phase 9.5 — CR-967 Custom FEN & Corrupted Position Integrity', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    cleanup();
  });

  it('CR-967 Fixture E: Parses & validates 3-piece custom FEN without defaulting to 32-piece startpos', async () => {
    const customFen = '4k3/8/8/8/8/8/4P3/4K3 w - - 0 1';
    const check = validateLegalFen(customFen);
    expect(check.valid).toBe(true);
    expect(check.normalizedFen).toBe(customFen);

    const meta = PgnParser.fromFen(customFen, 'KP vs K Endgame');
    expect(meta.initialFen).toBe(customFen);
    expect(meta.timeClass).toBe('unknown');
    expect(meta.pgn).toContain('[SetUp "1"]');
    expect(meta.pgn).toContain(`[FEN "${customFen}"]`);

    const resolved = resolveGameInitialFen(meta);
    expect(resolved.error).toBeUndefined();
    expect(resolved.isCustomStart).toBe(true);
    expect(resolved.fen).toBe(customFen);
    expect(resolved.fen).not.toBe(STANDARD_START_FEN);

    vi.spyOn(engineClient, 'onProgress').mockImplementation(() => () => {});
    vi.spyOn(storageService, 'getAllGames').mockResolvedValue([meta]);
    vi.spyOn(storageService, 'getAnalysisResult').mockResolvedValue(undefined);
    vi.spyOn(storageService, 'getSettings').mockResolvedValue(DEFAULT_SETTINGS);

    render(
      <MemoryRouter initialEntries={[`/review?gameId=${meta.id}`]}>
        <Routes>
          <Route path="/review" element={<ReviewPage />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => expect(screen.getByTestId('chessboard-grid')).toBeInTheDocument());
    const grid = screen.getByTestId('chessboard-grid');
    // Fixture E contains ONLY 3 pieces: e1 (wK), e2 (wP), e8 (bK) — never 32 standard pieces
    expect(grid.querySelectorAll('[data-piece]').length).toBe(3);
    expect(grid.querySelector('[data-square="e1"] [data-piece="wK"]')).toBeTruthy();
    expect(grid.querySelector('[data-square="e2"] [data-piece="wP"]')).toBeTruthy();
    expect(grid.querySelector('[data-square="e8"] [data-piece="bK"]')).toBeTruthy();
    expect(grid.querySelector('[data-square="a1"] [data-piece]')).toBeNull();
    expect(grid.querySelector('[data-square="d8"] [data-piece]')).toBeNull();
  });

  it('CR-967 Fixture F: Rejects adjacent kings and illegal already-in-check FENs cleanly', () => {
    const adjacentKings = '8/8/8/8/8/8/4k3/4K3 w - - 0 1';
    const adjacentCheck = validateLegalFen(adjacentKings);
    expect(adjacentCheck.valid).toBe(false);
    expect(adjacentCheck.error).toMatch(/adjacent/i);
    expect(() => PgnParser.fromFen(adjacentKings)).toThrow(/adjacent/i);

    const pgnWithAdjacentKings = `[Event "Illegal Setup"]
[SetUp "1"]
[FEN "${adjacentKings}"]
[Result "*"]

*`;
    expect(() => PgnParser.parseGame(pgnWithAdjacentKings)).toThrow(/adjacent/i);

    const oppKingInCheck = '4k3/4R3/8/8/8/8/8/4K3 w - - 0 1';
    expect(validateLegalFen(oppKingInCheck).valid).toBe(false);
    expect(() => PgnParser.fromFen(oppKingInCheck)).toThrow(/already be in check/i);

    const missingKing = '8/8/8/8/8/8/4P3/4K3 w - - 0 1';
    expect(validateLegalFen(missingKing).valid).toBe(false);
    expect(() => PgnParser.fromFen(missingKing)).toThrow();
  });

  it('CR-967: Corrupted stored FEN renders explicit error alert in ReviewPage instead of silent standard start fallback', async () => {
    const corruptGame: GameMetadata = {
      id: 'corrupt_fen_1',
      platform: 'manual',
      white: 'White',
      black: 'Black',
      result: '*',
      date: '2026.12.16',
      timeClass: 'unknown',
      initialFen: '8/8/8/8/8/8/4k3/4K3 w - - 0 1',
      pgn: '[Event "Corrupt"]\n[SetUp "1"]\n[FEN "8/8/8/8/8/8/4k3/4K3 w - - 0 1"]\n\n*',
      plyCount: 0,
      isPartial: true,
    };

    vi.spyOn(engineClient, 'onProgress').mockImplementation(() => () => {});
    vi.spyOn(storageService, 'getAllGames').mockResolvedValue([corruptGame]);
    vi.spyOn(storageService, 'getAnalysisResult').mockResolvedValue(undefined);
    vi.spyOn(storageService, 'getSettings').mockResolvedValue(DEFAULT_SETTINGS);

    render(
      <MemoryRouter initialEntries={['/review?gameId=corrupt_fen_1']}>
        <Routes>
          <Route path="/review" element={<ReviewPage />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() =>
      expect(screen.getByText('Invalid Starting FEN Position')).toBeInTheDocument()
    );
    expect(screen.getByText(/adjacent/i)).toBeInTheDocument();
    expect(screen.queryByTestId('chessboard-grid')).not.toBeInTheDocument();
  });

  it('CR-968 helper check: formats fullmove numbers accurately for custom White & Black starting FENs', () => {
    const w42 = '4k3/8/8/8/8/8/4P3/4K3 w - - 0 42';
    expect(formatMoveLabel(1, 'e4', w42)).toBe('42. e4');
    expect(formatMoveLabel(2, 'Kd7', w42)).toBe('42... Kd7');
    expect(formatMoveLabel(3, 'Kf2', w42)).toBe('43. Kf2');

    const b42 = '4k3/8/8/8/8/8/4P3/4K3 b - - 0 42';
    expect(formatMoveLabel(1, 'Kf7', b42)).toBe('42... Kf7');
    expect(formatMoveLabel(2, 'Kf2', b42)).toBe('43. Kf2');

    // Checklist #16: White FEN 42.Kf2 Kf7 43.e4 * round-trips SetUp, complete FEN, and move numbering
    const whitePgn = '[SetUp "1"]\n[FEN "4k3/8/8/8/8/8/4P3/4K3 w - - 0 42"]\n[Result "*"]\n\n42.Kf2 Kf7 43.e4 *';
    const parsedW42 = PgnParser.parseGame(whitePgn, 'checklist_w42');
    expect(parsedW42.metadata.initialFen).toBe('4k3/8/8/8/8/8/4P3/4K3 w - - 0 42');
    expect(parsedW42.moves.map((m) => m.san)).toEqual(['Kf2', 'Kf7', 'e4']);

    // Checklist #18: Black FEN 42...Kf7 43.Kf2 * parses cleanly with move 42 Black then move 43 White
    const blackPgn = '[SetUp "1"]\n[FEN "4k3/8/8/8/8/8/4P3/4K3 b - - 0 42"]\n[Result "*"]\n\n42...Kf7 43.Kf2 *';
    const parsedB42 = PgnParser.parseGame(blackPgn, 'checklist_b42');
    expect(parsedB42.metadata.initialFen).toBe('4k3/8/8/8/8/8/4P3/4K3 b - - 0 42');
    expect(parsedB42.moves.map((m) => m.san)).toEqual(['Kf7', 'Kf2']);
    expect(formatMoveLabel(1, parsedB42.moves[0].san, parsedB42.metadata.initialFen)).toBe('42... Kf7');
    expect(formatMoveLabel(2, parsedB42.moves[1].san, parsedB42.metadata.initialFen)).toBe('43. Kf2');
  });
});
