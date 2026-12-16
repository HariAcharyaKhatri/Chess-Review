import { openDB, DBSchema, IDBPDatabase } from 'idb';
import { GameMetadata, GameAnalysisResult, EngineSettings, PlayerStats, AnalysisSession, BenchmarkResult } from '../types/chess';
import {
  DataRetentionMode,
  GameAnalysisSummary,
  LiveEvent,
  PlayerIdentity,
  PlayerRatingSnapshot,
  ProfileSnapshot,
  StorageRepository,
  StorageUsageSummary,
  SynchronizationCheckpoint,
} from '../types/playerIntelligence';
import { PgnParser } from '../chess/pgnParser';
import { PuzzleGenerationService } from '../services/puzzleGenerationService';
import { RepertoireService } from '../services/repertoireService';
import { PlayerSummaryService } from '../services/playerSummaryService';
import {
  isValidBoardTheme,
  isValidPieceStyle,
  syncAppearanceFromSettings,
} from '../utils/appearancePreferences';
import { applyThemeMode } from '../utils/themeManager';

export const DEFAULT_SETTINGS: EngineSettings = {
  preset: 'balanced',
  depth: 12,
  movetimeMs: 1500,
  threads: 1,
  hashMb: 32,
  sessionTimeLimitMinutes: 10,
  boardTheme: 'green',
  pieceStyle: 'chessnut',
  themeMode: 'dark',
  showCoordinates: true,
  animationSpeed: 'normal',
  showLegalMoveMarkers: true,
  showLastMoveHighlight: true,
  soundEnabled: true,
  engineVariant: 'auto',
  accuracyMode: 'standard',
  showWdl: true,
  humanPredictionEnabled: true,
  humanSelfElo: 1500,
  humanOppoElo: 1500,
  showHumanArrow: true,
  autoAnalyze: true,
  multipv: 1,
};

interface ChessAppDB extends DBSchema {
  games: {
    key: string;
    value: GameMetadata;
    indexes: { 'by-date': string; 'by-platform': string; 'by-white': string; 'by-black': string };
  };
  analysisResults: {
    key: string;
    value: GameAnalysisResult;
    indexes: { 'by-date': string };
  };
  playerProfiles: {
    key: string;
    value: PlayerStats;
  };
  settings: {
    key: string;
    value: any;
  };
  sessions: {
    key: string;
    value: AnalysisSession;
    indexes: { 'by-date': string; 'by-status': string };
  };
  benchmarks: {
    key: string;
    value: BenchmarkResult;
  };
  playerIdentities: {
    key: string;
    value: PlayerIdentity;
    indexes: { 'by-username': string; 'by-platform': string };
  };
  ratingSnapshots: {
    key: string;
    value: PlayerRatingSnapshot;
    indexes: { 'by-player': string; 'by-date': string };
  };
  gameSummaries: {
    key: string;
    value: GameAnalysisSummary;
    indexes: { 'by-date': string; 'by-platform': string; 'by-white': string; 'by-black': string };
  };
  profileSnapshots: {
    key: string;
    value: ProfileSnapshot;
    indexes: { 'by-player': string; 'by-date': string };
  };
  syncCheckpoints: {
    key: string;
    value: SynchronizationCheckpoint;
  };
  liveBroadcasts: {
    key: string;
    value: LiveEvent;
  };
}

const DB_NAME = 'chess_player_analytics_db';
const DB_VERSION = 3;

export type StorageChangeType =
  | 'games_updated'
  | 'game_deleted'
  | 'analysis_saved'
  | 'identity_updated'
  | 'snapshot_saved'
  | 'backup_restored'
  | 'settings_updated'
  | 'batch_completed'
  | 'data_cleared';

export interface StorageChangeEvent {
  type: StorageChangeType;
  gameId?: string;
  playerId?: string;
  timestamp: number;
}

export type StorageChangeListener = (event: StorageChangeEvent) => void;

function buildFallbackPlayerId(
  platform: GameMetadata['platform'] | 'fide' | 'local',
  username: string,
  platformAccountId?: string,
  fideId?: string
): string {
  if (fideId && platform === 'fide') return `fide:${fideId.trim()}`;
  if (platformAccountId && (platform === 'chesscom' || platform === 'lichess')) {
    return `${platform}:id_${platformAccountId.trim().toLowerCase()}`;
  }
  return `${platform}:${username.trim().toLowerCase().replace(/\s+/g, '_')}`;
}

export function isLegacyOrOutdatedAnalysis(result: GameAnalysisResult | undefined): boolean {
  if (!result) return false;
  if (result.engineId === 'stockfish-10') return true;
  if (!result.engineId) {
    const ver = (result.engineVersion || '').toLowerCase();
    if (!ver || ver.includes('stockfish 10')) return true;
  }
  return false;
}

class StorageService {
  private dbPromise: Promise<IDBPDatabase<ChessAppDB>> | null = null;
  private changeListeners = new Set<StorageChangeListener>();

  subscribe(listener: StorageChangeListener): () => void {
    this.changeListeners.add(listener);
    return () => {
      this.changeListeners.delete(listener);
    };
  }

  emitChange(type: StorageChangeType, details?: { gameId?: string; playerId?: string }): void {
    const evt: StorageChangeEvent = {
      type,
      gameId: details?.gameId,
      playerId: details?.playerId,
      timestamp: Date.now(),
    };
    this.changeListeners.forEach((listener) => {
      try {
        listener(evt);
      } catch {
        // Ignore subscriber errors during notification
      }
    });
  }

