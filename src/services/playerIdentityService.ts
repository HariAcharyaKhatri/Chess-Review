import { ChessPlatform, GameMetadata } from '../types/chess';
import {
  FormatRatingEntry,
  GameAnalysisSummary,
  PlayerIdentity,
  PlayerRatingSnapshot,
  ProfileSnapshot,
} from '../types/playerIntelligence';
import { ChessComImporter, ChessComRatingStat, ChessComStatsResponse } from './chessComImporter';
import { LichessImporter, LichessUser } from './lichessImporter';
import { PlayerCareerService } from './playerCareerService';
import { RadarMetricsService } from './radarMetricsService';
import { storageService } from '../storage/indexedDb';

function normalizeUser(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, '_');
}

function formatDateFromUnix(sec?: number): string | undefined {
  if (!sec || !Number.isFinite(sec)) return undefined;
  return new Date(sec * 1000).toISOString().split('T')[0];
}

export class PlayerIdentityService {
  static buildStablePlayerId(
    platform: ChessPlatform | 'fide' | 'local',
    username: string,
    platformAccountId?: string,
    fideId?: string
  ): string {
    if (fideId && platform === 'fide') return `fide:${fideId.trim()}`;
    if (platformAccountId && (platform === 'chesscom' || platform === 'lichess')) {
      return `${platform}:id_${platformAccountId.trim().toLowerCase()}`;
    }
    return `${platform}:${normalizeUser(username)}`;
  }

  /**
   * Resolves an existing PlayerIdentity by platformAccountId or username on the SAME platform
   * (never auto-merging accounts across platforms merely because names match).
   */
  static async resolveOrCreateIdentity(input: {
    platform: ChessPlatform | 'fide' | 'local';
    username: string;
    platformAccountId?: string;
    fideId?: string;
    displayName?: string;
    country?: string;
    title?: string;
    federation?: string;
    avatarUrl?: string;
    profileUrl?: string;
    followed?: boolean;
    bookmarked?: boolean;
  }): Promise<PlayerIdentity> {
    const existingAll = await storageService.getAllPlayerIdentities();
    const cleanName = input.username.trim();
    const lowerName = cleanName.toLowerCase();

    // 1. Match strictly by same platform + stable platformAccountId
    let existing =
      input.platformAccountId
        ? existingAll.find(
            (p) =>
              p.platform === input.platform &&
              p.platformAccountId &&
              p.platformAccountId.toLowerCase() === input.platformAccountId!.toLowerCase()
          )
        : undefined;

    // 2. Match by FIDE ID when platform is 'fide'
    if (!existing && input.fideId && input.platform === 'fide') {
      existing = existingAll.find((p) => p.fideId === input.fideId);
    }

    // 3. Match on SAME platform by current username OR known usernameHistory
    if (!existing) {
      existing = existingAll.find(
        (p) =>
          p.platform === input.platform &&
          (p.username.toLowerCase() === lowerName ||
            p.usernameHistory.some((h) => h.toLowerCase() === lowerName))
      );
    }

    const now = new Date().toISOString();

    if (existing) {
      const historySet = new Set(existing.usernameHistory.map((h) => h.toLowerCase()));
      const updatedHistory = [...existing.usernameHistory];
      if (existing.username.toLowerCase() !== lowerName && !historySet.has(existing.username.toLowerCase())) {
        updatedHistory.push(existing.username);
      }
      const updated: PlayerIdentity = {
        ...existing,
        platformAccountId: input.platformAccountId || existing.platformAccountId,
        username: cleanName,
        usernameHistory: updatedHistory,
        displayName: input.displayName ?? existing.displayName,
        country: input.country ?? existing.country,
        title: input.title ?? existing.title,
        federation: input.federation ?? existing.federation,
        fideId: input.fideId ?? existing.fideId,
        avatarUrl: input.avatarUrl ?? existing.avatarUrl,
        profileUrl: input.profileUrl ?? existing.profileUrl,
        followed: input.followed ?? existing.followed,
        bookmarked: input.bookmarked ?? existing.bookmarked,
      };
      await storageService.savePlayerIdentity(updated);
      return updated;
    }

    const playerId = this.buildStablePlayerId(
      input.platform,
      cleanName,
      input.platformAccountId,
      input.fideId
    );
    const created: PlayerIdentity = {
      playerId,
      canonicalKey: `${input.platform}:${lowerName}`,
      platform: input.platform,
      platformAccountId: input.platformAccountId,
      username: cleanName,
      usernameHistory: [],
      displayName: input.displayName,
      country: input.country,
      title: input.title,
      federation: input.federation,
      fideId: input.fideId,
      avatarUrl: input.avatarUrl,
      profileUrl: input.profileUrl,
      firstRecordedAt: now,
      followed: input.followed ?? false,
      bookmarked: input.bookmarked ?? false,
      linkedPlayerIds: [],
      importedGameCount: 0,
      analysedGameCount: 0,
      currentRatings: {},
    };
    await storageService.savePlayerIdentity(created);
    return created;
  }

