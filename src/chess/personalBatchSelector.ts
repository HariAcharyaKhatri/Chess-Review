import {
  ChessPlatform,
  GameAnalysisResult,
  GameMetadata,
  MoveClassification,
} from '../types/chess';
import {
  GameAnalysisSummary,
  MoveClassificationTotals,
  PlayerGamePerformance,
  PlayerIdentity,
} from '../types/playerIntelligence';
import {
  computeMatchScore,
  getPlayerOutcome,
  parseCanonicalResult,
  MatchScoreSummary,
  PlayerGameOutcomeKind,
} from './gameResultUtils';
import { AccuracyService } from './accuracy';
import { PlayerIdentityService } from '../services/playerIdentityService';

export type BatchFocusMode =
  | 'explicit'
  | 'explicit_unmatched'
  | 'inferred_unanimous'
  | 'ambiguous_match'
  | 'ambiguous_mixed'
  | 'empty';

export interface PersonalPlayerScope {
  playerId?: string;
  username: string;
  platform?: ChessPlatform | 'local' | 'mixed';
  aliases?: string[];
  linkedPlayerIds?: string[];
  /** When false and no conflicting cross-provider identities exist, matches by normalized name cleanly (legacy PGN sessions). */
  strictPlatform?: boolean;
}

export interface RosterParticipant {
  playerId: string;
  platform: ChessPlatform | 'local';
  username: string;
  normalizedName: string;
  aliases: string[];
  linkedPlayerIds: string[];
  totalGames: number;
  whiteGames: number;
  blackGames: number;
  wins: number;
  draws: number;
  losses: number;
  ongoingGames: number;
  finishedGames: number;
  appearsInAllGames: boolean;
  outcomeSummary: MatchScoreSummary;
}

export interface EligibleOpponentSummary {
  playerId: string;
  platform: ChessPlatform | 'local';
  username: string;
  normalizedName: string;
  gamesAgainstFocus: number;
  analysedAgainstFocus: number;
  focusAsWhiteGames: number;
  focusAsBlackGames: number;
  focusScoreSummary: MatchScoreSummary;
  gameIds: string[];
  eligibleForReport: boolean;
}

export interface BatchRosterSummary {
  dedupedGames: GameMetadata[];
  duplicateCount: number;
  totalGames: number;
  unknownPlayerGamesCount: number;
  participants: RosterParticipant[];
  focusMode: BatchFocusMode;
  focus: RosterParticipant | null;
  requestedFocusName?: string;
  unmatchedExplicitPlayer: boolean;
  inferenceReason: string;
  whiteGames: number;
  blackGames: number;
  otherGames: number;
  uniqueOpponentsCount: number;
  eligibleOpponents: EligibleOpponentSummary[];
  oneOffOpponentsCount: number;
  oneOffGamesCount: number;
  focusOutcomeSummary: MatchScoreSummary | null;
  finishedGamesCount: number;
  ongoingGamesCount: number;
}

export interface PersonalMoveCounts {
  totalMoves: number;
  evaluatedMoves: number;
  meaningfulDecisions: number;
  unevaluatedMoves: number;
}

export interface PersonalGameEntryBreakdown {
  game: GameMetadata;
  gameId: string;
  side: 'w' | 'b' | 'none';
  opponentName: string;
  opponentSide: 'w' | 'b' | 'none';
  isCompleted: boolean;
  includedInPersonalStats: boolean;
  personalAccuracy: number | null;
  personalAcpl: number | null;
  whiteAccuracy: number | null;
  blackAccuracy: number | null;
  whiteAcpl: number | null;
  blackAcpl: number | null;
  personalOutcome: PlayerGameOutcomeKind | null;
  classifications: MoveClassificationTotals;
  moveCounts: PersonalMoveCounts;
}

export interface PersonalBatchStats {
  scope: PersonalPlayerScope | null;
  weightMode: 'game' | 'decision';
  sessionTotalGames: number;
  sessionCompletedGames: number;
  sessionPendingGames: number;
  matchedGamesCount: number;
  matchedWhiteCount: number;
  matchedBlackCount: number;
  excludedGamesCount: number;
  analysedPersonalGamesCount: number;
  analysedWhiteGamesCount: number;
  analysedBlackGamesCount: number;
  missingEvalPersonalGamesCount: number;
  overallAccuracy: number | null;
  whiteAccuracy: number | null;
  blackAccuracy: number | null;
  acpl: number | null;
  whiteAcpl: number | null;
  blackAcpl: number | null;
  outcomes: MatchScoreSummary;
  ongoingPersonalGamesCount: number;
  classifications: MoveClassificationTotals;
  moveCounts: PersonalMoveCounts;
  perGame: PersonalGameEntryBreakdown[];
}

export interface HeadToHeadBatchStats {
  focusStats: PersonalBatchStats;
  opponentStats: PersonalBatchStats;
  sharedGamesCount: number;
  analysedSharedGamesCount: number;
  focusScore: MatchScoreSummary;
  opponentSummary: EligibleOpponentSummary | null;
}

const UNKNOWN_PLAYER_NAMES = new Set([
  '',
  '?',
  '-',
  '—',
  'unknown',
  'anonymous',
  'anon',
  'white',
  'black',
  'player 1',
  'player 2',
  'player1',
  'player2',
  'guest',
  'bot',
  'computer',
  'n/a',
]);

export function emptyClassificationTotals(): MoveClassificationTotals {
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
  };
}

export function normalizePlayerName(name?: string | null): string {
  return (name || '').trim().replace(/\s+/g, ' ').toLowerCase();
}

