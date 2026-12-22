import { GameMetadata } from '../types/chess';

/**
 * Normalizes a canonical Chess.com / Lichess game URL for layered duplicate detection.
 */
export function normalizeGameUrl(url?: string): string {
  if (!url) return '';
  return url
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\/(www\.)?/, '')
    .replace(/[?#].*$/, '')
    .replace(/\/+$/, '');
}

/**
 * Extracts normalized player names + mainline UCI moves fingerprint.
 * IMPORTANT: Includes date/round/event/initialFen hints so distinct real games that happen
 * to share identical move sequences are NEVER falsely merged.
 */
export function buildGameIdentityFingerprint(game: GameMetadata): string {
  const white = (game.white || '').trim().toLowerCase();
  const black = (game.black || '').trim().toLowerCase();
  const date = (game.date || '').replace(/\./g, '-').slice(0, 10);
  const startFen = (game.initialFen || 'start').trim().split(/\s+/).slice(0, 4).join(' ');
  const timeStamp = game.endTime ? String(Math.floor(game.endTime / 1000)) : '';
  const round = (game.round || '').trim();
  const result = (game.result || '*').trim();
  // Strip comments/headers/whitespace to normalize PGN move body
  const moveBody = (game.pgn || '')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\{[^}]*\}/g, ' ')
    .replace(/;[^\r\n]*/g, ' ')
    .replace(/\d+\.{1,3}/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
  return [white, black, date, timeStamp, round, result, startFen, moveBody].join('|');
}

export interface DeduplicationMatch {
  match: GameMetadata | null;
  reason: 'source_id' | 'canonical_url' | 'fingerprint' | 'none';
}

/**
 * Layered game identity check:
 * 1) Stable platform + sourceGameId
 * 2) Normalized canonical game URL
 * 3) Composite metadata + starting position + players + normalized moves fingerprint
 */
export function findExistingDuplicateGame(
  incoming: GameMetadata,
  existingGames: GameMetadata[]
): DeduplicationMatch {
  const incomingSourceKey =
    incoming.platform && incoming.sourceGameId
      ? `${incoming.platform}:${incoming.sourceGameId}`
      : '';
  const incomingUrl = normalizeGameUrl(incoming.url);
  const incomingFp = buildGameIdentityFingerprint(incoming);

  for (const ex of existingGames) {
    if (ex.id === incoming.id) {
      return { match: ex, reason: 'source_id' };
    }
    if (
      incomingSourceKey &&
      ex.platform &&
      ex.sourceGameId &&
      `${ex.platform}:${ex.sourceGameId}` === incomingSourceKey
    ) {
      return { match: ex, reason: 'source_id' };
    }
  }

  if (incomingUrl) {
    for (const ex of existingGames) {
      if (normalizeGameUrl(ex.url) === incomingUrl) {
        return { match: ex, reason: 'canonical_url' };
      }
    }
  }

  for (const ex of existingGames) {
    if (buildGameIdentityFingerprint(ex) === incomingFp) {
      return { match: ex, reason: 'fingerprint' };
    }
  }

  return { match: null, reason: 'none' };
}

/**
 * Deduplicates an array of games strictly preserving the first/newest occurrence.
 */
export function deduplicateGamesBatch(
  incoming: GameMetadata[],
  existing: GameMetadata[] = []
): { unique: GameMetadata[]; duplicateCount: number; matchedReasons: Record<string, number> } {
  const unique: GameMetadata[] = [];
  const pool: GameMetadata[] = [...existing];
  let duplicateCount = 0;
  const matchedReasons: Record<string, number> = { source_id: 0, canonical_url: 0, fingerprint: 0 };

  for (const game of incoming) {
    const res = findExistingDuplicateGame(game, pool);
    if (res.match) {
      duplicateCount++;
      matchedReasons[res.reason] = (matchedReasons[res.reason] || 0) + 1;
    } else {
      unique.push(game);
      pool.push(game);
    }
  }

  return { unique, duplicateCount, matchedReasons };
}