  /**
   * Manually records a username alias/rename for an existing profile.
   */
  static async recordUsernameRename(playerId: string, newUsername: string): Promise<PlayerIdentity | null> {
    const existing = await storageService.getPlayerIdentity(playerId);
    if (!existing) return null;
    const trimmed = newUsername.trim();
    if (!trimmed) return existing;
    const history = new Set(existing.usernameHistory);
    if (existing.username.toLowerCase() !== trimmed.toLowerCase()) {
      history.add(existing.username);
    }
    const updated: PlayerIdentity = {
      ...existing,
      username: trimmed,
      usernameHistory: Array.from(history),
    };
    await storageService.savePlayerIdentity(updated);
    return updated;
  }

  /**
   * Explicitly links two verified accounts belonging to the same person (never auto-merged).
   */
  static async linkAccounts(primaryId: string, secondaryId: string): Promise<void> {
    if (primaryId === secondaryId) return;
    const [a, b] = await Promise.all([
      storageService.getPlayerIdentity(primaryId),
      storageService.getPlayerIdentity(secondaryId),
    ]);
    if (!a || !b) return;
    const linksA = Array.from(new Set([...(a.linkedPlayerIds || []), b.playerId]));
    const linksB = Array.from(new Set([...(b.linkedPlayerIds || []), a.playerId]));
    await Promise.all([
      storageService.savePlayerIdentity({ ...a, linkedPlayerIds: linksA }),
      storageService.savePlayerIdentity({ ...b, linkedPlayerIds: linksB }),
    ]);
  }

  static async unlinkAccounts(primaryId: string, secondaryId: string): Promise<void> {
    const [a, b] = await Promise.all([
      storageService.getPlayerIdentity(primaryId),
      storageService.getPlayerIdentity(secondaryId),
    ]);
    if (a) {
      await storageService.savePlayerIdentity({
        ...a,
        linkedPlayerIds: (a.linkedPlayerIds || []).filter((id) => id !== secondaryId),
      });
    }
    if (b) {
      await storageService.savePlayerIdentity({
        ...b,
        linkedPlayerIds: (b.linkedPlayerIds || []).filter((id) => id !== primaryId),
      });
    }
  }