export function isUnknownPlayerName(name?: string | null): boolean {
  const norm = normalizePlayerName(name);
  return UNKNOWN_PLAYER_NAMES.has(norm);
}

export function dedupeGamesById(games: GameMetadata[]): {
  deduped: GameMetadata[];
  duplicateCount: number;
} {
  const seen = new Set<string>();
  const deduped: GameMetadata[] = [];
  let duplicateCount = 0;

  for (const g of games) {
    if (!g || !g.id) continue;
    if (seen.has(g.id)) {
      duplicateCount += 1;
      continue;
    }
    seen.add(g.id);
    deduped.push(g);
  }

  return { deduped, duplicateCount };
}

function normalizePlatform(platform?: ChessPlatform | 'local' | 'mixed'): ChessPlatform | 'local' {
  if (!platform || platform === 'pgn_upload' || platform === 'manual' || platform === 'mixed') {
    return 'local';
  }
  return platform;
}

interface ResolvedSideParticipant {
  playerId: string;
  platform: ChessPlatform | 'local';
  username: string;
  normalizedName: string;
  aliases: string[];
  linkedPlayerIds: string[];
}

function resolveIdentityForSide(
  game: GameMetadata,
  side: 'w' | 'b',
  identitiesById: Map<string, PlayerIdentity>,
  identitiesByPlatformName: Map<string, PlayerIdentity>
): ResolvedSideParticipant | null {
  const rawName = side === 'w' ? game.white : game.black;
  if (isUnknownPlayerName(rawName)) return null;

  const trimmedName = rawName.trim();
  const normalizedName = normalizePlayerName(trimmedName);
  const gamePlat = normalizePlatform(game.platform);
  const explicitSideId =
    side === 'w'
      ? (game as GameMetadata & { whitePlayerId?: string }).whitePlayerId
      : (game as GameMetadata & { blackPlayerId?: string }).blackPlayerId;
  const sideUuid = side === 'w' ? game.whiteUuid : game.blackUuid;
  const sideFide = side === 'w' ? game.whiteFideId : game.blackFideId;

  let matchedIdentity: PlayerIdentity | undefined;
  if (explicitSideId && identitiesById.has(explicitSideId)) {
    matchedIdentity = identitiesById.get(explicitSideId);
  }
  if (!matchedIdentity) {
    matchedIdentity = identitiesByPlatformName.get(`${gamePlat}:${normalizedName}`);
  }
  if (!matchedIdentity) {
    // Check alias list strictly within the same platform!
    for (const id of identitiesById.values()) {
      const idPlat = normalizePlatform(id.platform === 'fide' ? 'local' : id.platform);
      if (idPlat !== gamePlat) continue;
      if (
        normalizePlayerName(id.username) === normalizedName ||
        (id.usernameHistory || []).some((a) => normalizePlayerName(a) === normalizedName)
      ) {
        matchedIdentity = id;
        break;
      }
    }
  }

  const canonicalId =
    explicitSideId ||
    matchedIdentity?.playerId ||
    PlayerIdentityService.buildStablePlayerId(game.platform, trimmedName, sideUuid, sideFide);

  // If the identity is linked to a primary identity cluster, honor canonical linked group safely
  // WITHOUT merging unlinked cross-provider equal names.
  const linkedIds = Array.from(new Set([canonicalId, ...(matchedIdentity?.linkedPlayerIds || [])]));
  const aliases = Array.from(
    new Set([trimmedName, ...(matchedIdentity?.usernameHistory || [])].filter(Boolean))
  );

  return {
    playerId: canonicalId,
    platform: gamePlat,
    username: trimmedName,
    normalizedName,
    aliases,
    linkedPlayerIds: linkedIds,
  };
}

function buildIdentityMaps(identities?: PlayerIdentity[]) {
  const byId = new Map<string, PlayerIdentity>();
  const byPlatformName = new Map<string, PlayerIdentity>();
  for (const id of identities || []) {
    if (!id || !id.playerId) continue;
    byId.set(id.playerId, id);
    const plat = normalizePlatform(id.platform === 'fide' ? 'local' : id.platform);
    const norm = normalizePlayerName(id.username);
    if (norm) byPlatformName.set(`${plat}:${norm}`, id);
    for (const alias of id.usernameHistory || []) {
      const aNorm = normalizePlayerName(alias);
      if (aNorm && !byPlatformName.has(`${plat}:${aNorm}`)) {
        byPlatformName.set(`${plat}:${aNorm}`, id);
      }
    }
  }
  return { byId, byPlatformName };
}

/**
 * Pure metadata-only roster derivation. Never writes to IndexedDB or starts Stockfish.
 * Supports explicit platform+account identity, strict cross-provider isolation,
 * anonymous/placeholder filtering, unanimous PGN inference, neutral ambiguous matches,
 * and repeated-opponent (>= 2 games) classification.
 */
