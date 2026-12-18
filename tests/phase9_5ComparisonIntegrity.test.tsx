import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, waitFor, cleanup } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { ComparePage } from '../src/pages/ComparePage';
import { BatchReportDashboard } from '../src/components/BatchIntelligence/BatchReportDashboard';
import { storageService } from '../src/storage/indexedDb';
import { AnalysisSession, GameMetadata } from '../src/types/chess';

function makeDummyGame(id: string, white: string, black: string, date: string, result: '1-0' | '0-1' | '1/2-1/2' = '1-0'): GameMetadata {
  return {
    id,
    platform: 'pgn_upload',
    white,
    black,
    result,
    date,
    timeClass: 'classical',
    pgn: `[Event "Test"]\n[White "${white}"]\n[Black "${black}"]\n[Result "${result}"]\n\n1. e4 e5 2. Nf3 Nc6 ${result}`,
    plyCount: 4,
  };
}

describe('Phase 9.5 — CR-955 Unanalysed Delta Guard, CR-956 Player Count Scope, CR-962 Batch Compare Link', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    cleanup();
  });

  it('CR-955 & CR-956: Uses selected player game count (not global 74), defaults to 10, and never claims Up by 0% without analysed data', async () => {
    const games: GameMetadata[] = [
      makeDummyGame('solo_1', 'SoloUser', 'OppX', '2026.12.16', '1-0'),
    ];
    for (let i = 1; i <= 73; i++) {
      games.push(makeDummyGame(`lib_${i}`, 'GlobalGM', 'OppY', '2026.12.10', '1-0'));
    }

    vi.spyOn(storageService, 'migrateExistingResultsToSummaries').mockResolvedValue({ migratedCount: 0 });
    vi.spyOn(storageService, 'getAllGames').mockResolvedValue(games);
    vi.spyOn(storageService, 'getAllAnalysisResults').mockResolvedValue([]);
    vi.spyOn(storageService, 'getAllGameSummaries').mockResolvedValue([]);
    vi.spyOn(storageService, 'getAllProfileSnapshots').mockResolvedValue([]);
    vi.spyOn(storageService, 'getAllPlayerIdentities').mockResolvedValue([]);
    vi.spyOn(storageService, 'savePlayerIdentity').mockResolvedValue();

    render(
      <MemoryRouter initialEntries={['/compare']}>
        <Routes>
          <Route path="/compare" element={<ComparePage />} />
        </Routes>
      </MemoryRouter>
    );

    // Switch player dropdown to SoloUser (1 game out of 74 total library games)
    await waitFor(() => expect(screen.getByRole('combobox')).toBeInTheDocument());
    const playerSelect = document.querySelector('select') as HTMLSelectElement;
    // Set SoloUser
    expect(Array.from(playerSelect.options).some((o) => o.value === 'SoloUser')).toBe(true);
    const { fireEvent } = await import('@testing-library/react');
    fireEvent.change(playerSelect, { target: { value: 'SoloUser' } });

    await waitFor(() =>
      expect(screen.getByTestId('compare-player-game-count').textContent).toBe('SoloUser currently has 1 total game')
    );
    expect(screen.getByTestId('compare-player-game-count').textContent).not.toContain('74 total games');

    // Default sampleSize button 10 must be active
    const btn10 = screen.getByRole('button', { name: '10' });
    expect(btn10.className).toContain('bg-emerald-600');

    // Takeaways MUST explicitly require analysis and NEVER show Up by 0% / ACPL improved by 0 cp
    const takeaways = screen.getByTestId('compare-takeaways').textContent || '';
    expect(takeaways).toMatch(/Analysis Required/i);
    expect(takeaways).not.toMatch(/Up by 0%/i);
    expect(takeaways).not.toMatch(/ACPL improved by 0 cp/i);
    expect(takeaways).not.toMatch(/Blunders reduced by 0/i);
  });

  it('CR-962: BatchReportDashboard Compare Players preserves comma names & batch session, and ComparePage honours them instead of unrelated defaults', async () => {
    const batchGames: GameMetadata[] = [
      makeDummyGame('wcc_1', 'Sindarov, Javokhir', 'Gukesh D', '2026.12.10', '1/2-1/2'),
      makeDummyGame('wcc_2', 'Gukesh D', 'Sindarov, Javokhir', '2026.12.11', '1-0'),
    ];
    const extraGlobalGames: GameMetadata[] = [];
    for (let i = 1; i <= 10; i++) {
      extraGlobalGames.push(makeDummyGame(`other_${i}`, 'Hikaru', 'DrNykterstein', '2026.12.01', '1/2-1/2'));
    }

    const session: AnalysisSession = {
      id: 'sess_wcc_2026',
      title: '2026 WCC Match',
      platform: 'pgn_upload',
      createdAt: '2026-12-16T10:00:00Z',
      updatedAt: '2026-12-16T10:00:00Z',
      status: 'completed',
      gameIds: ['wcc_1', 'wcc_2'],
      games: batchGames,
      completedGameIds: ['wcc_1', 'wcc_2'],
      currentGameIndex: 1,
      currentPly: 4,
      totalPliesInCurrentGame: 4,
      gameAccuracies: { wcc_1: 95, wcc_2: 96 },
      completedResults: {
        wcc_1: {
          gameId: 'wcc_1', analyzedAt: '2026-12-16T10:00:00Z', engineVersion: 'Stockfish 19',
          targetDepth: 12, whiteAccuracy: 95, blackAccuracy: 94, whiteAcpl: 10, blackAcpl: 12, totalPlies: 4,
          whiteClassifications: { brilliant: 0, great: 0, best: 2, excellent: 0, good: 0, book: 0, inaccuracy: 0, mistake: 0, blunder: 0, missed_win: 0, forced: 0, unevaluated: 0 },
          blackClassifications: { brilliant: 0, great: 0, best: 2, excellent: 0, good: 0, book: 0, inaccuracy: 0, mistake: 0, blunder: 0, missed_win: 0, forced: 0, unevaluated: 0 },
          moves: [],
        },
        wcc_2: {
          gameId: 'wcc_2', analyzedAt: '2026-12-16T10:00:00Z', engineVersion: 'Stockfish 19',
          targetDepth: 12, whiteAccuracy: 96, blackAccuracy: 91, whiteAcpl: 8, blackAcpl: 19, totalPlies: 4,
          whiteClassifications: { brilliant: 0, great: 0, best: 2, excellent: 0, good: 0, book: 0, inaccuracy: 0, mistake: 0, blunder: 0, missed_win: 0, forced: 0, unevaluated: 0 },
          blackClassifications: { brilliant: 0, great: 0, best: 1, excellent: 1, good: 0, book: 0, inaccuracy: 0, mistake: 0, blunder: 0, missed_win: 0, forced: 0, unevaluated: 0 },
          moves: [],
        },
      },
      settings: {
        preset: 'balanced', depth: 12, threads: 1, hashMb: 32,
        sessionTimeLimitMinutes: 0, boardTheme: 'green', soundEnabled: false,
      },
    };

    const { unmount } = render(
      <MemoryRouter>
        <BatchReportDashboard session={session} />
      </MemoryRouter>
    );

    const compareLink = screen.getByTestId('batch-compare-players-link');
    const href = compareLink.getAttribute('href') || '';
    expect(href).toContain('/compare?');
    expect(href).toContain('sessionId=sess_wcc_2026');
    expect(href).toContain('scope=batch');
    expect(href).toContain('mode=players');
    unmount();

    vi.spyOn(storageService, 'migrateExistingResultsToSummaries').mockResolvedValue({ migratedCount: 0 });
    vi.spyOn(storageService, 'getAllGames').mockResolvedValue([...extraGlobalGames, ...batchGames]);
    vi.spyOn(storageService, 'getAllAnalysisResults').mockResolvedValue(Object.values(session.completedResults));
    vi.spyOn(storageService, 'getAllGameSummaries').mockResolvedValue([]);
    vi.spyOn(storageService, 'getAllProfileSnapshots').mockResolvedValue([]);
    vi.spyOn(storageService, 'getAllPlayerIdentities').mockResolvedValue([]);
    vi.spyOn(storageService, 'savePlayerIdentity').mockResolvedValue();
    vi.spyOn(storageService, 'getSession').mockResolvedValue(session);

    render(
      <MemoryRouter initialEntries={[href]}>
        <Routes>
          <Route path="/compare" element={<ComparePage />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() =>
      expect(screen.getByText(/Batch Session "2026 WCC Match" \(2 games\)/i)).toBeInTheDocument()
    );
    const selectA = screen.getByLabelText('Select Player A') as HTMLSelectElement;
    const selectB = screen.getByLabelText('Select Player B') as HTMLSelectElement;
    expect(selectA.value).toBe('Gukesh D');
    expect(selectB.value).toBe('Sindarov, Javokhir');
    expect(screen.getByText(/Gukesh D vs Sindarov, Javokhir — Multi-Player Skill Comparison Radar/i)).toBeInTheDocument();

    // Checklist #12: When Batch Scope is active, selector dropdowns offer batch participants instead of unrelated global players
    const optionsA = Array.from(selectA.options).map((o) => o.value);
    expect(optionsA).toContain('Gukesh D');
    expect(optionsA).toContain('Sindarov, Javokhir');
    expect(optionsA).not.toContain('Hikaru');
    expect(optionsA).not.toContain('DrNykterstein');
  });
});