  static extractChessComRatings(
    stats: ChessComStatsResponse,
    existingRatings: Record<string, FormatRatingEntry> = {},
    observedLowests: Record<string, number> = {}
  ): {
    ratings: Record<string, FormatRatingEntry>;
    lifetimeStats: Record<string, { games: number; wins: number; draws: number; losses: number }>;
  } {
    const now = new Date().toISOString();
    const ratings: Record<string, FormatRatingEntry> = { ...existingRatings };
    const lifetimeStats: Record<string, { games: number; wins: number; draws: number; losses: number }> = {};

    const addStat = (key: string, label: string, s?: ChessComRatingStat) => {
      if (!s) return;
      const cur = s.last?.rating ?? null;
      const peak = s.best?.rating ?? existingRatings[key]?.peakRating ?? null;
      const w = s.record?.win ?? 0;
      const l = s.record?.loss ?? 0;
      const d = s.record?.draw ?? 0;
      const games = w + l + d;
      if (games > 0) lifetimeStats[key] = { games, wins: w, draws: d, losses: l };
      if (cur === null && peak === null && games === 0) return;

      const prevLowest = existingRatings[key]?.lowestObservedRating ?? null;
      const gameLowest = observedLowests[key];
      const candidates = [cur, prevLowest, gameLowest].filter(
        (v): v is number => typeof v === 'number' && Number.isFinite(v)
      );
      const lowest = candidates.length > 0 ? Math.min(...candidates) : null;

      ratings[key] = {
        platform: 'chesscom',
        format: key,
        label: `Chess.com ${label}`,
        currentRating: cur,
        peakRating: peak,
        peakDate: formatDateFromUnix(s.best?.date) || existingRatings[key]?.peakDate,
        lowestObservedRating: lowest,
        rd: s.last?.rd ?? null,
        gamesCount: games > 0 ? games : null,
        wins: w,
        losses: l,
        draws: d,
        sourceType: 'platform_api',
        updatedAt: now,
      };
    };

    addStat('chess_bullet', 'Bullet', stats.chess_bullet);
    addStat('chess_blitz', 'Blitz', stats.chess_blitz);
    addStat('chess_rapid', 'Rapid', stats.chess_rapid);
    addStat('chess_daily', 'Daily', stats.chess_daily);
    addStat('chess960_daily', 'Chess960 Daily', stats.chess960_daily);

    if (stats.tactics?.highest?.rating) {
      ratings['tactics'] = {
        platform: 'chesscom',
        format: 'tactics',
        label: 'Chess.com Puzzles (Tactics)',
        currentRating: stats.tactics.highest.rating,
        peakRating: stats.tactics.highest.rating,
        peakDate: formatDateFromUnix(stats.tactics.highest.date),
        lowestObservedRating: stats.tactics.lowest?.rating ?? null,
        sourceType: 'platform_api',
        updatedAt: now,
      };
    }

    if (stats.fide && stats.fide > 0) {
      ratings['fide_reported'] = {
        platform: 'fide',
        format: 'fide_standard',
        label: 'FIDE Standard (Profile-Reported)',
        currentRating: stats.fide,
        sourceType: 'fide_profile',
        updatedAt: now,
      };
    }

    return { ratings, lifetimeStats };
  }

  static extractLichessRatings(
    user: LichessUser,
    existingRatings: Record<string, FormatRatingEntry> = {},
    observedLowests: Record<string, number> = {}
  ): {
    ratings: Record<string, FormatRatingEntry>;
    lifetimeStats: Record<string, { games: number; wins: number; draws: number; losses: number }>;
  } {
    const now = new Date().toISOString();
    const ratings: Record<string, FormatRatingEntry> = { ...existingRatings };
    const lifetimeStats: Record<string, { games: number; wins: number; draws: number; losses: number }> = {};

    const labelMap: Record<string, string> = {
      ultraBullet: 'UltraBullet',
      bullet: 'Bullet',
      blitz: 'Blitz',
      rapid: 'Rapid',
      classical: 'Classical',
      correspondence: 'Correspondence',
      chess960: 'Chess960',
      puzzle: 'Puzzles',
    };

    if (user.perfs) {
      for (const [perfKey, stat] of Object.entries(user.perfs)) {
        if (!stat || typeof stat.rating !== 'number' || (!stat.games && !stat.rating)) continue;
        if (stat.games === 0 && !labelMap[perfKey]) continue;
        const fullKey = `lichess_${perfKey}`;
        const prevLowest = existingRatings[fullKey]?.lowestObservedRating ?? null;
        const prevPeak = existingRatings[fullKey]?.peakRating ?? null;
        const gameLowest = observedLowests[perfKey];
        const lowCandidates = [stat.rating, prevLowest, gameLowest].filter(
          (v): v is number => typeof v === 'number' && Number.isFinite(v)
        );
        ratings[fullKey] = {
          platform: 'lichess',
          format: perfKey,
          label: `Lichess ${labelMap[perfKey] || perfKey}`,
          currentRating: stat.rating,
          peakRating: prevPeak ? Math.max(prevPeak, stat.rating) : stat.rating,
          lowestObservedRating: lowCandidates.length > 0 ? Math.min(...lowCandidates) : null,
          rd: typeof stat.rd === 'number' ? stat.rd : null,
          gamesCount: typeof stat.games === 'number' ? stat.games : null,
          sourceType: 'platform_api',
          updatedAt: now,
        };
      }
    }

    if (user.count && typeof user.count.all === 'number') {
      lifetimeStats['lichess_all'] = {
        games: user.count.all,
        wins: user.count.win ?? 0,
        draws: user.count.draw ?? 0,
        losses: user.count.loss ?? 0,
      };
    }

    if (user.profile?.fideRating && user.profile.fideRating > 0) {
      ratings['fide_reported'] = {
        platform: 'fide',
        format: 'fide_standard',
        label: 'FIDE Standard (Lichess Profile)',
        currentRating: user.profile.fideRating,
        sourceType: 'fide_profile',
        updatedAt: now,
      };
    }

    return { ratings, lifetimeStats };
  }