export function deriveBatchRoster(
  games: GameMetadata[],
  options?: {
    explicitPlayer?: string;
    explicitPlayerId?: string;
    explicitPlatform?: ChessPlatform | 'local' | 'mixed';
    identities?: PlayerIdentity[];
  }
): BatchRosterSummary {
  const { deduped, duplicateCount } = dedupeGamesById(games);
  const { byId, byPlatformName } = buildIdentityMaps(options?.identities);

  interface Accumulator {
    playerId: string;
    platform: ChessPlatform | 'local';
    username: string;
    normalizedName: string;
    aliases: Set<string>;
    linkedPlayerIds: Set<string>;
    gameSides: Map<string, 'w' | 'b' | 'both'>;
    whiteGames: number;
    blackGames: number;
    outcomes: PlayerGameOutcomeKind[];
  }

  const accMap = new Map<string, Accumulator>();
  // Transitive union-find cluster mapping so explicitly linked accounts group cleanly
  // without merging unlinked cross-provider equal names.
  const ufParent = new Map<string, string>();
  const ufFind = (id: string): string => {
    const p = ufParent.get(id);
    if (!p || p === id) return id;
    const root = ufFind(p);
    ufParent.set(id, root);
    return root;
  };
  const ufUnion = (a: string, b: string) => {
    const ra = ufFind(a);
    const rb = ufFind(b);
    if (ra === rb) return;
    if (ra < rb) ufParent.set(rb, ra);
    else ufParent.set(ra, rb);
  };
  if (options?.identities) {
    for (const id of options.identities) {
      if (!id.playerId) continue;
      if (!ufParent.has(id.playerId)) ufParent.set(id.playerId, id.playerId);
      for (const lid of id.linkedPlayerIds || []) {
        if (!ufParent.has(lid)) ufParent.set(lid, lid);
        ufUnion(id.playerId, lid);
      }
    }
  }
  const clusterForId = new Map<string, string>();
  for (const key of ufParent.keys()) {
    clusterForId.set(key, ufFind(key));
  }

  let unknownPlayerGamesCount = 0;
  let finishedGamesCount = 0;
  let ongoingGamesCount = 0;

  // Store resolved side info per game for quick opponent calculation later
  const resolvedGames = new Map<
    string,
    { w: ResolvedSideParticipant | null; b: ResolvedSideParticipant | null; wKey: string | null; bKey: string | null }
  >();

  for (const game of deduped) {
    const canonicalResult = parseCanonicalResult(game.result);
    if (canonicalResult === '*') ongoingGamesCount += 1;
    else if (canonicalResult !== 'unknown') finishedGamesCount += 1;

    const wRes = resolveIdentityForSide(game, 'w', byId, byPlatformName);
    const bRes = resolveIdentityForSide(game, 'b', byId, byPlatformName);
    if (!wRes || !bRes) unknownPlayerGamesCount += 1;

    const keyFor = (res: ResolvedSideParticipant | null): string | null => {
      if (!res) return null;
      return clusterForId.get(res.playerId) || res.playerId;
    };

    const wKey = keyFor(wRes);
    const bKey = keyFor(bRes);
    resolvedGames.set(game.id, { w: wRes, b: bRes, wKey, bKey });

    const recordSide = (key: string | null, res: ResolvedSideParticipant | null, side: 'w' | 'b') => {
      if (!key || !res) return;
      let acc = accMap.get(key);
      if (!acc) {
        acc = {
          playerId: res.playerId,
          platform: res.platform,
          username: res.username,
          normalizedName: res.normalizedName,
          aliases: new Set(res.aliases),
          linkedPlayerIds: new Set(res.linkedPlayerIds),
          gameSides: new Map(),
          whiteGames: 0,
          blackGames: 0,
          outcomes: [],
        };
        accMap.set(key, acc);
      } else {
        for (const a of res.aliases) acc.aliases.add(a);
        for (const l of res.linkedPlayerIds) acc.linkedPlayerIds.add(l);
      }

      const prevSide = acc.gameSides.get(game.id);
      if (!prevSide) {
        acc.gameSides.set(game.id, side);
        if (side === 'w') acc.whiteGames += 1;
        else acc.blackGames += 1;
        acc.outcomes.push(getPlayerOutcome(game.result, side).outcome);
      } else if (prevSide !== side) {
        acc.gameSides.set(game.id, 'both');
      }
    };

    recordSide(wKey, wRes, 'w');
    recordSide(bKey, bRes, 'b');
  }

  const participants: RosterParticipant[] = Array.from(accMap.values())
    .map((acc) => {
      const outcomeSummary = computeMatchScore(acc.outcomes);
      const totalGames = acc.gameSides.size;
      return {
        playerId: acc.playerId,
        platform: acc.platform,
        username: acc.username,
        normalizedName: acc.normalizedName,
        aliases: Array.from(acc.aliases),
        linkedPlayerIds: Array.from(acc.linkedPlayerIds),
        totalGames,
        whiteGames: acc.whiteGames,
        blackGames: acc.blackGames,
        wins: outcomeSummary.wins,
        draws: outcomeSummary.draws,
        losses: outcomeSummary.losses,
        ongoingGames: outcomeSummary.ongoingGames,
        finishedGames: outcomeSummary.finishedGames,
        appearsInAllGames: deduped.length > 0 && totalGames === deduped.length,
        outcomeSummary,
      };
    })
    .sort(
      (a, b) =>
        b.totalGames - a.totalGames ||
        a.username.localeCompare(b.username, undefined, { sensitivity: 'base' }) ||
        a.playerId.localeCompare(b.playerId)
    );

  // Determine focus player
  let focus: RosterParticipant | null = null;
  let focusMode: BatchFocusMode = deduped.length === 0 ? 'empty' : 'ambiguous_mixed';
  let unmatchedExplicitPlayer = false;
  let inferenceReason = '';
  const rawExplicitName = options?.explicitPlayer?.trim();
  const explicitNameValid = Boolean(rawExplicitName && !isUnknownPlayerName(rawExplicitName));

  if (deduped.length === 0) {
    focusMode = 'empty';
    inferenceReason = 'No games selected.';
  } else if (options?.explicitPlayerId || explicitNameValid) {
    const expId = options?.explicitPlayerId?.trim();
    const expNorm = normalizePlayerName(rawExplicitName);
    const expPlat =
      options?.explicitPlatform && options.explicitPlatform !== 'mixed'
        ? normalizePlatform(options.explicitPlatform)
        : undefined;
    let multiProviderConflict = false;

    // 1. Exact ID or linked ID match
    if (expId) {
      const expCluster = clusterForId.get(expId) || expId;
      focus =
        participants.find(
          (p) =>
            p.playerId === expId ||
            clusterForId.get(p.playerId) === expCluster ||
            p.linkedPlayerIds.includes(expId)
        ) || null;
    }

    // 2. Match by (platform + normalized name/alias) if explicitPlatform provided
    if (!focus && expNorm) {
      if (expPlat) {
        focus =
          participants.find(
            (p) =>
              p.platform === expPlat &&
              (p.normalizedName === expNorm || p.aliases.some((a) => normalizePlayerName(a) === expNorm))
          ) || null;
      } else {
        // Without explicit platform: match only if there isn't a multi-provider conflict OR exactly 1 participant matches
        const candidates = participants.filter(
          (p) => p.normalizedName === expNorm || p.aliases.some((a) => normalizePlayerName(a) === expNorm)
        );
        if (candidates.length === 1) {
          focus = candidates[0];
        } else if (candidates.length > 1) {
          // Multiple unlinked providers have the same username -> ambiguous until user picks which provider!
          focus = null;
          multiProviderConflict = true;
          focusMode = 'ambiguous_mixed';
          inferenceReason = `Multiple unlinked providers share "${rawExplicitName}". Select the specific account.`;
        }
      }
    }

    if (focus) {
      focusMode = 'explicit';
      inferenceReason = `Focused on ${focus.username} (${focus.platform}).`;
    } else if (!multiProviderConflict) {
      focusMode = 'explicit_unmatched';
      unmatchedExplicitPlayer = true;
      inferenceReason = `Requested player "${rawExplicitName || expId}" was not found among selected games.`;
    }
  } else {
    // Infer focus ONLY when a single identifiable participant appears in EVERY selected game
    const unanimous = participants.filter((p) => p.appearsInAllGames);
    if (unanimous.length === 1) {
      focus = unanimous[0];
      focusMode = 'inferred_unanimous';
      inferenceReason = `Inferred ${focus.username} because they appear in all ${deduped.length} selected games.`;
    } else if (unanimous.length >= 2) {
      focus = null;
      focusMode = 'ambiguous_match';
      inferenceReason = `${unanimous.length} participants appear across all games (head-to-head match). Select a player focus or inspect neutral match overview.`;
    } else {
      focus = null;
      focusMode = 'ambiguous_mixed';
      inferenceReason = 'Mixed batch with no single participant across all games. Pick a player to view personal stats.';
    }
  }

  // Opponent aggregation relative to focus
  const focusKey = focus ? clusterForId.get(focus.playerId) || focus.playerId : null;
  const oppMap = new Map<
    string,
    {
      participant: RosterParticipant;
      focusAsWhiteGames: number;
      focusAsBlackGames: number;
      focusOutcomes: PlayerGameOutcomeKind[];
      gameIds: string[];
    }
  >();

  let whiteGames = 0;
  let blackGames = 0;
  let otherGames = 0;

  for (const game of deduped) {
    const res = resolvedGames.get(game.id);
    if (!focusKey || !res) {
      if (focus) otherGames += 1;
      continue;
    }

    let focusSide: 'w' | 'b' | 'none' = 'none';
    let oppKey: string | null = null;
    if (res.wKey === focusKey) {
      focusSide = 'w';
      whiteGames += 1;
      oppKey = res.bKey;
    } else if (res.bKey === focusKey) {
      focusSide = 'b';
      blackGames += 1;
      oppKey = res.wKey;
    } else {
      otherGames += 1;
    }

    if (focusSide !== 'none' && oppKey && oppKey !== focusKey) {
      const oppParticipant = participants.find(
        (p) => (clusterForId.get(p.playerId) || p.playerId) === oppKey
      );
      if (oppParticipant) {
        let entry = oppMap.get(oppKey);
        if (!entry) {
          entry = {
            participant: oppParticipant,
            focusAsWhiteGames: 0,
            focusAsBlackGames: 0,
            focusOutcomes: [],
            gameIds: [],
          };
          oppMap.set(oppKey, entry);
        }
        if (focusSide === 'w') entry.focusAsWhiteGames += 1;
        else entry.focusAsBlackGames += 1;
        entry.focusOutcomes.push(getPlayerOutcome(game.result, focusSide).outcome);
        entry.gameIds.push(game.id);
      }
    }
  }

  const allOpponents: EligibleOpponentSummary[] = Array.from(oppMap.values())
    .map((e) => ({
      playerId: e.participant.playerId,
      platform: e.participant.platform,
      username: e.participant.username,
      normalizedName: e.participant.normalizedName,
      gamesAgainstFocus: e.gameIds.length,
      analysedAgainstFocus: 0, // populated later when combined with resultsMap
      focusAsWhiteGames: e.focusAsWhiteGames,
      focusAsBlackGames: e.focusAsBlackGames,
      focusScoreSummary: computeMatchScore(e.focusOutcomes),
      gameIds: e.gameIds,
      eligibleForReport: e.gameIds.length >= 2,
    }))
    .sort(
      (a, b) =>
        b.gamesAgainstFocus - a.gamesAgainstFocus ||
        a.username.localeCompare(b.username, undefined, { sensitivity: 'base' }) ||
        a.playerId.localeCompare(b.playerId)
    );

  const eligibleOpponents = allOpponents.filter((o) => o.eligibleForReport);
  const oneOffOpponents = allOpponents.filter((o) => !o.eligibleForReport);

  return {
    dedupedGames: deduped,
    duplicateCount,
    totalGames: deduped.length,
    unknownPlayerGamesCount,
    participants,
    focusMode,
    focus,
    requestedFocusName: explicitNameValid ? rawExplicitName : undefined,
    unmatchedExplicitPlayer,
    inferenceReason,
    whiteGames,
    blackGames,
    otherGames: focus ? otherGames : deduped.length,
    uniqueOpponentsCount: allOpponents.length,
    eligibleOpponents,
    oneOffOpponentsCount: oneOffOpponents.length,
    oneOffGamesCount: oneOffOpponents.reduce((acc, o) => acc + o.gamesAgainstFocus, 0),
    focusOutcomeSummary: focus ? focus.outcomeSummary : null,
    finishedGamesCount,
    ongoingGamesCount,
  };
}