  private async getDB(): Promise<IDBPDatabase<ChessAppDB>> {
    if (!this.dbPromise) {
      this.dbPromise = openDB<ChessAppDB>(DB_NAME, DB_VERSION, {
        upgrade(db, oldVersion) {
          // Games Store
          if (!db.objectStoreNames.contains('games')) {
            const gameStore = db.createObjectStore('games', { keyPath: 'id' });
            gameStore.createIndex('by-date', 'date');
            gameStore.createIndex('by-platform', 'platform');
            gameStore.createIndex('by-white', 'white');
            gameStore.createIndex('by-black', 'black');
          }

          // Analysis Results Store
          if (!db.objectStoreNames.contains('analysisResults')) {
            const analysisStore = db.createObjectStore('analysisResults', { keyPath: 'gameId' });
            analysisStore.createIndex('by-date', 'analyzedAt');
          }

          // Player Profiles Store
          if (!db.objectStoreNames.contains('playerProfiles')) {
            db.createObjectStore('playerProfiles', { keyPath: 'username' });
          }

          // Settings Store
          if (!db.objectStoreNames.contains('settings')) {
            db.createObjectStore('settings');
          }

          // Version 2 stores: Sessions & Benchmarks
          if (oldVersion < 2) {
            if (!db.objectStoreNames.contains('sessions')) {
              const sessionStore = db.createObjectStore('sessions', { keyPath: 'id' });
              sessionStore.createIndex('by-date', 'createdAt');
              sessionStore.createIndex('by-status', 'status');
            }

            if (!db.objectStoreNames.contains('benchmarks')) {
              db.createObjectStore('benchmarks', { keyPath: 'date' });
            }
          }

          // Version 3 stores: Permanent Player Intelligence, Summaries, Ratings, Snapshots, Sync & Live Broadcasts
          if (oldVersion < 3) {
            if (!db.objectStoreNames.contains('playerIdentities')) {
              const pStore = db.createObjectStore('playerIdentities', { keyPath: 'playerId' });
              pStore.createIndex('by-username', 'username');
              pStore.createIndex('by-platform', 'platform');
            }
            if (!db.objectStoreNames.contains('ratingSnapshots')) {
              const rStore = db.createObjectStore('ratingSnapshots', { keyPath: 'id' });
              rStore.createIndex('by-player', 'playerId');
              rStore.createIndex('by-date', 'capturedAt');
            }
            if (!db.objectStoreNames.contains('gameSummaries')) {
              const sStore = db.createObjectStore('gameSummaries', { keyPath: 'gameId' });
              sStore.createIndex('by-date', 'date');
              sStore.createIndex('by-platform', 'platform');
              sStore.createIndex('by-white', 'white');
              sStore.createIndex('by-black', 'black');
            }
            if (!db.objectStoreNames.contains('profileSnapshots')) {
              const psStore = db.createObjectStore('profileSnapshots', { keyPath: 'id' });
              psStore.createIndex('by-player', 'playerId');
              psStore.createIndex('by-date', 'createdAt');
            }
            if (!db.objectStoreNames.contains('syncCheckpoints')) {
              db.createObjectStore('syncCheckpoints', { keyPath: 'playerId' });
            }
            if (!db.objectStoreNames.contains('liveBroadcasts')) {
              db.createObjectStore('liveBroadcasts', { keyPath: 'id' });
            }
          }
        },
      });
    }
    return this.dbPromise;
  }

  // --- Games CRUD ---

  async saveGame(game: GameMetadata): Promise<void> {
    const db = await this.getDB();
    await db.put('games', game);
    this.emitChange('games_updated', { gameId: game.id });
  }

  async saveGames(games: GameMetadata[]): Promise<void> {
    const db = await this.getDB();
    const tx = db.transaction('games', 'readwrite');
    await Promise.all(games.map((g) => tx.store.put(g)));
    await tx.done;
    if (games.length > 0) this.emitChange('games_updated');
  }

  /**
   * Saves games idempotently without duplicating existing records or overwriting existing game entries.
   */
  async saveGamesIdempotent(games: GameMetadata[]): Promise<{
    savedCount: number;
    skippedDuplicates: number;
    savedGames: GameMetadata[];
  }> {
    const db = await this.getDB();
    const tx = db.transaction('games', 'readwrite');
    let savedCount = 0;
    let skippedDuplicates = 0;
    const savedGames: GameMetadata[] = [];
    const seenBatch = new Set<string>();

    for (const g of games) {
      if (seenBatch.has(g.id)) {
        skippedDuplicates++;
        continue;
      }
      seenBatch.add(g.id);
      const existing = await tx.store.get(g.id);
      if (existing) {
        skippedDuplicates++;
      } else {
        await tx.store.put(g);
        savedGames.push(g);
        savedCount++;
      }
    }
    await tx.done;
    if (savedCount > 0) this.emitChange('games_updated');
    return { savedCount, skippedDuplicates, savedGames };
  }

  async getGame(id: string): Promise<GameMetadata | undefined> {
    const db = await this.getDB();
    return db.get('games', id);
  }

  async getAllGames(): Promise<GameMetadata[]> {
    const db = await this.getDB();
    return db.getAll('games');
  }

  async deleteGame(id: string): Promise<void> {
    const db = await this.getDB();
    const tx = db.transaction(['games', 'analysisResults', 'gameSummaries'], 'readwrite');
    await tx.objectStore('games').delete(id);
    await tx.objectStore('analysisResults').delete(id);
    await tx.objectStore('gameSummaries').delete(id);
    await tx.done;
    this.emitChange('game_deleted', { gameId: id });
  }

