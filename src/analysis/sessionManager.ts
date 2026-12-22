import {
  ChessPlatform,
  DeviceCapabilities,
  GameMetadata,
  GameAnalysisResult,
  EngineSettings,
  AnalysisSession,
} from '../types/chess';
import { PlayerIdentity } from '../types/playerIntelligence';
import { storageService, DEFAULT_SETTINGS } from '../storage/indexedDb';
import { engineClient } from '../engine/engineClient';
import { PlayerIdentityService } from '../services/playerIdentityService';
import { DeviceMonitor } from '../services/deviceMonitor';
import {
  CoordinatorWorkerEngine,
  runAdaptiveBatchCoordinator,
} from './workerPoolCoordinator';
import {
  deriveBatchRoster,
  resolvePlayerSideInGame,
  PersonalPlayerScope,
} from '../chess/personalBatchSelector';

export type SessionListener = (session: AnalysisSession) => void;

export interface SessionManagerOptions {
  createEngineClient?: () => CoordinatorWorkerEngine;
  getDeviceCapabilities?: () => Promise<DeviceCapabilities>;
}

// A page reload can interrupt an asynchronous session snapshot. Keep only
// IDs and analysis versions here. Actual results always come from IndexedDB.
const receiptKey = (id: string) => 'chess-review:completed:' + id;

function rememberCompletions(session: AnalysisSession) {
  try {
    sessionStorage.setItem(receiptKey(session.id), JSON.stringify(
      session.completedGameIds.map(id => [id, session.completedResults[id]?.analyzedAt])
    ));
  } catch {
    // Storage may be unavailable in a private context. Persist immediately.
    storageService.saveSession(session).catch(() => {});
  }
}

function forgetCompletions(id: string) {
  try { sessionStorage.removeItem(receiptKey(id)); } catch { /* unavailable */ }
}

export class SessionManager {
  private activeSessions = new Map<string, AnalysisSession>();
  private listeners = new Map<string, Set<SessionListener>>();
  private abortControllers = new Map<string, AbortController>();
  private skipCallbacks = new Map<string, () => void>();
  private runTokens = new Map<string, number>();
  private snapshotEmittedSessions = new Set<string>();
  private nextTokenSeq = 0;
  private options?: SessionManagerOptions;

  constructor(options?: SessionManagerOptions) {
    this.options = options;
  }

  public subscribe(sessionId: string, listener: SessionListener): () => void {
    if (!this.listeners.has(sessionId)) {
      this.listeners.set(sessionId, new Set());
    }
    const set = this.listeners.get(sessionId)!;
    set.add(listener);

    // Initial notification if in-memory
    const existing = this.activeSessions.get(sessionId);
    if (existing) {
      listener({ ...existing });
    } else {
      this.getSession(sessionId).then((s) => {
        if (s && set.has(listener)) listener({ ...s });
      });
    }

    return () => {
      set.delete(listener);
    };
  }

  private notify(sessionId: string, persist = false): void {
    const session = this.activeSessions.get(sessionId);
    if (!session) return;
    if (persist) {
      const stopped = session.status !== 'running';
      storageService.saveSession(session).then(() => {
        if (stopped && session.status !== 'running') forgetCompletions(session.id);
      }).catch(() => {});
    }
    const set = this.listeners.get(sessionId);
    if (set) {
      // Lightweight live progress notification: avoid cloning large completedResults/gameAccuracies maps on every tick!
      const cloned: AnalysisSession = {
        ...session,
        completedGameIds: persist ? [...session.completedGameIds] : session.completedGameIds,
        completedResults: persist ? { ...session.completedResults } : session.completedResults,
        gameAccuracies: persist ? { ...session.gameAccuracies } : session.gameAccuracies,
        workerStats: session.workerStats
          ? {
              ...session.workerStats,
              activeWorkers: [...session.workerStats.activeWorkers],
            }
          : undefined,
      };
      set.forEach((l) => l(cloned));
    }
  }