/**
 * Resolves whether `scope` played White, Black, or neither on a single game,
 * honoring platform boundaries unless explicitly linked.
 */
export function resolvePlayerSideInGame(
  game: GameMetadata,
  scope: PersonalPlayerScope | null | undefined
): 'w' | 'b' | 'none' {
  if (!scope || !scope.username?.trim()) return 'none';

  const targetPlat =
    scope.platform && scope.platform !== 'mixed' ? normalizePlatform(scope.platform) : null;
  const gamePlat = normalizePlatform(game.platform);
  const linkedSet = new Set<string>([
    ...(scope.playerId ? [scope.playerId] : []),
    ...(scope.linkedPlayerIds || []),
  ]);

  const checkSide = (side: 'w' | 'b'): boolean => {
    const rawName = side === 'w' ? game.white : game.black;
    if (isUnknownPlayerName(rawName)) return false;

    const gameExt = game as GameMetadata & { whitePlayerId?: string; blackPlayerId?: string };
    const sideId =
      (side === 'w' ? gameExt.whitePlayerId : gameExt.blackPlayerId) ||
      PlayerIdentityService.buildStablePlayerId(
        game.platform,
        rawName.trim(),
        side === 'w' ? game.whiteUuid : game.blackUuid,
        side === 'w' ? game.whiteFideId : game.blackFideId
      );

    // 1. Direct or linked ID match works even across linked platforms
    if (linkedSet.size > 0 && linkedSet.has(sideId)) {
      return true;
    }

    // 2. Enforce platform isolation unless caller explicitly disables strictness
    //    AND never merge chesscom <-> lichess without explicit linkedPlayerIds!
    if (targetPlat && gamePlat !== targetPlat) {
      if (scope.strictPlatform !== false) {
        return false;
      }
      // Even when relaxed (legacy session), never cross chesscom <-> lichess unlinked
      if (
        (targetPlat === 'chesscom' || targetPlat === 'lichess') &&
        (gamePlat === 'chesscom' || gamePlat === 'lichess')
      ) {
        return false;
      }
    }

    const sideNorm = normalizePlayerName(rawName);
    const candidates = new Set<string>([
      normalizePlayerName(scope.username),
      ...(scope.aliases || []).map(normalizePlayerName),
    ]);
    return candidates.has(sideNorm);
  };

  const isW = checkSide('w');
  const isB = checkSide('b');
  if (isW && !isB) return 'w';
  if (isB && !isW) return 'b';
  // Edge case: synthetic self-play or ambiguous; prefer matching explicit playerId or White
  if (isW && isB) {
    const gameExt = game as GameMetadata & { whitePlayerId?: string; blackPlayerId?: string };
    if (scope.playerId && gameExt.blackPlayerId === scope.playerId && gameExt.whitePlayerId !== scope.playerId) {
      return 'b';
    }
    return 'w';
  }
  return 'none';
}

