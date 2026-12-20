import { describe, it, expect, beforeEach } from 'vitest';
import {
  deriveBatchRoster,
  computePersonalBatchMetrics,
  computeHeadToHeadBatchMetrics,
  resolvePlayerSideInGame,
} from '../src/chess/personalBatchSelector';
import { createSelectionRef, readSelectionRef } from '../src/utils/selectionStore';
import {
  GameAnalysisResult,
  GameMetadata,
  MoveClassification,
} from '../src/types/chess';
import { PlayerIdentity } from '../src/types/playerIntelligence';
import { PlayerSummaryService } from '../src/services/playerSummaryService';
import { SessionManager } from '../src/analysis/sessionManager';
import { storageService, DEFAULT_SETTINGS } from '../src/storage/indexedDb';

function makeCls(overrides: Partial<Record<MoveClassification, number>> = {}) {
  return {
    brilliant: 0,
    great: 0,
    best: 0,
    excellent: 0,
    good: 0,
    book: 0,
    inaccuracy: 0,
    mistake: 0,
    missed_win: 0,
    blunder: 0,
    forced: 0,
    unevaluated: 0,
    ...overrides,
  };
}

function makeGame(
  id: string,
  white: string,
  black: string,
  result: '1-0' | '0-1' | '1/2-1/2' | '*' = '1-0',
  platform: GameMetadata['platform'] = 'chesscom'
): GameMetadata {
  return {
    id,
    platform,
    white,
    black,
    result,
    date: '2026.12.18',
    timeClass: 'rapid',
    pgn: `[White "${white}"]\n[Black "${black}"]\n[Result "${result}"]\n\n1. e4 e5 2. Nf3 Nc6 ${result}`,
    plyCount: 4,
  };
}

function makeResult(
  gameId: string,
  whiteAccuracy: number | null,
  blackAccuracy: number | null,
  whiteClassifications = makeCls(),
  blackClassifications = makeCls(),
  whiteAcpl: number | null = 18,
  blackAcpl: number | null = 42
): GameAnalysisResult {
  return {
    gameId,
    analyzedAt: '2026-12-18T12:00:00Z',
    engineVersion: 'Stockfish 19 Lite',
    targetDepth: 10,
    whiteAccuracy,
    blackAccuracy,
    whiteAcpl,
    blackAcpl,
    whiteClassifications,
    blackClassifications,
    totalPlies: 20,
    moves: [],
  };
}