  /**
   * Deletes the raw PGN (`games`) and full move-by-move `analysisResults` to free storage
   * while permanently retaining the `GameAnalysisSummary` so career totals & classifications stay intact.
   */
  async deleteRawGamePreserveSummary(gameId: string): Promise<GameAnalysisSummary | null> {
    const db = await this.getDB();
    let summary = await db.get('gameSummaries', gameId);
    if (!summary) {
      const game = await db.get('games', gameId);
      const res = await db.get('analysisResults', gameId);
      if (game && res) {
        summary = PlayerSummaryService.buildSummary(game, res, 'summary_only', false, false);
      }
    } else {
      summary = {
        ...summary,
        retentionMode: 'summary_only',
        hasRawPgn: false,
        hasDetailedAnalysis: false,
        summaryUpdatedAt: new Date().toISOString(),
      };
    }

    const tx = db.transaction(['games', 'analysisResults', 'gameSummaries'], 'readwrite');
    if (summary) {
      await tx.objectStore('gameSummaries').put(summary);
    }
    await tx.objectStore('games').delete(gameId);
    await tx.objectStore('analysisResults').delete(gameId);
    await tx.done;
    this.emitChange('game_deleted', { gameId });
    return summary || null;
  }

  // --- Analysis Results CRUD ---

  async saveAnalysisResult(
    result: GameAnalysisResult,
    options?: { retentionMode?: DataRetentionMode; gameOverride?: GameMetadata }
  ): Promise<void> {
    const settings = await this.getSettings();
    const mode: DataRetentionMode = options?.retentionMode || settings.retentionMode || 'full';
    if (mode === 'temporary') {
      return;
    }

    const db = await this.getDB();
    const game = options?.gameOverride || (await db.get('games', result.gameId));
    const existingIdentities = game ? await db.getAll('playerIdentities') : [];

    const ensureIdentityForSide = async (
      identitiesStore: any,
      name: string,
      platform: GameMetadata['platform'],
      accountId?: string,
      fideId?: string,
      title?: string
    ): Promise<string | undefined> => {
      const clean = (name || '').trim();
      if (!clean || clean === '?' || clean === 'White' || clean === 'Black') return undefined;
      const effectivePlatform: GameMetadata['platform'] | 'fide' | 'local' = fideId ? 'fide' : platform;
      const lower = clean.toLowerCase();
      let found = existingIdentities.find(
        (p) =>
          p.platform === effectivePlatform &&
          ((accountId && p.platformAccountId?.toLowerCase() === accountId.toLowerCase()) ||
            (fideId && p.fideId === fideId) ||
            p.username.toLowerCase() === lower ||
            p.usernameHistory.some((h) => h.toLowerCase() === lower))
      );
      if (!found) {
        const playerId = buildFallbackPlayerId(effectivePlatform, clean, accountId, fideId);
        found = {
          playerId,
          canonicalKey: `${effectivePlatform}:${lower}`,
          platform: effectivePlatform,
          platformAccountId: accountId,
          username: clean,
          usernameHistory: [],
          title,
          fideId,
          firstRecordedAt: new Date().toISOString(),
          followed: false,
          bookmarked: false,
          linkedPlayerIds: [],
          importedGameCount: 1,
          analysedGameCount: 1,
          currentRatings: {},
        };
        existingIdentities.push(found);
        await identitiesStore.put(found);
      }
      return found.playerId;
    };

    if (mode === 'summary_only') {
      if (game) {
        const summary = PlayerSummaryService.buildSummary(game, result, 'summary_only', false, false);
        const tx = db.transaction(['games', 'analysisResults', 'gameSummaries', 'playerIdentities'], 'readwrite');
        const idStore = tx.objectStore('playerIdentities');
        summary.whitePlayerId = await ensureIdentityForSide(idStore, game.white, game.platform, game.whiteUuid, game.whiteFideId, game.whiteTitle);
        summary.blackPlayerId = await ensureIdentityForSide(idStore, game.black, game.platform, game.blackUuid, game.blackFideId, game.blackTitle);
        await tx.objectStore('gameSummaries').put(summary);
        await tx.objectStore('games').delete(result.gameId);
        await tx.objectStore('analysisResults').delete(result.gameId);
        await tx.done;
        this.emitChange('analysis_saved', { gameId: result.gameId });
      }
      return;
    }

    if (game) {
      const summary = PlayerSummaryService.buildSummary(game, result, 'full', true, true);
      const tx = db.transaction(['analysisResults', 'gameSummaries', 'playerIdentities'], 'readwrite');
      const idStore = tx.objectStore('playerIdentities');
      summary.whitePlayerId = await ensureIdentityForSide(idStore, game.white, game.platform, game.whiteUuid, game.whiteFideId, game.whiteTitle);
      summary.blackPlayerId = await ensureIdentityForSide(idStore, game.black, game.platform, game.blackUuid, game.blackFideId, game.blackTitle);
      await tx.objectStore('analysisResults').put(result);
      await tx.objectStore('gameSummaries').put(summary);
      await tx.done;
    } else {
      await db.put('analysisResults', result);
    }
    this.emitChange('analysis_saved', { gameId: result.gameId });
  }

  async saveAnalysisResultWithHistory(
    result: GameAnalysisResult,
    preservePrevious: boolean = true
  ): Promise<GameAnalysisResult> {
    const existing = await this.getAnalysisResult(result.gameId);
    let toSave = result;
    if (preservePrevious && existing && !result.previousAnalysis) {
      const { previousAnalysis: _ignored, ...existingFlat } = existing;
      toSave = { ...result, previousAnalysis: existingFlat };
    }
    await this.saveAnalysisResult(toSave);
    return toSave;
  }