  /**
   * Synchronizes public platform profile + all-format ratings + rating snapshot for Chess.com or Lichess.
   */
  static async syncPublicProfileAndRatings(
    platform: 'chesscom' | 'lichess',
    username: string
  ): Promise<{ identity: PlayerIdentity; snapshot: PlayerRatingSnapshot }> {
    const games = await storageService.getAllGames();
    const summaries = await storageService.getAllGameSummaries();
    const observedLowests: Record<string, number> = {};
    const lowerUser = username.trim().toLowerCase();

    for (const g of games) {
      if (g.platform !== platform) continue;
      const elo =
        g.white.toLowerCase() === lowerUser
          ? g.whiteElo
          : g.black.toLowerCase() === lowerUser
          ? g.blackElo
          : undefined;
      if (elo && Number.isFinite(elo)) {
        const key = platform === 'chesscom' ? `chess_${g.timeClass}` : g.timeClass;
        observedLowests[key] = observedLowests[key] ? Math.min(observedLowests[key], elo) : elo;
      }
    }

    const now = new Date().toISOString();

    if (platform === 'chesscom') {
      const profile = await ChessComImporter.getProfile(username);
      const stats = await ChessComImporter.getPlayerStats(username);
      const baseIdentity = await this.resolveOrCreateIdentity({
        platform: 'chesscom',
        username: profile.username || username,
        platformAccountId: profile.player_id ? String(profile.player_id) : undefined,
        displayName: profile.name,
        country: profile.country?.split('/').pop(),
        title: profile.title,
        avatarUrl: profile.avatar,
        profileUrl: profile.url,
      });

      if (profile.fide && !stats.fide) stats.fide = profile.fide;
      const { ratings, lifetimeStats } = this.extractChessComRatings(
        stats,
        baseIdentity.currentRatings,
        observedLowests
      );

      const snapshot: PlayerRatingSnapshot = {
        id: `rs_${baseIdentity.playerId}_${Date.now()}`,
        playerId: baseIdentity.playerId,
        capturedAt: now,
        source: 'platform_api',
        platform: 'chesscom',
        ratings,
      };
      await storageService.saveRatingSnapshot(snapshot);

      const career = PlayerCareerService.computeCareerAggregate(
        baseIdentity.username,
        summaries,
        games,
        { usernames: [baseIdentity.username, ...baseIdentity.usernameHistory], playerId: baseIdentity.playerId }
      );

      const updated: PlayerIdentity = {
        ...baseIdentity,
        lastSyncedAt: now,
        importedGameCount: career.totalImportedGames,
        analysedGameCount: career.analysedGames,
        summaryCount: summaries.filter(
          (s) =>
            s.white.toLowerCase() === baseIdentity.username.toLowerCase() ||
            s.black.toLowerCase() === baseIdentity.username.toLowerCase()
        ).length,
        platformLifetimeStats: lifetimeStats,
        currentRatings: ratings,
        latestSnapshotId: snapshot.id,
      };
      await storageService.savePlayerIdentity(updated);
      return { identity: updated, snapshot };
    }

    // Lichess
    const lUser = await LichessImporter.getUser(username);
    const baseIdentity = await this.resolveOrCreateIdentity({
      platform: 'lichess',
      username: lUser.username || username,
      platformAccountId: lUser.id,
      displayName: lUser.profile?.realName,
      country: lUser.profile?.country,
      title: lUser.title,
      profileUrl: lUser.url || `https://lichess.org/@/${lUser.username || username}`,
    });

    const { ratings, lifetimeStats } = this.extractLichessRatings(
      lUser,
      baseIdentity.currentRatings,
      observedLowests
    );

    const snapshot: PlayerRatingSnapshot = {
      id: `rs_${baseIdentity.playerId}_${Date.now()}`,
      playerId: baseIdentity.playerId,
      capturedAt: now,
      source: 'platform_api',
      platform: 'lichess',
      ratings,
    };
    await storageService.saveRatingSnapshot(snapshot);

    const career = PlayerCareerService.computeCareerAggregate(
      baseIdentity.username,
      summaries,
      games,
      { usernames: [baseIdentity.username, ...baseIdentity.usernameHistory], playerId: baseIdentity.playerId }
    );

    const updated: PlayerIdentity = {
      ...baseIdentity,
      lastSyncedAt: now,
      importedGameCount: career.totalImportedGames,
      analysedGameCount: career.analysedGames,
      platformLifetimeStats: lifetimeStats,
      currentRatings: ratings,
      latestSnapshotId: snapshot.id,
    };
    await storageService.savePlayerIdentity(updated);
    return { identity: updated, snapshot };
  }

