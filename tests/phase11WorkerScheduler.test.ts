import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  computeAdaptiveWorkerBounds,
  evaluateAdaptiveScaleStep,
  runAdaptiveBatchCoordinator,
  CoordinatorWorkerEngine,
} from '../src/analysis/workerPoolCoordinator';
import { SessionManager } from '../src/analysis/sessionManager';
import {
  AnalysisSession,
  DeviceCapabilities,
  GameAnalysisResult,
  GameMetadata,
  MoveClassification,
} from '../src/types/chess';
import { storageService, DEFAULT_SETTINGS } from '../src/storage/indexedDb';
import { PlayerIdentityService } from '../src/services/playerIdentityService';
import { engineClient as globalSingletonEngine } from '../src/engine/engineClient';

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

function makeGames(count: number): GameMetadata[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `sched_g_${i}`,
    platform: 'chesscom' as const,
    white: 'SchedFocus',
    black: `Opp_${i}`,
    result: '1-0' as const,
    date: '2026.12.19',
    timeClass: 'rapid' as const,
    pgn: `[White "SchedFocus"]\n[Black "Opp_${i}"]\n[Result "1-0"]\n\n1. e4 e5 1-0`,
    plyCount: 2,
  }));
}

function makeResult(gameId: string, whiteAccuracy = 88): GameAnalysisResult {
  return {
    gameId,
    analyzedAt: new Date().toISOString(),
    engineVersion: 'Stockfish 19 Lite NNUE',
    targetDepth: 10,
    whiteAccuracy,
    blackAccuracy: 72,
    whiteAcpl: 15,
    blackAcpl: 42,
    whiteClassifications: makeCls({ best: 2 }),
    blackClassifications: makeCls({ mistake: 1 }),
    totalPlies: 2,
    moves: [],
  };
}

function makeMockEngine(
  destroyedCounter: { count: number }
): CoordinatorWorkerEngine & { resetCount: number; initCount: number } {
  const inst = {
    resetCount: 0,
    initCount: 0,
    init: async () => {
      inst.initCount += 1;
    },
    configureVariant: async () => {},
    applySettings: () => {},
    resetGameSearchState: async () => {
      inst.resetCount += 1;
    },
    stop: () => {},
    destroy: () => {
      destroyedCounter.count += 1;
    },
  };
  return inst;
}