function getFromMapOrRecord<T>(
  source: Record<string, T> | Map<string, T> | undefined,
  key: string
): T | undefined {
  if (!source) return undefined;
  return source instanceof Map ? source.get(key) : source[key];
}

function extractSideClassifications(
  result: GameAnalysisResult | undefined,
  summary: GameAnalysisSummary | undefined,
  side: 'w' | 'b'
): MoveClassificationTotals {
  const out = emptyClassificationTotals();
  if (result) {
    const raw = side === 'w' ? result.whiteClassifications : result.blackClassifications;
    if (raw) {
      for (const key of Object.keys(out) as MoveClassification[]) {
        out[key] = typeof raw[key] === 'number' && Number.isFinite(raw[key]!) ? raw[key]! : 0;
      }
    }
    // Derive unevaluated cleanly from moves if missing on old result objects
    if ((raw?.unevaluated ?? 0) === 0 && Array.isArray(result.moves) && result.moves.length > 0) {
      out.unevaluated = result.moves.filter(
        (m) => m.turn === side && (m.isEvaluated === false || m.classification === 'unevaluated')
      ).length;
    }
    return out;
  }

  if (summary) {
    const perf: PlayerGamePerformance = side === 'w' ? summary.whitePerformance : summary.blackPerformance;
    if (perf?.classifications) {
      for (const key of Object.keys(out) as MoveClassification[]) {
        out[key] = typeof perf.classifications[key] === 'number' ? perf.classifications[key] : 0;
      }
    }
  }
  return out;
}