  async updateOngoingGame(updatedGame: GameMetadata): Promise<GameMetadata> {
    const existing = await this.getGame(updatedGame.id);
    const merged: GameMetadata = {
      ...(existing || updatedGame),
      ...updatedGame,
      id: existing ? existing.id : updatedGame.id,
      updatedAt: new Date().toISOString(),
    };
    await this.saveGame(merged);
    return merged;
  }

  /**
   * Finds possible duplicate games without automatically deleting or merging ambiguous records.
   * Groups by sourceGameId, normalized URL, or (white, black, date, canonical move prefix).
   */
  findPossibleDuplicates(games: GameMetadata[]): Array<{
    key: string;
    reason: string;
    games: GameMetadata[];
  }> {
    const groups = new Map<string, { reason: string; games: GameMetadata[] }>();
    const normalize = (s?: string) => (s || '').trim().toLowerCase();

    for (const g of games) {
      let key = '';
      let reason = '';
      if (g.sourceGameId) {
        key = `src:${g.platform}:${g.sourceGameId}`;
        reason = 'Matching platform game ID';
      } else if (g.url && g.url.trim()) {
        key = `url:${normalize(g.url)}`;
        reason = 'Matching game URL';
      } else {
        const movesPrefix = (g.pgn || '')
          .replace(/\[[^\]]*\]/g, ' ')
          .replace(/\{[^}]*\}/g, ' ')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 80);
        key = `sig:${normalize(g.white)}|${normalize(g.black)}|${normalize(g.date)}|${movesPrefix}`;
        reason = 'Matching players, date, and opening moves';
      }

      const existing = groups.get(key);
      if (existing) {
        existing.games.push(g);
      } else {
        groups.set(key, { reason, games: [g] });
      }
    }

    return Array.from(groups.entries())
      .filter(([, v]) => v.games.length > 1)
      .map(([key, v]) => ({ key, reason: v.reason, games: v.games }));
  }

  /**
   * Safely merges a verified duplicate game into the primary record, preserving analysis results.
   */
  async mergeDuplicateGames(primaryId: string, duplicateId: string): Promise<void> {
    if (primaryId === duplicateId) return;
    const primary = await this.getGame(primaryId);
    const duplicate = await this.getGame(duplicateId);
    if (!primary || !duplicate) return;

    const primaryAnalysis = await this.getAnalysisResult(primaryId);
    const duplicateAnalysis = await this.getAnalysisResult(duplicateId);

    // Prefer completed result and richer metadata
    const mergedGame: GameMetadata = {
      ...duplicate,
      ...primary,
      id: primary.id,
      result: primary.result !== '*' ? primary.result : duplicate.result,
      timeControlDisplay: primary.timeControlDisplay || duplicate.timeControlDisplay,
      timeControlDescription: primary.timeControlDescription || duplicate.timeControlDescription,
      endTime: primary.endTime || duplicate.endTime,
      sourceGameId: primary.sourceGameId || duplicate.sourceGameId,
      round: primary.round || duplicate.round,
      updatedAt: new Date().toISOString(),
    };
    await this.saveGame(mergedGame);

    if (!primaryAnalysis && duplicateAnalysis) {
      await this.saveAnalysisResult({ ...duplicateAnalysis, gameId: primaryId });
    } else if (primaryAnalysis && duplicateAnalysis && !primaryAnalysis.previousAnalysis) {
      const { previousAnalysis: _ignored, ...dupFlat } = duplicateAnalysis;
      await this.saveAnalysisResult({ ...primaryAnalysis, previousAnalysis: dupFlat });
    }

    await this.deleteGame(duplicateId);
  }

  /**
   * Previews safe metadata repairs for existing library games by re-parsing their stored PGNs.
   */
  async previewLibraryMetadataRepair(): Promise<Array<{
    gameId: string;
    white: string;
    black: string;
    changes: Array<{ field: string; before: string; after: string }>;
  }>> {
    const games = await this.getAllGames();
    const previews: Array<{
      gameId: string;
      white: string;
      black: string;
      changes: Array<{ field: string; before: string; after: string }>;
    }> = [];

    for (const g of games) {
      if (!g.pgn) continue;
      const parsedGame = PgnParser.parseGame(g.pgn, g.platform);
      if (!parsedGame) continue;
      const parsed = parsedGame.metadata;
      const changes: Array<{ field: string; before: string; after: string }> = [];

      const isPlatformAuthoritative = g.platform === 'chesscom' || g.platform === 'lichess';
      const canUpdateTimeClass =
        parsed.timeClass !== g.timeClass &&
        parsed.timeClass !== 'unknown' &&
        (!isPlatformAuthoritative || g.timeClass === 'unknown');

      if (canUpdateTimeClass) {
        changes.push({ field: 'timeClass', before: g.timeClass, after: parsed.timeClass });
      }
      if (parsed.timeControlDisplay && parsed.timeControlDisplay !== 'Unknown' && parsed.timeControlDisplay !== g.timeControlDisplay) {
        changes.push({
          field: 'timeControlDisplay',
          before: g.timeControlDisplay || '—',
          after: parsed.timeControlDisplay,
        });
      }
      if (parsed.round && parsed.round !== g.round) {
        changes.push({ field: 'round', before: g.round || '—', after: parsed.round });
      }
      if (parsed.endTime && !g.endTime) {
        changes.push({ field: 'endTime', before: '—', after: new Date(parsed.endTime).toISOString() });
      }

      if (changes.length > 0) {
        previews.push({ gameId: g.id, white: g.white, black: g.black, changes });
      }
    }
    return previews;
  }

  /**
   * Applies metadata repairs to stored games while preserving all existing analysis results.
   */
  async applyLibraryMetadataRepair(): Promise<{ repairedCount: number }> {
    const games = await this.getAllGames();
    let repairedCount = 0;

    for (const g of games) {
      if (!g.pgn) continue;
      const parsedGame = PgnParser.parseGame(g.pgn, g.platform);
      if (!parsedGame) continue;
      const parsed = parsedGame.metadata;

      const isPlatformAuthoritative = g.platform === 'chesscom' || g.platform === 'lichess';
      const canUpdateTimeClass =
        parsed.timeClass !== g.timeClass &&
        parsed.timeClass !== 'unknown' &&
        (!isPlatformAuthoritative || g.timeClass === 'unknown');

      const needsUpdate =
        canUpdateTimeClass ||
        (parsed.timeControlDisplay && parsed.timeControlDisplay !== 'Unknown' && parsed.timeControlDisplay !== g.timeControlDisplay) ||
        (parsed.round && parsed.round !== g.round) ||
        (parsed.endTime && !g.endTime);

      if (needsUpdate) {
        await this.saveGame({
          ...g,
          timeClass: canUpdateTimeClass ? parsed.timeClass : g.timeClass,
          timeControl: parsed.timeControl || g.timeControl,
          timeControlDisplay:
            parsed.timeControlDisplay && parsed.timeControlDisplay !== 'Unknown'
              ? parsed.timeControlDisplay
              : g.timeControlDisplay,
          timeControlDescription: parsed.timeControlDescription || g.timeControlDescription,
          round: parsed.round || g.round,
          endTime: g.endTime || parsed.endTime,
          updatedAt: new Date().toISOString(),
        });
        repairedCount++;
      }
    }
    return { repairedCount };
  }

  async getAnalysisResult(gameId: string): Promise<GameAnalysisResult | undefined> {
    const db = await this.getDB();
    return db.get('analysisResults', gameId);
  }

  async deleteAnalysisResult(gameId: string): Promise<void> {
    const db = await this.getDB();
    await db.delete('analysisResults', gameId);
  }

  async getAllAnalysisResults(): Promise<GameAnalysisResult[]> {
    const db = await this.getDB();
    return db.getAll('analysisResults');
  }

  // --- Sessions CRUD ---

  async saveSession(session: AnalysisSession): Promise<void> {
    const db = await this.getDB();
    await db.put('sessions', session);
  }

  async getSession(id: string): Promise<AnalysisSession | undefined> {
    const db = await this.getDB();
    return db.get('sessions', id);
  }

  async getAllSessions(): Promise<AnalysisSession[]> {
    const db = await this.getDB();
    return db.getAll('sessions');
  }

  async deleteSession(id: string): Promise<void> {
    const db = await this.getDB();
    await db.delete('sessions', id);
  }

  // --- Benchmarks CRUD ---

  async saveBenchmark(benchmark: BenchmarkResult): Promise<void> {
    const db = await this.getDB();
    await db.put('benchmarks', benchmark);
  }

  async getLatestBenchmark(): Promise<BenchmarkResult | undefined> {
    const db = await this.getDB();
    const all = await db.getAll('benchmarks');
    if (all.length === 0) return undefined;
    return all.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())[0];
  }

  // --- Settings CRUD ---

  async getSettings(): Promise<EngineSettings> {
    try {
      const db = await this.getDB();
      const settings = await db.get('settings', 'engine_settings');
      return settings ? { ...DEFAULT_SETTINGS, ...settings } : DEFAULT_SETTINGS;
    } catch {
      return DEFAULT_SETTINGS;
    }
  }

  async saveSettings(settings: Partial<EngineSettings>): Promise<void> {
    const db = await this.getDB();
    const current = await this.getSettings();
    const merged = { ...current, ...settings };
    await db.put('settings', merged, 'engine_settings');
    syncAppearanceFromSettings(merged);
    if (merged.themeMode === 'dark' || merged.themeMode === 'light' || merged.themeMode === 'system') {
      applyThemeMode(merged.themeMode);
    }
    this.emitChange('settings_updated');
  }

  // --- Permanent Player Intelligence, Summaries & Live CRUD (DB v3) ---

  async savePlayerIdentity(player: PlayerIdentity): Promise<void> {
    const db = await this.getDB();
    await db.put('playerIdentities', player);
    this.emitChange('identity_updated', { playerId: player.playerId });
  }

  async getPlayerIdentity(playerId: string): Promise<PlayerIdentity | undefined> {
    const db = await this.getDB();
    return db.get('playerIdentities', playerId);
  }

  async getAllPlayerIdentities(): Promise<PlayerIdentity[]> {
    const db = await this.getDB();
    return db.getAll('playerIdentities');
  }

  async deletePlayerIdentity(playerId: string): Promise<void> {
    const db = await this.getDB();
    await db.delete('playerIdentities', playerId);
  }

  async saveRatingSnapshot(snapshot: PlayerRatingSnapshot): Promise<void> {
    const db = await this.getDB();
    await db.put('ratingSnapshots', snapshot);
    this.emitChange('snapshot_saved', { playerId: snapshot.playerId });
  }

  async getRatingSnapshotsByPlayer(playerId: string): Promise<PlayerRatingSnapshot[]> {
    const db = await this.getDB();
    return db.getAllFromIndex('ratingSnapshots', 'by-player', playerId);
  }

  async getAllRatingSnapshots(): Promise<PlayerRatingSnapshot[]> {
    const db = await this.getDB();
    return db.getAll('ratingSnapshots');
  }

  async saveGameSummary(summary: GameAnalysisSummary): Promise<void> {
    const db = await this.getDB();
    await db.put('gameSummaries', summary);
  }

  async getGameSummary(gameId: string): Promise<GameAnalysisSummary | undefined> {
    const db = await this.getDB();
    return db.get('gameSummaries', gameId);
  }

  async getAllGameSummaries(): Promise<GameAnalysisSummary[]> {
    const db = await this.getDB();
    return db.getAll('gameSummaries');
  }

  async deleteGameSummary(gameId: string): Promise<void> {
    const db = await this.getDB();
    await db.delete('gameSummaries', gameId);
  }

  async saveProfileSnapshot(snapshot: ProfileSnapshot): Promise<void> {
    const db = await this.getDB();
    await db.put('profileSnapshots', snapshot);
    this.emitChange('snapshot_saved', { playerId: snapshot.playerId });
  }

  async getProfileSnapshotsByPlayer(playerId: string): Promise<ProfileSnapshot[]> {
    const db = await this.getDB();
    return db.getAllFromIndex('profileSnapshots', 'by-player', playerId);
  }

  async getAllProfileSnapshots(): Promise<ProfileSnapshot[]> {
    const db = await this.getDB();
    return db.getAll('profileSnapshots');
  }

  async saveSyncCheckpoint(checkpoint: SynchronizationCheckpoint): Promise<void> {
    const db = await this.getDB();
    await db.put('syncCheckpoints', checkpoint);
  }

  async getSyncCheckpoint(playerId: string): Promise<SynchronizationCheckpoint | undefined> {
    const db = await this.getDB();
    return db.get('syncCheckpoints', playerId);
  }

  async getAllSyncCheckpoints(): Promise<SynchronizationCheckpoint[]> {
    const db = await this.getDB();
    return db.getAll('syncCheckpoints');
  }

  async saveLiveBroadcast(event: LiveEvent): Promise<void> {
    const db = await this.getDB();
    await db.put('liveBroadcasts', event);
  }

  async getLiveBroadcast(id: string): Promise<LiveEvent | undefined> {
    const db = await this.getDB();
    return db.get('liveBroadcasts', id);
  }

  async getAllLiveBroadcasts(): Promise<LiveEvent[]> {
    const db = await this.getDB();
    return db.getAll('liveBroadcasts');
  }

  async deleteLiveBroadcast(id: string): Promise<void> {
    const db = await this.getDB();
    await db.delete('liveBroadcasts', id);
  }

  /**
   * Idempotently backfills `gameSummaries` from any pre-v3 `games` + `analysisResults`.
   */
  async migrateExistingResultsToSummaries(): Promise<{ migratedCount: number }> {
    const [games, results, existingSummaries] = await Promise.all([
      this.getAllGames(),
      this.getAllAnalysisResults(),
      this.getAllGameSummaries(),
    ]);
    const gameMap = new Map(games.map((g) => [g.id, g]));
    const existingIds = new Set(existingSummaries.map((s) => s.gameId));

    const db = await this.getDB();
    const tx = db.transaction('gameSummaries', 'readwrite');
    let migratedCount = 0;

    for (const res of results) {
      if (existingIds.has(res.gameId)) continue;
      const g = gameMap.get(res.gameId);
      if (!g) continue;
      const summary = PlayerSummaryService.buildSummary(g, res, 'full', true, true);
      await tx.store.put(summary);
      migratedCount++;
    }
    await tx.done;
    return { migratedCount };
  }

  async getStorageUsageSummary(): Promise<StorageUsageSummary> {
    const [
      games,
      results,
      summaries,
      players,
      ratingSnaps,
      profileSnaps,
      broadcasts,
    ] = await Promise.all([
      this.getAllGames(),
      this.getAllAnalysisResults(),
      this.getAllGameSummaries(),
      this.getAllPlayerIdentities(),
      this.getAllRatingSnapshots(),
      this.getAllProfileSnapshots(),
      this.getAllLiveBroadcasts(),
    ]);

    let estimatedUsageBytes: number | undefined;
    let estimatedQuotaBytes: number | undefined;
    try {
      if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
        const est = await navigator.storage.estimate();
        estimatedUsageBytes = est.usage;
        estimatedQuotaBytes = est.quota;
      }
    } catch {
      // ignore storage estimate unsupported in headless/test envs
    }

    return {
      gamesCount: games.length,
      analysisResultsCount: results.length,
      gameSummariesCount: summaries.length,
      summaryOnlyCount: summaries.filter((s) => s.retentionMode === 'summary_only').length,
      playerIdentitiesCount: players.length,
      ratingSnapshotsCount: ratingSnaps.length,
      profileSnapshotsCount: profileSnaps.length,
      liveBroadcastsCount: broadcasts.length,
      estimatedUsageBytes,
      estimatedQuotaBytes,
    };
  }

  // --- Data Export & Import ---

  async exportAllData(): Promise<string> {
    const [
      games,
      results,
      sessions,
      settings,
      playerIdentities,
      ratingSnapshots,
      gameSummaries,
      profileSnapshots,
      syncCheckpoints,
      liveBroadcasts,
    ] = await Promise.all([
      this.getAllGames(),
      this.getAllAnalysisResults(),
      this.getAllSessions(),
      this.getSettings(),
      this.getAllPlayerIdentities(),
      this.getAllRatingSnapshots(),
      this.getAllGameSummaries(),
      this.getAllProfileSnapshots(),
      this.getAllSyncCheckpoints(),
      this.getAllLiveBroadcasts(),
    ]);

    const data = {
      version: 4,
      exportedAt: new Date().toISOString(),
      games,
      analysisResults: results,
      sessions,
      settings,
      puzzleSrsProgress: PuzzleGenerationService.loadProgress(),
      repertoires: RepertoireService.loadRepertoires(),
      openingSrsMastery: RepertoireService.loadMastery(),
      playerIdentities,
      ratingSnapshots,
      gameSummaries,
      profileSnapshots,
      syncCheckpoints,
      liveBroadcasts,
    };

    return JSON.stringify(data, null, 2);
  }

  async importData(
    jsonString: string,
    mode: 'merge' | 'replace' = 'merge'
  ): Promise<{ gamesImported: number; resultsImported: number; summariesImported: number; settingsRestored: boolean }> {
    const data = JSON.parse(jsonString);
    if (!data || typeof data !== 'object' || (!Array.isArray(data.games) && !Array.isArray(data.gameSummaries))) {
      throw new Error('Invalid backup file format: missing games or summaries list');
    }

    if (mode === 'replace') {
      await this.clearAllData();
    }

    const incomingGames: GameMetadata[] = Array.isArray(data.games) ? data.games : [];
    if (incomingGames.length > 0) {
      await this.saveGames(incomingGames);
    }

    let resultsImported = 0;
    if (Array.isArray(data.analysisResults)) {
      const db = await this.getDB();
      const tx = db.transaction('analysisResults', 'readwrite');
      for (const res of data.analysisResults) {
        if (res && res.gameId) {
          await tx.store.put(res);
          resultsImported++;
        }
      }
      await tx.done;
    }

    if (Array.isArray(data.sessions)) {
      const db = await this.getDB();
      const tx = db.transaction('sessions', 'readwrite');
      for (const s of data.sessions) {
        if (s && s.id) {
          await tx.store.put(s);
        }
      }
      await tx.done;
    }

    let summariesImported = 0;
    if (Array.isArray(data.gameSummaries)) {
      const db = await this.getDB();
      const tx = db.transaction('gameSummaries', 'readwrite');
      for (const sum of data.gameSummaries) {
        if (sum && sum.gameId) {
          await tx.store.put(sum);
          summariesImported++;
        }
      }
      await tx.done;
    }

    const putArray = async (storeName: 'playerIdentities' | 'ratingSnapshots' | 'profileSnapshots' | 'syncCheckpoints' | 'liveBroadcasts', items: any) => {
      if (!Array.isArray(items) || items.length === 0) return;
      const db = await this.getDB();
      const tx = db.transaction(storeName, 'readwrite');
      for (const item of items) {
        if (item) await tx.store.put(item);
      }
      await tx.done;
    };

    await putArray('playerIdentities', data.playerIdentities);
    await putArray('ratingSnapshots', data.ratingSnapshots);
    await putArray('profileSnapshots', data.profileSnapshots);
    await putArray('syncCheckpoints', data.syncCheckpoints);
    await putArray('liveBroadcasts', data.liveBroadcasts);

    // Ensure v1-v3 backups populate summaries cleanly
    if (summariesImported === 0 && resultsImported > 0) {
      await this.migrateExistingResultsToSummaries();
    }

    if (data.puzzleSrsProgress && typeof data.puzzleSrsProgress === 'object') {
      const existing = mode === 'replace' ? {} : PuzzleGenerationService.loadProgress();
      PuzzleGenerationService.saveProgress({ ...existing, ...data.puzzleSrsProgress });
    }

    if (Array.isArray(data.repertoires)) {
      if (mode === 'replace') {
        RepertoireService.saveRepertoires(data.repertoires);
      } else {
        const existing = RepertoireService.loadRepertoires();
        const existingIds = new Set(existing.map((r) => r.id));
        const merged = [...existing, ...data.repertoires.filter((r: any) => r && r.id && !existingIds.has(r.id))];
        RepertoireService.saveRepertoires(merged);
      }
    }

    if (data.openingSrsMastery && typeof data.openingSrsMastery === 'object') {
      const existingM = mode === 'replace' ? {} : RepertoireService.loadMastery();
      RepertoireService.saveMastery({ ...existingM, ...data.openingSrsMastery });
    }

    let settingsRestored = false;
    if (data.settings && typeof data.settings === 'object') {
      const sanitizedSettings: Partial<EngineSettings> = {};
      if (typeof data.settings.depth === 'number' && data.settings.depth >= 6 && data.settings.depth <= 22) {
        sanitizedSettings.depth = data.settings.depth;
      }
      if (typeof data.settings.movetimeMs === 'number' && data.settings.movetimeMs >= 200) {
        sanitizedSettings.movetimeMs = data.settings.movetimeMs;
      }
      if (typeof data.settings.threads === 'number' && data.settings.threads >= 1) {
        sanitizedSettings.threads = data.settings.threads;
      }
      if (typeof data.settings.hashMb === 'number' && data.settings.hashMb >= 16) {
        sanitizedSettings.hashMb = data.settings.hashMb;
      }
      if (typeof data.settings.sessionTimeLimitMinutes === 'number') {
        sanitizedSettings.sessionTimeLimitMinutes = data.settings.sessionTimeLimitMinutes;
      }
      if (isValidBoardTheme(data.settings.boardTheme)) {
        sanitizedSettings.boardTheme = data.settings.boardTheme;
      }
      if (isValidPieceStyle(data.settings.pieceStyle)) {
        sanitizedSettings.pieceStyle = data.settings.pieceStyle;
      }
      if (['dark', 'light', 'system'].includes(data.settings.themeMode)) {
        sanitizedSettings.themeMode = data.settings.themeMode;
      }
      if (typeof data.settings.showCoordinates === 'boolean') {
        sanitizedSettings.showCoordinates = data.settings.showCoordinates;
      }
      if (['fast', 'normal', 'none'].includes(data.settings.animationSpeed)) {
        sanitizedSettings.animationSpeed = data.settings.animationSpeed;
      }
      if (typeof data.settings.showLegalMoveMarkers === 'boolean') {
        sanitizedSettings.showLegalMoveMarkers = data.settings.showLegalMoveMarkers;
      }
      if (typeof data.settings.showLastMoveHighlight === 'boolean') {
        sanitizedSettings.showLastMoveHighlight = data.settings.showLastMoveHighlight;
      }
      if (typeof data.settings.soundEnabled === 'boolean') {
        sanitizedSettings.soundEnabled = data.settings.soundEnabled;
      }
      if (['fast', 'balanced', 'deep', 'custom'].includes(data.settings.preset)) {
        sanitizedSettings.preset = data.settings.preset;
      }
      if (['auto', 'lite', 'full'].includes(data.settings.engineVariant)) {
        sanitizedSettings.engineVariant = data.settings.engineVariant;
      }
      if (['standard', 'lichess', 'balanced'].includes(data.settings.accuracyMode)) {
        sanitizedSettings.accuracyMode = data.settings.accuracyMode;
      }
      if (['full', 'summary_only', 'temporary'].includes(data.settings.retentionMode)) {
        sanitizedSettings.retentionMode = data.settings.retentionMode;
      }
      if (typeof data.settings.fairPlayUsername === 'string') {
        sanitizedSettings.fairPlayUsername = data.settings.fairPlayUsername;
      }
      if (typeof data.settings.showWdl === 'boolean') {
        sanitizedSettings.showWdl = data.settings.showWdl;
      }
      if (typeof data.settings.humanPredictionEnabled === 'boolean') {
        sanitizedSettings.humanPredictionEnabled = data.settings.humanPredictionEnabled;
      }
      if (typeof data.settings.humanSelfElo === 'number' && data.settings.humanSelfElo >= 400 && data.settings.humanSelfElo <= 3200) {
        sanitizedSettings.humanSelfElo = data.settings.humanSelfElo;
      }
      if (typeof data.settings.humanOppoElo === 'number' && data.settings.humanOppoElo >= 400 && data.settings.humanOppoElo <= 3200) {
        sanitizedSettings.humanOppoElo = data.settings.humanOppoElo;
      }
      if (typeof data.settings.showHumanArrow === 'boolean') {
        sanitizedSettings.showHumanArrow = data.settings.showHumanArrow;
      }
      if (typeof data.settings.autoAnalyze === 'boolean') {
        sanitizedSettings.autoAnalyze = data.settings.autoAnalyze;
      }
      if (typeof data.settings.multipv === 'number' && data.settings.multipv >= 1 && data.settings.multipv <= 5) {
        sanitizedSettings.multipv = data.settings.multipv;
      }
      if (Object.keys(sanitizedSettings).length > 0) {
        await this.saveSettings(sanitizedSettings);
        settingsRestored = true;
      }
    }

    this.emitChange('backup_restored');
    return {
      gamesImported: incomingGames.length,
      resultsImported,
      summariesImported,
      settingsRestored,
    };
  }

  async clearAllGames(options?: { preserveSummaries?: boolean }): Promise<void> {
    const db = await this.getDB();
    if (options?.preserveSummaries) {
      const summaries = await this.getAllGameSummaries();
      const tx = db.transaction(['games', 'analysisResults', 'gameSummaries'], 'readwrite');
      for (const s of summaries) {
        await tx.objectStore('gameSummaries').put({
          ...s,
          retentionMode: 'summary_only',
          hasRawPgn: false,
          hasDetailedAnalysis: false,
        });
      }
      await tx.objectStore('games').clear();
      await tx.objectStore('analysisResults').clear();
      await tx.done;
      this.emitChange('games_updated');
      return;
    }

    const tx = db.transaction(['games', 'analysisResults', 'gameSummaries'], 'readwrite');
    await tx.objectStore('games').clear();
    await tx.objectStore('analysisResults').clear();
    await tx.objectStore('gameSummaries').clear();
    await tx.done;
    this.emitChange('data_cleared');
  }

  async clearAllData(): Promise<void> {
    const db = await this.getDB();
    const tx = db.transaction(
      [
        'games',
        'analysisResults',
        'playerProfiles',
        'sessions',
        'benchmarks',
        'playerIdentities',
        'ratingSnapshots',
        'gameSummaries',
        'profileSnapshots',
        'syncCheckpoints',
        'liveBroadcasts',
      ],
      'readwrite'
    );
    await tx.objectStore('games').clear();
    await tx.objectStore('analysisResults').clear();
    await tx.objectStore('playerProfiles').clear();
    await tx.objectStore('sessions').clear();
    await tx.objectStore('benchmarks').clear();
    await tx.objectStore('playerIdentities').clear();
    await tx.objectStore('ratingSnapshots').clear();
    await tx.objectStore('gameSummaries').clear();
    await tx.objectStore('profileSnapshots').clear();
    await tx.objectStore('syncCheckpoints').clear();
    await tx.objectStore('liveBroadcasts').clear();
    await tx.done;
    this.emitChange('data_cleared');
  }
}

export const storageService = new StorageService();

/**
 * Explicitly documents the local IndexedDB repository boundary vs optional future cloud backends.
 */
export const localStorageRepository: StorageRepository = {
  kind: 'indexeddb_local',
  supportsCrossDeviceSync: false,
  listGames: () => storageService.getAllGames(),
  listGameSummaries: () => storageService.getAllGameSummaries(),
  listPlayers: () => storageService.getAllPlayerIdentities(),
  exportBackup: () => storageService.exportAllData(),
};