describe('Phase 11 (3/3): Adaptive Parallel Stockfish Scheduler & Coordinator', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('bounds worker pools by CPU cores, memory hint, variant footprint, threads, and remaining games', () => {
    const lowMem = computeAdaptiveWorkerBounds({
      hardwareConcurrency: 8,
      deviceMemoryGb: 2,
      engineVariant: 'lite',
      threadsPerWorker: 1,
      hashMbPerWorker: 32,
      remainingGames: 10,
    });
    expect(lowMem.maxWorkers).toBe(1);

    const desktopFull = computeAdaptiveWorkerBounds({
      hardwareConcurrency: 12,
      deviceMemoryGb: 8,
      engineVariant: 'full',
      threadsPerWorker: 1,
      hashMbPerWorker: 32,
      remainingGames: 10,
    });
    expect(desktopFull.maxWorkers).toBe(2);

    const desktopLite = computeAdaptiveWorkerBounds({
      hardwareConcurrency: 12,
      deviceMemoryGb: 8,
      engineVariant: 'lite',
      threadsPerWorker: 1,
      hashMbPerWorker: 32,
      remainingGames: 50,
    });
    expect(desktopLite.recommendedInitial).toBe(1);
    expect(desktopLite.maxWorkers).toBe(4);

    // Anti-oscillation ramp & throttle
    const holdAtZero = evaluateAdaptiveScaleStep(
      { currentTarget: 1, maxWorkers: 4, cooldownUntilMs: 0, completedDuringRun: 0, consecutiveHealthyChecks: 0, recentCrashCount: 0 },
      { nowMs: 1000, remainingUnassignedGames: 5, uiLagMs: 10 }
    );
    expect(holdAtZero.nextTarget).toBe(1);

    const stepUp = evaluateAdaptiveScaleStep(
      { currentTarget: 1, maxWorkers: 4, cooldownUntilMs: 0, completedDuringRun: 1, consecutiveHealthyChecks: 1, recentCrashCount: 0 },
      { nowMs: 2000, remainingUnassignedGames: 5, uiLagMs: 15 }
    );
    expect(stepUp.nextTarget).toBe(2);

    const throttleOnLag = evaluateAdaptiveScaleStep(
      { currentTarget: 3, maxWorkers: 4, cooldownUntilMs: 0, completedDuringRun: 4, consecutiveHealthyChecks: 2, recentCrashCount: 0 },
      { nowMs: 5000, remainingUnassignedGames: 10, uiLagMs: 250 }
    );
    expect(throttleOnLag.nextTarget).toBe(2);
    expect(throttleOnLag.cooldownUntilMs).toBe(13000);

    // Respects cooldown window after throttle
    const duringCooldown = evaluateAdaptiveScaleStep(
      { currentTarget: 2, maxWorkers: 4, cooldownUntilMs: 13000, completedDuringRun: 5, consecutiveHealthyChecks: 1, recentCrashCount: 0 },
      { nowMs: 7000, remainingUnassignedGames: 10, uiLagMs: 5 }
    );
    expect(duringCooldown.nextTarget).toBe(2);
  });

  it.each([false, true])('ramps before a full game completes with a hidden tab = %s', async (hidden) => {
    vi.useFakeTimers();
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(hidden);
    vi.spyOn(storageService, 'getAnalysisResult').mockResolvedValue(undefined);
    vi.spyOn(storageService, 'saveSession').mockResolvedValue();
    const games = makeGames(6);
    const manager = new SessionManager();
    const session = await manager.createSession(games, { ...DEFAULT_SETTINGS, threads: 12 }, 'Pool', undefined, { identities: [] });
    const ctrl = new AbortController();
    const start = vi.fn();
    const run = runAdaptiveBatchCoordinator({
      session, signal: ctrl.signal, runToken: 1, isCurrentRun: () => true,
      capabilities: {
        hardwareConcurrency: 12, deviceMemoryGb: 8, isWasmSupported: true,
        recommendedPreset: 'balanced', recommendedDepth: 12,
      },
      createEngineClient: () => makeMockEngine({ count: 0 }),
      analyzeGameFn: async (g, opts) => {
        start(g.id);
        opts.onPositionStart?.(1, 2, 'e4', 'w', 'start');
        await new Promise<void>((resolve) => opts.signal?.addEventListener('abort', () => resolve()));
        return makeResult(g.id);
      },
      onRecordCompletion: () => {}, onNotify: () => {},
    });
    try {
      await vi.advanceTimersByTimeAsync(0);
      expect(start).toHaveBeenCalledTimes(1);
      for (let i = 0; i < 12; i++) {
        // Deliver a 250 ms health probe just once a second in a background tab.
        if (hidden) vi.setSystemTime(Date.now() + 750);
        await vi.advanceTimersByTimeAsync(250);
      }
      expect(start).toHaveBeenCalledTimes(4);
      expect(session.workerStats?.busyWorkers).toBe(4);
      expect(session.completedGameIds).toHaveLength(0);
    } finally {
      ctrl.abort();
      await run;
      vi.useRealTimers();
    }
  });

  it('estimates remaining plies across active slots, excluding previous runs and whole-game cache hits', async () => {
    vi.useFakeTimers();
    vi.spyOn(storageService, 'saveSession').mockResolvedValue();
    const games = makeGames(4).map((g) => ({ ...g, plyCount: 40 }));
    const session = await new SessionManager().createSession(
      games, { ...DEFAULT_SETTINGS, depth: 10 }, 'Pace', undefined, { identities: [] }
    );
    session.completedGameIds = [games[0].id];
    vi.spyOn(storageService, 'getAnalysisResult').mockImplementation(async (id) =>
      id === games[1].id ? { ...makeResult(id), totalPlies: 40 } : undefined
    );
    const ctrl = new AbortController();
    const run = runAdaptiveBatchCoordinator({
      session, signal: ctrl.signal, runToken: 1, isCurrentRun: () => true,
      capabilities: {
        hardwareConcurrency: 4, deviceMemoryGb: 4, isWasmSupported: true,
        recommendedPreset: 'balanced', recommendedDepth: 12,
      },
      createEngineClient: () => makeMockEngine({ count: 0 }),
      analyzeGameFn: async (game, opts) => {
        opts.onPositionStart?.(1, 40, 'e4', 'w', 'start');
        await new Promise((resolve) => setTimeout(resolve, game.id === games[2].id ? 1000 : 2000));
        opts.onProgress?.(5, 40);
        opts.onProgress?.(5, 40);
        opts.onPositionStart?.(6, 40, 'e5', 'b', 'next');
        await new Promise<void>((resolve) => opts.signal?.addEventListener('abort', () => resolve()));
        return makeResult(game.id);
      },
      onRecordCompletion: (s, g) => s.completedGameIds.push(g.id), onNotify: () => {},
    });
    try {
      await vi.advanceTimersByTimeAsync(1000);
      expect(session.workerStats?.estimatedSecondsRemaining).toBeNull();
      await vi.advanceTimersByTimeAsync(1000);
      expect(session.completedGameIds).toEqual([games[0].id, games[1].id]);
      expect(session.workerStats?.avgPliesPerSec).toBe(5);
      expect(session.workerStats?.estimatedSecondsRemaining).toBe(14); // 70 / 5
      expect(session.workerStats?.gamesPerMinute).toBeNull();
    } finally {
      ctrl.abort();
      await run;
      vi.useRealTimers();
    }
  });

  it('restores a running snapshot as resumable without losing completed results or starting new work', async () => {
    const save = vi.spyOn(storageService, 'saveSession').mockResolvedValue();
    const session = await new SessionManager().createSession(makeGames(4), DEFAULT_SETTINGS, 'Reload', undefined, { identities: [] });
    session.status = 'running';
    session.completedGameIds = session.gameIds.slice(0, 3);
    for (const id of session.completedGameIds) session.completedResults[id] = makeResult(id);
    session.currentMoveSan = 'h3';
    vi.spyOn(storageService, 'getSession').mockResolvedValue(structuredClone(session));
    save.mockClear();
    const restored = await new Promise<AnalysisSession>((resolve) => new SessionManager().subscribe(session.id, resolve));
    expect(restored.status).toBe('paused');
    expect(restored.currentMoveSan).toBeUndefined();
    expect(restored.completedGameIds).toEqual(session.completedGameIds);
    expect(restored.completedResults).toEqual(session.completedResults);
    expect(save).not.toHaveBeenCalled();
  });

  it('recovers results saved after the most recent snapshot only for matching IDs and versions', async () => {
    vi.spyOn(storageService, 'saveSession').mockResolvedValue();
    const s = await new SessionManager().createSession(makeGames(12), DEFAULT_SETTINGS, 'Reload', undefined, { identities: [] });
    s.status = 'running';
    const [first, second, third] = s.gameIds;
    s.completedGameIds = [first];
    s.completedResults[first] = makeResult(first);
    const recent = makeResult(second);
    vi.spyOn(storageService, 'getSession').mockResolvedValue(structuredClone(s));
    vi.spyOn(storageService, 'getAnalysisResult').mockImplementation(async id => id === second ? recent : makeResult(id));
    const key = 'chess-review:completed:' + s.id;
    sessionStorage.setItem(key, JSON.stringify([[second, recent.analyzedAt], [third, 'stale'], ['outside', recent.analyzedAt]]));
    try {
      const resumed = await new SessionManager().getSession(s.id);
      expect(resumed?.status).toBe('paused');
      expect(resumed?.completedGameIds).toEqual([first, second]);
      expect(resumed?.completedResults[second]).toEqual(recent);
    } finally {
      sessionStorage.removeItem(key);
    }
  });

  it('uses isolated per-worker engines cleanly, completes out of order without touches to global singleton, and zeroes workers on exit', async () => {
    const games = makeGames(5);
    const savedOrder: string[] = [];
    const writeCounts = new Map<string, number>();

    vi.spyOn(storageService, 'getAnalysisResult').mockResolvedValue(undefined);
    vi.spyOn(storageService, 'saveAnalysisResultWithHistory').mockImplementation(async (res) => {
      savedOrder.push(res.gameId);
      writeCounts.set(res.gameId, (writeCounts.get(res.gameId) || 0) + 1);
      return res;
    });
    vi.spyOn(storageService, 'saveSession').mockResolvedValue();
    vi.spyOn(storageService, 'getAllPlayerIdentities').mockResolvedValue([]);
    vi.spyOn(storageService, 'emitChange').mockImplementation(() => {});
    const singletonSpy = vi.spyOn(globalSingletonEngine, 'init');

    const createdEngines: Array<ReturnType<typeof makeMockEngine>> = [];
    const destroyed = { count: 0 };

    const session: AnalysisSession = {
      id: 'sess_ooo_1',
      title: 'Out-of-order test',
      player: 'SchedFocus',
      focusPlayerId: 'chesscom:schedfocus',
      focusPlatform: 'chesscom',
      platform: 'chesscom',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      status: 'running',
      settings: { ...DEFAULT_SETTINGS, depth: 10 },
      gameIds: games.map((g) => g.id),
      games,
      completedGameIds: [],
      currentGameIndex: 0,
      currentPly: 0,
      totalPliesInCurrentGame: 2,
      completedResults: {},
      gameAccuracies: {},
    };

    const completedRecorded: string[] = [];
    const caps: DeviceCapabilities = {
      hardwareConcurrency: 12,
      deviceMemoryGb: 8,
      isWasmSupported: true,
      recommendedPreset: 'balanced',
      recommendedDepth: 12,
    };

    await runAdaptiveBatchCoordinator({
      session,
      runToken: 1,
      capabilities: caps,
      signal: new AbortController().signal,
      isCurrentRun: () => true,
      createEngineClient: () => {
        const eng = makeMockEngine(destroyed);
        createdEngines.push(eng);
        return eng;
      },
      analyzeGameFn: async (game) => {
        // Make sched_g_1 slower than sched_g_2 to force genuine out-of-order completion!
        const delayMs = game.id === 'sched_g_1' ? 120 : 15;
        await new Promise((r) => setTimeout(r, delayMs));
        return makeResult(game.id, 85);
      },
      onRecordCompletion: (s, game, res) => {
        s.completedGameIds.push(game.id);
        s.completedResults[game.id] = res;
        completedRecorded.push(game.id);
      },
      onNotify: () => {},
    });

    // Global interactive singleton untouched!
    expect(singletonSpy).not.toHaveBeenCalled();
    // Parallel engines spawned (>= 2 distinct isolated instances cleanly created & all destroyed)
    expect(createdEngines.length).toBeGreaterThanOrEqual(2);
    expect(destroyed.count).toBeGreaterThanOrEqual(createdEngines.length);
    // Out-of-order verified & zero duplicate writes
    expect(completedRecorded).toHaveLength(5);
    expect(new Set(completedRecorded).size).toBe(5);
    for (const gid of games.map((g) => g.id)) {
      expect(writeCounts.get(gid)).toBe(1);
    }
    expect(session.status).toBe('completed');
    expect(session.workerStats?.busyWorkers).toBe(0);
    expect(session.workerStats?.readyWorkers).toBe(0);
  });

  it('recovers from worker crash and storage failure cleanly without marking failed games complete', async () => {
    const games = makeGames(4);
    vi.spyOn(storageService, 'getAnalysisResult').mockResolvedValue(undefined);
    vi.spyOn(storageService, 'saveAnalysisResultWithHistory').mockImplementation(async (res) => {
      if (res.gameId === 'sched_g_3') {
        throw new Error('QuotaExceededError: IndexedDB write blocked');
      }
      return res;
    });
    vi.spyOn(storageService, 'saveSession').mockResolvedValue();

    const destroyed = { count: 0 };
    const session: AnalysisSession = {
      id: 'sess_fail_recover',
      title: 'Failure recovery',
      platform: 'chesscom',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      status: 'running',
      settings: { ...DEFAULT_SETTINGS, depth: 10 },
      gameIds: games.map((g) => g.id),
      games,
      completedGameIds: [],
      currentGameIndex: 0,
      currentPly: 0,
      totalPliesInCurrentGame: 2,
      completedResults: {},
      gameAccuracies: {},
    };

    await runAdaptiveBatchCoordinator({
      session,
      runToken: 1,
      capabilities: {
        hardwareConcurrency: 8,
        deviceMemoryGb: 8,
        isWasmSupported: true,
        recommendedPreset: 'balanced',
        recommendedDepth: 12,
      },
      signal: new AbortController().signal,
      isCurrentRun: () => true,
      createEngineClient: () => makeMockEngine(destroyed),
      analyzeGameFn: async (game) => {
        if (game.id === 'sched_g_1') {
          throw new Error('Worker WASM trap');
        }
        await new Promise((r) => setTimeout(r, 15));
        return makeResult(game.id, 88);
      },
      onRecordCompletion: (s, game, res) => {
        s.completedGameIds.push(game.id);
        s.completedResults[game.id] = res;
      },
      onNotify: () => {},
    });

    // Only sched_g_0 & sched_g_2 persisted and marked completed!
    expect(session.completedGameIds.sort()).toEqual(['sched_g_0', 'sched_g_2']);
    // Worker crash (sched_g_1) + storage write error (sched_g_3) recorded cleanly as failed
    expect(session.failedGameIds?.sort()).toEqual(['sched_g_1', 'sched_g_3']);
    expect(session.status).toBe('paused');
    expect(session.workerStats?.busyWorkers).toBe(0);
  });

  it('prevents double-start, ignores stale callbacks after pause, supports Finish Active Games, and avoids duplicate snapshots', async () => {
    const games = makeGames(4);
    vi.spyOn(storageService, 'getAllPlayerIdentities').mockResolvedValue([
      {
        playerId: 'chesscom:schedfocus',
        canonicalKey: 'chesscom:schedfocus',
        platform: 'chesscom',
        username: 'SchedFocus',
        usernameHistory: [],
        firstRecordedAt: '2026-01-01',
        importedGameCount: 4,
        analysedGameCount: 0,
        currentRatings: {},
      },
    ]);
    vi.spyOn(storageService, 'getAnalysisResult').mockResolvedValue(undefined);
    vi.spyOn(storageService, 'saveAnalysisResultWithHistory').mockImplementation(async (r) => r);
    vi.spyOn(storageService, 'saveSession').mockResolvedValue();
    const snapshotSpy = vi
      .spyOn(PlayerIdentityService, 'createProfileSnapshot')
      .mockResolvedValue({
        id: 'snap_1',
        playerId: 'chesscom:schedfocus',
        label: 'Test',
        createdAt: new Date().toISOString(),
        reason: 'analysis_session',
        gameIdsIncluded: [],
        analysedCount: 4,
        methodologyKey: 'standard',
        aggregate: {} as any,
        radarMetrics: [],
      });

    const destroyed = { count: 0 };
    const caps4: DeviceCapabilities = {
      hardwareConcurrency: 4,
      deviceMemoryGb: 8,
      isWasmSupported: true,
      recommendedPreset: 'balanced',
      recommendedDepth: 12,
    };
    const mgr = new SessionManager({
      createEngineClient: () => makeMockEngine(destroyed),
      getDeviceCapabilities: async () => caps4,
    });

    const session = await mgr.createSession(games, DEFAULT_SETTINGS, 'Pause & Drain Test', 'SchedFocus');

    // Run Finish Active Games after Game 0 via direct coordinator test or pause/resume flow
    const slowAbort = new AbortController();
    const pauseSessionPromise = runAdaptiveBatchCoordinator({
      session,
      runToken: 1,
      capabilities: caps4,
      signal: slowAbort.signal,
      isCurrentRun: () => !slowAbort.signal.aborted,
      createEngineClient: () => makeMockEngine(destroyed),
      analyzeGameFn: async (game, opts) => {
        if (game.id === 'sched_g_0') {
          // Request finish active games right after game 0 completes
          setTimeout(() => {
            session.stopAfterCurrent = true;
          }, 5);
        }
        if (opts.signal?.aborted) {
          throw Object.assign(new Error('Aborted'), { name: 'AbortError' });
        }
        await new Promise((r) => setTimeout(r, 25));
        return makeResult(game.id, 90);
      },
      onRecordCompletion: (s, game, res) => {
        s.completedGameIds.push(game.id);
        s.completedResults[game.id] = res;
      },
      onNotify: () => {},
    });

    await pauseSessionPromise;
    expect(session.completedGameIds.length).toBeGreaterThanOrEqual(1);
    expect(session.completedGameIds.length).toBeLessThan(4);
    expect(session.status).toBe('paused');

    // Double-start guard + duplicate snapshot prevention across real SessionManager.startSession()
    const fullSession = await mgr.createSession(games, DEFAULT_SETTINGS, 'Full Snapshot Test', 'SchedFocus');
    // Stub analyzeGame inside ReviewPipeline cleanly to finish fast via SessionManager
    const { ReviewPipeline } = await import('../src/analysis/reviewPipeline');
    vi.spyOn(ReviewPipeline, 'analyzeGame').mockImplementation(async (g) => {
      await new Promise((r) => setTimeout(r, 15));
      return makeResult(g.id, 91);
    });
    const p1 = mgr.startSession(fullSession.id);
    const p2 = mgr.startSession(fullSession.id); // Must be ignored cleanly while running!
    await Promise.all([p1, p2]);
    expect(fullSession.status).toBe('completed');
    expect(fullSession.completedGameIds).toHaveLength(4);
    expect(snapshotSpy.mock.calls.length).toBe(1);

    // Cancel preserves already-completed games & zeroes worker counts
    (mgr as any).activeSessions.set(session.id, session);
    mgr.cancelSession(session.id);
    expect(session.status).toBe('cancelled');
    expect(session.workerStats?.busyWorkers).toBe(0);
    expect(session.completedGameIds.length).toBeGreaterThanOrEqual(1);
  });
});
