import { GameMetadata } from '../types/chess';

/**
 * Computes a deterministic chronological timestamp (ms) for a game.
 * Priority:
 * 1. Verified completion/source timestamp (`endTime`)
 * 2. Valid PGN `date` (YYYY.MM.DD or ISO)
 * 3. `importedAt` fallback
 * 4. 0 if unavailable
 */
export function getGameSortTimestamp(game: GameMetadata): number {
  if (typeof game.endTime === 'number' && Number.isFinite(game.endTime) && game.endTime > 0) {
    return game.endTime;
  }

  if (game.date && game.date !== '????.??.??' && game.date !== 'Unknown') {
    const normalized = game.date.replace(/\./g, '-');
    const parsed = Date.parse(normalized);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }

  if (game.importedAt) {
    const parsedImport = Date.parse(game.importedAt);
    if (Number.isFinite(parsedImport)) {
      return parsedImport;
    }
  }

  return 0;
}

/**
 * Returns a new sorted array of games in chronological order ('newest' or 'oldest').
 * Never relies on raw IndexedDB record order.
 */
export function sortGamesChronologically(
  games: GameMetadata[],
  order: 'newest' | 'oldest' = 'newest'
): GameMetadata[] {
  return [...games].sort((a, b) => {
    const ta = getGameSortTimestamp(a);
    const tb = getGameSortTimestamp(b);
    if (ta !== tb) {
      return order === 'newest' ? tb - ta : ta - tb;
    }
    // Deterministic tie-breaker by importedAt then ID
    const ia = a.importedAt ? Date.parse(a.importedAt) || 0 : 0;
    const ib = b.importedAt ? Date.parse(b.importedAt) || 0 : 0;
    if (ia !== ib) {
      return order === 'newest' ? ib - ia : ia - ib;
    }
    return a.id.localeCompare(b.id);
  });
}
