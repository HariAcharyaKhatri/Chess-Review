import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { Navbar } from '../src/components/Navbar';
import { RadarChart } from '../src/components/RadarChart/RadarChart';
import { RadarMetricsService } from '../src/services/radarMetricsService';
import { PlayerSummaryService } from '../src/services/playerSummaryService';
import { PlayerCareerService } from '../src/services/playerCareerService';
import { PlayerIdentityService } from '../src/services/playerIdentityService';
import { SessionManager } from '../src/analysis/sessionManager';
import { BatchReportDashboard } from '../src/components/BatchIntelligence/BatchReportDashboard';
import { PlayerPage } from '../src/pages/PlayerPage';
import { storageService, DEFAULT_SETTINGS } from '../src/storage/indexedDb';
import { GameAnalysisResult, GameMetadata } from '../src/types/chess';
import { PlayerIdentity } from '../src/types/playerIntelligence';

function makeAnalyzedResult(
  gameId: string,
  whiteAcc = 92,
  blackAcc = 86,
  mistakesW = 1,
  mistakesB = 2,
  withMoves = true
): GameAnalysisResult {
  const f0 = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  const f1 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
  const moves = withMoves ? [
    {
      ply: 1,
      moveNumber: 1,
      turn: 'w' as const,
      san: 'e4',
      uci: 'e2e4',
      fenBefore: f0,
      fenAfter: f1,
      evalBefore: { depth: 12, score: { type: 'cp' as const, value: 20 }, bestMove: 'e2e4', pv: ['e2e4'] },
      evalAfter: { depth: 12, score: { type: 'cp' as const, value: 20 }, bestMove: 'e7e5', pv: ['e7e5'] },
      bestMove: 'e2e4',
      bestMoveSan: 'e4',
      centipawnLoss: 0,
      winProbabilityBefore: 52,
      winProbabilityAfter: 52,
      accuracy: whiteAcc,
      classification: 'best' as const,
      commentary: 'Best opening move.',
      isEvaluated: true,
      phase: 'opening' as const,
    },
    {
      ply: 2,
      moveNumber: 1,
      turn: 'b' as const,
      san: 'e5',
      uci: 'e7e5',
      fenBefore: f1,
      fenAfter: f0,
      evalBefore: { depth: 12, score: { type: 'cp' as const, value: 20 }, bestMove: 'e7e5', pv: ['e7e5'] },
      evalAfter: { depth: 12, score: { type: 'cp' as const, value: 25 }, bestMove: 'g1f3', pv: ['g1f3'] },
      bestMove: 'e7e5',
      bestMoveSan: 'e5',
      centipawnLoss: 5,
      winProbabilityBefore: 48,
      winProbabilityAfter: 48,
      accuracy: blackAcc,
      classification: 'excellent' as const,
      commentary: 'Strong classical response.',
      isEvaluated: true,
      phase: 'middlegame' as const,
    },
  ] : [];
  return {
    gameId,
    analyzedAt: '2026-12-16T00:00:00Z',
    engineVersion: 'Stockfish 19',
    engineId: 'stockfish-19-lite-single',
    targetDepth: 12,
    accuracyMode: 'standard',
    whiteAccuracy: whiteAcc,
    blackAccuracy: blackAcc,
    whiteAcpl: 15,
    blackAcpl: 28,
    moves,
    whiteClassifications: {
      brilliant: 0,
      great: 1,
      best: 8,
      excellent: 4,
      good: 2,
      book: 2,
      inaccuracy: 1,
      mistake: mistakesW,
      missed_win: 0,
      blunder: 1,
      forced: 0,
    },
    blackClassifications: {
      brilliant: 0,
      great: 0,
      best: 7,
      excellent: 4,
      good: 3,
      book: 2,
      inaccuracy: 2,
      mistake: mistakesB,
      missed_win: 1,
      blunder: 2,
      forced: 0,
    },
    totalPlies: 2,
  };
}

