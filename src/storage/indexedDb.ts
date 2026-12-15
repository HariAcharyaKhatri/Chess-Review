import { openDB, DBSchema, IDBPDatabase } from 'idb';
import { GameMetadata, GameAnalysisResult, EngineSettings, PlayerStats, AnalysisSession, BenchmarkResult } from '../types/chess';
import { PgnParser } from '../chess/pgnParser';
import { PuzzleGenerationService } from '../services/puzzleGenerationService';
import { RepertoireService } from '../services/repertoireService';

export const DEFAULT_SETTINGS: EngineSettings = {
  preset: 'balanced',
  depth: 12,
  movetimeMs: 1500,
  threads: 1,
  hashMb: 32,
  sessionTimeLimitMinutes: 10,
  boardTheme: 'green',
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
}

const DB_NAME = 'chess_player_analytics_db';
const DB_VERSION = 2;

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
        },
      });
    }
    return this.dbPromise;
  }

  // --- Games CRUD ---

  async saveGame(game: GameMetadata): Promise<void> {
    const db = await this.getDB();
    await db.put('games', game);
  }

  async saveGames(games: GameMetadata[]): Promise<void> {
    const db = await this.getDB();
    const tx = db.transaction('games', 'readwrite');
    await Promise.all(games.map((g) => tx.store.put(g)));
    await tx.done;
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
    const tx = db.transaction(['games', 'analysisResults'], 'readwrite');
    await tx.objectStore('games').delete(id);
    await tx.objectStore('analysisResults').delete(id);
    await tx.done;
  }

  // --- Analysis Results CRUD ---

  async saveAnalysisResult(result: GameAnalysisResult): Promise<void> {
    const db = await this.getDB();
    await db.put('analysisResults', result);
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
    await db.put('settings', { ...current, ...settings }, 'engine_settings');
  }

  // --- Data Export & Import ---

  async exportAllData(): Promise<string> {
    const games = await this.getAllGames();
    const results = await this.getAllAnalysisResults();
    const sessions = await this.getAllSessions();
    const settings = await this.getSettings();

    const data = {
      version: 3,
      exportedAt: new Date().toISOString(),
      games,
      analysisResults: results,
      sessions,
      settings,
      puzzleSrsProgress: PuzzleGenerationService.loadProgress(),
      repertoires: RepertoireService.loadRepertoires(),
      openingSrsMastery: RepertoireService.loadMastery(),
    };

    return JSON.stringify(data, null, 2);
  }

  async importData(
    jsonString: string,
    mode: 'merge' | 'replace' = 'merge'
  ): Promise<{ gamesImported: number; resultsImported: number; settingsRestored: boolean }> {
    const data = JSON.parse(jsonString);
    if (!data || typeof data !== 'object' || !Array.isArray(data.games)) {
      throw new Error('Invalid backup file format: missing games list');
    }

    if (mode === 'replace') {
      await this.clearAllData();
    }

    if (data.games.length > 0) {
      await this.saveGames(data.games);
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
      if (['green', 'blue', 'brown', 'slate'].includes(data.settings.boardTheme)) {
        sanitizedSettings.boardTheme = data.settings.boardTheme;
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
      if (['standard', 'lichess'].includes(data.settings.accuracyMode)) {
        sanitizedSettings.accuracyMode = data.settings.accuracyMode;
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

    return {
      gamesImported: data.games.length,
      resultsImported,
      settingsRestored,
    };
  }

  async clearAllGames(): Promise<void> {
    const db = await this.getDB();
    const tx = db.transaction(['games', 'analysisResults'], 'readwrite');
    await tx.objectStore('games').clear();
    await tx.objectStore('analysisResults').clear();
    await tx.done;
  }

  async clearAllData(): Promise<void> {
    const db = await this.getDB();
    const tx = db.transaction(['games', 'analysisResults', 'playerProfiles', 'sessions', 'benchmarks'], 'readwrite');
    await tx.objectStore('games').clear();
    await tx.objectStore('analysisResults').clear();
    await tx.objectStore('playerProfiles').clear();
    await tx.objectStore('sessions').clear();
    await tx.objectStore('benchmarks').clear();
    await tx.done;
  }
}

export const storageService = new StorageService();
