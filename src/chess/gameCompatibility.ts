import { Chess } from 'chess.js';
import { GameMetadata } from '../types/chess';
import {
  STANDARD_START_FEN,
  extractPgnHeader,
  formatMoveLabel,
  resolveGameInitialFen,
} from './fenUtils';

export type GameUpdateRelationship =
  | 'exact_match'
  | 'extension'
  | 'shorter'
  | 'divergent'
  | 'unrelated';

export interface GameCompatibilityResult {
  compatible: boolean;
  relationship: GameUpdateRelationship;
  isValidUpdatedPgn: boolean;
  isExtension: boolean;
  existingPlies: number;
  updatedPlies: number;
  addedPlies: number;
  prefixPlies: number;
  divergencePly: number | null;
  reasons: string[];
  warnings: string[];
}

export interface OngoingUpdateOptions {
  /** Allow explicit broadcast takebacks/corrections where source ID matches and prefix may shrink. */
  allowBroadcastCorrection?: boolean;
  /** Allow bypassing compatibility only for internal explicit migrations (never arbitrary PGN updates). */
  bypassCompatibilityCheck?: boolean;
}

export class IncompatibleGameUpdateError extends Error {
  public readonly reasons: string[];
  public readonly compatibility: GameCompatibilityResult;

  constructor(compatibility: GameCompatibilityResult) {
    const primary =
      compatibility.reasons[0] ||
      'This PGN does not match the currently selected game. Your existing game has not been modified.';
    super(primary);
    this.name = 'IncompatibleGameUpdateError';
    this.reasons = compatibility.reasons;
    this.compatibility = compatibility;
  }
}

interface LightweightParsed {
  valid: boolean;
  error?: string;
  initialFen: string;
  white: string;
  black: string;
  result: string;
  variant: string;
  moves: Array<{ uci: string; san: string }>;
}

const PLACEHOLDER_PLAYERS = new Set(['', '?', '-', 'white', 'black', 'unknown', 'anonymous']);

