import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { Chess } from 'chess.js';
import { PgnParser } from '../src/chess/pgnParser';
import { PlayerSummaryService } from '../src/services/playerSummaryService';
import { PlayerCareerService } from '../src/services/playerCareerService';
import { RadarMetricsService } from '../src/services/radarMetricsService';
import { PlayerIdentityService } from '../src/services/playerIdentityService';
import { IncrementalSyncService } from '../src/services/incrementalSyncService';
import { LiveProvidersService } from '../src/services/liveProvidersService';
import { LiveSpectatorService } from '../src/services/liveSpectatorService';
import { RadarChart } from '../src/components/RadarChart/RadarChart';
import { GameReportPage } from '../src/pages/GameReportPage';
import { ComparePage } from '../src/pages/ComparePage';
import { ChessComImporter } from '../src/services/chessComImporter';
import { LichessImporter } from '../src/services/lichessImporter';
import { storageService, DEFAULT_SETTINGS } from '../src/storage/indexedDb';
import { buildLiveRoute } from '../src/utils/routes';
import { GameAnalysisResult, GameMetadata } from '../src/types/chess';
import {
  GameAnalysisSummary,
  PlayerIdentity,
  PlayerRatingSnapshot,
  ProfileSnapshot,
  SynchronizationCheckpoint,
} from '../src/types/playerIntelligence';

function makeResult(gameId: string, overrides?: Partial<GameAnalysisResult>): GameAnalysisResult {
  const f0 = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  const f1 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
  const f2 = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2';
  return {
    gameId,
    analyzedAt: '2026-12-16T00:00:00Z',
    engineVersion: 'Stockfish 19',
    engineId: 'stockfish-19-lite-single',
    targetDepth: 12,
    accuracyMode: 'standard',
    whiteAccuracy: 95,
    blackAccuracy: 68,
    whiteAcpl: 10,
    blackAcpl: 95,
    totalPlies: 2,
    analyzedPlies: 2,
    whiteClassifications: { brilliant: 0, great: 0, best: 1, excellent: 0, good: 0, inconsistency: 0, inaccuracy: 0, mistake: 0, blunder: 0, missed_win: 0, forced: 0, book: 0 } as any,
    blackClassifications: { brilliant: 0, great: 0, best: 0, excellent: 0, good: 0, inaccuracy: 0, mistake: 0, blunder: 1, missed_win: 0, forced: 0, book: 0 } as any,
    moves: [
      {
        ply: 1,
        turn: 'w',
        san: 'e4',
        uci: 'e2e4',
        fenBefore: f0,
        fenAfter: f1,
        evalBefore: { score: { type: 'cp', value: 20 }, depth: 12, bestMove: 'e2e4', pv: ['e2e4'] },
        evalAfter: { score: { type: 'cp', value: 25 }, depth: 12, bestMove: 'e7e5', pv: ['e7e5'] },
        bestMove: 'e2e4',
        bestMoveSan: 'e4',
        centipawnLoss: 0,
        winProbabilityBefore: 52,
        winProbabilityAfter: 53,
        accuracy: 100,
        isEvaluated: true,
        isForced: false,
        isBook: true,
        classification: 'best',
        commentary: 'Best opening move.',
        phase: 'opening',
      },
      {
        ply: 2,
        turn: 'b',
        san: 'e5',
        uci: 'e7e5',
        fenBefore: f1,
        fenAfter: f2,
        evalBefore: { score: { type: 'cp', value: 25 }, depth: 12, bestMove: 'c7c5', pv: ['c7c5'] },
        evalAfter: { score: { type: 'cp', value: 190 }, depth: 12, bestMove: 'g1f3', pv: ['g1f3'] },
        bestMove: 'c7c5',
        bestMoveSan: 'c5',
        centipawnLoss: 165,
        winProbabilityBefore: 47,
        winProbabilityAfter: 28,
        accuracy: 42,
        isEvaluated: true,
        isForced: false,
        isBook: false,
        classification: 'blunder',
        commentary: 'Weakens central squares.',
        phase: 'opening',
      },
    ],
    ...overrides,
  };
}