describe('Phase 9.1: Responsive Nav, 12-Axis Radar, Unified Player Stats, Duplicates & Batch Report', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('keeps single compact mobile header without duplicated Live/Stats or More menu while retaining full desktop sidebar navigation', () => {
    render(
      <MemoryRouter initialEntries={['/']}>
        <Navbar />
      </MemoryRouter>
    );

    // Desktop sidebar holds organized links (including Live, Stats, Compare, Tools, Settings)
    expect(screen.getByRole('navigation', { name: 'Primary Navigation' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /^Live$/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /^Stats$/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /^Compare$/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /^Settings$/i })).toBeInTheDocument();

    // Mobile top header stays compact with at most one secondary utility link (Tools), never duplicating Live/Stats/More
    const mobileHeader = screen.getByTestId('mobile-top-header');
    expect(mobileHeader).not.toHaveTextContent(/\bLive\b/);
    expect(mobileHeader).not.toHaveTextContent(/\bStats\b/);
    expect(screen.queryByRole('button', { name: /More navigation pages/i })).not.toBeInTheDocument();
    expect(mobileHeader.querySelector('a[href="/tools"]')).toBeTruthy();
  });

  it('computes 12-axis radar dimensions, supports 6/8/10/12-axis presets, and shows unavailable state when sparse', () => {
    const g: GameMetadata = {
      id: 'rad12_g1',
      platform: 'pgn_upload',
      white: 'Alpha',
      black: 'Beta',
      result: '1-0',
      date: '2026.12.16',
      timeClass: 'classical',
      pgn: '1. e4 e5 1-0',
      plyCount: 2,
    };
    const res = makeAnalyzedResult('rad12_g1');
    const summary = PlayerSummaryService.buildSummary(g, res);
    const singleRadar = RadarMetricsService.computeSingleGameRadar(summary.whitePerformance, summary);
    expect(singleRadar.length).toBe(12);
    expect(singleRadar.map((d) => d.key)).toContain('middlegame');
    expect(singleRadar.map((d) => d.key)).toContain('mistake_avoidance');

    render(
      <RadarChart
        title="Sparse Radar Check"
        scopeLabel="Single-Game Scope"
        methodologyLabel="Standard"
        versionLabel="Depth 12"
        primaryName="Alpha"
        primaryMetrics={singleRadar}
      />
    );

    // Sparse game (< 3 valid dimensions) must show explanatory unavailable notice instead of fabricating a polygon
    expect(screen.getByText(/Insufficient evaluated dimensions/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Controls/i }));
    fireEvent.click(screen.getByRole('button', { name: '6-Axis' }));
    expect(screen.getByText(/Axis Layout \(Requested: 6/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '12-Axis' }));
    expect(screen.getByText(/Axis Layout \(Requested: 12/i)).toBeInTheDocument();
  });

  it('unifies PlayerPage summary-only statistics without null mistakes or zero win-rate bugs and auto-refreshes on DB change', async () => {
    const makeSummary = (idx: number, result: GameMetadata['result']) => {
      const g: GameMetadata = {
        id: `sum_hari_${idx}`,
        platform: 'chesscom',
        white: idx % 2 === 0 ? 'hariacharyakhatri' : 'Opponent',
        black: idx % 2 === 0 ? 'Opponent' : 'hariacharyakhatri',
        result,
        date: `2026.12.${String((idx % 28) + 1).padStart(2, '0')}`,
        timeClass: 'blitz',
        pgn: '1. e4 e5',
        plyCount: 40,
      };
      const res = makeAnalyzedResult(g.id, 84, 84.5, 2, 2, false);
      return PlayerSummaryService.buildSummary(g, res, 'summary_only', false, false);
    };

    // 4 wins, 2 losses, 1 ongoing ('*') in summary_only mode (zero raw games!)
    const summaries = [
      makeSummary(1, '0-1'), // Hari black win
      makeSummary(2, '1-0'), // Hari white win
      makeSummary(3, '0-1'), // Hari black win
      makeSummary(4, '1-0'), // Hari white win
      makeSummary(5, '1-0'), // Hari black loss
      makeSummary(6, '0-1'), // Hari white loss
      makeSummary(7, '*'),   // Ongoing — MUST NOT count as a draw
    ];

    const identity: PlayerIdentity = {
      playerId: 'chesscom:hariacharyakhatri',
      canonicalKey: 'chesscom:hariacharyakhatri',
      platform: 'chesscom',
      username: 'hariacharyakhatri',
      usernameHistory: [],
      firstRecordedAt: '2026-01-01T00:00:00Z',
      followed: false,
      bookmarked: false,
      linkedPlayerIds: [],
      importedGameCount: 7,
      analysedGameCount: 7,
      currentRatings: {},
    };

    vi.spyOn(storageService, 'migrateExistingResultsToSummaries').mockResolvedValue({ migratedCount: 0 });
    vi.spyOn(storageService, 'getAllGames').mockResolvedValue([]);
    vi.spyOn(storageService, 'getAllAnalysisResults').mockResolvedValue([]);
    const sumSpy = vi.spyOn(storageService, 'getAllGameSummaries').mockResolvedValue(summaries);
    vi.spyOn(storageService, 'getAllSessions').mockResolvedValue([]);
    vi.spyOn(storageService, 'getAllPlayerIdentities').mockResolvedValue([identity]);
    vi.spyOn(storageService, 'getRatingSnapshotsByPlayer').mockResolvedValue([]);

    render(
      <MemoryRouter initialEntries={['/player?username=hariacharyakhatri&tab=overview']}>
        <PlayerPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      // 4 / 6 completed = 66.7%, ongoing game excluded from draws
      expect(screen.getByText('66.7%')).toBeInTheDocument();
    });
    expect(screen.getByText(/Mistakes: 2 \/ game/i)).toBeInTheDocument();
    expect(screen.queryByText(/null/i)).not.toBeInTheDocument();
    expect(screen.getByText(/6 completed \(4W \+ 0D \+ 2L\) • 1 ongoing/i)).toBeInTheDocument();

    // Auto-refresh subscription triggers reload after new analysis save
    const callsBefore = sumSpy.mock.calls.length;
    await act(async () => {
      storageService.emitChange('analysis_saved', { gameId: 'new_game_1' });
      await new Promise((r) => setTimeout(r, 320));
    });
    expect(sumSpy.mock.calls.length).toBeGreaterThan(callsBefore);
  });

  it('suggests potential duplicate profiles (Gukesh D vs Gukesh, Dommaraju) without auto-merging and previews merge counts safely', () => {
    const gukeshShort: PlayerIdentity = {
      playerId: 'pgn_upload:gukesh_d',
      canonicalKey: 'pgn_upload:gukesh_d',
      platform: 'pgn_upload',
      username: 'Gukesh D',
      usernameHistory: [],
      firstRecordedAt: '2026-12-01T00:00:00Z',
      linkedPlayerIds: [],
      importedGameCount: 1,
      analysedGameCount: 1,
      currentRatings: {},
    };
    const gukeshFull: PlayerIdentity = {
      playerId: 'pgn_upload:gukesh,_dommaraju',
      canonicalKey: 'pgn_upload:gukesh,_dommaraju',
      platform: 'pgn_upload',
      username: 'Gukesh, Dommaraju',
      usernameHistory: [],
      firstRecordedAt: '2026-12-02T00:00:00Z',
      linkedPlayerIds: [],
      importedGameCount: 13,
      analysedGameCount: 13,
      currentRatings: {},
    };
    const sindarov: PlayerIdentity = {
      playerId: 'pgn_upload:sindarov,_javokhir',
      canonicalKey: 'pgn_upload:sindarov,_javokhir',
      platform: 'pgn_upload',
      username: 'Sindarov, Javokhir',
      usernameHistory: [],
      firstRecordedAt: '2026-12-02T00:00:00Z',
      linkedPlayerIds: [],
      importedGameCount: 13,
      analysedGameCount: 13,
      currentRatings: {},
    };

    const suggestions = PlayerIdentityService.suggestPossibleDuplicates([gukeshShort, gukeshFull, sindarov]);
    expect(suggestions.length).toBe(1);
    expect(suggestions[0].primary.username).toBe('Gukesh, Dommaraju');
    expect(suggestions[0].duplicate.username).toBe('Gukesh D');

    const g0: GameMetadata = {
      id: 'wcc_extra',
      platform: 'pgn_upload',
      white: 'Gukesh D',
      black: 'Sindarov, Javokhir',
      result: '1/2-1/2',
      date: '2026.12.01',
      timeClass: 'classical',
      pgn: '1. d4 d5 1/2-1/2',
      plyCount: 2,
    };
    const g1: GameMetadata = {
      id: 'wcc_g1',
      platform: 'pgn_upload',
      white: 'Gukesh, Dommaraju',
      black: 'Sindarov, Javokhir',
      result: '1-0',
      date: '2026.12.02',
      timeClass: 'classical',
      pgn: '1. e4 e5 1-0',
      plyCount: 2,
    };
    const s0 = PlayerSummaryService.buildSummary(g0, makeAnalyzedResult('wcc_extra'));
    const s1 = PlayerSummaryService.buildSummary(g1, makeAnalyzedResult('wcc_g1'));
    const preview = PlayerIdentityService.previewMergeIdentities(gukeshFull, gukeshShort, [g0, g1], [s0, s1]);
    expect(preview.combinedImportedCount).toBe(2);
    expect(preview.combinedAnalysedCount).toBe(2);
    expect(preview.aliasesToAdd).toContain('Gukesh D');
  });

  it('does not falsely infer game[0].white as owner of a 13-game 2-player batch and renders BatchReportDashboard with independent columns', async () => {
    const games: GameMetadata[] = Array.from({ length: 13 }, (_, idx) => ({
      id: `wcc_2026_${idx + 1}`,
      platform: 'pgn_upload',
      event: 'World Chess Championship 2026',
      white: idx % 2 === 0 ? 'Gukesh, Dommaraju' : 'Sindarov, Javokhir',
      black: idx % 2 === 0 ? 'Sindarov, Javokhir' : 'Gukesh, Dommaraju',
      result: idx === 0 ? '1-0' : idx === 12 ? '0-1' : '1/2-1/2',
      date: `2026.12.${String(idx + 1).padStart(2, '0')}`,
      timeClass: 'classical',
      timeControlDisplay: 'Classical — 90+30',
      pgn: '1. e4 e5',
      plyCount: 40,
    }));

    vi.spyOn(storageService, 'saveSession').mockResolvedValue();
    const mgr = new SessionManager();
    const session = await mgr.createSession(games, DEFAULT_SETTINGS, 'WCC 2026 (13 games)');
    // Both players appear in all 13 games -> session.player MUST remain undefined!
    expect(session.player).toBeUndefined();

    // Populate completed results
    games.forEach((g) => {
      session.completedGameIds.push(g.id);
      session.completedResults[g.id] = makeAnalyzedResult(g.id, 95, 93, 0, 1);
      session.gameAccuracies[g.id] = 94;
    });
    session.status = 'completed';

    // Confirm tournament filter gives exact 13 unique games for both players
    const gukeshCareer = PlayerCareerService.computeCareerAggregate('Gukesh, Dommaraju', [], games, {
      event: 'World Chess Championship 2026',
    });
    const sindarovCareer = PlayerCareerService.computeCareerAggregate('Sindarov, Javokhir', [], games, {
      event: 'World Chess Championship 2026',
    });
    expect(gukeshCareer.totalImportedGames).toBe(13);
    expect(sindarovCareer.totalImportedGames).toBe(13);

    render(
      <MemoryRouter>
        <BatchReportDashboard session={session} />
      </MemoryRouter>
    );

    expect(
      screen.getByText(/Tournament Match Report: Gukesh, Dommaraju vs Sindarov, Javokhir/i)
    ).toBeInTheDocument();
    expect(screen.getByText('13/13 Completed')).toBeInTheDocument();
    expect(screen.getByText('White Acc')).toBeInTheDocument();
    expect(screen.getByText('Black Acc')).toBeInTheDocument();
    expect(screen.getByText('W / B ACPL')).toBeInTheDocument();
    expect(
      screen.getByRole('img', { name: /Gukesh, Dommaraju vs Sindarov, Javokhir — Batch Match Skill Radar radar chart/i })
    ).toBeInTheDocument();
  });

  it('recomputes BatchReportDashboard counts immediately when SessionManager completes games 1 and 2 sequentially', async () => {
    const games: GameMetadata[] = [
      {
        id: 'seq_1',
        platform: 'pgn_upload',
        white: 'Alpha',
        black: 'Beta',
        result: '1/2-1/2',
        date: '2026.12.15',
        timeClass: 'classical',
        pgn: '1. e4 e5 1/2-1/2',
        plyCount: 2,
      },
      {
        id: 'seq_2',
        platform: 'pgn_upload',
        white: 'Beta',
        black: 'Alpha',
        result: '1-0',
        date: '2026.12.16',
        timeClass: 'classical',
        pgn: '1. d4 d5 1-0',
        plyCount: 2,
      },
    ];

    vi.spyOn(storageService, 'saveSession').mockResolvedValue();
    const mgr = new SessionManager();
    const session = await mgr.createSession(games, DEFAULT_SETTINGS, 'Sequential Batch');

    let latestSnapshot = { ...session };
    const unsub = mgr.subscribe(session.id, (s) => {
      latestSnapshot = s;
    });

    (mgr as any).recordGameCompletion(session, games[0], makeAnalyzedResult('seq_1', 90, 91));
    (mgr as any).notify(session.id);

    const { rerender } = render(
      <MemoryRouter>
        <BatchReportDashboard session={latestSnapshot} />
      </MemoryRouter>
    );
    expect(screen.getByText('1/2 Completed')).toBeInTheDocument();

    (mgr as any).recordGameCompletion(session, games[1], makeAnalyzedResult('seq_2', 95, 96));
    (mgr as any).notify(session.id);

    rerender(
      <MemoryRouter>
        <BatchReportDashboard session={latestSnapshot} />
      </MemoryRouter>
    );
    expect(screen.getByText('2/2 Completed')).toBeInTheDocument();
    expect(screen.getByText('2 / 2 Analysed')).toBeInTheDocument();
    unsub();
  });
});
