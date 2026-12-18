import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { PlayerProfileView } from '../src/components/PlayerIntelligence/PlayerProfileView';
import { DEFAULT_SETTINGS, storageService } from '../src/storage/indexedDb';
import type { AnalysisSession } from '../src/types/chess';
import type { PlayerIdentity } from '../src/types/playerIntelligence';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function UrlProbe() {
  return <output data-testid="profile-url">{useLocation().search}</output>;
}

it.each(['reset', 'scope menu'])('keeps Complete Career across a tab change (%s)', async (via) => {
  vi.spyOn(storageService, 'getRatingSnapshotsByPlayer').mockResolvedValue([]);
  const player: PlayerIdentity = {
    playerId: 'scope-player', canonicalKey: 'local:scope-player', platform: 'local',
    username: 'Scope Player', usernameHistory: [], firstRecordedAt: '2026-12-01',
    importedGameCount: 0, analysedGameCount: 0, currentRatings: {},
  };
  const session: AnalysisSession = {
    id: 'batch-1', title: 'QA Scope Session', status: 'completed', platform: 'pgn_upload',
    createdAt: '2026-12-01', updatedAt: '2026-12-01', settings: DEFAULT_SETTINGS,
    gameIds: [], games: [], completedGameIds: [], currentGameIndex: 0, currentPly: 0,
    totalPliesInCurrentGame: 0, completedResults: {}, gameAccuracies: {},
  };
  render(
    <MemoryRouter initialEntries={['/player?tab=overview&sessionId=batch-1&username=Scope+Player&view=compact']}>
      <UrlProbe />
      <PlayerProfileView requestedUsername="Scope Player" players={[player]} sessions={[session]}
        games={[]} summaries={[]} resultsMap={new Map()} isLoading={false} onRefresh={async () => {}} />
    </MemoryRouter>
  );
  fireEvent.click(await screen.findByRole('button', { name: 'Scope Filter' }));
  const scope = screen.getByRole('combobox', { name: 'Profile scope mode' });
  expect(scope).toHaveValue('batch');
  if (via === 'reset') {
    fireEvent.click(screen.getByRole('button', { name: 'Reset to Complete Career' }));
  } else {
    fireEvent.change(scope, { target: { value: 'career' } });
  }
  expect(scope).toHaveValue('career');
  fireEvent.click(screen.getByRole('button', { name: /^Games$/ }));
  expect(scope).toHaveValue('career');
  const nextUrl = screen.getByTestId('profile-url').textContent || '';
  expect(nextUrl).toContain('tab=games');
  expect(nextUrl).toContain('username=Scope+Player');
  expect(nextUrl).toContain('view=compact');
  expect(nextUrl).not.toContain('sessionId=');

  // Simulate browser reload from the resulting URL and confirm Complete Career persists
  cleanup();
  render(
    <MemoryRouter initialEntries={[`/player${nextUrl}`]}>
      <UrlProbe />
      <PlayerProfileView requestedUsername="Scope Player" players={[player]} sessions={[session]}
        games={[]} summaries={[]} resultsMap={new Map()} isLoading={false} onRefresh={async () => {}} />
    </MemoryRouter>
  );
  fireEvent.click(await screen.findByRole('button', { name: 'Scope Filter' }));
  expect(screen.getByRole('combobox', { name: 'Profile scope mode' })).toHaveValue('career');
  expect(screen.getByTestId('profile-url').textContent).not.toContain('sessionId=');
  expect(screen.getByTestId('profile-url').textContent).toContain('username=Scope+Player');
});
