import { Chess, Square, Move } from 'chess.js';
import { GameMetadata, GameAnalysisResult } from '../types/chess';
import {
  extractAllPgnHeaders,
  getMoveDisplayMeta,
  parseFullmoveAndTurnFromFen,
  resolveGameInitialFen,
} from './fenUtils';

export interface BoardSquare {
  square: Square;
  file: string; // 'a'-'h'
  rank: number; // 1-8
  color: 'w' | 'b' | null;
  piece: 'p' | 'n' | 'b' | 'r' | 'q' | 'k' | null;
}

export const PHASE_MODEL_VERSION = 'v2-phase11_2';

export class PositionService {
  /**
   * Converts a UCI move string (e.g. "e2e4", "e7e8q") to SAN notation for a given FEN.
   */
  static uciToSan(fen: string, uci: string): string | null {
    try {
      const chess = new Chess(fen);
      const from = uci.substring(0, 2) as Square;
      const to = uci.substring(2, 4) as Square;
      const promotion = uci.length > 4 ? uci.substring(4, 5) : undefined;

      const move = chess.move({ from, to, promotion });
      return move ? move.san : null;
    } catch {
      return null;
    }
  }

  /**
   * Converts a SAN move to UCI format for a given FEN.
   */
  static sanToUci(fen: string, san: string): string | null {
    try {
      const chess = new Chess(fen);
      const move = chess.move(san);
      if (!move) return null;
      return `${move.from}${move.to}${move.promotion || ''}`;
    } catch {
      return null;
    }
  }

  /**
   * Gets legal moves for a given square in a position.
   */
  static getLegalMovesForSquare(fen: string, square: Square): Move[] {
    try {
      const chess = new Chess(fen);
      return chess.moves({ square, verbose: true });
    } catch {
      return [];
    }
  }

  /**
   * Gets all legal moves for the current side to move across the entire board.
   */
  static getAllLegalMoves(fen: string): Move[] {
    try {
      const chess = new Chess(fen);
      return chess.moves({ verbose: true });
    } catch {
      return [];
    }
  }

  /**
   * Returns whether the position has exactly one legal move on the entire board (strictly forced move).
   */
  static isForcedMove(fen: string): boolean {
    try {
      const chess = new Chess(fen);
      return chess.moves().length === 1;
    } catch {
      return false;
    }
  }

  /**
   * Validates if a move is legal and returns the resulting FEN.
   */
  static makeMove(fen: string, from: Square, to: Square, promotion?: string): { valid: boolean; newFen?: string; san?: string; uci?: string } {
    try {
      const chess = new Chess(fen);
      const move = chess.move({ from, to, promotion });
      if (!move) return { valid: false };
      return {
        valid: true,
        newFen: chess.fen(),
        san: move.san,
        uci: `${move.from}${move.to}${move.promotion || ''}`,
      };
    } catch {
      return { valid: false };
    }
  }

  /**
   * Returns a 2D 8x8 board array from FEN.
   */
  static getBoard(fen: string): (BoardSquare | null)[][] {
    let chess: Chess;
    try {
      chess = new Chess(fen);
    } catch {
      chess = new Chess();
    }
    const board = chess.board();
    const result: (BoardSquare | null)[][] = [];

    const files = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];

    for (let r = 0; r < 8; r++) {
      const row: (BoardSquare | null)[] = [];
      const rank = 8 - r;
      for (let c = 0; c < 8; c++) {
        const file = files[c];
        const square = `${file}${rank}` as Square;
        const piece = board[r][c];

        if (piece) {
          row.push({
            square,
            file,
            rank,
            color: piece.color,
            piece: piece.type,
          });
        } else {
          row.push({
            square,
            file,
            rank,
            color: null,
            piece: null,
          });
        }
      }
      result.push(row);
    }