function normalizePlayerName(name?: string): string {
  return (name || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function isPlaceholderPlayer(name?: string): boolean {
  return PLACEHOLDER_PLAYERS.has(normalizePlayerName(name));
}

function normalizeFenPositionKey(fen: string): string {
  const parts = fen.trim().split(/\s+/);
  return `${parts[0] || ''} ${parts[1] || 'w'} ${parts[2] || '-'} ${parts[3] || '-'} ${parts[5] || '1'}`;
}

function parseLightweightPgn(
  pgn: string,
  fallback?: Partial<GameMetadata>
): LightweightParsed {
  const normalizedPgn = (pgn || '').replace(/\uFEFF/g, '').replace(/\}\s*\{/g, ' ');
  const chess = new Chess();
  try {
    chess.loadPgn(normalizedPgn, { strict: false });
  } catch (err: any) {
    return {
      valid: false,
      error: err?.message || 'Failed to parse PGN syntax or move legality.',
      initialFen: fallback?.initialFen || STANDARD_START_FEN,
      white: fallback?.white || extractPgnHeader(pgn, 'White') || 'White',
      black: fallback?.black || extractPgnHeader(pgn, 'Black') || 'Black',
      result: fallback?.result || extractPgnHeader(pgn, 'Result') || '*',
      variant: extractPgnHeader(pgn, 'Variant') || 'Standard',
      moves: [],
    };
  }

  const headers = chess.header();
  const verbose = chess.history({ verbose: true });
  const initialResolution = resolveGameInitialFen(
    { initialFen: fallback?.initialFen || headers['FEN'] || undefined, pgn: normalizedPgn },
    verbose.map((m) => ({ fenBefore: m.before }))
  );

  if (initialResolution.error) {
    return {
      valid: false,
      error: initialResolution.error,
      initialFen: initialResolution.fen,
      white: String(headers['White'] || fallback?.white || 'White'),
      black: String(headers['Black'] || fallback?.black || 'Black'),
      result: String(headers['Result'] || fallback?.result || '*'),
      variant: String(headers['Variant'] || 'Standard'),
      moves: [],
    };
  }

  return {
    valid: true,
    initialFen: initialResolution.fen,
    white: String(fallback?.white || headers['White'] || 'White'),
    black: String(fallback?.black || headers['Black'] || 'Black'),
    result: String(fallback?.result || headers['Result'] || '*'),
    variant: String(headers['Variant'] || 'Standard'),
    moves: verbose.map((m) => ({
      uci: `${m.from}${m.to}${m.promotion || ''}`.toLowerCase(),
      san: m.san,
    })),
  };
}

/**
 * Validates whether `candidate` PGN/metadata is a legitimate continuation or update
 * of `existing` game, blocking unrelated PGNs from overwriting saved games (`CR-964`).
 */
export function validateOngoingGameUpdate(
  existing: Pick<GameMetadata, 'id' | 'pgn' | 'white' | 'black' | 'result' | 'sourceGameId' | 'url' | 'platform' | 'initialFen'>,
  candidate: Pick<GameMetadata, 'pgn' | 'white' | 'black' | 'result' | 'sourceGameId' | 'url' | 'platform' | 'initialFen'>,
  options?: { allowBroadcastCorrection?: boolean }
): GameCompatibilityResult {
  const oldParsed = parseLightweightPgn(existing.pgn, existing);
  const newParsed = parseLightweightPgn(candidate.pgn, candidate);
  const reasons: string[] = [];
  const warnings: string[] = [];

  if (!newParsed.valid) {
    reasons.push(newParsed.error || 'Updated text is not a valid PGN.');
    return {
      compatible: false,
      relationship: 'unrelated',
      isValidUpdatedPgn: false,
      isExtension: false,
      existingPlies: oldParsed.moves.length,
      updatedPlies: 0,
      addedPlies: 0,
      prefixPlies: 0,
      divergencePly: null,
      reasons,
      warnings,
    };
  }

  // 1. Source identity & URL verification
  if (existing.sourceGameId && candidate.sourceGameId && existing.sourceGameId !== candidate.sourceGameId) {
    reasons.push(
      `Source game ID mismatch (existing "${existing.sourceGameId}", incoming "${candidate.sourceGameId}").`
    );
  }
  if (
    existing.url &&
    candidate.url &&
    existing.url.trim().toLowerCase() !== candidate.url.trim().toLowerCase()
  ) {
    reasons.push(`Game URL mismatch (existing "${existing.url}", incoming "${candidate.url}").`);
  }

  // 2. Starting FEN & variant check
  if (normalizeFenPositionKey(oldParsed.initialFen) !== normalizeFenPositionKey(newParsed.initialFen)) {
    reasons.push('Starting position (FEN) differs from the existing game.');
  }
  const oldVar = oldParsed.variant.trim().toLowerCase() || 'standard';
  const newVar = newParsed.variant.trim().toLowerCase() || 'standard';
  if (oldVar !== newVar) {
    reasons.push(`Chess variant mismatch (${oldParsed.variant} vs ${newParsed.variant}).`);
  }

  // 3. Player identities & colors
  const ew = normalizePlayerName(existing.white || oldParsed.white);
  const eb = normalizePlayerName(existing.black || oldParsed.black);
  const cw = normalizePlayerName(candidate.white || newParsed.white);
  const cb = normalizePlayerName(candidate.black || newParsed.black);

  if (!isPlaceholderPlayer(ew) && !isPlaceholderPlayer(cw) && ew !== cw) {
    reasons.push(
      `White player mismatch (expected "${existing.white || oldParsed.white}", got "${
        candidate.white || newParsed.white
      }").`
    );
  }
  if (!isPlaceholderPlayer(eb) && !isPlaceholderPlayer(cb) && eb !== cb) {
    reasons.push(
      `Black player mismatch (expected "${existing.black || oldParsed.black}", got "${
        candidate.black || newParsed.black
      }").`
    );
  }

  // 4. Move prefix compatibility check
  const minLen = Math.min(oldParsed.moves.length, newParsed.moves.length);
  let prefixPlies = 0;
  let divergencePly: number | null = null;
  for (let i = 0; i < minLen; i++) {
    if (oldParsed.moves[i].uci !== newParsed.moves[i].uci) {
      divergencePly = i + 1;
      const expectedLbl = formatMoveLabel(i + 1, oldParsed.moves[i].san, oldParsed.initialFen, true);
      const gotLbl = formatMoveLabel(i + 1, newParsed.moves[i].san, newParsed.initialFen, true);
      reasons.push(
        `Move sequence diverges at ply ${divergencePly} (existing played ${expectedLbl}, incoming PGN has ${gotLbl}).`
      );
      break;
    }
    prefixPlies++;
  }

  const isPrefixMatched = divergencePly === null;
  const existingPlies = oldParsed.moves.length;
  const updatedPlies = newParsed.moves.length;
  const addedPlies = updatedPlies - existingPlies;

  if (isPrefixMatched && updatedPlies < existingPlies && !options?.allowBroadcastCorrection) {
    reasons.push(
      `Incoming PGN is shorter (${updatedPlies} plies) than the existing game (${existingPlies} plies).`
    );
  }

  // Guard finished non-* game against contradicting terminal outcome flips
  if (
    existing.result &&
    existing.result !== '*' &&
    candidate.result &&
    candidate.result !== existing.result &&
    !options?.allowBroadcastCorrection
  ) {
    reasons.push(
      `Game already has finished result "${existing.result}" and cannot silently become "${candidate.result}".`
    );
  }

  if (
    !options?.allowBroadcastCorrection &&
    (isPlaceholderPlayer(ew) !== isPlaceholderPlayer(cw) || isPlaceholderPlayer(eb) !== isPlaceholderPlayer(cb)) &&
    existingPlies > 0 &&
    !isPrefixMatched
  ) {
    reasons.push('Player names and moves do not match the existing game.');
  }

  let relationship: GameUpdateRelationship;
  if (reasons.length > 0 && divergencePly !== null && prefixPlies === 0) {
    relationship = 'unrelated';
  } else if (divergencePly !== null) {
    relationship = 'divergent';
  } else if (updatedPlies < existingPlies) {
    relationship = 'shorter';
  } else if (updatedPlies === existingPlies) {
    relationship = reasons.length > 0 ? 'unrelated' : 'exact_match';
  } else {
    relationship = reasons.length > 0 ? 'unrelated' : 'extension';
  }

  const compatible = reasons.length === 0;
  const isExtension =
    compatible && isPrefixMatched && updatedPlies >= existingPlies;

  return {
    compatible,
    relationship,
    isValidUpdatedPgn: true,
    isExtension,
    existingPlies,
    updatedPlies,
    addedPlies: Math.max(0, addedPlies),
    prefixPlies,
    divergencePly,
    reasons,
    warnings,
  };
}
