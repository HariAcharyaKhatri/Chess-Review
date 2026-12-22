import {
  ActiveWorkerSnapshot,
  AnalysisSession,
  DeviceCapabilities,
  EngineSettings,
  EngineTelemetry,
  EngineVariant,
  GameAnalysisResult,
  GameMetadata,
} from '../types/chess';

interface InFlightWorkerSlot {
  worker: CoordinatorWorkerEngine;
  game: GameMetadata;
  attempt: number;
  currentPly: number;
  finishedPlies: number;
  totalPlies: number;
  positionFen?: string;
  moveSan?: string;
  moveNumber?: number;
  turn?: 'w' | 'b';
  nps?: number;
  depth?: number;
  pv?: string[];
  telemetry?: EngineTelemetry;
  abortCtrl: AbortController;
}
import { EngineClient } from '../engine/engineClient';
import { ReviewPipeline } from './reviewPipeline';
import { SharedEvalCache } from './sharedEvalCache';
import { parseFullmoveAndTurnFromFen } from '../chess/fenUtils';
import { storageService, isLegacyOrOutdatedAnalysis } from '../storage/indexedDb';

function hasCompleteCachedCoverage(
  cached: GameAnalysisResult | null | undefined,
  requiredDepth: number,
  gamePlyCount: number
): cached is GameAnalysisResult {
  return Boolean(
    cached &&
      !isLegacyOrOutdatedAnalysis(cached) &&
      cached.targetDepth >= requiredDepth &&
      !cached.isPartialGame &&
      (!gamePlyCount || cached.totalPlies >= gamePlyCount)
  );
}

export interface AdaptivePolicyInput {
  hardwareConcurrency: number;
  deviceMemoryGb?: number;
  engineVariant: EngineVariant;
  threadsPerWorker: number;
  hashMbPerWorker: number;
  remainingGames: number;
}

export interface AdaptivePolicyBounds {
  maxWorkers: number;
  recommendedInitial: number;
  reason: string;
}

export interface CoordinatorWorkerEngine {
  init(timeoutMs?: number): Promise<void>;
  getEngineId?(): ActiveWorkerSnapshot['runtimeId'] | null;
  configureVariant(
    variant: EngineVariant,
    context?: { isBatch?: boolean; targetDepth?: number }
  ): Promise<EngineVariant | string | void>;
  applySettings(threads?: number, hashMb?: number): void;
  resetGameSearchState(signal?: AbortSignal): Promise<void>;
  stop(): void;
  destroy(): void;
}

export interface WorkerPoolRunOptions {
  session: AnalysisSession;
  runToken: number;
  capabilities: DeviceCapabilities;
  signal: AbortSignal;
  isCurrentRun: () => boolean;
  createEngineClient?: () => CoordinatorWorkerEngine;
  analyzeGameFn?: (
    game: GameMetadata,
    options: {
      depth: number;
      movetimeMs?: number;
      depthPriority?: boolean;
      nodeLimit?: number;
      isBatch?: boolean;
      accuracyMode?: AnalysisSession['accuracyMode'];
      existingAnalysis?: GameAnalysisResult;
      engineClient?: EngineClient;
      resetEngineBeforeStart?: boolean;
      sharedEvalCache?: SharedEvalCache;
      onProgress?: (ply: number, totalPlies: number) => void;
      onPositionStart?: (
        ply: number,
        totalPlies: number,
        san: string,
        turn: 'w' | 'b',
        fen: string
      ) => void;
      onTelemetry?: (telemetry: EngineTelemetry) => void;
      signal?: AbortSignal;
    }
  ) => Promise<GameAnalysisResult>;
  onRecordCompletion: (session: AnalysisSession, game: GameMetadata, result: GameAnalysisResult) => void;
  onNotify: (sessionId: string, persist?: boolean) => void;
  onRegisterSkipActive?: (skipFn: () => void) => void;
}

/**
 * Pure deterministic concurrency policy bounded by CPU cores, browser memory hints,
 * Stockfish variant footprint, per-worker hash/thread allocations, and remaining queue size.
 * Viewport / screen dimensions never alter CPU scheduling decisions.
 */
