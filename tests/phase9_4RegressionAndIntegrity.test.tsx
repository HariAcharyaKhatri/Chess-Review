import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { AccuracyService } from '../src/chess/accuracy';
import * as accuracyCore from '../src/chess/accuracyCore.mjs';
import { ClassificationService } from '../src/chess/classification';
import { PgnParser } from '../src/chess/pgnParser';
import { PositionService } from '../src/chess/positionService';
import { PlayerSummaryService } from '../src/services/playerSummaryService';
import { PlayerCareerService } from '../src/services/playerCareerService';
import { RadarMetricsService } from '../src/services/radarMetricsService';
import { SkillAssessmentService } from '../src/services/skillAssessmentService';
import { OpponentPreparationService } from '../src/services/opponentPreparationService';
import { LiveProvidersService } from '../src/services/liveProvidersService';
import { GameReportPage } from '../src/pages/GameReportPage';
import { storageService } from '../src/storage/indexedDb';
import { GameAnalysisResult, GameMetadata } from '../src/types/chess';
import { GameAnalysisSummary, PlayerIdentity } from '../src/types/playerIntelligence';

function makeResult(gameId: string, overrides?: Partial<GameAnalysisResult>): GameAnalysisResult {
  const f0 = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  const f1 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
  const f2 = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2';
  return {
    gameId,
    analyzedAt: '2026-12-15T10:00:00Z',
    engineVersion: 'Stockfish 19 NNUE',
    engineId: 'stockfish-19-lite-single',
    targetDepth: 12,
    accuracyMode: 'balanced',
    whiteAccuracy: 91.2,
    blackAccuracy: 88.4,
    whiteAcpl: 18,
    blackAcpl: 26,
    totalPlies: 2,
    whiteClassifications: {
      brilliant: 0, great: 0, best: 1, excellent: 0, good: 0,
      book: 0, inaccuracy: 0, mistake: 0, blunder: 0, missed_win: 0, forced: 0, unevaluated: 0,
    },
    blackClassifications: {
      brilliant: 0, great: 0, best: 0, excellent: 1, good: 0,
      book: 0, inaccuracy: 0, mistake: 0, blunder: 0, missed_win: 0, forced: 0, unevaluated: 0,
    },
    moves: [
      {
        ply: 1, turn: 'w', san: 'e4', uci: 'e2e4',
        fenBefore: f0, fenAfter: f1,
        evalBefore: { depth: 12, bestMove: 'e2e4', score: { type: 'cp', value: 25 }, pv: ['e2e4'] },
        evalAfter: { depth: 12, bestMove: 'e7e5', score: { type: 'cp', value: 25 }, pv: ['e7e5'] },
        bestMove: 'e2e4', bestMoveSan: 'e4', centipawnLoss: 0,
        winProbabilityBefore: 52.3, winProbabilityAfter: 52.3,
        accuracy: 100, isEvaluated: true, classification: 'best', commentary: 'Best', phase: 'opening',
      },
      {
        ply: 2, turn: 'b', san: 'e5', uci: 'e7e5',
        fenBefore: f1, fenAfter: f2,
        evalBefore: { depth: 12, bestMove: 'e7e5', score: { type: 'cp', value: 25 }, pv: ['e7e5'] },
        evalAfter: { depth: 12, bestMove: 'g1f3', score: { type: 'cp', value: 45 }, pv: ['g1f3'] },
        bestMove: 'e7e5', bestMoveSan: 'e5', centipawnLoss: 20,
        winProbabilityBefore: 47.7, winProbabilityAfter: 45.8,
        accuracy: 89.2, isEvaluated: true, classification: 'good', commentary: 'Good', phase: 'opening',
      },
      {
        ply: 3, turn: 'w', san: 'Nf3', uci: 'g1f3',
        fenBefore: f2, fenAfter: f2,
        evalBefore: { depth: 12, bestMove: 'g1f3', score: { type: 'cp', value: 45 }, pv: ['g1f3'] },
        evalAfter: { depth: 12, bestMove: 'b8c6', score: { type: 'cp', value: 30 }, pv: ['b8c6'] },
        bestMove: 'g1f3', bestMoveSan: 'Nf3', centipawnLoss: 15,
        winProbabilityBefore: 54.2, winProbabilityAfter: 52.8,
        accuracy: 91.5, isEvaluated: true, classification: 'excellent', commentary: 'Excellent', phase: 'opening',
      },
      {
        ply: 4, turn: 'w', san: 'Bc4', uci: 'f1c4',
        fenBefore: f2, fenAfter: f2,
        evalBefore: { depth: 12, bestMove: 'f1b5', score: { type: 'cp', value: 35 }, pv: ['f1b5'] },
        evalAfter: { depth: 12, bestMove: 'g8f6', score: { type: 'cp', value: -55 }, pv: ['g8f6'] },
        bestMove: 'f1b5', bestMoveSan: 'Bb5', centipawnLoss: 90,
        winProbabilityBefore: 53.2, winProbabilityAfter: 44.9,
        accuracy: 71.0, isEvaluated: true, classification: 'inaccuracy', commentary: 'Inaccuracy', phase: 'middlegame',
      },
    ],
    ...overrides,
  };
}

