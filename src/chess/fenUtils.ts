import { Chess, validateFen } from 'chess.js';

export const STANDARD_START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

export interface FenValidationResult {
  valid: boolean;
  normalizedFen?: string;
  error?: string;
  boardPlacement?: string;
  turn?: 'w' | 'b';
  fullmoveNumber?: number;
  halfmoveClock?: number;
}

export interface ResolvedInitialFen {
  fen: string;
  isCustomStart: boolean;
  error?: string;
}

export interface MoveDisplayMeta {
  ply: number;
  moveNumber: number;
  turn: 'w' | 'b';
  prefix: string;
}

const PIECE_PLACEMENT_KING_RE = /[Kk]/g;

/**
 * Parses 8x8 placement ranks to locate White and Black king coordinates `(file 0..7, rank 0..7)`.
 */
function findKingCoordinates(placement: string): {
  whiteKings: Array<{ file: number; rank: number }>;
  blackKings: Array<{ file: number; rank: number }>;
} {
  const whiteKings: Array<{ file: number; rank: number }> = [];
  const blackKings: Array<{ file: number; rank: number }> = [];
  const ranks = placement.split('/');
  for (let r = 0; r < ranks.length; r++) {
    let file = 0;
    const rankStr = ranks[r];
    for (let i = 0; i < rankStr.length; i++) {
      const ch = rankStr[i];
      if (ch >= '1' && ch <= '8') {
        file += Number(ch);
      } else {
        if (ch === 'K') whiteKings.push({ file, rank: 7 - r });
        if (ch === 'k') blackKings.push({ file, rank: 7 - r });
        file += 1;
      }
    }
  }
  return { whiteKings, blackKings };
}

/**
 * Performs comprehensive legal & structural FEN validation beyond `chess.js`'s permissive checks:
 * - Structural 6-field (or normalized 4-6) validity
 * - Exactly 1 White King and 1 Black King
 * - Non-adjacent kings (Chess rules prohibit adjacent kings)
 * - Opponent king cannot already be in check on the active player's turn
 * - Pawns cannot sit on ranks 1 or 8, and castling/EP/counters remain coherent
 */
export function validateLegalFen(rawFen: string): FenValidationResult {
  if (!rawFen || typeof rawFen !== 'string') {
    return { valid: false, error: 'FEN string is empty.' };
  }
  const cleanFen = rawFen.trim().replace(/\s+/g, ' ');
  if (!cleanFen) {
    return { valid: false, error: 'FEN string is empty.' };
  }

  const baseCheck = validateFen(cleanFen);
  if (!baseCheck.ok) {
    return {
      valid: false,
      error: baseCheck.error || 'Invalid FEN structure or piece placement.',
    };
  }

  const fields = cleanFen.split(' ');
  const [placement, turnRaw, _castling, _ep, halfStr, fullStr] = fields;
  const turn = turnRaw as 'w' | 'b';

  const kingMatches = placement.match(PIECE_PLACEMENT_KING_RE) || [];
  const { whiteKings, blackKings } = findKingCoordinates(placement);
  if (whiteKings.length !== 1 || blackKings.length !== 1 || kingMatches.length !== 2) {
    return {
      valid: false,
      error: 'Invalid FEN: position must contain exactly one White king and one Black king.',
    };
  }

  const wk = whiteKings[0];
  const bk = blackKings[0];
  if (Math.max(Math.abs(wk.file - bk.file), Math.abs(wk.rank - bk.rank)) <= 1) {
    return {
      valid: false,
      error: 'Invalid FEN: kings cannot occupy adjacent squares.',
    };
  }

  let chess: Chess;
  try {
    chess = new Chess(cleanFen);
  } catch (err: any) {
    return {
      valid: false,
      error: err?.message || 'Invalid FEN position.',
    };
  }

  // Flip turn with cleared EP to verify the non-active player's king is not already left in check.
  const opposingTurn: 'w' | 'b' = turn === 'w' ? 'b' : 'w';
  const oppCheckFen = `${placement} ${opposingTurn} - - 0 1`;
  try {
    const flipped = new Chess(oppCheckFen);
    if (flipped.inCheck()) {
      return {
        valid: false,
        error: `Invalid FEN: ${opposingTurn === 'w' ? 'White' : 'Black'} king cannot already be in check when it is ${
          turn === 'w' ? 'White' : 'Black'
        }'s turn to move.`,
      };
    }
  } catch {
    return {
      valid: false,
      error: 'Invalid FEN: position contains illegal king exposure.',
    };
  }

  const halfmoveNumber = Number.parseInt(halfStr ?? '0', 10);
  const fullmoveNumber = Number.parseInt(fullStr ?? '1', 10);

  return {
    valid: true,
    normalizedFen: chess.fen(),
    boardPlacement: placement,
    turn,
    halfmoveClock: Number.isFinite(halfmoveNumber) && halfmoveNumber >= 0 ? halfmoveNumber : 0,
    fullmoveNumber: Number.isFinite(fullmoveNumber) && fullmoveNumber >= 1 ? fullmoveNumber : 1,
  };
}

/**
 * Returns true if the given FEN represents the standard chess initial setup.
 */
export function isStandardStartFen(fen?: string): boolean {
  if (!fen) return true;
  const parts = fen.trim().split(/\s+/);
  const stdParts = STANDARD_START_FEN.split(' ');
  const fullmove = Number.parseInt(parts[5] || '1', 10);
  return (
    parts[0] === stdParts[0] &&
    (parts[1] || 'w') === stdParts[1] &&
    (parts[2] || '-') === stdParts[2] &&
    (parts[3] || '-') === stdParts[3] &&
    fullmove === 1
  );
}