  /**
   * Scans locally stored games & summaries to discover profiles automatically without colliding across platforms.
   */
  static async discoverLocalProfiles(
    games: GameMetadata[],
    summaries: GameAnalysisSummary[]
  ): Promise<PlayerIdentity[]> {
    const existing = await storageService.getAllPlayerIdentities();
    const map = new Map(existing.map((p) => [p.playerId, p]));

    const registerSide = (
      name: string,
      platform: ChessPlatform,
      fideId?: string,
      title?: string
    ) => {
      if (!name || name === '?' || name === 'White' || name === 'Black') return;
      const effectivePlatform: ChessPlatform | 'fide' | 'local' = fideId ? 'fide' : platform;
      const foundExisting = existing.find(
        (p) =>
          p.platform === effectivePlatform &&
          (p.username.toLowerCase() === name.toLowerCase() ||
            p.usernameHistory.some((h) => h.toLowerCase() === name.toLowerCase()))
      );
      if (foundExisting) return;

      const id = this.buildStablePlayerId(effectivePlatform, name, undefined, fideId);
      if (!map.has(id)) {
        map.set(id, {
          playerId: id,
          canonicalKey: `${effectivePlatform}:${name.toLowerCase()}`,
          platform: effectivePlatform,
          username: name,
          usernameHistory: [],
          title,
          fideId,
          firstRecordedAt: new Date().toISOString(),
          followed: false,
          bookmarked: false,
          linkedPlayerIds: [],
          importedGameCount: 0,
          analysedGameCount: 0,
          currentRatings: {},
        });
      }
    };

    for (const g of games) {
      registerSide(g.white, g.platform, g.whiteFideId, g.whiteTitle);
      registerSide(g.black, g.platform, g.blackFideId, g.blackTitle);
    }
    for (const s of summaries) {
      registerSide(s.white, s.platform);
      registerSide(s.black, s.platform);
    }

    // Recompute live imported & analysed counts per identity so directory cards stay synchronized
    const updated: PlayerIdentity[] = [];
    for (const identity of map.values()) {
      const namesLower = new Set(
        [identity.username, ...(identity.usernameHistory || [])]
          .filter(Boolean)
          .map((n) => n.trim().toLowerCase())
      );
      const importedIds = new Set<string>();
      const analysedIds = new Set<string>();
      const matchesPlatform = (p: ChessPlatform) =>
        identity.platform === 'local' || identity.platform === 'fide' || identity.platform === p;

      for (const g of games) {
        if (!matchesPlatform(g.platform)) continue;
        if (namesLower.has(g.white.toLowerCase()) || namesLower.has(g.black.toLowerCase())) {
          importedIds.add(g.id);
        }
      }
      for (const s of summaries) {
        if (!matchesPlatform(s.platform)) continue;
        if (namesLower.has(s.white.toLowerCase()) || namesLower.has(s.black.toLowerCase())) {
          importedIds.add(s.gameId);
          analysedIds.add(s.gameId);
        }
      }

      updated.push({
        ...identity,
        importedGameCount: importedIds.size,
        analysedGameCount: analysedIds.size,
      });
    }

    return updated;
  }