export function computeAdaptiveWorkerBounds(input: AdaptivePolicyInput): AdaptivePolicyBounds {
  const cores = Math.max(1, Number.isFinite(input.hardwareConcurrency) ? input.hardwareConcurrency : 2);
  const threads = Math.max(1, input.threadsPerWorker || 1);
  const remaining = Math.max(0, input.remainingGames);
  const isFullVariant = input.engineVariant === 'full';
  const memGb = input.deviceMemoryGb;

  // Reserve headroom for UI interactivity and main-thread coordination
  const usableCores = cores >= 8 ? cores - 2 : Math.max(1, cores - 1);
  const cpuWorkerCap = Math.max(1, Math.floor(usableCores / threads));

  // Conservative memory-hint bounds (browser deviceMemory is a bucketed cap, not free RAM)
  let memoryWorkerCap = isFullVariant ? 2 : 3;
  if (typeof memGb === 'number' && Number.isFinite(memGb)) {
    if (memGb <= 2) {
      memoryWorkerCap = 1;
    } else if (memGb <= 4) {
      // Lite WASM is only ~1.85MB; 3 workers × 32MB hash stays well under 4GB-hint laptop budgets.
      memoryWorkerCap = isFullVariant ? 1 : 3;
    } else if (memGb >= 8) {
      memoryWorkerCap = isFullVariant ? 2 : 4;
    }
  }

  // Factor hash memory reservation per worker (avoid > 256MB WASM linear memory accumulation)
  const hashCap = input.hashMbPerWorker >= 128 ? 2 : input.hashMbPerWorker >= 64 ? 3 : 4;

  const cap = Math.max(
    1,
    Math.min(4, cpuWorkerCap, memoryWorkerCap, hashCap, remaining > 0 ? remaining : 1)
  );

  const memNote = typeof memGb === 'number' ? ` · ~${memGb}GB mem hint` : '';
  const reason =
    cap === 1
      ? `Single worker (${cores} logical cores${memNote}, ${input.engineVariant} engine)`
      : `Conservative pool up to ${cap} workers (${cores} cores${memNote}, ${input.engineVariant} engine)`;

  return {
    maxWorkers: cap,
    recommendedInitial: 1,
    reason,
  };
}

export interface AdaptiveScaleState {
  currentTarget: number;
  maxWorkers: number;
  cooldownUntilMs: number;
  completedDuringRun: number;
  consecutiveHealthyChecks: number;
  recentCrashCount: number;
}

/**
 * Evaluates conservative ramp-up vs throttle-down with anti-oscillation hysteresis.
 */
export function evaluateAdaptiveScaleStep(
  state: AdaptiveScaleState,
  probe: {
    nowMs: number;
    remainingUnassignedGames: number;
    uiLagMs: number;
    workerFailureOccurred?: boolean;
  }
): { nextTarget: number; cooldownUntilMs: number; reason: string } {
  const { nowMs, remainingUnassignedGames, uiLagMs, workerFailureOccurred } = probe;

  // Immediate throttle-down on worker error or sustained UI main-thread lag
  if (workerFailureOccurred || uiLagMs >= 200) {
    const throttled = Math.max(1, state.currentTarget - 1);
    return {
      nextTarget: throttled,
      cooldownUntilMs: nowMs + 8000,
      reason: workerFailureOccurred
        ? `Scaled back to ${throttled} worker after worker error (8s hysteresis)`
        : `Scaled back to ${throttled} worker due to UI lag (${Math.round(uiLagMs)}ms)`,
    };
  }

  // Respect cooldown window before increasing concurrency again
  if (nowMs < state.cooldownUntilMs) {
    return {
      nextTarget: state.currentTarget,
      cooldownUntilMs: state.cooldownUntilMs,
      reason: `Holding ${state.currentTarget} worker(s) during cooldown`,
    };
  }

  // Ramp up strictly one step at a time once work is progressing smoothly and queue merits it
  if (
    state.currentTarget < state.maxWorkers &&
    (state.completedDuringRun >= 1 || state.consecutiveHealthyChecks >= 2) &&
    remainingUnassignedGames >= 1 &&
    uiLagMs < 120
  ) {
    const nextTarget = Math.min(state.maxWorkers, state.currentTarget + 1);
    return {
      nextTarget,
      cooldownUntilMs: nowMs + 800,
      reason: `Ramping smoothly to ${nextTarget}/${state.maxWorkers} workers`,
    };
  }

  return {
    nextTarget: state.currentTarget,
    cooldownUntilMs: state.cooldownUntilMs,
    reason: `Running ${state.currentTarget}/${state.maxWorkers} active workers`,
  };
}