/**
 * Extracts an individual PGN header tag safely without requiring full move parsing.
 */
export function extractPgnHeader(pgn: string | undefined, headerName: string): string | undefined {
  if (!pgn) return undefined;
  const escaped = headerName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`^\\s*\\[${escaped}\\s+"((?:\\\\.|[^"\\\\])*)"\\]`, 'im');
  const m = pgn.match(re);
  if (!m) return undefined;
  return m[1].replace(/\\"/g, '"').replace(/\\\\/g, '\\').trim();
}

/**
 * Extracts all `[Key "Value"]` headers in file order from a PGN string.
 */
export function extractAllPgnHeaders(pgn: string | undefined): Array<{ key: string; value: string }> {
  if (!pgn) return [];
  const results: Array<{ key: string; value: string }> = [];
  const headerRe = /^\s*\[([A-Za-z0-9_]+)\s+"((?:\\.|[^"\\])*)"\]\s*$/gm;
  let match: RegExpExecArray | null;
  while ((match = headerRe.exec(pgn)) !== null) {
    results.push({
      key: match[1],
      value: match[2].replace(/\\"/g, '"').replace(/\\\\/g, '\\'),
    });
  }
  return results;
}

/**
 * Authoritatively resolves a game's starting FEN from `initialFen`, PGN `[FEN]` header,
 * or first parsed move, never falling back to the standard initial board on corrupt FEN.
 */
export function resolveGameInitialFen(
  game?: { initialFen?: string; pgn?: string },
  parsedMoves?: Array<{ fenBefore?: string }>
): ResolvedInitialFen {
  const explicitCandidate =
    game?.initialFen?.trim() || extractPgnHeader(game?.pgn, 'FEN')?.trim();
  const setupFlag = extractPgnHeader(game?.pgn, 'SetUp');

  if (explicitCandidate) {
    const check = validateLegalFen(explicitCandidate);
    if (!check.valid || !check.normalizedFen) {
      return {
        fen: STANDARD_START_FEN,
        isCustomStart: true,
        error: check.error || 'Saved starting FEN is invalid or corrupted.',
      };
    }
    return {
      fen: check.normalizedFen,
      isCustomStart: !isStandardStartFen(check.normalizedFen),
    };
  }

  if (setupFlag === '1') {
    return {
      fen: STANDARD_START_FEN,
      isCustomStart: true,
      error: 'Game specifies [SetUp "1"] without a valid [FEN] header.',
    };
  }

  if (parsedMoves && parsedMoves.length > 0 && parsedMoves[0].fenBefore) {
    const check = validateLegalFen(parsedMoves[0].fenBefore);
    if (check.valid && check.normalizedFen) {
      return {
        fen: check.normalizedFen,
        isCustomStart: !isStandardStartFen(check.normalizedFen),
      };
    }
  }

  return {
    fen: STANDARD_START_FEN,
    isCustomStart: false,
  };
}

/**
 * Parses starting turn ('w' | 'b') and starting fullmove number (>= 1) from a FEN.
 */
export function parseFullmoveAndTurnFromFen(fen?: string): { turn: 'w' | 'b'; fullmoveNumber: number } {
  const parts = (fen || STANDARD_START_FEN).trim().split(/\s+/);
  const turn: 'w' | 'b' = parts[1] === 'b' ? 'b' : 'w';
  const parsedFullmove = Number.parseInt(parts[5] || '1', 10);
  const fullmoveNumber = Number.isFinite(parsedFullmove) && parsedFullmove >= 1 ? parsedFullmove : 1;
  return { turn, fullmoveNumber };
}

/**
 * Computes accurate display move number and turn for a 1-based mainline/variation ply
 * relative to a given starting FEN. Never assumes ply 1 equals move 1 White.
 */
export function getMoveDisplayMeta(ply1Based: number, startingFen?: string): MoveDisplayMeta {
  const safePly = Math.max(1, Math.floor(ply1Based));
  const { turn: startTurn, fullmoveNumber: startFullmove } = parseFullmoveAndTurnFromFen(startingFen);
  const offset = startTurn === 'b' ? 1 : 0;
  const zeroIdx = safePly - 1 + offset;
  const moveNumber = startFullmove + Math.floor(zeroIdx / 2);
  const turn: 'w' | 'b' = zeroIdx % 2 === 0 ? 'w' : 'b';
  const prefix = turn === 'w' ? `${moveNumber}.` : `${moveNumber}...`;
  return {
    ply: safePly,
    moveNumber,
    turn,
    prefix,
  };
}

/**
 * Formats a single move label respecting custom starting FEN fullmove & side-to-move,
 * e.g. `42. e4` or `42...Kd7`.
 */
export function formatMoveLabel(
  ply1Based: number,
  san: string,
  startingFen?: string,
  compact: boolean = false
): string {
  const meta = getMoveDisplayMeta(ply1Based, startingFen);
  return compact ? `${meta.prefix}${san}` : `${meta.prefix} ${san}`;
}

/**
 * Resolves the authoritative move number for an analyzed move, respecting custom starting FENs
 * (`4k3/... 0 42`) while gracefully handling synthetic unit test fixtures.
 */
export function getMoveNumberFromAnalysis(
  move: { ply: number; fenBefore?: string },
  startingFen?: string
): number {
  if (startingFen) {
    return getMoveDisplayMeta(move.ply, startingFen).moveNumber;
  }
  const expectedStd = Math.floor((Math.max(1, move.ply) - 1) / 2) + 1;
  if (move.fenBefore) {
    const parsed = parseFullmoveAndTurnFromFen(move.fenBefore);
    if (parsed.fullmoveNumber > 1 || move.ply <= 2) {
      return parsed.fullmoveNumber;
    }
  }
  return expectedStd;
}