  /**
   * Creates an immutable analytical `ProfileSnapshot` for longitudinal before/after tracking.
   */
  static async createProfileSnapshot(
    playerId: string,
    label: string,
    reason: ProfileSnapshot['reason'] = 'manual',
    targetUsernames?: string[]
  ): Promise<ProfileSnapshot | null> {
    const identity = await storageService.getPlayerIdentity(playerId);
    const [games, summaries] = await Promise.all([
      storageService.getAllGames(),
      storageService.getAllGameSummaries(),
    ]);
    const names = targetUsernames || (identity ? [identity.username, ...identity.usernameHistory] : [playerId]);
    const primary = identity?.username || names[0];
    const aggregate = PlayerCareerService.computeCareerAggregate(primary, summaries, games, {
      usernames: names,
      playerId,
    });
    const radar = RadarMetricsService.computeCareerRadar(summaries, aggregate, names, playerId);

    const matchingSummaryIds = summaries
      .filter((s) => {
        const w = s.white.toLowerCase();
        const b = s.black.toLowerCase();
        return names.some((n) => n.toLowerCase() === w || n.toLowerCase() === b);
      })
      .map((s) => s.gameId);

    const methKeys = Object.keys(aggregate.methodologyBreakdown);
    const snapshot: ProfileSnapshot = {
      id: `ps_${playerId}_${Date.now()}`,
      playerId,
      createdAt: new Date().toISOString(),
      label,
      reason,
      gameIdsIncluded: matchingSummaryIds,
      analysedCount: aggregate.analysedGames,
      methodologyKey: methKeys.length === 1 ? methKeys[0] : methKeys.length > 1 ? 'mixed' : 'none',
      aggregate,
      radarMetrics: radar,
    };

    await storageService.saveProfileSnapshot(snapshot);
    return snapshot;
  }

  /**
   * Exports a player's career summaries as clean RFC-4180 CSV.
   */
  static exportCareerCsv(playerName: string, summaries: GameAnalysisSummary[]): string {
    const lower = playerName.trim().toLowerCase();
    const rows = [
      'gameId,date,platform,timeClass,side,opponent,ratingAtGame,ratingDelta,result,accuracy,acpl,medianCpl,bestMoveRate,blunders,mistakes,inaccuracies,opening,eco,retentionMode,methodology',
    ];
    for (const s of summaries) {
      const isW = s.white.toLowerCase() === lower;
      const isB = s.black.toLowerCase() === lower;
      if (!isW && !isB) continue;
      const p = isW ? s.whitePerformance : s.blackPerformance;
      const esc = (v: string | number | undefined | null) =>
        `"${String(v ?? '').replace(/"/g, '""')}"`;
      rows.push(
        [
          esc(s.gameId),
          esc(s.date),
          esc(s.platform),
          esc(s.timeClass),
          esc(p.side === 'w' ? 'White' : 'Black'),
          esc(p.opponentName),
          p.ratingAtGame ?? '',
          p.ratingDelta ?? '',
          esc(s.result),
          p.accuracy ?? '',
          p.acpl ?? '',
          p.medianCpl ?? '',
          p.bestMoveRate ?? '',
          p.classifications.blunder,
          p.classifications.mistake,
          p.classifications.inaccuracy,
          esc(s.openingName),
          esc(s.eco),
          esc(s.retentionMode),
          esc(`${s.methodology.engineBuild} d=${s.methodology.targetDepth} ${s.methodology.accuracyMode}`),
        ].join(',')
      );
    }
    return rows.join('\n');
  }