describe('Phase 9.4: Regression, Security, Scale & Database Integrity Tests', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('maintains 100% parity between AccuracyService and pure isomorphic accuracyCore.mjs', () => {
    const accs = [100, 92.4, 68.5, 45.2, 98.0];
    const cpls = [0, 12, 58, 120, 4];
    const wps = [52, 54, 60, 50, 48];

    expect(AccuracyService.calculateBalancedAggregateMetrics(accs, cpls, wps)).toEqual(
      accuracyCore.calculateBalancedAggregateMetrics(accs, cpls, wps)
    );
    expect(AccuracyService.calculatePerformanceRating(86.4, 34, 2100)).toBe(
      accuracyCore.calculatePerformanceRating(86.4, 34, 2100)
    );
    expect(AccuracyService.getAccuracyVersion('balanced')).toBe(accuracyCore.getAccuracyVersion('balanced'));
  });

  it('fixes ClassificationService Black/White perspective bugs, crushing sacrifice guard, and unevaluated badge fallback', () => {
    // 1. Black delivers mate via sacrifice -> Brilliant (previously failed evalAfter.value > 0!)
    const blackBrilliant = ClassificationService.classifyMove({
      san: 'Nxf2+', uci: 'g4f2', bestMove: 'g4f2', turn: 'b',
      evalBefore: { type: 'cp', value: -220 },
      evalAfter: { type: 'mate', value: -3 },
      centipawnLoss: 0, winProbBefore: 69, winProbAfter: 100,
      legalMoveCount: 25, ply: 28, isCapture: true, isSacrifice: true,
    });
    expect(blackBrilliant.classification).toBe('brilliant');

    // 2. White already crushing (winProbBefore = 96%) sacrificing needlessly shouldn't inflate Brilliant
    const crushingSac = ClassificationService.classifyMove({
      san: 'Bxh7+', uci: 'd3h7', bestMove: 'd3h7', turn: 'w',
      evalBefore: { type: 'cp', value: 950 },
      evalAfter: { type: 'cp', value: 940 },
      centipawnLoss: 0, winProbBefore: 96, winProbAfter: 95.8,
      legalMoveCount: 30, ply: 34, isCapture: true, isSacrifice: true,
    });
    expect(crushingSac.classification).toBe('best');

    // 3. Black blunder allowing White forced mate -> commentary mentions mate sequence
    const blackBlunderMate = ClassificationService.classifyMove({
      san: 'Kh7', uci: 'g8h7', bestMove: 'g8f8', turn: 'b',
      evalBefore: { type: 'cp', value: 50 },
      evalAfter: { type: 'mate', value: 2 },
      centipawnLoss: 2000, winProbBefore: 45, winProbAfter: 0.1,
      legalMoveCount: 5, ply: 50, isCapture: false,
    });
    expect(blackBlunderMate.classification).toBe('blunder');
    expect(blackBlunderMate.commentary.toLowerCase()).toContain('checkmating');

    // 4. Unevaluated badge must NOT fall through to Blunder (??)
    const unevalBadge = ClassificationService.getBadgeDetails('unevaluated');
    expect(unevalBadge.label).not.toBe('Blunder');
    expect(unevalBadge.icon).not.toBe('??');
  });

  it('parses BOM-prefixed PGNs, WCC consecutive brace comments, and invalid Elo headers cleanly', () => {
    const bomBroadcastPgn = `\uFEFF[Event "FIDE WCC"]
[Site "Geneva"]
[Date "2026.11.11"]
[White "Gukesh D"]
[Black "Sindarov, Javokhir"]
[WhiteElo "?"]
[BlackElo "2782"]
[TimeControl "40/7200+30"]
[Result "1-0"]

1. e4 { [%eval 0.20] } { Note 1 } { [%clk 1:59:55] } 1... e5 { [%eval 0.22] } { [%clk 1:59:50] } 2. Nf3 Nc6 1-0`;

    const parsed = PgnParser.parseGame(bomBroadcastPgn, 'wcc_bom');
    expect(parsed.moves.length).toBe(4);
    expect(parsed.metadata.whiteElo).toBeUndefined();
    expect(parsed.metadata.blackElo).toBe(2782);
    expect(parsed.metadata.timeClass).toBe('classical');

    // PositionService.getBoard must never crash on malformed FEN
    const safeBoard = PositionService.getBoard('invalid-fen-string');
    expect(safeBoard.length).toBe(8);

    // generateAnnotatedPgn omits [%eval] when move eval is unavailable instead of +0.00
    const res = makeResult('pgn-1');
    res.moves[0].isEvaluated = false;
    res.moves[0].evalAfter = { depth: 0, bestMove: '', pv: [], score: { type: 'cp', value: NaN } };
    const pgnOut = PositionService.generateAnnotatedPgn(parsed.metadata, res);
    expect(pgnOut).not.toContain('NaN');
    expect(pgnOut).not.toContain('[%eval +0.00]');
  });

  it('uses exact username matching in SkillAssessmentService & OpponentPreparationService and enforces HTTPS/HTTP URLs', async () => {
    const games: GameMetadata[] = [
      {
        id: 'g1', platform: 'pgn_upload', white: 'Sabrina', black: 'OpponentX',
        result: '1-0', date: '2026.12.01', timeClass: 'blitz', pgn: '1. e4 e5 1-0', plyCount: 2,
      },
      {
        id: 'g2', platform: 'pgn_upload', white: 'Ab', black: 'OpponentY',
        result: '0-1', date: '2026.12.02', timeClass: 'blitz', pgn: '1. d4 d5 0-1', plyCount: 2,
      },
    ];
    const results = [makeResult('g1'), makeResult('g2')];

    const assessed = SkillAssessmentService.assessPlayer(games, results, { playerName: 'Ab' });
    expect(assessed.gamesAnalysed).toBe(1); // MUST NOT match 'Sabrina'

    const prep = OpponentPreparationService.buildPreparationReport(games, 'Ab');
    expect(prep.gamesAnalysed).toBe(1);

    await expect(LiveProvidersService.fetchExternalPgnFeed('javascript:alert(1)')).rejects.toThrow(/scheme/i);
    await expect(LiveProvidersService.fetchExternalPgnFeed('file:///etc/passwd')).rejects.toThrow(/scheme/i);
  });

  it('renders explicit Not Found in GameReportPage when gameId does not exist instead of loading unrelated game', async () => {
    vi.spyOn(storageService, 'getAllGames').mockResolvedValue([
      {
        id: 'unrelated_game_1', platform: 'pgn_upload', white: 'Magnus', black: 'Hikaru',
        result: '1/2-1/2', date: '2026.12.01', timeClass: 'blitz', pgn: '1. e4 e5 1/2-1/2', plyCount: 2,
      },
    ]);
    vi.spyOn(storageService, 'getAllGameSummaries').mockResolvedValue([]);

    render(
      <MemoryRouter initialEntries={['/report/nonexistent_id_404']}>
        <Routes>
          <Route path="/report/:gameId" element={<GameReportPage />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText(/Requested Game Report Not Found/i)).toBeInTheDocument();
    });
    expect(screen.queryByText(/Magnus/i)).not.toBeInTheDocument();
  });

  it('measures orthogonal Consistency (stdev) vs Mistake Avoidance and handles 10,000-summary scale cleanly', () => {
    const baseGame: GameMetadata = {
      id: 'scale_tpl', platform: 'lichess', white: 'ScalePlayer', black: 'Opp',
      whiteElo: 1900, blackElo: 1890, result: '1-0', date: '2026.12.01', timeClass: 'rapid',
      pgn: '1. e4 e5 1-0', plyCount: 2,
    };
    const templateSummary = PlayerSummaryService.buildSummary(baseGame, makeResult('scale_tpl'));
    expect(templateSummary.whitePerformance.accuracyStdDev).toBeDefined();

    const singleRadar = RadarMetricsService.computeSingleGameRadar(templateSummary.whitePerformance, templateSummary);
    const consistency = singleRadar.find((d) => d.key === 'consistency');
    const avoidance = singleRadar.find((d) => d.key === 'mistake_avoidance');
    expect(consistency?.formula).toContain('stdev');
    expect(avoidance?.formula).toContain('weighted');

    // Stress test: build 10,000 GameAnalysisSummary records and run career aggregation + radar computation
    const t0 = performance.now();
    const tenThousand: GameAnalysisSummary[] = new Array(10000);
    for (let i = 0; i < 10000; i++) {
      tenThousand[i] = {
        ...templateSummary,
        gameId: `s_${i}`,
        date: `2026.${String((i % 12) + 1).padStart(2, '0')}.${String((i % 28) + 1).padStart(2, '0')}`,
      };
    }
    const buildMs = performance.now() - t0;

    const t1 = performance.now();
    const agg = PlayerCareerService.computeCareerAggregate('ScalePlayer', tenThousand);
    const radar = RadarMetricsService.computeCareerRadar(tenThousand, agg, ['ScalePlayer']);
    const calcMs = performance.now() - t1;

    expect(agg.analysedGames).toBe(10000);
    expect(radar.length).toBe(12);
    expect(buildMs).toBeLessThan(2000);
    expect(calcMs).toBeLessThan(1000);
  });

  it('audits and repairs corrupted IndexedDB state non-destructively (backfill, retention flags, missing identities, NaN)', async () => {
    const fakeStoreMap: Record<string, Map<string, any>> = {
      games: new Map([
        ['g_missing_sum', { id: 'g_missing_sum', platform: 'pgn_upload', white: 'Alice', black: 'Bob', result: '1-0', date: '2026.12.05', timeClass: 'blitz', pgn: '1. e4 e5 1-0', plyCount: 2 }],
      ]),
      analysisResults: new Map([
        ['g_missing_sum', makeResult('g_missing_sum', { whiteAccuracy: NaN })],
        ['g_orphan_res', makeResult('g_orphan_res')],
      ]),
      gameSummaries: new Map([
        ['g_pruned_bad_flag', {
          ...PlayerSummaryService.buildSummary(
            { id: 'g_pruned_bad_flag', platform: 'chesscom', white: 'Alice', black: 'Caro', result: '1-0', date: '2026.12.06', timeClass: 'rapid', pgn: '', plyCount: 2 },
            makeResult('g_pruned_bad_flag')
          ),
          retentionMode: 'full',
          hasRawPgn: true,
          whitePlayerId: 'chesscom:alice',
          blackPlayerId: 'chesscom:caro',
        }],
      ]),
      playerIdentities: new Map<string, PlayerIdentity>([
        ['chesscom:alice', {
          playerId: 'chesscom:alice', canonicalKey: 'chesscom:alice', platform: 'chesscom',
          username: 'Alice', usernameHistory: [], firstRecordedAt: '2026-12-01T00:00:00Z',
          followed: false, bookmarked: false, linkedPlayerIds: [], importedGameCount: 1,
          analysedGameCount: 1, summaryCount: 99, currentRatings: {},
        }],
      ]),
      ratingSnapshots: new Map(),
    };

    const fakeDb: any = {
      getAll: async (store: string) => Array.from(fakeStoreMap[store].values()),
      get: async (store: string, key: string) => fakeStoreMap[store].get(key),
      transaction: (stores: string[]) => ({
        objectStore: (name: string) => ({
          put: async (val: any) => {
            const pk = name === 'games' ? val.id : name === 'playerIdentities' ? val.playerId : val.gameId;
            fakeStoreMap[name].set(pk, val);
          },
          get: async (k: string) => fakeStoreMap[name].get(k),
        }),
        done: Promise.resolve(),
        stores,
      }),
    };

    vi.spyOn(storageService as any, 'getDB').mockResolvedValue(fakeDb);
    vi.spyOn(storageService as any, 'emitChange').mockImplementation(() => {});

    const before = await storageService.auditDatabaseIntegrity();
    expect(before.healthy).toBe(false);
    expect(before.issues.missingSummaries).toContain('g_missing_sum');
    expect(before.issues.orphanedAnalysisResults).toContain('g_orphan_res');
    expect(before.issues.inconsistentRetentionSummaries).toContain('g_pruned_bad_flag');
    expect(before.issues.missingIdentityIds).toContain('chesscom:caro');
    expect(before.issues.nonFiniteMetrics).toContain('analysis:g_missing_sum');
    expect(before.issues.staleIdentityCounts).toContain('chesscom:alice');

    const dry = await storageService.repairDatabaseIntegrity({ dryRun: true });
    expect(dry.dryRun).toBe(true);
    expect(fakeStoreMap.gameSummaries.has('g_missing_sum')).toBe(false);

    const repair = await storageService.repairDatabaseIntegrity({ dryRun: false });
    expect(repair.actions.backfilledSummaries).toBe(1);
    expect(repair.actions.reconciledRetentionFlags).toBe(1);
    expect(repair.actions.recreatedIdentities).toBe(1);
    expect(repair.actions.sanitizedNonFinite).toBeGreaterThanOrEqual(1);
    expect(repair.actions.reconciledIdentityCounters).toBe(2);

    // Verify zero destructive deletions occurred on user games or results
    expect(fakeStoreMap.games.has('g_missing_sum')).toBe(true);
    expect(fakeStoreMap.analysisResults.has('g_orphan_res')).toBe(true);
    expect(fakeStoreMap.playerIdentities.has('chesscom:caro')).toBe(true);
    expect(fakeStoreMap.playerIdentities.get('chesscom:alice')?.summaryCount).toBe(1);
  });
});