describe('Phase 11 (1/3): Player Scope, Identity Inference & Personal Batch Selector', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('passes mandatory Samay fixture: excludes opponents & non-Samay 4th game from personal stats while keeping 4/4 progress', () => {
    const g1 = makeGame('g1', 'Samay', 'OppAlpha', '1-0');
    const g2 = makeGame('g2', 'Samay', 'OppBeta', '1-0');
    const g3 = makeGame('g3', 'OppGamma', 'Samay', '0-1');
    const g4 = makeGame('g4', 'UnrelatedA', 'UnrelatedB', '1/2-1/2');
    const games = [g1, g2, g3, g4];

    const buildResults = (oppScale: number) => ({
      g1: makeResult('g1', 90, 40 * oppScale, makeCls({ brilliant: 4, best: 6 }), makeCls({ brilliant: 5 * oppScale, blunder: 2 }), 10, 80),
      g2: makeResult('g2', 80, 50 * oppScale, makeCls({ brilliant: 3, great: 2 }), makeCls({ brilliant: 4 * oppScale, mistake: 3 }), 16, 65),
      g3: makeResult('g3', 60 * oppScale, 70, makeCls({ brilliant: 3 * oppScale, inaccuracy: 2 }), makeCls({ brilliant: 3, best: 5, missed_win: 1, forced: 2, unevaluated: 1 }), 55, 22),
      g4: makeResult('g4', 99, 98, makeCls({ brilliant: 9 }), makeCls({ brilliant: 8 }), 2, 3),
    });

    const scope = { playerId: 'chesscom:samay', username: 'Samay', platform: 'chesscom' as const };
    const baseline = computePersonalBatchMetrics({
      games,
      resultsMap: buildResults(1),
      scope,
    });

    expect(baseline.whiteAccuracy).toBeCloseTo(85, 5);
    expect(baseline.analysedWhiteGamesCount).toBe(2);
    expect(baseline.blackAccuracy).toBeCloseTo(70, 5);
    expect(baseline.analysedBlackGamesCount).toBe(1);
    expect(baseline.overallAccuracy).toBeCloseTo(80, 5);
    expect(baseline.analysedPersonalGamesCount).toBe(3);
    expect(baseline.sessionCompletedGames).toBe(4);
    expect(baseline.sessionTotalGames).toBe(4);
    expect(baseline.excludedGamesCount).toBe(1);
    expect(baseline.classifications.brilliant).toBe(10);
    expect(baseline.classifications.missed_win).toBe(1);
    expect(baseline.classifications.forced).toBe(2);
    expect(baseline.classifications.unevaluated).toBe(1);
    // Keep evaluated, unevaluated, and total move counts distinct (4+6 + 3+2 + 3+5+1+2 = 26 eval + 1 uneval = 27)
    expect(baseline.moveCounts.evaluatedMoves).toBe(26);
    expect(baseline.moveCounts.unevaluatedMoves).toBe(1);
    expect(baseline.moveCounts.totalMoves).toBe(27);

    // Mutate opponent accuracies & opponent brilliant counts; Samay's numbers must remain unchanged
    const modifiedResults = {
      g1: makeResult('g1', 90, 99, makeCls({ brilliant: 4, best: 6 }), makeCls({ brilliant: 70, blunder: 0 }), 10, 1),
      g2: makeResult('g2', 80, 1, makeCls({ brilliant: 3, great: 2 }), makeCls({ brilliant: 25, mistake: 10 }), 16, 400),
      g3: makeResult('g3', 5, 70, makeCls({ brilliant: 50, inaccuracy: 12 }), makeCls({ brilliant: 3, best: 5, missed_win: 1, forced: 2, unevaluated: 1 }), 350, 22),
      g4: makeResult('g4', 10, 12, makeCls({ brilliant: 30 }), makeCls({ brilliant: 40 }), 250, 260),
    };
    const mutated = computePersonalBatchMetrics({
      games,
      resultsMap: modifiedResults,
      scope,
    });
    expect(mutated.overallAccuracy).toBe(baseline.overallAccuracy);
    expect(mutated.whiteAccuracy).toBe(baseline.whiteAccuracy);
    expect(mutated.blackAccuracy).toBe(baseline.blackAccuracy);
    expect(mutated.acpl).toBe(baseline.acpl);
    expect(mutated.classifications).toEqual(baseline.classifications);
  });

  it('infers unanimous player across colors, refuses arbitrary selection in equal 2-player matches & mixed batches, and deduplicates IDs', () => {
    const mixedColors = [
      makeGame('m1', 'Nihal', 'Opp1', '1-0', 'pgn_upload'),
      makeGame('m2', 'Opp2', 'Nihal', '0-1', 'pgn_upload'),
      makeGame('m1', 'Nihal', 'Opp1', '1-0', 'pgn_upload'), // duplicate ID
    ];
    const rUnanimous = deriveBatchRoster(mixedColors);
    expect(rUnanimous.duplicateCount).toBe(1);
    expect(rUnanimous.totalGames).toBe(2);
    expect(rUnanimous.focusMode).toBe('inferred_unanimous');
    expect(rUnanimous.focus?.username).toBe('Nihal');
    expect(rUnanimous.whiteGames).toBe(1);
    expect(rUnanimous.blackGames).toBe(1);

    // Equal 2-player match (both appear in every game -> never pick White!)
    const matchGames = [
      makeGame('wcc1', 'Gukesh D', 'Sindarov', '1-0', 'pgn_upload'),
      makeGame('wcc2', 'Sindarov', 'Gukesh D', '1/2-1/2', 'pgn_upload'),
    ];
    const rMatch = deriveBatchRoster(matchGames);
    expect(rMatch.focusMode).toBe('ambiguous_match');
    expect(rMatch.focus).toBeNull();
    expect(rMatch.participants.map((p) => p.username)).toEqual(['Gukesh D', 'Sindarov']);

    // Mixed PGNs without unanimous player -> neutral mixed
    const scattered = [
      makeGame('s1', 'Alice', 'Bob', '1-0', 'pgn_upload'),
      makeGame('s2', 'Charlie', 'Dana', '0-1', 'pgn_upload'),
    ];
    const rMixed = deriveBatchRoster(scattered);
    expect(rMixed.focusMode).toBe('ambiguous_mixed');
    expect(rMixed.focus).toBeNull();

    // Unknown placeholder names must never be treated as named focus or eligible opponent
    const anonGames = [
      makeGame('u1', '?', 'Unknown', '1-0', 'pgn_upload'),
      makeGame('u2', 'Anonymous', 'Player 1', '0-1', 'pgn_upload'),
    ];
    const rUnknown = deriveBatchRoster(anonGames);
    expect(rUnknown.participants).toHaveLength(0);
    expect(rUnknown.unknownPlayerGamesCount).toBe(2);
    expect(rUnknown.focus).toBeNull();
  });

  it('handles unmatched explicit usernames explicitly and isolates same-name accounts across unlinked platforms', () => {
    const games = [
      makeGame('c1', 'Alice', 'OppC', '1-0', 'chesscom'),
      makeGame('l1', 'Alice', 'OppL', '0-1', 'lichess'),
    ];

    // Unmatched explicit user
    const rUnmatched = deriveBatchRoster(games, {
      explicitPlayer: 'NoSuchPlayer',
      explicitPlatform: 'chesscom',
    });
    expect(rUnmatched.focusMode).toBe('explicit_unmatched');
    expect(rUnmatched.unmatchedExplicitPlayer).toBe(true);
    expect(rUnmatched.focus).toBeNull();

    // Cross-platform same-name without identity link stays separated cleanly
    const rNoLink = deriveBatchRoster(games);
    expect(rNoLink.participants.filter((p) => p.normalizedName === 'alice')).toHaveLength(2);

    const chessComScope = { playerId: 'chesscom:alice', username: 'Alice', platform: 'chesscom' as const };
    expect(resolvePlayerSideInGame(games[0], chessComScope)).toBe('w');
    expect(resolvePlayerSideInGame(games[1], chessComScope)).toBe('none');

    const ccMetrics = computePersonalBatchMetrics({
      games,
      resultsMap: {
        c1: makeResult('c1', 92, 60),
        l1: makeResult('l1', 45, 88),
      },
      scope: chessComScope,
    });
    expect(ccMetrics.matchedGamesCount).toBe(1);
    expect(ccMetrics.overallAccuracy).toBe(92);

    // Explicit linkedPlayerIds unites Chess.com + Lichess identities cleanly
    const linkedIdentities: PlayerIdentity[] = [
      {
        playerId: 'chesscom:alice',
        canonicalKey: 'chesscom:alice',
        platform: 'chesscom',
        username: 'Alice',
        usernameHistory: [],
        firstRecordedAt: '2026-01-01',
        importedGameCount: 1,
        analysedGameCount: 1,
        currentRatings: {},
        linkedPlayerIds: ['lichess:alice'],
      },
      {
        playerId: 'lichess:alice',
        canonicalKey: 'lichess:alice',
        platform: 'lichess',
        username: 'Alice',
        usernameHistory: [],
        firstRecordedAt: '2026-01-01',
        importedGameCount: 1,
        analysedGameCount: 1,
        currentRatings: {},
        linkedPlayerIds: ['chesscom:alice'],
      },
    ];
    const rLinked = deriveBatchRoster(games, { identities: linkedIdentities });
    expect(rLinked.focusMode).toBe('inferred_unanimous');
    expect(rLinked.focus?.totalGames).toBe(2);
  });

  it('determines opponent eligibility (>= 2 games vs 1), excludes ongoing * from finished W/D/L, and handles 0/500..500/500 without Stockfish', () => {
    const games500: GameMetadata[] = [];
    for (let i = 0; i < 500; i += 1) {
      // Opp0..Opp6 get multiple games (2..8), rest get 1 game each
      const oppName = i < 20 ? `OppGroup_${i % 6}` : `SingleOpp_${i}`;
      const res: GameMetadata['result'] = i === 0 ? '*' : i % 2 === 0 ? '1-0' : '0-1';
      games500.push(makeGame(`bulk_${i}`, i % 2 === 0 ? 'FocusStar' : oppName, i % 2 === 0 ? oppName : 'FocusStar', res, 'chesscom'));
    }

    // 0/500, 149/500, 500/500 without touching Stockfish
    const roster = deriveBatchRoster(games500, { explicitPlayer: 'FocusStar', explicitPlatform: 'chesscom' });
    expect(roster.totalGames).toBe(500);
    expect(roster.focus?.username).toBe('FocusStar');
    expect(roster.eligibleOpponents).toHaveLength(6); // OppGroup_0..5 (>=2 games)
    expect(roster.oneOffOpponentsCount).toBe(480); // retained!
    expect(roster.finishedGamesCount).toBe(499);
    expect(roster.ongoingGamesCount).toBe(1);

    const makePartialResults = (n: number) => {
      const map: Record<string, GameAnalysisResult> = {};
      for (let i = 0; i < n; i += 1) {
        map[`bulk_${i}`] = makeResult(`bulk_${i}`, 84, 76);
      }
      return map;
    };

    const scope = { playerId: 'chesscom:focusstar', username: 'FocusStar', platform: 'chesscom' as const };
    const m0 = computePersonalBatchMetrics({ games: games500, resultsMap: makePartialResults(0), scope });
    expect(m0.sessionCompletedGames).toBe(0);
    expect(m0.overallAccuracy).toBeNull();
    expect(m0.outcomes.finishedGames).toBe(499);
    expect(m0.ongoingPersonalGamesCount).toBe(1);

    const m149 = computePersonalBatchMetrics({ games: games500, resultsMap: makePartialResults(149), scope });
    expect(m149.sessionCompletedGames).toBe(149);
    expect(m149.sessionPendingGames).toBe(351);

    const m500 = computePersonalBatchMetrics({ games: games500, resultsMap: makePartialResults(500), scope });
    expect(m500.sessionCompletedGames).toBe(500);

    // Head-to-head scoping keeps exact games vs OppGroup_0
    const h2h = computeHeadToHeadBatchMetrics({
      games: games500,
      resultsMap: makePartialResults(500),
      focusScope: scope,
      opponentScope: { playerId: 'chesscom:oppgroup_0', username: 'OppGroup_0', platform: 'chesscom' },
    });
    expect(h2h.sharedGamesCount).toBeGreaterThanOrEqual(3);
  });

  it('derives personal stats from stored summaries when legacy result lacks side accuracy and verifies SessionManager non-fallback', async () => {
    const g1 = makeGame('leg1', 'Samay', 'Opp1', '1-0', 'chesscom');
    const g2 = makeGame('leg2', 'OtherA', 'OtherB', '0-1', 'chesscom');
    const fullRes = makeResult('leg1', 91, 55, makeCls({ brilliant: 2 }), makeCls({ blunder: 3 }), 12, 70);
    const summary1 = PlayerSummaryService.buildSummary(g1, fullRes);

    // Simulate legacy result with nulled direct accuracy where saved summary holds side accuracy
    const legacyCorrupted: GameAnalysisResult = {
      ...fullRes,
      whiteAccuracy: null,
      blackAccuracy: null,
      moves: [],
    };

    const stats = computePersonalBatchMetrics({
      games: [g1, g2],
      resultsMap: { leg1: legacyCorrupted },
      summariesMap: { leg1: summary1 },
      scope: { playerId: 'chesscom:samay', username: 'Samay', platform: 'chesscom' },
    });
    expect(stats.overallAccuracy).toBeCloseTo(91, 5);
    expect(stats.excludedGamesCount).toBe(1);

    // Verify SessionManager.recordGameCompletion excludes non-focus game from personal runningAverageAccuracy
    const saveMock = {
      getAllPlayerIdentities: async () => [],
      saveSession: async () => {},
      getSession: async () => undefined,
      saveAnalysisResultWithHistory: async () => {},
    };
    const origGetIds = storageService.getAllPlayerIdentities;
    const origSaveSession = storageService.saveSession;
    storageService.getAllPlayerIdentities = saveMock.getAllPlayerIdentities as typeof origGetIds;
    storageService.saveSession = saveMock.saveSession as typeof origSaveSession;
    try {
      const mgr = new SessionManager();
      const session = await mgr.createSession([g1, g2], DEFAULT_SETTINGS, 'Samay Test', 'Samay', {
        focusPlayerId: 'chesscom:samay',
        focusPlatform: 'chesscom',
      });
      // Access private recordGameCompletion via test cast cleanly
      const rec = (mgr as unknown as {
        recordGameCompletion: (s: typeof session, g: GameMetadata, r: GameAnalysisResult) => void;
      }).recordGameCompletion.bind(mgr);

      rec(session, g1, makeResult('leg1', 90, 40));
      rec(session, g2, makeResult('leg2', 50, 52));
      expect(session.completedGameIds).toEqual(['leg1', 'leg2']);
      expect(session.gameAccuracies['leg2']).toBeUndefined();
      expect(session.runningAverageAccuracy).toBe(90);
    } finally {
      storageService.getAllPlayerIdentities = origGetIds;
      storageService.saveSession = origSaveSession;
    }
  });

  it('stores and retrieves compact selectionRef without duplicating IDs', () => {
    const ids = Array.from({ length: 500 }, (_, i) => `g_${i}`).concat(['g_0', 'g_1']);
    const ref = createSelectionRef({
      gameIds: ids,
      requestedPlayer: 'HariAcharyaKhatri',
      requestedPlatform: 'chesscom',
    });
    const loaded = readSelectionRef(ref);
    expect(loaded).not.toBeNull();
    expect(loaded!.gameIds).toHaveLength(500);
    expect(loaded!.requestedPlayer).toBe('HariAcharyaKhatri');
    expect(loaded!.requestedPlatform).toBe('chesscom');
    expect(readSelectionRef('sel_missing_expired_xyz')).toBeNull();
  });
});
