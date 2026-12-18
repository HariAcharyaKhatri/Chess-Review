import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ComparePage } from '../src/pages/ComparePage';
import { PlayerCareerService } from '../src/services/playerCareerService';
import { storageService } from '../src/storage/indexedDb';
import type { ProfileSnapshot } from '../src/types/playerIntelligence';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('identifies the player for saved snapshots with the same game title', async () => {
  const label = 'Review: QA White vs QA Black (1g)';
  const makeSnapshot = (name: string, opts?: { omitPlayerName?: boolean; createdAt?: string }): ProfileSnapshot => {
    const agg = PlayerCareerService.computeCareerAggregate(name, [], []);
    if (opts?.omitPlayerName) agg.playerName = '';
    return {
      id: 'qa-' + name,
      playerId: 'local:' + name,
      label,
      createdAt: opts?.createdAt ?? '2026-12-16T10:00:00.000Z',
      reason: 'analysis_session',
      gameIdsIncluded: ['qa-game'],
      analysedCount: 1,
      methodologyKey: 'none',
      aggregate: agg,
      radarMetrics: [],
    };
  };
  vi.spyOn(storageService, 'migrateExistingResultsToSummaries').mockResolvedValue({ migratedCount: 0 });
  vi.spyOn(storageService, 'getAllGames').mockResolvedValue([{
    id: 'qa-game', platform: 'pgn_upload', white: 'QA White', black: 'QA Black',
    result: '0-1', date: '2026.12.16', timeClass: 'unknown', pgn: '1. f3 e5 2. g4 Qh4# 0-1', plyCount: 4,
  }]);
  vi.spyOn(storageService, 'getAllAnalysisResults').mockResolvedValue([]);
  vi.spyOn(storageService, 'getAllGameSummaries').mockResolvedValue([]);
  vi.spyOn(storageService, 'getAllProfileSnapshots').mockResolvedValue([
    makeSnapshot('QA White'),
    makeSnapshot('QA Black', { omitPlayerName: true, createdAt: 'invalid-date' }),
  ]);
  vi.spyOn(storageService, 'getAllPlayerIdentities').mockResolvedValue([]);
  vi.spyOn(storageService, 'savePlayerIdentity').mockResolvedValue();
  render(<MemoryRouter><ComparePage /></MemoryRouter>);

  await screen.findByRole('option', { name: 'QA White' });
  fireEvent.click(screen.getByRole('button', { name: 'Date Range & Snapshots' }));
  const selectA = screen.getByLabelText('Saved Snapshot A (Before)');
  const selectB = screen.getByLabelText('Saved Snapshot B (After)');
  for (const select of [selectA, selectB]) {
    expect(within(select).getByRole('option', { name: /QA White · Review: QA White vs QA Black \(1g\) · 2026-12-16 10:00:00 UTC/ })).toBeInTheDocument();
    expect(within(select).getByRole('option', { name: /local:QA Black · Review: QA White vs QA Black \(1g\) \(1 analysed\)/ })).toBeInTheDocument();
  }
  fireEvent.change(selectA, { target: { value: 'qa-QA White' } });
  fireEvent.change(selectB, { target: { value: 'qa-QA Black' } });
  const legend = screen.getByRole('group', { name: 'Player series legend' });
  expect(within(legend).getByRole('button', { name: /^QA White ·/ })).toBeInTheDocument();
  expect(within(legend).getByRole('button', { name: /^local:QA Black ·/ })).toBeInTheDocument();
});