  /**
   * Creates a new AnalysisSession and persists it in IndexedDB.
   */
  public async createSession(
    games: GameMetadata[],
    settings: EngineSettings = DEFAULT_SETTINGS,
    title?: string,
    player?: string,
    options?: {
      focusPlayerId?: string;
      focusPlatform?: ChessPlatform | 'local' | 'mixed';
      selectionRef?: string;
      weightMode?: 'game' | 'decision';
      identities?: PlayerIdentity[];
    }
  ): Promise<AnalysisSession> {
    const id = `session_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const platform = games[0]?.platform || 'chesscom';

    let identities = options?.identities;
    if (!identities) {
      try {
        identities = await storageService.getAllPlayerIdentities();
      } catch {
        identities = [];
      }
    }

    const roster = deriveBatchRoster(games, {
      explicitPlayer: player,
      explicitPlayerId: options?.focusPlayerId,
      explicitPlatform: options?.focusPlatform,
      identities,
    });
    const dedupedGames = roster.dedupedGames;

    const resolvedPlayer = roster.focus?.username || (player?.trim() ? player.trim() : undefined);
    const resolvedPlayerId =
      roster.focus?.playerId ||
      options?.focusPlayerId ||
      (resolvedPlayer
        ? PlayerIdentityService.buildStablePlayerId(
            options?.focusPlatform && options.focusPlatform !== 'mixed'
              ? options.focusPlatform
              : platform,
            resolvedPlayer
          )
        : undefined);
    const resolvedPlatform =
      roster.focus?.platform || options?.focusPlatform || (dedupedGames.length > 0 ? platform : 'local');

    const session: AnalysisSession = {
      id,
      title:
        title ||
        (dedupedGames.length === 1
          ? `Review: ${dedupedGames[0].white} vs ${dedupedGames[0].black}`
          : resolvedPlayer
            ? `${resolvedPlayer} Batch (${dedupedGames.length} games)`
            : `Batch Analysis (${dedupedGames.length} games)`),
      player: resolvedPlayer,
      focusPlayerId: resolvedPlayerId,
      focusPlatform: resolvedPlatform,
      selectionRef: options?.selectionRef,
      weightMode: options?.weightMode || 'game',
      excludedFromPersonalCount: roster.otherGames,
      platform,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      status: 'pending',
      settings,
      gameIds: dedupedGames.map((g) => g.id),
      games: dedupedGames,
      completedGameIds: [],
      failedGameIds: [],
      currentGameIndex: 0,
      currentPly: 0,
      totalPliesInCurrentGame: dedupedGames[0]?.plyCount || 0,
      completedResults: {},
      gameAccuracies: {},
    };

    this.activeSessions.set(id, session);
    await storageService.saveSession(session);
    this.notify(id);
    return session;
  }

  /**
   * Retrieves a session from memory or IndexedDB.
   */
  public async getSession(sessionId: string): Promise<AnalysisSession | undefined> {
    if (this.activeSessions.has(sessionId)) {
      return this.activeSessions.get(sessionId);
    }
    const fromDb = await storageService.getSession(sessionId);
    // Concurrent subscriptions can resolve after startSession. Never overwrite a live run.
    const live = this.activeSessions.get(sessionId);
    if (live) return live;
    if (fromDb) {
      // Reloading destroys the page's workers. Expose Resume instead of displaying
      // stale running slots forever. Do not start work or rewrite storage on read.
      if (fromDb.status === 'running') {
        await this.recoverCompletions(fromDb);
        const concurrent = this.activeSessions.get(sessionId);
        if (concurrent) return concurrent;
        fromDb.status = fromDb.completedGameIds.length === fromDb.gameIds.length ? 'completed' : 'paused';
        fromDb.stopAfterCurrent = false;
        fromDb.currentPositionFen = undefined;
        fromDb.currentMoveSan = undefined;
        fromDb.currentTurn = undefined;
        fromDb.telemetry = undefined;
        fromDb.workerStats = undefined;
      }
      this.activeSessions.set(sessionId, fromDb);
      return fromDb;
    }
    return undefined;
  }

  /**
   * Starts or resumes processing games in the session using isolated adaptive workers.
   */
  public async startSession(sessionId: string): Promise<void> {
    let session = await this.getSession(sessionId);
    if (!session) throw new Error(`Session ${sessionId} not found`);

    if (session.status === 'running' && this.abortControllers.has(sessionId)) {
      return;
    }

    const runToken = ++this.nextTokenSeq;
    this.runTokens.set(sessionId, runToken);

    const abortController = new AbortController();
    this.abortControllers.set(sessionId, abortController);

    session.status = 'running';
    session.error = undefined;
    session.stopAfterCurrent = false;
    session.failedGameIds = [];
    session.updatedAt = new Date().toISOString();
    this.notify(sessionId, true);

    const capabilities: DeviceCapabilities = await (
      this.options?.getDeviceCapabilities
        ? this.options.getDeviceCapabilities()
        : DeviceMonitor.getDeviceCapabilities()
    ).catch(() => ({
      hardwareConcurrency: 2,
      isWasmSupported: true,
      recommendedPreset: 'balanced' as const,
      recommendedDepth: 12,
    }));

    if (abortController.signal.aborted || this.runTokens.get(sessionId) !== runToken) return;
    try {
      await runAdaptiveBatchCoordinator({
        session,
        runToken,
        capabilities,
        signal: abortController.signal,
        isCurrentRun: () => this.runTokens.get(sessionId) === runToken,
        createEngineClient: this.options?.createEngineClient,
        onRecordCompletion: (s, g, r) => {
          this.recordGameCompletion(s, g, r);
          if (s.games.length >= 10) rememberCompletions(s);
        },
        onNotify: (id, persist) => this.notify(id, persist),
        onRegisterSkipActive: (skipFn) => {
          this.skipCallbacks.set(sessionId, skipFn);
        },
      });

      if (this.runTokens.get(sessionId) !== runToken) return;
      session = this.activeSessions.get(sessionId)!;
      if (session && session.status === 'completed') {
        await storageService.saveSession(session);
        this.notify(sessionId);
        storageService.emitChange?.('batch_completed');

        // Persist immutable profile checkpoints at most once per completed session
        if (!this.snapshotEmittedSessions.has(sessionId)) {
          this.snapshotEmittedSessions.add(sessionId);
          try {
            const participantCounts = new Map<string, number>();
            for (const g of session.games) {
              for (const n of [g.white, g.black]) {
                const clean = (n || '').trim();
                if (!clean || clean === '?') continue;
                participantCounts.set(clean, (participantCounts.get(clean) || 0) + 1);
              }
            }
            const identities = await storageService.getAllPlayerIdentities?.();
            if (identities && identities.length > 0) {
              const topParticipants = Array.from(participantCounts.entries())
                .sort((a, b) => b[1] - a[1])
                .slice(0, 2);
              for (const [name] of topParticipants) {
                const lower = name.toLowerCase();
                const match = identities.find(
                  (p) =>
                    p.username.toLowerCase() === lower ||
                    p.usernameHistory.some((h) => h.toLowerCase() === lower)
                );
                if (match) {
                  await PlayerIdentityService.createProfileSnapshot(
                    match.playerId,
                    `${session.title} (${session.completedGameIds.length}g)`,
                    'analysis_session',
                    [match.username, ...match.usernameHistory]
                  );
                }
              }
            }
          } catch {
            // Non-fatal in minimal storage mocks
          }
        }
      }
    } catch (err: any) {
      if (this.runTokens.get(sessionId) !== runToken) return;
      session = this.activeSessions.get(sessionId)!;
      if (!session) return;

      if (err?.name === 'AbortError') {
        if (session.status !== 'cancelled' && session.status !== 'stopped') {
          session.status = 'paused';
        }
      } else {
        console.error(`Session ${sessionId} error:`, err);
        session.status = 'error';
        session.error = err?.message || 'An error occurred during analysis';
      }
      session.updatedAt = new Date().toISOString();
      await storageService.saveSession(session);
      this.notify(sessionId);
    } finally {
      if (this.runTokens.get(sessionId) === runToken) {
        this.abortControllers.delete(sessionId);
        this.skipCallbacks.delete(sessionId);
      }
    }
  }

  private async recoverCompletions(session: AnalysisSession) {
    try {
      const saved = sessionStorage.getItem(receiptKey(session.id));
      if (!saved) return;
      const versions = new Map<string, string>(JSON.parse(saved));
      const missing = session.games.filter(g =>
        versions.get(g.id) && !session.completedGameIds.includes(g.id)
      );
      const results = await Promise.all(missing.map(g =>
        storageService.getAnalysisResult(g.id).catch(() => undefined)
      ));
      results.forEach((result, i) => {
        const game = missing[i];
        if (result && result.gameId === game.id && result.analyzedAt === versions.get(game.id)) {
          this.recordGameCompletion(session, game, result);
        }
      });
    } catch {
      // A missing or malformed receipt leaves the durable session intact.
    }
  }

  private recordGameCompletion(session: AnalysisSession, game: GameMetadata, result: GameAnalysisResult) {
    if (!session.completedGameIds.includes(game.id)) {
      session.completedGameIds = [...session.completedGameIds, game.id];
    }
    if (session.failedGameIds?.includes(game.id)) {
      session.failedGameIds = session.failedGameIds.filter((fid) => fid !== game.id);
    }
    session.completedResults = {
      ...session.completedResults,
      [game.id]: result,
    };

    const meanAvailable = (w: number | null, b: number | null): number | null => {
      if (w !== null && b !== null) return Math.round(((w + b) / 2) * 10) / 10;
      return w ?? b ?? null;
    };

    let gameAcc: number | null = null;
    if (session.player) {
      const scope: PersonalPlayerScope = {
        playerId: session.focusPlayerId,
        username: session.player,
        platform: session.focusPlatform || session.platform,
        strictPlatform: Boolean(session.focusPlatform && session.focusPlatform !== 'mixed'),
      };
      const side = resolvePlayerSideInGame(game, scope);
      if (side === 'w') {
        gameAcc = result.whiteAccuracy;
      } else if (side === 'b') {
        gameAcc = result.blackAccuracy;
      } else {
        // Excluded from personal average: NEVER fall back to combining opponents' scores!
        gameAcc = null;
      }
    } else {
      gameAcc = meanAvailable(result.whiteAccuracy, result.blackAccuracy);
    }

    if (gameAcc !== null && Number.isFinite(gameAcc)) {
      session.gameAccuracies[game.id] = gameAcc;
    } else if (session.player) {
      // Ensure stale combined entry never lingers for an excluded game
      delete session.gameAccuracies[game.id];
    }

    // Running personal/neutral mean strictly across games with valid scope accuracy
    const validAccuracies = session.completedGameIds
      .map((id) => session.gameAccuracies[id])
      .filter((acc): acc is number => typeof acc === 'number' && !isNaN(acc));

    if (validAccuracies.length > 0) {
      const sum = validAccuracies.reduce((a, b) => a + b, 0);
      session.runningAverageAccuracy = Math.round((sum / validAccuracies.length) * 10) / 10;
    } else {
      session.runningAverageAccuracy = undefined;
    }
  }

  /**
   * Pauses the active analysis session cleanly, preserving completed results.
   */
  public pauseSession(sessionId: string): void {
    const session = this.activeSessions.get(sessionId);
    if (!session) return;
    this.runTokens.set(sessionId, ++this.nextTokenSeq);
    session.status = 'paused';
    session.stopAfterCurrent = false;
    session.updatedAt = new Date().toISOString();
    if (session.workerStats) {
      session.workerStats = {
        ...session.workerStats,
        busyWorkers: 0,
        readyWorkers: 0,
        targetWorkers: 0,
        estimatedSecondsRemaining: null,
        activeWorkers: [],
        workerReason: 'Paused (all workers stopped cleanly)',
      };
    }
    const controller = this.abortControllers.get(sessionId);
    if (controller) {
      controller.abort();
      this.abortControllers.delete(sessionId);
    }
    this.notify(sessionId, true);
  }

  /**
   * Stops dispatching new games immediately and finishes active in-flight games cleanly.
   */
  public stopAfterCurrentGame(sessionId: string): void {
    const session = this.activeSessions.get(sessionId);
    if (!session) return;
    session.stopAfterCurrent = true;
    session.updatedAt = new Date().toISOString();
    this.notify(sessionId, true);
  }

  /**
   * Skips active in-flight search(es) without cancelling remaining queue items.
   */
  public cancelCurrentSearch(sessionId: string): void {
    const skipFn = this.skipCallbacks.get(sessionId);
    if (skipFn) {
      skipFn();
      return;
    }
    const controller = this.abortControllers.get(sessionId);
    if (controller) {
      controller.abort();
    }
    engineClient.stop();
  }

  /**
   * Cancels the entire session explicitly while preserving completed results.
   */
  public cancelSession(sessionId: string): void {
    const session = this.activeSessions.get(sessionId);
    if (!session) return;
    this.runTokens.set(sessionId, ++this.nextTokenSeq);
    session.status = 'cancelled';
    session.stopAfterCurrent = false;
    session.updatedAt = new Date().toISOString();
    if (session.workerStats) {
      session.workerStats = {
        ...session.workerStats,
        busyWorkers: 0,
        readyWorkers: 0,
        activeWorkers: [],
        workerReason: 'Cancelled (completed results preserved)',
      };
    }
    const controller = this.abortControllers.get(sessionId);
    if (controller) {
      controller.abort();
      this.abortControllers.delete(sessionId);
    }
    this.notify(sessionId, true);
  }

  /**
   * Restarts analysis for a specific game in the session.
   */
  public async restartGameInSession(sessionId: string, gameId: string): Promise<void> {
    const session = await this.getSession(sessionId);
    if (!session) return;

    session.completedGameIds = session.completedGameIds.filter((id) => id !== gameId);
    delete session.completedResults[gameId];
    delete session.gameAccuracies[gameId];

    // Recalculate average
    const validAccuracies = session.completedGameIds
      .map((id) => session.gameAccuracies[id])
      .filter((acc) => typeof acc === 'number' && !isNaN(acc));

    session.runningAverageAccuracy =
      validAccuracies.length > 0
        ? Math.round((validAccuracies.reduce((a, b) => a + b, 0) / validAccuracies.length) * 10) / 10
        : undefined;

    await storageService.saveSession(session);
    this.notify(sessionId);
    this.startSession(sessionId);
  }

  /**
   * Resets and restarts an entire batch analysis session cleanly.
   */
  public async restartSession(sessionId: string): Promise<void> {
    const session = await this.getSession(sessionId);
    if (!session) return;

    session.completedGameIds = [];
    session.failedGameIds = [];
    session.completedResults = {};
    session.gameAccuracies = {};
    session.runningAverageAccuracy = undefined;
    session.currentGameIndex = 0;
    session.currentPly = 0;
    session.stopAfterCurrent = false;
    session.error = undefined;
    session.status = 'pending';
    session.updatedAt = new Date().toISOString();

    await storageService.saveSession(session);
    this.notify(sessionId);
    this.startSession(sessionId);
  }
}

export const sessionManager = new SessionManager();