function computeSideMoveCounts(
  result: GameAnalysisResult | undefined,
  summary: GameAnalysisSummary | undefined,
  side: 'w' | 'b',
  cls: MoveClassificationTotals
): PersonalMoveCounts {
  if (result && Array.isArray(result.moves) && result.moves.length > 0) {
    const sideMoves = result.moves.filter((m) => m.turn === side);
    const totalMoves = sideMoves.length;
    const unevaluatedMoves = sideMoves.filter(
      (m) => m.isEvaluated === false || m.classification === 'unevaluated'
    ).length;
    const evaluatedMoves = totalMoves - unevaluatedMoves;
    const meaningfulDecisions = sideMoves.filter(
      (m) =>
        m.isEvaluated !== false &&
        m.classification !== 'unevaluated' &&
        !m.isBook &&
        !m.isForced &&
        m.classification !== 'book' &&
        m.classification !== 'forced'
    ).length;
    return { totalMoves, evaluatedMoves, meaningfulDecisions, unevaluatedMoves };
  }

  if (summary) {
    const perf = side === 'w' ? summary.whitePerformance : summary.blackPerformance;
    if (perf) {
      const evaluatedMoves = perf.evaluatedMoveCount || 0;
      const unevaluatedMoves = perf.classifications?.unevaluated || 0;
      return {
        totalMoves: evaluatedMoves + unevaluatedMoves,
        evaluatedMoves,
        meaningfulDecisions: perf.meaningfulDecisionCount || evaluatedMoves,
        unevaluatedMoves,
      };
    }
  }

  // Fallback for synthetic results whose moves array is empty: sum classification counts cleanly
  const unevaluatedMoves = cls.unevaluated || 0;
  const evaluatedMoves =
    cls.brilliant +
    cls.great +
    cls.best +
    cls.excellent +
    cls.good +
    cls.book +
    cls.inaccuracy +
    cls.mistake +
    cls.missed_win +
    cls.blunder +
    cls.forced;
  const meaningfulDecisions = Math.max(0, evaluatedMoves - cls.book - cls.forced);
  return {
    totalMoves: evaluatedMoves + unevaluatedMoves,
    evaluatedMoves,
    meaningfulDecisions,
    unevaluatedMoves,
  };
}

function extractSideAccuracyAndAcpl(
  result: GameAnalysisResult | undefined,
  summary: GameAnalysisSummary | undefined,
  side: 'w' | 'b'
): { accuracy: number | null; acpl: number | null; validDecisionCpls: number[]; validAccuracies: number[] } {
  const perf = summary ? (side === 'w' ? summary.whitePerformance : summary.blackPerformance) : undefined;
  let accuracy: number | null = null;
  let acpl: number | null = null;
  const validDecisionCpls: number[] = [];
  const validAccuracies: number[] = [];

  if (result) {
    const directAcc = side === 'w' ? result.whiteAccuracy : result.blackAccuracy;
    const directAcpl = side === 'w' ? result.whiteAcpl : result.blackAcpl;
    if (typeof directAcc === 'number' && Number.isFinite(directAcc)) {
      accuracy = directAcc;
    }
    if (typeof directAcpl === 'number' && Number.isFinite(directAcpl)) {
      acpl = directAcpl;
    }

    if (Array.isArray(result.moves) && result.moves.length > 0) {
      const sideMoves = result.moves.filter(
        (m) =>
          m.turn === side &&
          m.isEvaluated !== false &&
          m.classification !== 'unevaluated'
      );
      for (const m of sideMoves) {
        if (typeof m.accuracy === 'number' && Number.isFinite(m.accuracy)) {
          validAccuracies.push(m.accuracy);
        }
        if (
          !m.isBook &&
          !m.isForced &&
          m.classification !== 'book' &&
          m.classification !== 'forced' &&
          typeof m.centipawnLoss === 'number' &&
          Number.isFinite(m.centipawnLoss)
        ) {
          validDecisionCpls.push(Math.max(0, m.centipawnLoss));
        }
      }

      // Derive from moves if legacy saved result missed top-level personal accuracy/acpl
      if (accuracy === null && validAccuracies.length > 0) {
        const derived = AccuracyService.calculateAggregateMetrics(
          validAccuracies,
          validDecisionCpls.length > 0 ? validDecisionCpls : [0]
        );
        accuracy = derived.accuracy;
        if (acpl === null) acpl = derived.acpl;
      }
    }
  }

  // Fallback for legacy saved combined-only results using valid stored summary without rerunning engine
  if (accuracy === null && perf && typeof perf.accuracy === 'number' && Number.isFinite(perf.accuracy)) {
    accuracy = perf.accuracy;
  }
  if (acpl === null && perf && typeof perf.acpl === 'number' && Number.isFinite(perf.acpl)) {
    acpl = perf.acpl;
  }

  return { accuracy, acpl, validDecisionCpls, validAccuracies };
}

/**
 * Authoritative single-scope personal statistics selector.
 * Resolves `scope`'s side independently on every game, excludes games missing the
 * selected identity from personal averages while preserving session completion progress,
 * keeps White/Black/Overall/ACPL/Classifications strictly on the matching side, and
 * NEVER substitutes (white + black) / 2 for missing player identity.
 */