/**
 * Isolated multi-worker Stockfish batch coordinator.
 * Owns worker pool lifecycle, out-of-order attempt tracking, durable IndexedDB commits,
 * pause/finish-active/cancel controls, UI responsiveness monitoring, and cleanup.
 */
export async function runAdaptiveBatchCoordinator(options: WorkerPoolRunOptions): Promise<void> {
  const {
    session,
    capabilities,
    signal,
    isCurrentRun,
    onRecordCompletion,
    onNotify,
  } = options;

  const createEngine =
    options.createEngineClient || (() => new EngineClient());
  const runAnalyze = options.analyzeGameFn || ReviewPipeline.analyzeGame;

  const completedSet = new Set(session.completedGameIds);
  const pendingGames = session.games.filter((g) => !completedSet.has(g.id));
  const settings: EngineSettings = session.settings;
  const variant: EngineVariant = session.engineVariant || settings.engineVariant || 'auto';

  const bounds = computeAdaptiveWorkerBounds({
    hardwareConcurrency: capabilities.hardwareConcurrency || 2,
    deviceMemoryGb: capabilities.deviceMemoryGb,
    engineVariant: variant,
    // All bundled Stockfish builds are single threaded. Old saved Threads preferences
    // must not reserve multiple cores per engine and serialize the whole batch.
    threadsPerWorker: 1,
    hashMbPerWorker: settings.hashMb || 32,
    remainingGames: pendingGames.length,
  });

  if (pendingGames.length === 0) {
    session.status = 'completed';
    session.workerStats = {
      busyWorkers: 0,
      readyWorkers: 0,
      targetWorkers: 0,
      maxWorkers: bounds.maxWorkers,
      workerReason: 'All queued games completed',
      gamesPerMinute: null,
      avgPliesPerSec: null,
      observedSamples: session.completedGameIds.length,
      activeWorkers: [],
    };
    onNotify(session.id, true);
    return;
  }

  // Queue state owned solely by this coordinator run
  const workQueue: GameMetadata[] = [...pendingGames];
  const inFlight = new Map<number, InFlightWorkerSlot>();
  const idlePool: Array<{ workerIndex: number; engine: CoordinatorWorkerEngine }> = [];
  const attemptCounterByGame = new Map<string, number>();
  const persistedThisRun = new Set<string>();
  const sharedEvalCache = new SharedEvalCache(5000);

  let nextWorkerIdx = 0;
  let completedThisRun = 0;
  let searchedGames = 0;
  let searchedPlies = 0;
  let remainingPlies = pendingGames.reduce((sum, game) => sum + (game.plyCount || 0), 0);
  let searchStartedMs: number | undefined;
  const runStartMs = Date.now();
  let lastUiNotifyMs = 0;
  let wakeCoordinator: (() => void) | undefined;

  const scaleState: AdaptiveScaleState = {
    currentTarget: bounds.recommendedInitial,
    maxWorkers: bounds.maxWorkers,
    cooldownUntilMs: 0,
    completedDuringRun: 0,
    consecutiveHealthyChecks: 0,
    recentCrashCount: 0,
  };
  let workerReason = `Starting conservatively with 1 worker (${bounds.reason})`;

  // One sample per timer tick. Background timer clamping is not main-thread lag.
  // Discard intervals spanning a visibility change, including a long return from sleep.
  let measuredUiLagMs = 0;
  let lastProbeMs: number | undefined = runStartMs;
  const resetProbe = () => {
    lastProbeMs = undefined;
    measuredUiLagMs = 0;
    scaleState.consecutiveHealthyChecks = 0;
  };
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', resetProbe);
  const lagTimer = setInterval(() => {
    const now = Date.now();
    const hidden = typeof document !== 'undefined' && document.hidden;
    measuredUiLagMs = hidden || lastProbeMs === undefined ? 0 : Math.max(0, now - lastProbeMs - 250);
    lastProbeMs = now;
    scaleState.consecutiveHealthyChecks =
      searchStartedMs !== undefined && measuredUiLagMs < 120
        ? scaleState.consecutiveHealthyChecks + 1
        : 0;
    wakeCoordinator?.();
  }, 250);

  // Each game has already been durably committed before it enters completedResults.
  // Coalesce only the redundant full session snapshots during fast bursts. Flush
  // the latest snapshot on page hide, and always publish final state on exit.
  let lastCheckpoint = 0;
  let checkpoint: ReturnType<typeof setTimeout> | undefined;
  const flushCheckpoint = () => {
    if (checkpoint !== undefined) clearTimeout(checkpoint);
    checkpoint = undefined;
    if (signal.aborted || !isCurrentRun()) return;
    lastCheckpoint = Date.now();
    onNotify(session.id, true);
  };
  const onHide = () => { if (checkpoint !== undefined) flushCheckpoint(); };
  if (typeof window !== 'undefined') window.addEventListener('pagehide', onHide);
  const syncWorkerStats = (forcePersist = false, slotsChanged = false) => {
    const now = Date.now();
    // Avoid rebuilding snapshots and scanning the game list on every Stockfish info line.
    if (!forcePersist && !slotsChanged && now - lastUiNotifyMs < 200) return;
    lastUiNotifyMs = now;
    const elapsedMs = searchStartedMs === undefined ? 0 : Math.max(0, now - searchStartedMs);
    const gamesPerMinute = elapsedMs > 0 && searchedGames >= 2
      ? (searchedGames * 60000) / elapsedMs
      : null;
    // All workers contribute completed half-moves to one wall clock. Reused whole games
    // remove work from the queue without inflating throughput. Round only at display time.
    const avgPliesPerSec = elapsedMs > 0 && searchedPlies > 0
      ? (searchedPlies * 1000) / elapsedMs
      : null;
    const estimatedSecondsRemaining =
      avgPliesPerSec && remainingPlies > 0 && searchedPlies >= 8 && elapsedMs >= 1500
        ? Math.ceil(remainingPlies / avgPliesPerSec)
        : null;

    const activeWorkers: ActiveWorkerSnapshot[] = Array.from(inFlight.entries()).map(
      ([workerIndex, slot]) => ({
        workerIndex,
        gameId: slot.game.id,
        runtimeId: slot.worker.getEngineId?.() ?? undefined,
        gameTitle: `${slot.game.white} vs ${slot.game.black}`,
        attempt: slot.attempt,
        currentPly: slot.currentPly,
        totalPlies: slot.totalPlies,
        positionFen: slot.positionFen,
        moveSan: slot.moveSan,
        moveNumber: slot.moveNumber,
        turn: slot.turn,
        nps: slot.nps,
        depth: slot.depth,
        pv: slot.pv,
        telemetry: slot.telemetry,
      })
    );

    const cacheStats = sharedEvalCache.getStats();
    session.workerStats = {
      busyWorkers: inFlight.size,
      readyWorkers: inFlight.size + idlePool.length,
      targetWorkers: scaleState.currentTarget,
      maxWorkers: scaleState.maxWorkers,
      workerReason,
      gamesPerMinute,
      avgPliesPerSec,
      estimatedSecondsRemaining,
      observedSamples: completedThisRun,
      cacheHits: cacheStats.hits,
      cacheMisses: cacheStats.misses,
      activeWorkers,
    };

    // Update desktop preview atomically from ONE stable active slot snapshot; clear when idle.
    const primarySlot = activeWorkers[0];
    if (primarySlot) {
      session.currentPly = primarySlot.currentPly;
      session.totalPliesInCurrentGame = primarySlot.totalPlies;
      session.currentPositionFen = primarySlot.positionFen;
      session.currentMoveSan = primarySlot.moveSan;
      session.currentTurn = primarySlot.turn;
      session.telemetry = primarySlot.telemetry;
      const gIdx = session.games.findIndex((g) => g.id === primarySlot.gameId);
      if (gIdx >= 0) session.currentGameIndex = gIdx;
    } else {
      session.currentPositionFen = undefined;
      session.currentMoveSan = undefined;
      session.currentTurn = undefined;
      session.telemetry = undefined;
    }

    if (!forcePersist) {
      onNotify(session.id, false);
    } else if (session.completedGameIds.length < 2 || session.status !== 'running' ||
               session.games.length < 10 || now - lastCheckpoint >= 1500) {
      flushCheckpoint();
    } else {
      onNotify(session.id, false);
      checkpoint ??= setTimeout(flushCheckpoint, 1500 - (now - lastCheckpoint));
    }
  };

  const cleanupAllWorkers = () => {
    clearInterval(lagTimer);
    if (checkpoint !== undefined) clearTimeout(checkpoint);
    if (typeof window !== 'undefined') window.removeEventListener('pagehide', onHide);
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', resetProbe);
    for (const slot of inFlight.values()) {
      try {
        slot.abortCtrl.abort();
      } catch {}
      try {
        slot.worker.destroy();
      } catch {}
    }
    inFlight.clear();
    for (const entry of idlePool) {
      try {
        entry.engine.destroy();
      } catch {}
    }
    idlePool.length = 0;
  };

  const onParentAbort = () => {
    wakeCoordinator?.();
    for (const slot of inFlight.values()) {
      try {
        slot.abortCtrl.abort();
      } catch {}
    }
  };
  signal.addEventListener('abort', onParentAbort, { once: true });
  options.onRegisterSkipActive?.(() => {
    for (const slot of inFlight.values()) {
      try {
        slot.abortCtrl.abort();
      } catch {}
    }
  });

  const limitMs =
    settings.sessionTimeLimitMinutes > 0
      ? settings.sessionTimeLimitMinutes * 60 * 1000
      : null;

  try {
    if (session.status === 'pending' || session.status === 'paused' || session.status === 'stopped' || session.status === 'error') {
      session.status = 'running';
    }
    syncWorkerStats(true);

    // Loop until queue empty AND no in-flight tasks remain, OR paused/cancelled/time-limited
    while (true) {
      if (!isCurrentRun() || signal.aborted) break;

      if (limitMs && Date.now() - runStartMs >= limitMs) {
        session.status = 'paused';
        session.error = 'Session paused automatically: time limit reached.';
        break;
      }

      // If stopAfterCurrent is set, NEVER dispatch new work — only wait for active slots to drain
      const stoppingAfterCurrent = Boolean(session.stopAfterCurrent);

      // Re-evaluate conservative scaling
      if (!stoppingAfterCurrent) {
        const decision = evaluateAdaptiveScaleStep(scaleState, {
          nowMs: Date.now(),
          remainingUnassignedGames: workQueue.length,
          uiLagMs: measuredUiLagMs,
        });
        scaleState.currentTarget = decision.nextTarget;
        scaleState.cooldownUntilMs = decision.cooldownUntilMs;
        workerReason = decision.reason;
        measuredUiLagMs = 0;
      }

      // Dispatch up to `scaleState.currentTarget` concurrent game slots
      while (
        !stoppingAfterCurrent &&
        !signal.aborted &&
        isCurrentRun() &&
        inFlight.size < scaleState.currentTarget &&
        workQueue.length > 0
      ) {
        const game = workQueue.shift()!;
        const attempt = (attemptCounterByGame.get(game.id) || 0) + 1;
        attemptCounterByGame.set(game.id, attempt);

        // Reuse healthy pooled worker OR create a brand new isolated EngineClient
        const pooled = idlePool.pop();
        const workerIndex = pooled ? pooled.workerIndex : nextWorkerIdx++;
        const engine = pooled ? pooled.engine : createEngine();
        const isReused = Boolean(pooled);
        const gameAbort = new AbortController();

        const slotRecord: InFlightWorkerSlot = {
          worker: engine,
          game,
          attempt,
          currentPly: 0,
          finishedPlies: 0,
          totalPlies: game.plyCount || 0,
          abortCtrl: gameAbort,
        };
        inFlight.set(workerIndex, slotRecord);

        void (async () => {
          try {
            if (signal.aborted || !isCurrentRun()) return;

            // Check cached result first without redundant engine search
            const cached = await storageService.getAnalysisResult(game.id);
            if (!isCurrentRun() || signal.aborted) return;
            if (hasCompleteCachedCoverage(cached, settings.depth, game.plyCount || 0)) {
              if (attemptCounterByGame.get(game.id) !== attempt) return;
              onRecordCompletion(session, game, cached);
              if (isReused) {
                inFlight.delete(workerIndex);
                idlePool.push({ workerIndex, engine });
              }
              completedThisRun += 1;
              scaleState.completedDuringRun += 1;
              return;
            }

            if (!isReused) {
              await engine.configureVariant(variant, {
                isBatch: session.games.length > 1,
                targetDepth: settings.depth || 12,
              });
              await engine.init();
            }
            if (!isCurrentRun() || signal.aborted) return;
            // Reapplying Threads and Hash resets expensive engine resources.
            // Each pool belongs to one session. ucinewgame still clears per-game state.
            if (!isReused) engine.applySettings(1, settings.hashMb);
            searchStartedMs ??= Date.now();

            const isBatchRun = session.games.length > 1;
            // Deterministic node budget + wall-clock safety cap eliminates pathological 10-57s tail positions
            // (measured on real 67-pos game: d12 0.67s, d15 4.10s vs 58.3s [14.2x faster], d18 6.32s vs 163.2s [25.8x faster]).
            const recommendedBatchCap =
              settings.depth <= 12 ? 350 : settings.depth <= 15 ? 450 : 650;
            const recommendedBatchNodeLimit =
              settings.depth <= 12 ? 18000 : settings.depth <= 15 ? 45000 : 75000;
            const effectiveMovetimeMs = isBatchRun
              ? settings.movetimeMs && settings.movetimeMs > 0
                ? Math.min(settings.movetimeMs, recommendedBatchCap)
                : recommendedBatchCap
              : settings.movetimeMs;
            const effectiveNodeLimit = isBatchRun
              ? recommendedBatchNodeLimit
              : settings.depth <= 12
                ? 0
                : settings.depth <= 15
                  ? 120000
                  : 200000;

            const result = await runAnalyze(game, {
              depth: settings.depth,
              movetimeMs: effectiveMovetimeMs,
              depthPriority: !isBatchRun,
              nodeLimit: effectiveNodeLimit,
              isBatch: isBatchRun,
              accuracyMode: session.accuracyMode,
              existingAnalysis: cached || undefined,
              engineClient: engine as unknown as EngineClient,
              resetEngineBeforeStart: isReused,
              sharedEvalCache,
              onPositionStart: (ply, totalPlies, san, turn, fen) => {
                if (
                  !isCurrentRun() ||
                  signal.aborted ||
                  gameAbort.signal.aborted ||
                  attemptCounterByGame.get(game.id) !== attempt ||
                  inFlight.get(workerIndex) !== slotRecord
                ) {
                  return;
                }
                remainingPlies += totalPlies - slotRecord.totalPlies;
                slotRecord.currentPly = ply;
                slotRecord.totalPlies = totalPlies;
                slotRecord.moveSan = san;
                slotRecord.turn = turn;
                slotRecord.positionFen = fen;
                try {
                  slotRecord.moveNumber = parseFullmoveAndTurnFromFen(fen).fullmoveNumber;
                } catch {
                  slotRecord.moveNumber = Math.floor(Math.max(0, ply - 1) / 2) + 1;
                }
                syncWorkerStats(false, ply === 1);
              },
              onProgress: (ply, totalPlies) => {
                if (
                  !isCurrentRun() ||
                  signal.aborted ||
                  gameAbort.signal.aborted ||
                  attemptCounterByGame.get(game.id) !== attempt ||
                  inFlight.get(workerIndex) !== slotRecord
                ) {
                  return;
                }
                const delta = Math.max(0, Math.min(ply, totalPlies) - slotRecord.finishedPlies);
                remainingPlies += totalPlies - slotRecord.totalPlies - delta;
                searchedPlies += delta;
                slotRecord.finishedPlies += delta;
                // Hidden tabs can go many seconds between timer ticks. Actual engine
                // progress can also wake the pool, subject to the usual safety caps.
                if (
                  delta && workQueue.length && scaleState.currentTarget < scaleState.maxWorkers &&
                  typeof document !== 'undefined' && document.hidden &&
                  searchStartedMs !== undefined && Date.now() - searchStartedMs >= 500 &&
                  Date.now() >= scaleState.cooldownUntilMs
                ) {
                  scaleState.consecutiveHealthyChecks = 2;
                  wakeCoordinator?.();
                }
                slotRecord.currentPly = ply;
                slotRecord.totalPlies = totalPlies;
                syncWorkerStats(false);
              },
              onTelemetry: (tele) => {
                if (
                  !isCurrentRun() ||
                  signal.aborted ||
                  gameAbort.signal.aborted ||
                  attemptCounterByGame.get(game.id) !== attempt ||
                  inFlight.get(workerIndex) !== slotRecord
                ) {
                  return;
                }
                slotRecord.nps = tele.nps;
                slotRecord.depth = tele.depth;
                slotRecord.pv = tele.pv;
                slotRecord.telemetry = tele;
                syncWorkerStats(false);
              },
              signal: gameAbort.signal,
            });

            // Stale attempt / cancelled / aborted guard BEFORE committing to IndexedDB
            if (!isCurrentRun() || signal.aborted || gameAbort.signal.aborted) {
              return;
            }
            if (attemptCounterByGame.get(game.id) !== attempt) {
              return;
            }
            if (persistedThisRun.has(game.id)) {
              return;
            }

            // Durable commit rule: persist result BEFORE marking game complete in session!
            const savedResult =
              typeof storageService.saveAnalysisResultWithHistory === 'function'
                ? await storageService.saveAnalysisResultWithHistory(result, true)
                : (await storageService.saveAnalysisResult(result), result);
            if (!isCurrentRun() || signal.aborted || gameAbort.signal.aborted) return;
            persistedThisRun.add(game.id);

            onRecordCompletion(session, game, savedResult);
            completedThisRun += 1;
            scaleState.completedDuringRun += 1;
            searchedGames += 1;

            // Worker healthy -> push back to idle pool if not shutting down
            if (inFlight.get(workerIndex) === slotRecord) {
              inFlight.delete(workerIndex);
              idlePool.push({ workerIndex, engine });
            }
          } catch (err: unknown) {
            const errName = (err as { name?: string })?.name;
            const errMsg = err instanceof Error ? err.message : String(err);

            if (errName === 'AbortError' || signal.aborted) {
              // Destroy aborted worker to guarantee zero leaked background searches
              if (inFlight.get(workerIndex) === slotRecord) {
                inFlight.delete(workerIndex);
              }
              try {
                engine.destroy();
              } catch {}
              // If user explicitly skipped this stuck game without aborting session, record skipped ID
              if (
                gameAbort.signal.aborted &&
                !signal.aborted &&
                isCurrentRun() &&
                attemptCounterByGame.get(game.id) === attempt
              ) {
                if (!session.failedGameIds) session.failedGameIds = [];
                if (!session.failedGameIds.includes(game.id)) {
                  session.failedGameIds = [...session.failedGameIds, game.id];
                }
                workerReason = `Skipped active search for ${game.white} vs ${game.black}`;
              }
              return;
            }

            // Real failure (worker crash OR storage failure): terminate this worker cleanly,
            // throttle down concurrency, and record failed game ID without crashing other slots!
            if (inFlight.get(workerIndex) === slotRecord) {
              inFlight.delete(workerIndex);
            }
            try {
              engine.destroy();
            } catch {}

            if (isCurrentRun() && attemptCounterByGame.get(game.id) === attempt) {
              if (!session.failedGameIds) session.failedGameIds = [];
              if (!session.failedGameIds.includes(game.id)) {
                session.failedGameIds = [...session.failedGameIds, game.id];
              }
              scaleState.recentCrashCount += 1;
              const fallback = evaluateAdaptiveScaleStep(scaleState, {
                nowMs: Date.now(),
                remainingUnassignedGames: workQueue.length,
                uiLagMs: measuredUiLagMs,
                workerFailureOccurred: true,
              });
              scaleState.currentTarget = fallback.nextTarget;
              scaleState.cooldownUntilMs = fallback.cooldownUntilMs;
              workerReason = `${fallback.reason}: ${errMsg}`;
            }
          } finally {
            // Cached, skipped and failed games leave the queue without further searches.
            remainingPlies -= slotRecord.totalPlies - slotRecord.finishedPlies;
            wakeCoordinator?.();
            if (inFlight.get(workerIndex) === slotRecord) {
              inFlight.delete(workerIndex);
              try {
                engine.destroy();
              } catch {}
            }
            if (isCurrentRun()) {
              session.updatedAt = new Date().toISOString();
              syncWorkerStats(true);
            }
          }
        })();
      }

      if (inFlight.size === 0 && (workQueue.length === 0 || stoppingAfterCurrent)) {
        // Nothing running and nothing allowed to start -> exit cleanly
        break;
      }

      // Wake on ANY slot completing, on abort or at the next health check. Polling
      // only newly dispatched tasks left idle workers waiting for a clamped timeout.
      await new Promise<void>((resolve) => {
        wakeCoordinator = resolve;
      });
      wakeCoordinator = undefined;
    }

    // Drain any in-flight tasks cleanly if stopAfterCurrent completed naturally
    if (!isCurrentRun()) {
      return;
    }

    if (session.status === 'running') {
      const doneCount = session.completedGameIds.length;
      if (session.stopAfterCurrent && doneCount < session.gameIds.length) {
        session.status = 'paused';
      } else if (doneCount >= session.gameIds.length) {
        session.status = 'completed';
      } else if ((session.failedGameIds?.length || 0) > 0 && workQueue.length === 0) {
        session.status = doneCount > 0 ? 'paused' : 'error';
        session.error = `${session.failedGameIds!.length} game(s) encountered an error.`;
      }
    }
  } finally {
    signal.removeEventListener('abort', onParentAbort);
    cleanupAllWorkers();
    if (isCurrentRun()) {
      session.currentPositionFen = undefined;
      session.currentMoveSan = undefined;
      session.currentTurn = undefined;
      session.telemetry = undefined;
      const finalCacheStats = sharedEvalCache.getStats();
      session.workerStats = {
        busyWorkers: 0,
        readyWorkers: 0,
        targetWorkers: 0,
        maxWorkers: bounds.maxWorkers,
        workerReason:
          session.status === 'completed'
            ? 'All workers terminated cleanly (batch complete)'
            : 'All workers idle (0 active)',
        gamesPerMinute: session.workerStats?.gamesPerMinute ?? null,
        avgPliesPerSec: session.workerStats?.avgPliesPerSec ?? null,
        observedSamples: completedThisRun,
        cacheHits: finalCacheStats.hits,
        cacheMisses: finalCacheStats.misses,
        activeWorkers: [],
      };
      session.updatedAt = new Date().toISOString();
      onNotify(session.id, true);
    }
  }
}
