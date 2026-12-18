import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ComparePage } from '../src/pages/ComparePage';
import { PlayerSummaryService } from '../src/services/playerSummaryService';
import { storageService } from '../src/storage/indexedDb';
import type { GameAnalysisResult, GameMetadata } from '../src/types/chess';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function makeAnalysedGame(id: string, date: string, whiteAcc: number): { game: GameMetadata; summary: ReturnType<typeof PlayerSummaryService.buildSummary> } {
  const game: GameMetadata = {
    id,
    platform: 'pgn_upload',
    white: 'Boundary QA White',
    black: 'Boundary QA Black',
    result: '0-1',
    date,
    timeClass: 'unknown',
    pgn: '1. f3 e5 2. g4 Qh4# 0-1',
    plyCount: 4,
  };
  const res: GameAnalysisResult = {
    gameId: id,
    analyzedAt: '2026-12-18T00:00:00Z',
    engineVersion: 'Stockfish 19',
    targetDepth: 12,
    whiteAccuracy: whiteAcc,
    blackAccuracy: 92,
    whiteAcpl: 25,
    blackAcpl: 10,
    totalPlies: 4,
    whiteClassifications: { brilliant: 0, great: 0, best: 1, excellent: 0, good: 0, book: 0, inaccuracy: 0, mistake: 0, blunder: 1, missed_win: 0, forced: 0, unevaluated: 0 },
    blackClassifications: { brilliant: 0, great: 0, best: 2, excellent: 0, good: 0, book: 0, inaccuracy: 0, mistake: 0, blunder: 0, missed_win: 0, forced: 0, unevaluated: 0 },
    moves: [],
  };
  return { game, summary: PlayerSummaryService.buildSummary(game, res) };
}

it('uses adjacent, non-overlapping inclusive windows for date range presets', async () => {
  vi.setSystemTime(new Date('2026-12-18T13:30:00Z'));
  const entries = [
    makeAnalysedGame('outside-14d', '2026.12.04', 60),
    makeAnalysedGame('edge-old-start', '2026.12.05', 70),
    makeAnalysedGame('edge-old-end', '2026.12.11', 72),
    makeAnalysedGame('edge-new-start', '2026.12.12', 88),
    makeAnalysedGame('edge-today', '2026.12.18', 94),
  ];

  vi.spyOn(storageService, 'migrateExistingResultsToSummaries').mockResolvedValue({ migratedCount: 0 });
  vi.spyOn(storageService, 'getAllGames').mockResolvedValue(entries.map((e) => e.game));
  vi.spyOn(storageService, 'getAllAnalysisResults').mockResolvedValue([]);
  vi.spyOn(storageService, 'getAllGameSummaries').mockResolvedValue(entries.map((e) => e.summary));
  vi.spyOn(storageService, 'getAllProfileSnapshots').mockResolvedValue([]);
  vi.spyOn(storageService, 'getAllPlayerIdentities').mockResolvedValue([]);
  vi.spyOn(storageService, 'savePlayerIdentity').mockResolvedValue();
  render(<MemoryRouter><ComparePage /></MemoryRouter>);

  await screen.findByRole('option', { name: 'Boundary QA White' });
  fireEvent.change(screen.getByRole('combobox'), { target: { value: 'Boundary QA White' } });
  fireEvent.click(screen.getByRole('button', { name: 'Date Range & Snapshots' }));

  // 7-day inclusive non-overlapping windows: Dec 5..11 (2 games, excludes Dec 4) vs Dec 12..18 (2 games, includes today)
  fireEvent.click(screen.getByRole('button', { name: 'Prev 7 Days vs Last 7 Days' }));
  expect(screen.getByRole('heading', { name: 'Boundary QA White — 2026-12-05..2026-12-11 vs 2026-12-12..2026-12-18' })).toBeInTheDocument();
  const legend7 = screen.getByRole('group', { name: 'Player series legend' });
  expect(within(legend7).getByRole('button', { name: 'Before (2 analysed)' })).toBeInTheDocument();
  expect(within(legend7).getByRole('button', { name: 'After (2 analysed)' })).toBeInTheDocument();

  // 30-day windows include Dec 4 inside Prev 30 Days (3 games) while Last 30 Days keeps Dec 12 & Dec 18 (2 games)
  fireEvent.click(screen.getByRole('button', { name: 'Prev 30 Days vs Last 30 Days' }));
  expect(screen.getByRole('heading', { name: 'Boundary QA White — 2026-10-20..2026-11-18 vs 2026-11-19..2026-12-18' })).toBeInTheDocument();

  // Custom Date Ranges preserves custom dates rather than overwriting them
  fireEvent.click(screen.getByRole('button', { name: 'Custom Date Ranges' }));
  const dateInputs = Array.from(document.querySelectorAll('input[type="date"]')) as HTMLInputElement[];
  expect(dateInputs).toHaveLength(4);
  fireEvent.change(dateInputs[0], { target: { value: '2026-12-01' } });
  fireEvent.change(dateInputs[1], { target: { value: '2026-12-11' } });
  fireEvent.change(dateInputs[2], { target: { value: '2026-12-12' } });
  fireEvent.change(dateInputs[3], { target: { value: '2026-12-18' } });
  expect(screen.getByRole('heading', { name: 'Boundary QA White — 2026-12-01..2026-12-11 vs 2026-12-12..2026-12-18' })).toBeInTheDocument();
  const legendCustom = screen.getByRole('group', { name: 'Player series legend' });
  expect(within(legendCustom).getByRole('button', { name: 'Before (3 analysed)' })).toBeInTheDocument();
  expect(within(legendCustom).getByRole('button', { name: 'After (2 analysed)' })).toBeInTheDocument();
});