    return result;
  }

  /**
   * Checks if current side to move is in check.
   */
  static isCheck(fen: string): boolean {
    try {
      const chess = new Chess(fen);
      return chess.inCheck();
    } catch {
      return false;
    }
  }

  /**
   * Finds the square of the king for the side to move.
   */
  static getKingSquare(fen: string, color: 'w' | 'b'): Square | null {
    try {
      const chess = new Chess(fen);
      const board = chess.board();
      for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
          const piece = board[r][c];
          if (piece && piece.type === 'k' && piece.color === color) {
            return piece.square;
          }
        }
      }
      return null;
    } catch {
      return null;
    }
  }

  /**
   * Applies a SAN or UCI move to a FEN and returns the resulting FEN.
   */
  static applyMove(fen: string, sanOrUci: string): string | null {
    try {
      const chess = new Chess(fen);
      let move = null;
      if (sanOrUci.length >= 4 && /^[a-h][1-8][a-h][1-8]/.test(sanOrUci)) {
        move = chess.move({
          from: sanOrUci.substring(0, 2) as Square,
          to: sanOrUci.substring(2, 4) as Square,
          promotion: sanOrUci.length > 4 ? sanOrUci.substring(4, 5) : undefined,
        });
      } else {
        move = chess.move(sanOrUci);
      }
      return move ? chess.fen() : null;
    } catch {
      return null;
    }
  }

  /**
   * Replays a list of SAN moves from starting position and returns the final FEN.
   */
  static getFenFromSanMoves(sanMoves: string[]): string {
    const chess = new Chess();
    for (const san of sanMoves) {
      try {
        chess.move(san);
      } catch {
        break;
      }
    }
    return chess.fen();
  }

  /**
   * Checks if position is game over.
   */
  static getGameStatus(fen: string): { isOver: boolean; reason?: 'checkmate' | 'stalemate' | 'draw' | 'threefold' | 'insufficient_material' } {
    try {
      const chess = new Chess(fen);
      if (chess.isCheckmate()) return { isOver: true, reason: 'checkmate' };
      if (chess.isStalemate()) return { isOver: true, reason: 'stalemate' };
      if (chess.isInsufficientMaterial()) return { isOver: true, reason: 'insufficient_material' };
      if (chess.isThreefoldRepetition()) return { isOver: true, reason: 'threefold' };
      if (chess.isDraw()) return { isOver: true, reason: 'draw' };
      return { isOver: false };
    } catch {
      return { isOver: false };
    }
  }

  /**
   * Converts a sequence of UCI PV moves into SAN notation from a starting FEN.
   */
  static pvUciToSan(fen: string, pvUci: string[], maxMoves: number = 8): string[] {
    const sans: string[] = [];
    try {
      const chess = new Chess(fen);
      for (let i = 0; i < Math.min(pvUci.length, maxMoves); i++) {
        const uci = pvUci[i];
        if (!uci || uci.length < 4) break;
        const move = chess.move({
          from: uci.substring(0, 2) as Square,
          to: uci.substring(2, 4) as Square,
          promotion: uci.length > 4 ? uci.substring(4, 5) : undefined,
        });
        if (!move) break;
        sans.push(move.san);
      }
    } catch {
      // return whatever was converted cleanly
    }
    return sans;
  }

  /**
   * Detects whether a move places a piece (N/B/R/Q) en prise or sacrifices material
   * relative to what was captured on the destination square.
   */
  static isMaterialSacrifice(fenBefore: string, fenAfter: string, uci: string): boolean {
    if (!uci || uci.length < 4) return false;
    try {
      const pieceValues: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
      const chessBefore = new Chess(fenBefore);
      const move = chessBefore.move({
        from: uci.substring(0, 2) as Square,
        to: uci.substring(2, 4) as Square,
        promotion: uci.length > 4 ? uci.substring(4, 5) : undefined,
      });
      if (!move || move.piece === 'p' || move.piece === 'k') return false;

      const movedVal = pieceValues[move.piece] || 0;
      const capturedVal = move.captured ? pieceValues[move.captured] || 0 : 0;

      // Check opponent replies targeting move.to on fenAfter
      const chessAfter = new Chess(fenAfter);
      // Most destinations have no attackers. Avoid materialising SAN and a
      // before/after FEN for every legal reply. Still reject pinned attackers.
      const sources = chessAfter.attackers(move.to, chessAfter.turn());
      if (!sources.length) return false;
      const replies = sources.flatMap(square => chessAfter.moves({ square, verbose: true }))
        .filter(m => m.to === move.to && m.captured);
      if (replies.length === 0) return false;

      const cheapestAttackerVal = Math.min(...replies.map((r) => pieceValues[r.piece] || 99));
      // Case 1: Attacked by a strictly cheaper opponent piece even accounting for initial capture
      if (cheapestAttackerVal + capturedVal < movedVal) {
        return true;
      }

      // Case 2: Undefended piece sacrificing >= 2 net material points (e.g. Greek Gift Bxh7+, Nxf7)
      const isDefended = chessAfter.isAttacked(move.to, move.color);
      if (!isDefended && movedVal - capturedVal >= 2) {
        return true;
      }

      return false;
    } catch {
      return false;
    }
  }

  /**
   * Computes captured pieces and net material advantage for White and Black from FEN.
   */
  static getMaterialBalance(fen: string): {
    capturedByWhite: string[];
    capturedByBlack: string[];
    whiteAdvantage: number;
    blackAdvantage: number;
  } {
    const startCounts: Record<string, number> = { p: 8, n: 2, b: 2, r: 2, q: 1 };
    const values: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9 };
    const whiteCounts: Record<string, number> = { p: 0, n: 0, b: 0, r: 0, q: 0 };
    const blackCounts: Record<string, number> = { p: 0, n: 0, b: 0, r: 0, q: 0 };

    try {
      const chess = new Chess(fen);
      const board = chess.board();
      for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
          const sq = board[r][c];
          if (sq && sq.type !== 'k') {
            if (sq.color === 'w') whiteCounts[sq.type]++;
            else blackCounts[sq.type]++;
          }
        }
      }
    } catch {
      return { capturedByWhite: [], capturedByBlack: [], whiteAdvantage: 0, blackAdvantage: 0 };
    }

    const pieceOrder = ['q', 'r', 'b', 'n', 'p'];
    const capturedByWhite: string[] = [];
    const capturedByBlack: string[] = [];
    let whiteTotal = 0;
    let blackTotal = 0;

    for (const t of pieceOrder) {
      whiteTotal += whiteCounts[t] * values[t];
      blackTotal += blackCounts[t] * values[t];
      const missingBlack = Math.max(0, startCounts[t] - blackCounts[t]);
      for (let i = 0; i < missingBlack; i++) capturedByWhite.push(t);
      const missingWhite = Math.max(0, startCounts[t] - whiteCounts[t]);
      for (let i = 0; i < missingWhite; i++) capturedByBlack.push(t);
    }

    return {
      capturedByWhite,
      capturedByBlack,
      whiteAdvantage: Math.max(0, whiteTotal - blackTotal),
      blackAdvantage: Math.max(0, blackTotal - whiteTotal),
    };
  }

  /**
   * Determines game phase (opening, middlegame, endgame) using material density,
   * queen availability, minor-piece development, king safety, and fullmove number.
   * Keeps opening recognition strictly independent from phase classification.
   */
  static getGamePhase(fen: string, ply: number): 'opening' | 'middlegame' | 'endgame' {
    try {
      const chess = new Chess(fen);
      const board = chess.board();
      let nonPawnPieces = 0;
      let queens = 0;
      let minorsOnHome = 0;

      for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
          const p = board[r][c];
          if (p && p.type !== 'p' && p.type !== 'k') {
            nonPawnPieces++;
            if (p.type === 'q') queens++;
            if (p.type === 'n' || p.type === 'b') {
              const homeRank = p.color === 'w' ? 7 : 0;
              if (r === homeRank && (c === 1 || c === 2 || c === 5 || c === 6)) {
                minorsOnHome++;
              }
            }
          }
        }
      }

      // Genuine early endgames even on ply 1 of a custom FEN
      if ((queens === 0 && nonPawnPieces <= 6) || nonPawnPieces <= 3) return 'endgame';

      const { fullmoveNumber, turn } = parseFullmoveAndTurnFromFen(fen);
      const boardPly = (fullmoveNumber - 1) * 2 + (turn === 'w' ? 1 : 2);
      const effectivePly = Math.max(ply, boardPly);

      // Major simplification transitions early into middlegame even if pieces sit on back rank
      if (nonPawnPieces <= 10 && queens === 0) return 'middlegame';
      if (effectivePly <= 16) return 'opening';
      // Dynamic extension up to ply 24 ONLY while substantial pieces & undeveloped minors remain
      if (effectivePly <= 24 && nonPawnPieces >= 12 && minorsOnHome >= 3 && queens >= 2) {
        return 'opening';
      }
      return 'middlegame';
    } catch {
      if (ply <= 18) return 'opening';
      if (ply > 60) return 'endgame';
      return 'middlegame';
    }
  }

  /**
   * Computes monotonic, non-oscillating phase assignments across an entire parsed game
   * (never bouncing back from endgame -> middlegame or middlegame -> opening).
   */
  static classifyGamePhases(
    moves: Array<{ fenBefore: string; ply: number }>
  ): Array<'opening' | 'middlegame' | 'endgame'> {
    const order: Record<'opening' | 'middlegame' | 'endgame', number> = {
      opening: 0,
      middlegame: 1,
      endgame: 2,
    };
    let highest: 'opening' | 'middlegame' | 'endgame' = 'opening';
    const result: Array<'opening' | 'middlegame' | 'endgame'> = new Array(moves.length);
    for (let i = 0; i < moves.length; i++) {
      const detected = PositionService.getGamePhase(moves[i].fenBefore, moves[i].ply);
      if (order[detected] > order[highest]) {
        highest = detected;
      }
      result[i] = highest;
    }
    return result;
  }

  /**
   * Generates a fully annotated PGN string with NAG symbols ($1, $2, $3, $4)
   * and [%eval] Stockfish engine comments while preserving original PGN headers,
   * custom `[SetUp "1"]` + `[FEN "..."]` starting positions, and accurate fullmove numbers.
   */
  static generateAnnotatedPgn(game: GameMetadata, result: GameAnalysisResult): string {
    const escapeHeaderVal = (val: string) =>
      String(val).replace(/[\r\n]/g, ' ').replace(/\\/g, '\\\\').replace(/"/g, '\\"');

    const headerMap = new Map<string, string>();
    for (const { key, value } of extractAllPgnHeaders(game.pgn)) {
      if (!key) continue;
      headerMap.set(key, value);
    }

    const initialRes = resolveGameInitialFen(game, result.moves);
    const syncedResult = game.result || headerMap.get('Result') || '*';

    // Ensure core Seven Tag Roster + authoritative metadata are preserved/populated
    if (!headerMap.has('Event') || game.event) {
      headerMap.set('Event', game.event || headerMap.get('Event') || 'Chess Review Analysis');
    }
    if (!headerMap.has('Site') || game.site) {
      headerMap.set('Site', game.site || headerMap.get('Site') || 'Chess Review System');
    }
    if (!headerMap.has('Date') || game.date) {
      headerMap.set('Date', game.date || headerMap.get('Date') || '????.??.??');
    }
    if (game.round || headerMap.has('Round')) {
      headerMap.set('Round', game.round || headerMap.get('Round') || '?');
    } else {
      headerMap.set('Round', '?');
    }
    headerMap.set('White', game.white || headerMap.get('White') || 'White');
    headerMap.set('Black', game.black || headerMap.get('Black') || 'Black');
    headerMap.set('Result', syncedResult);

    if (game.timeControl || headerMap.has('TimeControl')) {
      headerMap.set('TimeControl', game.timeControl || headerMap.get('TimeControl') || '?');
    }
    if (typeof game.whiteElo === 'number' && Number.isFinite(game.whiteElo)) {
      headerMap.set('WhiteElo', String(game.whiteElo));
    }
    if (typeof game.blackElo === 'number' && Number.isFinite(game.blackElo)) {
      headerMap.set('BlackElo', String(game.blackElo));
    }
    if (game.eco) {
      headerMap.set('ECO', game.eco);
    }
    if (game.openingName) {
      headerMap.set('Opening', game.openingName);
    }

    // Custom starting positions MUST emit both [SetUp "1"] and [FEN "..."] for PGN round-trip fidelity (CR-966)
    if (initialRes.isCustomStart || headerMap.has('FEN') || headerMap.get('SetUp') === '1') {
      headerMap.set('SetUp', '1');
      headerMap.set('FEN', initialRes.fen);
    }

    // Preserve any existing user brace comments keyed by post-move FEN from source PGN
    const existingCommentsByFen = new Map<string, string>();
    if (game.pgn) {
      try {
        const srcChess = new Chess();
        srcChess.loadPgn(game.pgn.replace(/\uFEFF/g, '').replace(/\}\s*\{/g, ' '), { strict: false });
        for (const c of srcChess.getComments()) {
          const cleanOriginal = c.comment
            .replace(/\[%eval[^\]]*\]/gi, '')
            .replace(/\[%clk[^\]]*\]/gi, '')
            .trim();
          if (cleanOriginal) {
            existingCommentsByFen.set(c.fen, cleanOriginal);
          }
        }
      } catch {
        // Ignore non-critical comment parsing failure on source PGN
      }
    }

    // Append engine analysis summary headers without stripping any original PGN headers
    if (result.whiteAccuracy !== null && Number.isFinite(result.whiteAccuracy)) {
      headerMap.set('WhiteAccuracy', String(result.whiteAccuracy));
    }
    if (result.blackAccuracy !== null && Number.isFinite(result.blackAccuracy)) {
      headerMap.set('BlackAccuracy', String(result.blackAccuracy));
    }
    if (result.whiteAcpl !== null && Number.isFinite(result.whiteAcpl)) {
      headerMap.set('WhiteAcpl', String(result.whiteAcpl));
    }
    if (result.blackAcpl !== null && Number.isFinite(result.blackAcpl)) {
      headerMap.set('BlackAcpl', String(result.blackAcpl));
    }
    if (result.whitePerformanceRating) {
      headerMap.set('WhitePerfRating', String(result.whitePerformanceRating));
    }
    if (result.blackPerformanceRating) {
      headerMap.set('BlackPerfRating', String(result.blackPerformanceRating));
    }

    const canonicalOrder = [
      'Event',
      'Site',
      'Date',
      'Round',
      'White',
      'Black',
      'Result',
      'WhiteElo',
      'BlackElo',
      'TimeControl',
      'SetUp',
      'FEN',
      'ECO',
      'Opening',
    ];
    const emitted = new Set<string>();
    const headerLines: string[] = [];

    for (const key of canonicalOrder) {
      if (headerMap.has(key)) {
        headerLines.push(`[${key} "${escapeHeaderVal(headerMap.get(key)!)}"]`);
        emitted.add(key);
      }
    }
    for (const [key, val] of headerMap.entries()) {
      if (!emitted.has(key)) {
        headerLines.push(`[${key} "${escapeHeaderVal(val)}"]`);
      }
    }

    const headers = headerLines.join('\n');

    const nagMap: Record<string, string> = {
      brilliant: '$3', // !!
      great: '$1', // !
      best: '',
      excellent: '',
      good: '',
      book: '',
      inaccuracy: '$6', // ?!
      mistake: '$2', // ?
      missed_win: '$4', // ??
      blunder: '$4', // ??
      forced: '',
    };

    const sanitizeComment = (text: string) =>
      text.replace(/\{/g, '(').replace(/\}/g, ')').replace(/\s+/g, ' ').trim();

    let moveText = '';
    result.moves.forEach((m) => {
      const meta = getMoveDisplayMeta(m.ply, initialRes.fen);
      const isWhite = meta.turn === 'w';

      if (isWhite) {
        moveText += `${meta.moveNumber}. `;
      } else if (moveText === '' || moveText.trimEnd().endsWith('}')) {
        moveText += `${meta.moveNumber}... `;
      }

      moveText += m.san;

      const nag = nagMap[m.classification];
      if (nag) {
        moveText += ` ${nag}`;
      }

      const evalScore = m.evalAfter?.score;
      const hasValidEval =
        m.isEvaluated !== false &&
        Boolean(evalScore) &&
        Number.isFinite(evalScore.value);
      const evalTag = hasValidEval
        ? `[%eval ${
            evalScore.type === 'mate'
              ? `#${evalScore.value}`
              : `${evalScore.value >= 0 ? '+' : ''}${(evalScore.value / 100).toFixed(2)}`
          }] `
        : '';

      const origNote = m.fenAfter ? existingCommentsByFen.get(m.fenAfter) : undefined;
      const commentaryClean = sanitizeComment(m.commentary || '');
      const combinedNote =
        origNote && !commentaryClean.includes(origNote)
          ? `${sanitizeComment(origNote)} | ${commentaryClean}`.replace(/\s*\|\s*$/, '')
          : commentaryClean;

      if (evalTag || combinedNote) {
        moveText += ` { ${evalTag}${combinedNote} } `;
      } else {
        moveText += ' ';
      }
    });

    moveText += syncedResult;

    return `${headers}\n\n${moveText.trim()}\n`;
  }
}