  /**
   * Suggests potential duplicate identities (never auto-merged) based on FIDE ID,
   * reordered name tokens ("Gukesh, Dommaraju" vs "Dommaraju Gukesh"), or initial + surname match ("Gukesh D" vs "Gukesh, Dommaraju").
   */
  static suggestPossibleDuplicates(players: PlayerIdentity[]): Array<{
    primary: PlayerIdentity;
    duplicate: PlayerIdentity;
    reason: string;
    confidence: 'high' | 'review';
  }> {
    const tokenize = (raw: string): string[] =>
      raw
        .toLowerCase()
        .replace(/[,._-]+/g, ' ')
        .trim()
        .split(/\s+/)
        .filter(Boolean);

    const suggestions: Array<{
      primary: PlayerIdentity;
      duplicate: PlayerIdentity;
      reason: string;
      confidence: 'high' | 'review';
    }> = [];

    const seenPairs = new Set<string>();
    const sorted = [...players].sort((a, b) => (b.importedGameCount || 0) - (a.importedGameCount || 0));

    for (let i = 0; i < sorted.length; i++) {
      for (let j = i + 1; j < sorted.length; j++) {
        const a = sorted[i];
        const b = sorted[j];
        if ((a.linkedPlayerIds || []).includes(b.playerId)) continue;
        const pairKey = [a.playerId, b.playerId].sort().join('|');
        if (seenPairs.has(pairKey)) continue;

        let reason = '';
        let confidence: 'high' | 'review' = 'review';

        if (a.fideId && b.fideId && a.fideId === b.fideId) {
          reason = `Matching FIDE ID (${a.fideId})`;
          confidence = 'high';
        } else {
          const tA = tokenize(a.username);
          const tB = tokenize(b.username);
          const sortedA = [...tA].sort().join(' ');
          const sortedB = [...tB].sort().join(' ');
          if (sortedA && sortedA === sortedB) {
            reason = 'Identical reordered name tokens';
            confidence = 'high';
          } else if (tA.length >= 2 && tB.length >= 2) {
            const common = tA.filter((t) => t.length >= 3 && tB.includes(t));
            if (common.length > 0) {
              const restA = tA.filter((t) => !common.includes(t));
              const restB = tB.filter((t) => !common.includes(t));
              const initialMatch = restA.some((ra) =>
                restB.some((rb) => ra[0] === rb[0] && (ra.length === 1 || rb.length === 1))
              );
              if (initialMatch) {
                reason = `Shared surname/token ("${common.join(' ')}") with matching initial`;
                confidence = 'review';
              }
            }
          }
        }

        if (reason) {
          seenPairs.add(pairKey);
          suggestions.push({ primary: a, duplicate: b, reason, confidence });
        }
      }
    }

    return suggestions;
  }

