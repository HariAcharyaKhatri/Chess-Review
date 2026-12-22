import { GameMetadata } from '../types/chess';
import {
  PlayerIdentity,
  PlayerRatingSnapshot,
  ProfileSnapshot,
  SynchronizationCheckpoint,
  SyncRequestOptions,
} from '../types/playerIntelligence';
import { ChessComImporter } from './chessComImporter';
import { LichessImporter } from './lichessImporter';
import { PlayerIdentityService } from './playerIdentityService';
import { deduplicateGamesBatch } from './gameDeduplicationService';
import { storageService } from '../storage/indexedDb';

export interface IncrementalSyncResult {
  identity: PlayerIdentity;
  ratingSnapshot: PlayerRatingSnapshot;
  checkpoint: SynchronizationCheckpoint;
  profileSnapshot: ProfileSnapshot | null;
  fetchedCount: number;
  newlySavedCount: number;
  skippedDuplicates: number;
  unanalysedGamesToQueue: GameMetadata[];
  alreadyAnalysedCount: number;
}

export class IncrementalSyncService {
  private static activeSyncLocks = new Set<string>();

  static isSyncing(playerKey?: string): boolean {
    if (!playerKey) return this.activeSyncLocks.size > 0;
    return this.activeSyncLocks.has(playerKey.toLowerCase());
  }

  static presetLimit(preset: SyncRequestOptions['preset']): number {
    switch (preset) {
      case 'latest_10':
        return 10;
      case 'latest_50':
        return 50;
      case 'latest_100':
        return 100;
      case 'latest_500':
        return 500;
      case 'since_last_sync':
        return 150;
      case 'full_history':
        return 2500;
      default:
        return 50;
    }
  }

  /**
   * Executes steps 1–5 + 9–10 of the Incremental Profile Synchronization pipeline:
   * 1) Resolves identity, 2) Fetches public profile & ratings, 3) Fetches only needed games,
   * 4) Compares stable source game IDs, 5) Returns strictly unanalysed / newly added games to queue.
   */
  static async synchronizePlayer(
    platform: 'chesscom' | 'lichess',
    username: string,
    options: SyncRequestOptions
  ): Promise<IncrementalSyncResult> {
    const cleanUsername = username.trim();
    const lockKey = `${platform}:${cleanUsername.toLowerCase()}`;
    if (this.activeSyncLocks.has(lockKey)) {
      throw new Error(`Synchronization for ${cleanUsername} is already running.`);
    }
    this.activeSyncLocks.add(lockKey);
    try {
      const { identity, snapshot: ratingSnapshot } = await PlayerIdentityService.syncPublicProfileAndRatings(
        platform,
        cleanUsername
      );

      const existingCheckpoint = await storageService.getSyncCheckpoint(identity.playerId);
      const limit = this.presetLimit(options.preset);
      const maxMonths = options.preset === 'full_history' ? undefined : undefined;
      const requestedClasses =
        options.timeClasses && options.timeClasses.length > 0 ? options.timeClasses : undefined;

      // IMPORTANT: Apply time-control filtering inside importers BEFORE applying the requested limit
      const lichessPerfType = requestedClasses
        ? requestedClasses
            .filter((tc) => ['bullet', 'blitz', 'rapid', 'classical', 'correspondence'].includes(tc))
            .join(',') || undefined
        : undefined;

      const importRes =
        platform === 'chesscom'
          ? await ChessComImporter.fetchGamesDetailed(cleanUsername, limit, maxMonths, {
              timeClasses: requestedClasses,
            })
          : await LichessImporter.fetchGamesDetailed(cleanUsername, limit, lichessPerfType);

      let filtered = importRes.games;

      // Optional date/format/incremental filters
      if (options.preset === 'since_last_sync' && existingCheckpoint?.newestEndTimeMs) {
        filtered = filtered.filter(
          (g) => (g.endTime ?? Date.parse(g.date.replace(/\./g, '-'))) > existingCheckpoint.newestEndTimeMs!
        );
      }
      if (options.dateFrom) {
        filtered = filtered.filter((g) => g.date.replace(/\./g, '-') >= options.dateFrom!);
      }
      if (options.dateTo) {
        filtered = filtered.filter((g) => g.date.replace(/\./g, '-') <= options.dateTo!);
      }
      if (requestedClasses) {
        const allowed = new Set(requestedClasses);
        filtered = filtered.filter((g) => allowed.has(g.timeClass));
      }

      // Layered duplicate detection (sourceId -> canonical URL -> composite fingerprint) before saving
      const existingBeforeSave = await storageService.getAllGames();
      const dedupedBatch = deduplicateGamesBatch(filtered, existingBeforeSave);
      const { savedCount, skippedDuplicates: dbSkipped } = await storageService.saveGamesIdempotent(
        dedupedBatch.unique
      );
      const skippedDuplicates = dedupedBatch.duplicateCount + dbSkipped;

      // Determine strictly unanalysed games (comparing against both detailed results AND permanent summaries!)
      const [allGames, existingResults, existingSummaries] = await Promise.all([
        storageService.getAllGames(),
        storageService.getAllAnalysisResults(),
        storageService.getAllGameSummaries(),
      ]);

      const analysedIds = new Set<string>([
        ...existingResults.map((r) => r.gameId),
        ...existingSummaries.map((s) => s.gameId),
      ]);

      const gameMap = new Map(allGames.map((g) => [g.id, g]));
      const resolvedFetched = filtered.map((g) => gameMap.get(g.id) || g);
      const unanalysedGamesToQueue = resolvedFetched.filter((g) => !analysedIds.has(g.id));
      const alreadyAnalysedCount = resolvedFetched.length - unanalysedGamesToQueue.length;

      const newestEnd = filtered.reduce((max, g) => Math.max(max, g.endTime || 0), existingCheckpoint?.newestEndTimeMs || 0);

      const checkpoint: SynchronizationCheckpoint = {
        playerId: identity.playerId,
        platform,
        username: identity.username,
        lastSyncAt: new Date().toISOString(),
        newestEndTimeMs: newestEnd > 0 ? newestEnd : undefined,
        totalSyncedGames: resolvedFetched.length,
        pendingAnalysisIds: unanalysedGamesToQueue.map((g) => g.id),
        completedAnalysisIds: resolvedFetched.filter((g) => analysedIds.has(g.id)).map((g) => g.id),
        failedAnalysisIds: [],
        status: unanalysedGamesToQueue.length > 0 ? 'paused' : 'completed',
      };
      await storageService.saveSyncCheckpoint(checkpoint);

      const profileSnapshot = await PlayerIdentityService.createProfileSnapshot(
        identity.playerId,
        `Sync (${options.preset}) — ${new Date().toLocaleDateString()}`,
        'sync'
      );

      return {
        identity,
        ratingSnapshot,
        checkpoint,
        profileSnapshot,
        fetchedCount: resolvedFetched.length,
        newlySavedCount: savedCount,
        skippedDuplicates,
        unanalysedGamesToQueue,
        alreadyAnalysedCount,
      };
    } finally {
      this.activeSyncLocks.delete(lockKey);
    }
  }
}