export function computePersonalBatchMetrics(params: {
  games: GameMetadata[];
  resultsMap: Record<string, GameAnalysisResult> | Map<string, GameAnalysisResult>;
  summariesMap?: Record<string, GameAnalysisSummary> | Map<string, GameAnalysisSummary>;
  scope: PersonalPlayerScope | null | undefined;
  weightMode?: 'game' | 'decision';
}): PersonalBatchStats {
  const { games, resultsMap, summariesMap, scope } = params;
  const weightMode = params.weightMode || 'game';
  const { deduped } = dedupeGamesById(games);

  let sessionCompletedGames = 0;
  let matchedGamesCount = 0;
  let matchedWhiteCount = 0;
  let matchedBlackCount = 0;
  let excludedGamesCount = 0;

  const personalGameAccuracies: number[] = [];
  const whiteGameAccuracies: number[] = [];
  const blackGameAccuracies: number[] = [];

  const personalMoveAccuracies: number[] = [];
  const whiteMoveAccuracies: number[] = [];
  const blackMoveAccuracies: number[] = [];

  const personalGameAcpls: number[] = [];
  const whiteGameAcpls: number[] = [];
  const blackGameAcpls: number[] = [];

  const personalDecisionCpls: number[] = [];
  const whiteDecisionCpls: number[] = [];
  const blackDecisionCpls: number[] = [];

  let missingEvalPersonalGamesCount = 0;
  let ongoingPersonalGamesCount = 0;
  const personalOutcomes: PlayerGameOutcomeKind[] = [];
  const classifications = emptyClassificationTotals();
  const moveCounts: PersonalMoveCounts = {
    totalMoves: 0,
    evaluatedMoves: 0,
    meaningfulDecisions: 0,
    unevaluatedMoves: 0,
  };

  const perGame: PersonalGameEntryBreakdown[] = [];

  for (const game of deduped) {
    const result = getFromMapOrRecord(resultsMap, game.id);
    const summary = getFromMapOrRecord(summariesMap, game.id);
    const isCompleted = Boolean(result || summary);
    if (isCompleted) sessionCompletedGames += 1;

    const side = resolvePlayerSideInGame(game, scope);
    if (side === 'none') {
      excludedGamesCount += 1;
      perGame.push({
        game,
        gameId: game.id,
        side: 'none',
        opponentName: `${game.white} vs ${game.black}`,
        opponentSide: 'none',
        isCompleted,
        includedInPersonalStats: false,
        personalAccuracy: null,
        personalAcpl: null,
        whiteAccuracy: result?.whiteAccuracy ?? summary?.whitePerformance.accuracy ?? null,
        blackAccuracy: result?.blackAccuracy ?? summary?.blackPerformance.accuracy ?? null,
        whiteAcpl: result?.whiteAcpl ?? summary?.whitePerformance.acpl ?? null,
        blackAcpl: result?.blackAcpl ?? summary?.blackPerformance.acpl ?? null,
        personalOutcome: null,
        classifications: emptyClassificationTotals(),
        moveCounts: { totalMoves: 0, evaluatedMoves: 0, meaningfulDecisions: 0, unevaluatedMoves: 0 },
      });
      continue;
    }

    matchedGamesCount += 1;
    if (side === 'w') matchedWhiteCount += 1;
    else matchedBlackCount += 1;

    const oppSide: 'w' | 'b' = side === 'w' ? 'b' : 'w';
    const opponentName = side === 'w' ? game.black : game.white;
    const outcome = getPlayerOutcome(game.result, side).outcome;
    personalOutcomes.push(outcome);
    if (outcome === 'ongoing') ongoingPersonalGamesCount += 1;

    const gameCls = extractSideClassifications(result, summary, side);
    const gameMoveCounts = computeSideMoveCounts(result, summary, side, gameCls);
    const { accuracy, acpl, validDecisionCpls, validAccuracies } = extractSideAccuracyAndAcpl(
      result,
      summary,
      side
    );

    let includedInPersonalStats = false;
    if (isCompleted) {
      for (const k of Object.keys(classifications) as MoveClassification[]) {
        classifications[k] = (classifications[k] || 0) + (gameCls[k] || 0);
      }
      moveCounts.totalMoves += gameMoveCounts.totalMoves;
      moveCounts.evaluatedMoves += gameMoveCounts.evaluatedMoves;
      moveCounts.meaningfulDecisions += gameMoveCounts.meaningfulDecisions;
      moveCounts.unevaluatedMoves += gameMoveCounts.unevaluatedMoves;

      if (accuracy !== null && Number.isFinite(accuracy)) {
        includedInPersonalStats = true;
        personalGameAccuracies.push(accuracy);
        if (side === 'w') whiteGameAccuracies.push(accuracy);
        else blackGameAccuracies.push(accuracy);
      } else {
        missingEvalPersonalGamesCount += 1;
      }

      if (validAccuracies.length > 0) {
        personalMoveAccuracies.push(...validAccuracies);
        if (side === 'w') whiteMoveAccuracies.push(...validAccuracies);
        else blackMoveAccuracies.push(...validAccuracies);
      }

      if (validDecisionCpls.length > 0) {
        personalDecisionCpls.push(...validDecisionCpls);
        if (side === 'w') whiteDecisionCpls.push(...validDecisionCpls);
        else blackDecisionCpls.push(...validDecisionCpls);
      } else if (acpl !== null && Number.isFinite(acpl)) {
        personalGameAcpls.push(acpl);
        if (side === 'w') whiteGameAcpls.push(acpl);
        else blackGameAcpls.push(acpl);
      }
    }

    perGame.push({
      game,
      gameId: game.id,
      side,
      opponentName,
      opponentSide: oppSide,
      isCompleted,
      includedInPersonalStats,
      personalAccuracy: accuracy,
      personalAcpl: acpl,
      whiteAccuracy: result?.whiteAccuracy ?? summary?.whitePerformance.accuracy ?? null,
      blackAccuracy: result?.blackAccuracy ?? summary?.blackPerformance.accuracy ?? null,
      whiteAcpl: result?.whiteAcpl ?? summary?.whitePerformance.acpl ?? null,
      blackAcpl: result?.blackAcpl ?? summary?.blackPerformance.acpl ?? null,
      personalOutcome: outcome,
      classifications: gameCls,
      moveCounts: gameMoveCounts,
    });
  }

  const mean = (arr: number[]): number | null => {
    if (arr.length === 0) return null;
    return Math.round((arr.reduce((a, b) => a + b, 0) / arr.length) * 10) / 10;
  };

  const overallAccuracy =
    weightMode === 'decision' && personalMoveAccuracies.length > 0
      ? mean(personalMoveAccuracies)
      : mean(personalGameAccuracies);

  const whiteAccuracy =
    weightMode === 'decision' && whiteMoveAccuracies.length > 0
      ? mean(whiteMoveAccuracies)
      : mean(whiteGameAccuracies);

  const blackAccuracy =
    weightMode === 'decision' && blackMoveAccuracies.length > 0
      ? mean(blackMoveAccuracies)
      : mean(blackGameAccuracies);

  const computeAcplFromPools = (decisionCpls: number[], gameAcpls: number[]): number | null => {
    if (decisionCpls.length > 0) return mean(decisionCpls);
    if (gameAcpls.length > 0) return mean(gameAcpls);
    return null;
  };

  return {
    scope: scope || null,
    weightMode,
    sessionTotalGames: deduped.length,
    sessionCompletedGames,
    sessionPendingGames: Math.max(0, deduped.length - sessionCompletedGames),
    matchedGamesCount,
    matchedWhiteCount,
    matchedBlackCount,
    excludedGamesCount,
    analysedPersonalGamesCount: personalGameAccuracies.length,
    analysedWhiteGamesCount: whiteGameAccuracies.length,
    analysedBlackGamesCount: blackGameAccuracies.length,
    missingEvalPersonalGamesCount,
    overallAccuracy,
    whiteAccuracy,
    blackAccuracy,
    acpl: computeAcplFromPools(personalDecisionCpls, personalGameAcpls),
    whiteAcpl: computeAcplFromPools(whiteDecisionCpls, whiteGameAcpls),
    blackAcpl: computeAcplFromPools(blackDecisionCpls, blackGameAcpls),
    outcomes: computeMatchScore(personalOutcomes),
    ongoingPersonalGamesCount,
    classifications,
    moveCounts,
    perGame,
  };
}