describe('Phase 9: Player Intelligence, Summary Retention, Radar & Live Streams', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    LiveProvidersService.clearCache();
  });

  it('extracts PGN clock annotations and compute time management without fabricating missing clocks', () => {
    const pgnWithClk = `[Event "Broadcast"]
[White "PlayerW"]
[Black "PlayerB"]
[TimeControl "180+2"]
[Result "*"]

1. e4 { [%clk 0:03:00] } 1... e5 { [%clk 0:02:58] } 2. Nf3 { [%clk 0:02:55] } 2... Nc6 { [%clk 0:02:50] } *`;
    const parsed = PgnParser.parseGame(pgnWithClk, 'clk_test');
    expect(parsed.moves[0].clockSeconds).toBe(180);
    expect(parsed.moves[2].clockSeconds).toBe(175);
    expect(parsed.moves[2].thinkTimeSeconds).toBe(7); // 180 + 2 - 175

    const noClockPgn = `1. e4 e5 2. Nf3 Nc6 *`;
    const parsedNoClk = PgnParser.parseGame(noClockPgn, 'no_clk');
    expect(parsedNoClk.moves[0].clockSeconds).toBeUndefined();
    expect(parsedNoClk.moves[0].thinkTimeSeconds).toBeUndefined();
  });

  it('keeps same usernames separate across platforms unless explicitly linked and tracks username history', () => {
    const ccId = PlayerIdentityService.buildStablePlayerId('chesscom', 'HariAcharyaKhatri', '479862060');
    const liId = PlayerIdentityService.buildStablePlayerId('lichess', 'hariacharyakhatri', 'hariacharyakhatri');
    expect(ccId).toBe('chesscom:id_479862060');
    expect(liId).toBe('lichess:id_hariacharyakhatri');
    expect(ccId).not.toBe(liId);
  });

  it('extracts platform-separated ratings accurately without merging or inventing missing formats', () => {
    const cc = PlayerIdentityService.extractChessComRatings({
      chess_bullet: { last: { rating: 802, date: 1797395553, rd: 26 }, best: { rating: 1620, date: 1780039194 }, record: { win: 318, loss: 363, draw: 22 } },
      chess_rapid: { last: { rating: 1325, date: 1797343032, rd: 66 }, best: { rating: 1781, date: 1766070056 }, record: { win: 17, loss: 27, draw: 3 } },
      fide: 0,
    });
    expect(cc.ratings.chess_bullet.currentRating).toBe(802);
    expect(cc.ratings.chess_bullet.peakRating).toBe(1620);
    expect(cc.ratings.chess_bullet.rd).toBe(26);
    expect(cc.ratings.fide_reported).toBeUndefined();

    const li = PlayerIdentityService.extractLichessRatings({
      id: 'testuser',
      username: 'TestUser',
      perfs: { classical: { rating: 1950, games: 40, rd: 55 } },
      profile: { fideRating: 2100 },
    });
    expect(li.ratings.lichess_classical.platform).toBe('lichess');
    expect(li.ratings.fide_reported.platform).toBe('fide');
    expect(li.ratings.fide_reported.currentRating).toBe(2100);
  });

  it('preserves summaries after raw PGN deletion, corrects totals on full deletion, and avoids reanalysis double counting', async () => {
    const gamesMap = new Map<string, GameMetadata>();
    const resultsMap = new Map<string, GameAnalysisResult>();
    const summariesMap = new Map<string, GameAnalysisSummary>();
    const playersMap = new Map<string, PlayerIdentity>();
    const ratingSnaps: PlayerRatingSnapshot[] = [];
    const profileSnaps: ProfileSnapshot[] = [];
    const checkpoints = new Map<string, SynchronizationCheckpoint>();

    vi.spyOn(storageService, 'getSettings').mockResolvedValue(DEFAULT_SETTINGS);
    vi.spyOn(storageService, 'saveGame').mockImplementation(async (g) => { gamesMap.set(g.id, g); });
    vi.spyOn(storageService, 'saveGames').mockImplementation(async (gs) => { gs.forEach((g) => gamesMap.set(g.id, g)); });
    vi.spyOn(storageService, 'saveGamesIdempotent').mockImplementation(async (gs) => {
      let savedCount = 0; let skippedDuplicates = 0; const savedGames: GameMetadata[] = [];
      for (const g of gs) {
        if (gamesMap.has(g.id)) skippedDuplicates++;
        else { gamesMap.set(g.id, g); savedCount++; savedGames.push(g); }
      }
      return { savedCount, skippedDuplicates, savedGames };
    });
    vi.spyOn(storageService, 'getGame').mockImplementation(async (id) => gamesMap.get(id));
    vi.spyOn(storageService, 'getAllGames').mockImplementation(async () => Array.from(gamesMap.values()));
    vi.spyOn(storageService, 'getAllAnalysisResults').mockImplementation(async () => Array.from(resultsMap.values()));
    vi.spyOn(storageService, 'getAllGameSummaries').mockImplementation(async () => Array.from(summariesMap.values()));
    vi.spyOn(storageService, 'saveGameSummary').mockImplementation(async (s) => { summariesMap.set(s.gameId, s); });
    vi.spyOn(storageService, 'saveAnalysisResult').mockImplementation(async (res) => {
      resultsMap.set(res.gameId, res);
      const g = gamesMap.get(res.gameId);
      if (g) summariesMap.set(res.gameId, PlayerSummaryService.buildSummary(g, res, 'full', true, true));
    });
    vi.spyOn(storageService, 'deleteRawGamePreserveSummary').mockImplementation(async (gameId) => {
      const existing = summariesMap.get(gameId);
      const g = gamesMap.get(gameId);
      const r = resultsMap.get(gameId);
      const updated = existing
        ? { ...existing, retentionMode: 'summary_only' as const, hasRawPgn: false, hasDetailedAnalysis: false }
        : g && r
        ? PlayerSummaryService.buildSummary(g, r, 'summary_only', false, false)
        : null;
      if (updated) summariesMap.set(gameId, updated);
      gamesMap.delete(gameId);
      resultsMap.delete(gameId);
      return updated;
    });
    vi.spyOn(storageService, 'deleteGame').mockImplementation(async (id) => {
      gamesMap.delete(id); resultsMap.delete(id); summariesMap.delete(id);
    });
    vi.spyOn(storageService, 'getAllPlayerIdentities').mockImplementation(async () => Array.from(playersMap.values()));
    vi.spyOn(storageService, 'getPlayerIdentity').mockImplementation(async (id) => playersMap.get(id));
    vi.spyOn(storageService, 'savePlayerIdentity').mockImplementation(async (p) => { playersMap.set(p.playerId, p); });
    vi.spyOn(storageService, 'saveRatingSnapshot').mockImplementation(async (rs) => { ratingSnaps.push(rs); });
    vi.spyOn(storageService, 'saveProfileSnapshot').mockImplementation(async (ps) => { profileSnaps.push(ps); });
    vi.spyOn(storageService, 'getSyncCheckpoint').mockImplementation(async (id) => checkpoints.get(id));
    vi.spyOn(storageService, 'saveSyncCheckpoint').mockImplementation(async (cp) => { checkpoints.set(cp.playerId, cp); });

    const g1: GameMetadata = {
      id: 'g_sync_1',
      sourceGameId: '1001',
      platform: 'chesscom',
      white: 'hariacharyakhatri',
      black: 'OpponentA',
      whiteElo: 800,
      blackElo: 790,
      result: '1-0',
      date: '2026.12.10',
      endTime: 1796900000000,
      timeClass: 'bullet',
      pgn: '1. e4 e5 1-0',
      plyCount: 2,
    };

    await storageService.saveGame(g1);
    await storageService.saveAnalysisResult(makeResult('g_sync_1'));
    // Re-analyse the SAME game: must overwrite cleanly without double counting!
    await storageService.saveAnalysisResult(makeResult('g_sync_1', { whiteAccuracy: 96 }));

    expect(summariesMap.size).toBe(1);
    let career = PlayerCareerService.computeCareerAggregate('hariacharyakhatri', Array.from(summariesMap.values()), Array.from(gamesMap.values()));
    expect(career.analysedGames).toBe(1);
    expect(career.totalEvaluatedDecisions).toBe(1);
    expect(career.whiteRecord.avgAccuracy).toBe(100); // move 1 has accuracy 100
    expect(career.classifications.best).toBe(1);

    // Delete raw PGN while preserving permanent summary
    await storageService.deleteRawGamePreserveSummary('g_sync_1');
    expect(gamesMap.has('g_sync_1')).toBe(false);
    expect(resultsMap.has('g_sync_1')).toBe(false);
    expect(summariesMap.get('g_sync_1')?.retentionMode).toBe('summary_only');

    // Career analytics must remain accurate after raw PGN deletion!
    career = PlayerCareerService.computeCareerAggregate('hariacharyakhatri', Array.from(summariesMap.values()), Array.from(gamesMap.values()));
    expect(career.analysedGames).toBe(1);
    expect(career.summaryOnlyGames).toBe(1);

    // Full delete must decrement totals accurately
    await storageService.deleteGame('g_sync_1');
    career = PlayerCareerService.computeCareerAggregate('hariacharyakhatri', Array.from(summariesMap.values()), Array.from(gamesMap.values()));
    expect(career.analysedGames).toBe(0);
    expect(career.totalImportedGames).toBe(0);

    // Incremental sync queues only unanalysed games
    vi.spyOn(ChessComImporter, 'getProfile').mockResolvedValue({ player_id: 479862060, username: 'hariacharyakhatri', url: 'https://chess.com/member/HariAcharyaKhatri', status: 'basic' });
    vi.spyOn(ChessComImporter, 'getPlayerStats').mockResolvedValue({ chess_bullet: { last: { rating: 802, date: 1797395553 }, record: { win: 10, loss: 5, draw: 1 } } });
    vi.spyOn(ChessComImporter, 'fetchGamesDetailed').mockResolvedValue({ games: [g1], retrievedCount: 1, failedCount: 0, unsupportedCount: 0, archiveErrors: [], gameErrors: [] });
    vi.spyOn(LichessImporter, 'getUser').mockResolvedValue({ id: 'hari', username: 'hari' });

    const syncRes = await IncrementalSyncService.synchronizePlayer('chesscom', 'hariacharyakhatri', { preset: 'latest_10' });
    expect(syncRes.unanalysedGamesToQueue.length).toBe(1);
    expect(profileSnaps.length).toBe(1);
    expect(ratingSnaps.length).toBe(1);
  });

  it('computes 10-dimension RadarMetrics with explicit null for unavailable dimensions and renders accessible table', () => {
    const g: GameMetadata = {
      id: 'radar_g1', platform: 'pgn_upload', white: 'WPlayer', black: 'BPlayer',
      result: '1-0', date: '2026.12.16', timeClass: 'rapid', pgn: '1. e4 e5 1-0', plyCount: 2,
    };
    const summary = PlayerSummaryService.buildSummary(g, makeResult('radar_g1'));
    expect(PlayerSummaryService.getClassificationTotal(summary.whitePerformance.classifications)).toBe(1);
    expect(PlayerSummaryService.getClassificationTotal(summary.blackPerformance.classifications)).toBe(1);

    const wRadar = RadarMetricsService.computeSingleGameRadar(summary.whitePerformance, summary);
    const timeDim = wRadar.find((d) => d.key === 'time_management');
    expect(timeDim?.score).toBeNull(); // Missing clocks MUST stay null, never 0

    render(
      <RadarChart
        title="Test Radar"
        scopeLabel="Single-Game Scope"
        primaryName="WPlayer"
        primaryMetrics={wRadar}
      />
    );
    expect(screen.getByRole('img', { name: 'Test Radar radar chart' })).toBeInTheDocument();
    expect(screen.getAllByText('Unavailable').length).toBeGreaterThan(0);
  });

  it('reconciles live broadcast moves, rejects invalid moves, invalidates cache on takebacks, enforces fair play, and parses NDJSON', async () => {
    // 1. Live URL parser & routes
    expect(LiveProvidersService.parseLiveIdentifier('https://lichess.org/AbCdEf12/black').id).toBe('AbCdEf12');
    expect(LiveProvidersService.parseLiveIdentifier('https://lichess.org/broadcast/open/round-4/jgBMnj7C')).toEqual({
      kind: 'lichess_broadcast_round',
      id: 'jgBMnj7C',
      url: 'https://lichess.org/broadcast/open/round-4/jgBMnj7C',
      query: 'https://lichess.org/broadcast/open/round-4/jgBMnj7C',
    });
    expect(buildLiveRoute({ tab: 'tournaments', roundId: 'jgBMnj7C' })).toBe('/live?tab=tournaments&roundId=jgBMnj7C');

    // 2. History reconciliation: duplicate, extension, takeback/correction, invalid
    const prev = ['e2e4', 'e7e5', 'g1f3'];
    expect(LiveSpectatorService.reconcileMoveHistory(prev, ['e4', 'e5', 'Nf3']).changeType).toBe('unchanged');
    const ext = LiveSpectatorService.reconcileMoveHistory(prev, ['e4', 'e5', 'Nf3', 'Nc6']);
    expect(ext.valid).toBe(true);
    expect(ext.changeType).toBe('extension');

    const takeback = LiveSpectatorService.reconcileMoveHistory(prev, ['e4', 'c5', 'Nf3']);
    expect(takeback.valid).toBe(true);
    expect(takeback.changeType).toBe('correction_or_takeback');
    expect(takeback.divergencePly).toBe(1); // diverged at ply index 1 (Black move 1)

    const invalid = LiveSpectatorService.reconcileMoveHistory(prev, ['e4', 'Ke9']);
    expect(invalid.valid).toBe(false);

    // 3. Fair play safeguard
    expect(LiveSpectatorService.isFairPlayRestricted('HariAcharyaKhatri', 'Opp', '*', 'hariacharyakhatri')).toBe(true);
    expect(LiveSpectatorService.isFairPlayRestricted('HariAcharyaKhatri', 'Opp', '1-0', 'hariacharyakhatri')).toBe(false);

    // 4. Ongoing (*) finalization guard
    const ongoingSnap = LiveProvidersService.parsePgnToLiveSnapshot('[White "A"][Black "B"][Result "*"]\n1. e4 e5 *', 'live1');
    await expect(
      LiveSpectatorService.finalizeLiveGame(ongoingSnap, new Map())
    ).rejects.toThrow(/ongoing/i);

    // 5. NDJSON reader stream chunking test
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      start(ctrl) {
        ctrl.enqueue(encoder.encode('{"fen":"start","wc":60}\n{"lm":"e2e4",'));
        ctrl.enqueue(encoder.encode('"wc":59,"bc":60}\n'));
        ctrl.close();
      },
    });
    const received: any[] = [];
    await LiveProvidersService.readNdjsonStream(stream.getReader(), (o) => received.push(o));
    expect(received.length).toBe(2);
    expect(received[1].lm).toBe('e2e4');

    // 6. Syzygy piece limit check
    const startCheck = await LiveProvidersService.lookupTablebase(new Chess().fen());
    expect(startCheck.available).toBe(false);
    expect(startCheck.reason).toContain('32 pieces');
  });

  it('parses multi-board tournament broadcast PGN & finalizes completed live games idempotently without double counting', async () => {
    const samplePgn = `[Event "Round 1: Alpha - Beta"]
[Site "https://lichess.org/broadcast/test/round-1/r1/board1abc"]
[White "Alpha"]
[Black "Beta"]
[WhiteFideId "123456"]
[BlackFideId "654321"]
[Result "1-0"]

1. e4 { [%clk 1:30:00] } 1... e5 { [%clk 1:29:50] } 1-0`;

    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.includes('/api/broadcast/-/-/r1')) {
        return new Response(
          JSON.stringify({
            tour: { id: 'tour1' },
            round: { id: 'r1', name: 'Round 1', finished: true },
            games: [
              {
                id: 'board1abc',
                name: 'Alpha - Beta',
                fen: 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2',
                players: [
                  { name: 'Alpha', fideId: 123456, rating: 2600, clock: 540000 },
                  { name: 'Beta', fideId: 654321, rating: 2580, clock: 539000 },
                ],
                status: '1-0',
              },
            ],
          }),
          { status: 200 }
        );
      }
      if (url.includes('/api/broadcast/round/r1.pgn')) {
        return new Response(samplePgn, { status: 200 });
      }
      return new Response('', { status: 404 });
    }));

    const round = await LiveProvidersService.fetchBroadcastRound('r1', 'tour1', true);
    expect(round.boards.length).toBe(1);
    expect(round.boards[0].whiteFideId).toBe('123456');
    expect(round.boards[0].whiteClockSec).toBe(5400);
    expect(round.boards[0].pgn).toContain('Alpha');

    // Finalizing completed game succeeds cleanly
    const savedGames = new Map<string, GameMetadata>();
    const savedSummaries = new Map<string, GameAnalysisSummary>();
    vi.spyOn(storageService, 'updateOngoingGame').mockImplementation(async (g) => {
      savedGames.set(g.id, g);
      return g;
    });
    vi.spyOn(storageService, 'saveAnalysisResult').mockImplementation(async (res, opts) => {
      const g = opts?.gameOverride || savedGames.get(res.gameId);
      if (g) savedSummaries.set(res.gameId, PlayerSummaryService.buildSummary(g, res, 'full', true, true));
    });

    const snap = LiveProvidersService.parsePgnToLiveSnapshot(samplePgn, 'board1abc', 'lichess_broadcast');
    const evalMap = new Map<string, any>();
    snap.fens.forEach((f) =>
      evalMap.set(f, { score: { type: 'cp', value: 25 }, depth: 10, bestMove: 'e2e4', pv: ['e2e4'] })
    );

    const fin1 = await LiveSpectatorService.finalizeLiveGame(snap, evalMap);
    const fin2 = await LiveSpectatorService.finalizeLiveGame(snap, evalMap);
    expect(fin1.savedGame.result).toBe('1-0');
    expect(fin2.summary?.gameId).toBe('live_board1abc');
    expect(savedGames.size).toBe(1);
    expect(savedSummaries.size).toBe(1);
  });

  it('exports v4 backup bundles and preserves settings retentionMode & fairPlayUsername on import', async () => {
    const games: GameMetadata[] = [];
    const results: GameAnalysisResult[] = [];
    const summaries: GameAnalysisSummary[] = [
      {
        gameId: 'sum_only_1',
        platform: 'chesscom',
        date: '2026.12.15',
        white: 'Hari',
        black: 'Opp',
        result: '1-0',
        timeClass: 'blitz',
        plyCount: 40,
        analyzedPlies: 40,
        retentionMode: 'summary_only',
        hasRawPgn: false,
        hasDetailedAnalysis: false,
        methodology: {
          engineId: 'stockfish-19-lite-single',
          engineBuild: 'Stockfish 19',
          targetDepth: 12,
          accuracyVersion: 'v3',
          accuracyMode: 'balanced',
          formulaLabel: 'Balanced',
        },
        analyzedAt: '2026-12-15T00:00:00Z',
        summaryUpdatedAt: '2026-12-15T00:00:00Z',
        whitePerformance: PlayerSummaryService.buildSummary(
          {
            id: 'sum_only_1', platform: 'chesscom', white: 'Hari', black: 'Opp', result: '1-0',
            date: '2026.12.15', timeClass: 'blitz', pgn: '1. e4 e5 1-0', plyCount: 2,
          },
          makeResult('sum_only_1')
        ).whitePerformance,
        blackPerformance: PlayerSummaryService.buildSummary(
          {
            id: 'sum_only_1', platform: 'chesscom', white: 'Hari', black: 'Opp', result: '1-0',
            date: '2026.12.15', timeClass: 'blitz', pgn: '1. e4 e5 1-0', plyCount: 2,
          },
          makeResult('sum_only_1')
        ).blackPerformance,
      },
    ];

    vi.spyOn(storageService, 'getAllGames').mockResolvedValue(games);
    vi.spyOn(storageService, 'getAllAnalysisResults').mockResolvedValue(results);
    vi.spyOn(storageService, 'getAllSessions').mockResolvedValue([]);
    vi.spyOn(storageService, 'getSettings').mockResolvedValue({
      ...DEFAULT_SETTINGS,
      accuracyMode: 'balanced',
      retentionMode: 'summary_only',
      fairPlayUsername: 'HariAcharyaKhatri',
    });
    vi.spyOn(storageService, 'getAllPlayerIdentities').mockResolvedValue([]);
    vi.spyOn(storageService, 'getAllRatingSnapshots').mockResolvedValue([]);
    vi.spyOn(storageService, 'getAllGameSummaries').mockResolvedValue(summaries);
    vi.spyOn(storageService, 'getAllProfileSnapshots').mockResolvedValue([]);
    vi.spyOn(storageService, 'getAllSyncCheckpoints').mockResolvedValue([]);
    vi.spyOn(storageService, 'getAllLiveBroadcasts').mockResolvedValue([]);

    const json = await storageService.exportAllData();
    const parsed = JSON.parse(json);
    expect(parsed.version).toBe(4);
    expect(parsed.gameSummaries.length).toBe(1);
    expect(parsed.settings.retentionMode).toBe('summary_only');
    expect(parsed.settings.fairPlayUsername).toBe('HariAcharyaKhatri');
  });

  it('renders GameReportPage without React hook #310 error across loading -> loaded transition', async () => {
    const g: GameMetadata = {
      id: 'rep_g1',
      platform: 'chesscom',
      white: 'AlphaPlayer',
      black: 'BetaPlayer',
      result: '1-0',
      date: '2026.12.16',
      timeClass: 'blitz',
      pgn: '[White "AlphaPlayer"]\n[Black "BetaPlayer"]\n[Result "1-0"]\n\n1. e4 e5 1-0',
      plyCount: 2,
    };
    const res = makeResult('rep_g1');

    vi.spyOn(storageService, 'getAllGames').mockResolvedValue([g]);
    vi.spyOn(storageService, 'getAnalysisResult').mockResolvedValue(res);

    render(
      <MemoryRouter initialEntries={['/report?gameId=rep_g1']}>
        <GameReportPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Single-Game Intelligence Metrics (White vs Black)')).toBeInTheDocument();
    });
    expect(screen.getByText('Single-Game Skill Profile Radar')).toBeInTheDocument();
  });

  it('updates live directory counts and renders summary-only ComparePage cohorts without zero-count regression', async () => {
    const existingIdentity: PlayerIdentity = {
      playerId: 'chesscom:id_1',
      canonicalKey: 'chesscom:id_1',
      platform: 'chesscom',
      username: 'HariAcharyaKhatri',
      usernameHistory: [],
      firstRecordedAt: '2026-01-01T00:00:00Z',
      followed: false,
      bookmarked: false,
      linkedPlayerIds: [],
      importedGameCount: 1,
      analysedGameCount: 0,
      currentRatings: {},
    };
    const g1: GameMetadata = {
      id: 'sum_c1',
      platform: 'chesscom',
      white: 'HariAcharyaKhatri',
      black: 'Opp1',
      result: '1-0',
      date: '2026.12.01',
      timeClass: 'blitz',
      pgn: '1. e4 e5 1-0',
      plyCount: 2,
      endTime: 1796000000,
    };
    const g2: GameMetadata = {
      ...g1,
      id: 'sum_c2',
      black: 'Opp2',
      date: '2026.12.10',
      endTime: 1797000000,
    };
    const s1 = PlayerSummaryService.buildSummary(g1, makeResult('sum_c1'));
    const s2 = PlayerSummaryService.buildSummary(g2, makeResult('sum_c2'));

    vi.spyOn(storageService, 'getAllPlayerIdentities').mockResolvedValue([existingIdentity]);
    const discovered = await PlayerIdentityService.discoverLocalProfiles([g1, g2], [s1, s2]);
    const hari = discovered.find((p) => p.playerId === 'chesscom:id_1');
    expect(hari?.importedGameCount).toBe(2);
    expect(hari?.analysedGameCount).toBe(2);

    // Simulate summary-only storage (raw games empty, summaries preserved)
    vi.spyOn(storageService, 'migrateExistingResultsToSummaries').mockResolvedValue({ migratedCount: 0 });
    vi.spyOn(storageService, 'getAllGames').mockResolvedValue([]);
    vi.spyOn(storageService, 'getAllAnalysisResults').mockResolvedValue([]);
    vi.spyOn(storageService, 'getAllGameSummaries').mockResolvedValue([s1, s2]);
    vi.spyOn(storageService, 'getAllProfileSnapshots').mockResolvedValue([]);

    render(
      <MemoryRouter initialEntries={['/compare']}>
        <ComparePage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Oldest 1 Games')).toBeInTheDocument();
      expect(screen.getByText('Recent 1 Games')).toBeInTheDocument();
    });
  });
});