  /**
   * Computes a safe dry-run preview before merging two verified duplicate PlayerIdentity records.
   */
  static previewMergeIdentities(
    primary: PlayerIdentity,
    duplicate: PlayerIdentity,
    games: GameMetadata[],
    summaries: GameAnalysisSummary[]
  ): {
    combinedImportedCount: number;
    combinedAnalysedCount: number;
    aliasesToAdd: string[];
    overlappingGameIds: string[];
  } {
    const allNames = new Set(
      [
        primary.username,
        ...primary.usernameHistory,
        duplicate.username,
        ...duplicate.usernameHistory,
      ]
        .filter(Boolean)
        .map((n) => n.trim().toLowerCase())
    );

    const pNames = new Set([primary.username, ...primary.usernameHistory].map((n) => n.trim().toLowerCase()));
    const dNames = new Set([duplicate.username, ...duplicate.usernameHistory].map((n) => n.trim().toLowerCase()));

    const imported = new Set<string>();
    const analysed = new Set<string>();
    const pGames = new Set<string>();
    const dGames = new Set<string>();

    for (const g of games) {
      const w = g.white.toLowerCase();
      const b = g.black.toLowerCase();
      if (allNames.has(w) || allNames.has(b)) imported.add(g.id);
      if (pNames.has(w) || pNames.has(b)) pGames.add(g.id);
      if (dNames.has(w) || dNames.has(b)) dGames.add(g.id);
    }
    for (const s of summaries) {
      const w = s.white.toLowerCase();
      const b = s.black.toLowerCase();
      if (allNames.has(w) || allNames.has(b)) {
        imported.add(s.gameId);
        analysed.add(s.gameId);
      }
      if (pNames.has(w) || pNames.has(b)) pGames.add(s.gameId);
      if (dNames.has(w) || dNames.has(b)) dGames.add(s.gameId);
    }

    const overlappingGameIds = Array.from(pGames).filter((id) => dGames.has(id));
    const aliasesToAdd = [duplicate.username, ...duplicate.usernameHistory].filter(
      (n) => !pNames.has(n.trim().toLowerCase())
    );

    return {
      combinedImportedCount: imported.size,
      combinedAnalysedCount: analysed.size,
      aliasesToAdd,
      overlappingGameIds,
    };
  }

  /**
   * Safely merges `duplicateId` into `primaryId`, preserving aliases, ratings, FIDE ID,
   * snapshots, and permanent game summaries.
   */
  static async mergeIdentitiesSafely(primaryId: string, duplicateId: string): Promise<PlayerIdentity | null> {
    if (primaryId === duplicateId) return null;
    const [primary, duplicate, games, summaries, ratingSnaps, profileSnaps] = await Promise.all([
      storageService.getPlayerIdentity(primaryId),
      storageService.getPlayerIdentity(duplicateId),
      storageService.getAllGames(),
      storageService.getAllGameSummaries(),
      storageService.getRatingSnapshotsByPlayer(duplicateId),
      storageService.getProfileSnapshotsByPlayer(duplicateId),
    ]);

    if (!primary || !duplicate) return null;
    const preview = this.previewMergeIdentities(primary, duplicate, games, summaries);
    const updatedHistory = Array.from(
      new Set([...primary.usernameHistory, duplicate.username, ...duplicate.usernameHistory].filter(
        (n) => n.trim().toLowerCase() !== primary.username.trim().toLowerCase()
      ))
    );

    const mergedPrimary: PlayerIdentity = {
      ...primary,
      usernameHistory: updatedHistory,
      fideId: primary.fideId || duplicate.fideId,
      title: primary.title || duplicate.title,
      country: primary.country || duplicate.country,
      federation: primary.federation || duplicate.federation,
      displayName: primary.displayName || duplicate.displayName,
      avatarUrl: primary.avatarUrl || duplicate.avatarUrl,
      currentRatings: { ...duplicate.currentRatings, ...primary.currentRatings },
      linkedPlayerIds: Array.from(
        new Set([...(primary.linkedPlayerIds || []), ...(duplicate.linkedPlayerIds || [])].filter(
          (id) => id !== primaryId && id !== duplicateId
        ))
      ),
      importedGameCount: preview.combinedImportedCount,
      analysedGameCount: preview.combinedAnalysedCount,
    };

    await storageService.savePlayerIdentity(mergedPrimary);

    for (const s of summaries) {
      if (s.whitePlayerId === duplicateId || s.blackPlayerId === duplicateId) {
        await storageService.saveGameSummary({
          ...s,
          whitePlayerId: s.whitePlayerId === duplicateId ? primaryId : s.whitePlayerId,
          blackPlayerId: s.blackPlayerId === duplicateId ? primaryId : s.blackPlayerId,
        });
      }
    }

    for (const rs of ratingSnaps) {
      await storageService.saveRatingSnapshot({ ...rs, playerId: primaryId });
    }
    for (const ps of profileSnaps) {
      await storageService.saveProfileSnapshot({ ...ps, playerId: primaryId });
    }

    await storageService.deletePlayerIdentity(duplicateId);
    storageService.emitChange('identity_updated', { playerId: primaryId });
    return mergedPrimary;
  }
}