/**
 * Computes head-to-head batch metrics between the session focus player and one selected
 * opponent over ONLY the shared games between them.
 */
export function computeHeadToHeadBatchMetrics(params: {
  games: GameMetadata[];
  resultsMap: Record<string, GameAnalysisResult> | Map<string, GameAnalysisResult>;
  summariesMap?: Record<string, GameAnalysisSummary> | Map<string, GameAnalysisSummary>;
  focusScope: PersonalPlayerScope;
  opponentScope: PersonalPlayerScope;
  weightMode?: 'game' | 'decision';
}): HeadToHeadBatchStats {
  const { deduped } = dedupeGamesById(params.games);
  const sharedGames = deduped.filter(
    (g) =>
      resolvePlayerSideInGame(g, params.focusScope) !== 'none' &&
      resolvePlayerSideInGame(g, params.opponentScope) !== 'none'
  );

  const focusStats = computePersonalBatchMetrics({
    games: sharedGames,
    resultsMap: params.resultsMap,
    summariesMap: params.summariesMap,
    scope: params.focusScope,
    weightMode: params.weightMode,
  });

  const opponentStats = computePersonalBatchMetrics({
    games: sharedGames,
    resultsMap: params.resultsMap,
    summariesMap: params.summariesMap,
    scope: params.opponentScope,
    weightMode: params.weightMode,
  });

  const opponentSummary: EligibleOpponentSummary | null =
    sharedGames.length > 0
      ? {
          playerId: params.opponentScope.playerId || params.opponentScope.username,
          platform: normalizePlatform(params.opponentScope.platform),
          username: params.opponentScope.username,
          normalizedName: normalizePlayerName(params.opponentScope.username),
          gamesAgainstFocus: sharedGames.length,
          analysedAgainstFocus: focusStats.sessionCompletedGames,
          focusAsWhiteGames: focusStats.matchedWhiteCount,
          focusAsBlackGames: focusStats.matchedBlackCount,
          focusScoreSummary: focusStats.outcomes,
          gameIds: sharedGames.map((g) => g.id),
          eligibleForReport: sharedGames.length >= 2,
        }
      : null;

  return {
    focusStats,
    opponentStats,
    sharedGamesCount: sharedGames.length,
    analysedSharedGamesCount: focusStats.sessionCompletedGames,
    focusScore: focusStats.outcomes,
    opponentSummary,
  };
}

/**
 * Computes completed breakdown for each eligible opponent in a batch roster.
 */
export function attachCompletionCountsToOpponents(
  opponents: EligibleOpponentSummary[],
  resultsMap: Record<string, GameAnalysisResult> | Map<string, GameAnalysisResult>
): EligibleOpponentSummary[] {
  return opponents.map((opp) => ({
    ...opp,
    analysedAgainstFocus: opp.gameIds.filter((gid) => Boolean(getFromMapOrRecord(resultsMap, gid))).length,
  }));
}
