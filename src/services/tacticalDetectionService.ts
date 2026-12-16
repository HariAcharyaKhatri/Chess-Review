import { Chess, Square, PieceSymbol, Color } from 'chess.js';
import { EngineScore } from '../types/chess';

export type TacticalPatternType =
  | 'fork'
  | 'double_attack'
  | 'absolute_pin'
  | 'relative_pin'
  | 'skewer'
  | 'discovered_attack'
  | 'discovered_check'
  | 'hanging_piece'
  | 'back_rank_mate'
  | 'smothered_mate'
  | 'forced_mate'
  | 'pawn_promotion'
  | 'sacrifice';

export interface TacticalPattern {
  id: string;
  type: TacticalPatternType;
  label: string;
  side: Color;
  squares: string[];
  pieces: string[];
  attackerSquare?: string;
  targetSquares: string[];
  fen: string;
  supportingContinuation?: string[];
  evalScore?: EngineScore;
  status: 'played' | 'missed' | 'allowed' | 'threat';
  confidence: 'verified' | 'heuristic';
  seeGainCp?: number;
  explanation: string;
}

const PIECE_VALUES: Record<PieceSymbol, number> = {
  p: 100,
  n: 320,
  b: 330,
  r: 500,
  q: 900,
  k: 20000,
};

const FILES = 'abcdefgh';

function sqToCoords(sq: string): [number, number] {
  return [FILES.indexOf(sq[0]), parseInt(sq[1], 10) - 1];
}

function coordsToSq(f: number, r: number): Square | null {
  if (f < 0 || f > 7 || r < 0 || r > 7) return null;
  return `${FILES[f]}${r + 1}` as Square;
}

const ORTHO_DIRS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];
const DIAG_DIRS = [
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];
const KNIGHT_JUMPS = [
  [1, 2],
  [2, 1],
  [-1, 2],
  [-2, 1],
  [1, -2],
  [2, -1],
  [-1, -2],
  [-2, -1],
];

export class TacticalDetectionService {
  /**
   * Returns all squares attacked by a piece at `sq` on the given Chess board (pseudo-legal geometry).
   */
  static getAttackedSquares(chess: Chess, sq: Square): Square[] {
    const piece = chess.get(sq);
    if (!piece) return [];
    const [f, r] = sqToCoords(sq);
    const attacked: Square[] = [];

    if (piece.type === 'p') {
      const dir = piece.color === 'w' ? 1 : -1;
      for (const df of [-1, 1]) {
        const s = coordsToSq(f + df, r + dir);
        if (s) attacked.push(s);
      }
      return attacked;
    }

    if (piece.type === 'n') {
      for (const [df, dr] of KNIGHT_JUMPS) {
        const s = coordsToSq(f + df, r + dr);
        if (s) attacked.push(s);
      }
      return attacked;
    }

    if (piece.type === 'k') {
      for (let df = -1; df <= 1; df++) {
        for (let dr = -1; dr <= 1; dr++) {
          if (df === 0 && dr === 0) continue;
          const s = coordsToSq(f + df, r + dr);
          if (s) attacked.push(s);
        }
      }
      return attacked;
    }

    const dirs =
      piece.type === 'r'
        ? ORTHO_DIRS
        : piece.type === 'b'
        ? DIAG_DIRS
        : [...ORTHO_DIRS, ...DIAG_DIRS];

    for (const [df, dr] of dirs) {
      let cf = f + df;
      let cr = r + dr;
      while (cf >= 0 && cf <= 7 && cr >= 0 && cr <= 7) {
        const s = coordsToSq(cf, cr)!;
        attacked.push(s);
        if (chess.get(s)) break;
        cf += df;
        cr += dr;
      }
    }
    return attacked;
  }

  /**
   * Lightweight Static Exchange Evaluation (SEE) on `targetSquare` for `attackerColor`.
   * Returns estimated material gain in centipawns (>= 0 means non-losing capture).
   */
  static estimateSeeCp(chess: Chess, targetSquare: Square, attackerColor: Color): number {
    const targetPiece = chess.get(targetSquare);
    if (!targetPiece || targetPiece.color === attackerColor) return 0;

    // Gather attackers of both sides sorted by piece value ascending
    const getSideAttackers = (c: Color): number[] => {
      const vals: number[] = [];
      for (const file of FILES) {
        for (let rank = 1; rank <= 8; rank++) {
          const sq = `${file}${rank}` as Square;
          const p = chess.get(sq);
          if (p && p.color === c) {
            const atk = this.getAttackedSquares(chess, sq);
            if (atk.includes(targetSquare)) {
              vals.push(PIECE_VALUES[p.type]);
            }
          }
        }
      }
      return vals.sort((a, b) => a - b);
    };

    const atkVals = getSideAttackers(attackerColor);
    if (atkVals.length === 0) return 0;
    const defColor: Color = attackerColor === 'w' ? 'b' : 'w';
    const defVals = getSideAttackers(defColor);

    const gains: number[] = [PIECE_VALUES[targetPiece.type]];
    let aIdx = 0;
    let dIdx = 0;
    let occupantVal = atkVals[aIdx++];
    let turnIsDefender = true;

    while (true) {
      if (turnIsDefender) {
        if (dIdx >= defVals.length) break;
        gains.push(occupantVal - gains[gains.length - 1]);
        occupantVal = defVals[dIdx++];
      } else {
        if (aIdx >= atkVals.length) break;
        gains.push(occupantVal - gains[gains.length - 1]);
        occupantVal = atkVals[aIdx++];
      }
      turnIsDefender = !turnIsDefender;
    }

    for (let i = gains.length - 1; i > 0; i--) {
      gains[i - 1] = -Math.max(-gains[i - 1], gains[i]);
    }
    return gains[0];
  }

  /**
   * Detects verified tactical patterns resulting from playing `uciMove` on `fenBefore`.
   * Filters out purely geometric false positives where the attacker is captured at a loss.
   */
  static detectPatternsForMove(params: {
    fenBefore: string;
    uciMove: string;
    status: 'played' | 'missed' | 'allowed' | 'threat';
    evalScore?: EngineScore;
    supportingContinuation?: string[];
  }): TacticalPattern[] {
    const { fenBefore, uciMove, status, evalScore, supportingContinuation } = params;
    const patterns: TacticalPattern[] = [];

    try {
      const before = new Chess(fenBefore);
      const from = uciMove.slice(0, 2) as Square;
      const to = uciMove.slice(2, 4) as Square;
      const promo = uciMove.length > 4 ? (uciMove.slice(4, 5) as PieceSymbol) : undefined;
      const movingPiece = before.get(from);
      if (!movingPiece) return [];

      const after = new Chess(fenBefore);
      const moveObj = after.move({ from, to, promotion: promo });
      if (!moveObj) return [];

      const fenAfter = after.fen();
      const side = movingPiece.color;
      const enemy: Color = side === 'w' ? 'b' : 'w';

      // 1. Pawn promotion
      if (moveObj.promotion) {
        patterns.push({
          id: `promo-${to}`,
          type: 'pawn_promotion',
          label: 'Pawn Promotion',
          side,
          squares: [from, to],
          pieces: [`p@${from}`, `${moveObj.promotion}@${to}`],
          attackerSquare: to,
          targetSquares: [to],
          fen: fenAfter,
          supportingContinuation,
          evalScore,
          status,
          confidence: 'verified',
          explanation: `Pawn promotes to ${moveObj.promotion.toUpperCase()} on ${to}.`,
        });
      }

      // 2. Mate classification: distinguish true Back-Rank Checkmate / Smothered Mate vs general Checkmate
      if (after.isCheckmate()) {
        const enemyKingSq = this.findKingSquare(after, enemy);
        const homeRank = enemy === 'w' ? '1' : '8';
        const escapeRank = enemy === 'w' ? '2' : '7';

        let isBackRank = false;
        let isSmothered = false;

        if (enemyKingSq && enemyKingSq.endsWith(homeRank)) {
          const [kf] = sqToCoords(enemyKingSq);
          let friendlyForwardBlocks = 0;
          for (const df of [-1, 0, 1]) {
            const sqForward = coordsToSq(kf + df, parseInt(escapeRank, 10) - 1);
            if (!sqForward) continue;
            const p = after.get(sqForward);
            if (p && p.color === enemy) {
              friendlyForwardBlocks++;
            }
          }
          const attackerOnBackRank = to.endsWith(homeRank) && (moveObj.piece === 'r' || moveObj.piece === 'q');
          isBackRank = attackerOnBackRank && friendlyForwardBlocks >= 2;
        }

        if (enemyKingSq && moveObj.piece === 'n') {
          const [kf, kr] = sqToCoords(enemyKingSq);
          let emptyEscape = 0;
          for (let df = -1; df <= 1; df++) {
            for (let dr = -1; dr <= 1; dr++) {
              if (df === 0 && dr === 0) continue;
              const adj = coordsToSq(kf + df, kr + dr);
              if (adj && !after.get(adj)) emptyEscape++;
            }
          }
          isSmothered = emptyEscape === 0;
        }

        const mateType: TacticalPattern['type'] = isBackRank
          ? 'back_rank_mate'
          : isSmothered
          ? 'smothered_mate'
          : 'forced_mate';
        const mateLabel = isBackRank
          ? 'Back-Rank Checkmate'
          : isSmothered
          ? 'Smothered Checkmate'
          : 'Checkmate';

        patterns.push({
          id: `mate-${to}`,
          type: mateType,
          label: mateLabel,
          side,
          squares: enemyKingSq ? [to, enemyKingSq] : [to],
          pieces: [`${moveObj.piece}@${to}`],
          attackerSquare: to,
          targetSquares: enemyKingSq ? [enemyKingSq] : [],
          fen: fenAfter,
          supportingContinuation,
          evalScore,
          status,
          confidence: 'verified',
          explanation: isBackRank
            ? `Delivers back-rank checkmate on ${to} against the trapped king.`
            : isSmothered
            ? `Delivers smothered checkmate with ${moveObj.san}.`
            : `Delivers immediate checkmate with ${moveObj.san}.`,
        });
      }

      // 3. Fork / Double Attack by the moved piece
      const attackedSqs = this.getAttackedSquares(after, to);
      const valuableTargets: { sq: Square; type: PieceSymbol; val: number; see: number }[] = [];
      for (const sq of attackedSqs) {
        const target = after.get(sq);
        if (!target || target.color !== enemy) continue;
        const see = target.type === 'k' ? 1000 : this.estimateSeeCp(after, sq, side);
        const isValuable = target.type === 'k' || PIECE_VALUES[target.type] >= 300 || see > 0;
        if (isValuable) {
          valuableTargets.push({ sq, type: target.type, val: PIECE_VALUES[target.type], see });
        }
      }

      // Verify attacker on `to` isn't trivially captured for free unless a target is higher-value or king
      const attackerCaptureCost = this.estimateSeeCp(after, to, enemy);
      const attackerValue = PIECE_VALUES[moveObj.piece];
      const hasWinningTarget = valuableTargets.some(
        (t) => t.type === 'k' || t.see > 50 || t.val > attackerValue
      );

      if (valuableTargets.length >= 2 && (attackerCaptureCost <= 0 || hasWinningTarget)) {
        const isFork = moveObj.piece === 'n' || moveObj.piece === 'p' || valuableTargets.some((t) => t.type === 'k');
        patterns.push({
          id: `${isFork ? 'fork' : 'dbl'}-${to}`,
          type: isFork ? 'fork' : 'double_attack',
          label: isFork ? 'Fork' : 'Double Attack',
          side,
          squares: [to, ...valuableTargets.map((t) => t.sq)],
          pieces: [`${moveObj.piece}@${to}`, ...valuableTargets.map((t) => `${t.type}@${t.sq}`)],
          attackerSquare: to,
          targetSquares: valuableTargets.map((t) => t.sq),
          fen: fenAfter,
          supportingContinuation,
          evalScore,
          status,
          confidence: attackerCaptureCost <= 0 ? 'verified' : 'heuristic',
          seeGainCp: Math.max(...valuableTargets.map((t) => t.see)),
          explanation: `${moveObj.san} simultaneously attacks ${valuableTargets
            .map((t) => `${t.type.toUpperCase()} on ${t.sq}`)
            .join(' and ')}.`,
        });
      }

      // 4. Pins and Skewers created along rays from `to` (for B/R/Q)
      if (moveObj.piece === 'b' || moveObj.piece === 'r' || moveObj.piece === 'q') {
        const rayPatterns = this.detectPinsAndSkewersFromSquare(after, to, side, fenAfter, status, evalScore, supportingContinuation);
        patterns.push(...rayPatterns);
      }

      // 5. Discovered Attack / Discovered Check (moving piece vacated a ray of a friendly slider)
      const discPatterns = this.detectDiscoveredAttacks(before, after, from, to, side, fenAfter, status, evalScore, supportingContinuation);
      patterns.push(...discPatterns);

      return patterns;
    } catch {
      return [];
    }
  }

  /**
   * Detects undefended / hanging enemy pieces in a given position FEN.
   */
  static detectHangingPieces(fen: string, attackerSide?: Color): TacticalPattern[] {
    const patterns: TacticalPattern[] = [];
    try {
      const chess = new Chess(fen);
      const side = attackerSide || chess.turn();
      const enemy: Color = side === 'w' ? 'b' : 'w';

      for (const file of FILES) {
        for (let rank = 1; rank <= 8; rank++) {
          const sq = `${file}${rank}` as Square;
          const piece = chess.get(sq);
          if (!piece || piece.color !== enemy || piece.type === 'k') continue;
          const see = this.estimateSeeCp(chess, sq, side);
          if (see >= 100) {
            patterns.push({
              id: `hang-${sq}`,
              type: 'hanging_piece',
              label: 'Hanging Piece',
              side,
              squares: [sq],
              pieces: [`${piece.type}@${sq}`],
              targetSquares: [sq],
              fen,
              status: 'threat',
              confidence: 'verified',
              seeGainCp: see,
              explanation: `${piece.type.toUpperCase()} on ${sq} is vulnerable to capture (est. +${(see / 100).toFixed(1)} pawns).`,
            });
          }
        }
      }
    } catch {
      // ignore invalid FEN
    }
    return patterns;
  }

  private static findKingSquare(chess: Chess, color: Color): Square | null {
    for (const file of FILES) {
      for (let rank = 1; rank <= 8; rank++) {
        const sq = `${file}${rank}` as Square;
        const p = chess.get(sq);
        if (p && p.color === color && p.type === 'k') return sq;
      }
    }
    return null;
  }

  private static detectPinsAndSkewersFromSquare(
    chess: Chess,
    sliderSq: Square,
    side: Color,
    fen: string,
    status: TacticalPattern['status'],
    evalScore?: EngineScore,
    supportingContinuation?: string[]
  ): TacticalPattern[] {
    const results: TacticalPattern[] = [];
    const slider = chess.get(sliderSq);
    if (!slider) return results;

    const dirs =
      slider.type === 'r' ? ORTHO_DIRS : slider.type === 'b' ? DIAG_DIRS : [...ORTHO_DIRS, ...DIAG_DIRS];
    const [sf, sr] = sqToCoords(sliderSq);
    const enemy: Color = side === 'w' ? 'b' : 'w';

    for (const [df, dr] of dirs) {
      let cf = sf + df;
      let cr = sr + dr;
      let first: { sq: Square; type: PieceSymbol; color: Color } | null = null;
      let second: { sq: Square; type: PieceSymbol; color: Color } | null = null;

      while (cf >= 0 && cf <= 7 && cr >= 0 && cr <= 7) {
        const s = coordsToSq(cf, cr)!;
        const p = chess.get(s);
        if (p) {
          if (!first) {
            first = { sq: s, type: p.type, color: p.color };
          } else {
            second = { sq: s, type: p.type, color: p.color };
            break;
          }
        }
        cf += df;
        cr += dr;
      }

      if (first && second && first.color === enemy && second.color === enemy) {
        if (second.type === 'k') {
          results.push({
            id: `apin-${sliderSq}-${first.sq}`,
            type: 'absolute_pin',
            label: 'Absolute Pin',
            side,
            squares: [sliderSq, first.sq, second.sq],
            pieces: [`${slider.type}@${sliderSq}`, `${first.type}@${first.sq}`, `k@${second.sq}`],
            attackerSquare: sliderSq,
            targetSquares: [first.sq, second.sq],
            fen,
            supportingContinuation,
            evalScore,
            status,
            confidence: 'verified',
            explanation: `${slider.type.toUpperCase()} on ${sliderSq} pins ${first.type.toUpperCase()} on ${first.sq} against the enemy King.`,
          });
        } else if (PIECE_VALUES[second.type] > PIECE_VALUES[first.type]) {
          results.push({
            id: `rpin-${sliderSq}-${first.sq}`,
            type: 'relative_pin',
            label: 'Relative Pin',
            side,
            squares: [sliderSq, first.sq, second.sq],
            pieces: [`${slider.type}@${sliderSq}`, `${first.type}@${first.sq}`, `${second.type}@${second.sq}`],
            attackerSquare: sliderSq,
            targetSquares: [first.sq, second.sq],
            fen,
            supportingContinuation,
            evalScore,
            status,
            confidence: 'heuristic',
            explanation: `${slider.type.toUpperCase()} on ${sliderSq} pins ${first.type.toUpperCase()} on ${first.sq} to the higher-value ${second.type.toUpperCase()} on ${second.sq}.`,
          });
        } else if (first.type === 'k' || PIECE_VALUES[first.type] > PIECE_VALUES[second.type]) {
          results.push({
            id: `skewer-${sliderSq}-${first.sq}`,
            type: 'skewer',
            label: 'Skewer',
            side,
            squares: [sliderSq, first.sq, second.sq],
            pieces: [`${slider.type}@${sliderSq}`, `${first.type}@${first.sq}`, `${second.type}@${second.sq}`],
            attackerSquare: sliderSq,
            targetSquares: [first.sq, second.sq],
            fen,
            supportingContinuation,
            evalScore,
            status,
            confidence: first.type === 'k' ? 'verified' : 'heuristic',
            explanation: `${slider.type.toUpperCase()} on ${sliderSq} skewers ${first.type.toUpperCase()} on ${first.sq} with ${second.type.toUpperCase()} behind it on ${second.sq}.`,
          });
        }
      }
    }
    return results;
  }

  private static detectDiscoveredAttacks(
    before: Chess,
    after: Chess,
    from: Square,
    to: Square,
    side: Color,
    fenAfter: string,
    status: TacticalPattern['status'],
    evalScore?: EngineScore,
    supportingContinuation?: string[]
  ): TacticalPattern[] {
    const results: TacticalPattern[] = [];
    const enemy: Color = side === 'w' ? 'b' : 'w';
    const [ff, fr] = sqToCoords(from);

    for (const [df, dr] of [...ORTHO_DIRS, ...DIAG_DIRS]) {
      // Look behind `from` for a friendly slider
      let bf = ff - df;
      let br = fr - dr;
      let sliderSq: Square | null = null;
      let sliderType: PieceSymbol | null = null;

      while (bf >= 0 && bf <= 7 && br >= 0 && br <= 7) {
        const s = coordsToSq(bf, br)!;
        const p = before.get(s);
        if (p) {
          const isDiag = df !== 0 && dr !== 0;
          const aligns =
            p.color === side &&
            (p.type === 'q' || (isDiag && p.type === 'b') || (!isDiag && p.type === 'r'));
          if (aligns) {
            sliderSq = s;
            sliderType = p.type;
          }
          break;
        }
        bf -= df;
        br -= dr;
      }

      if (!sliderSq || !sliderType) continue;

      // Look forward from `from` in `after` (making sure `to` didn't stay on the same ray blocking it)
      let af = ff + df;
      let ar = fr + dr;
      while (af >= 0 && af <= 7 && ar >= 0 && ar <= 7) {
        const s = coordsToSq(af, ar)!;
        const p = after.get(s);
        if (p) {
          if (p.color === enemy && s !== to) {
            const isCheck = p.type === 'k';
            const see = isCheck ? 1000 : this.estimateSeeCp(after, s, side);
            if (isCheck || see >= 100 || PIECE_VALUES[p.type] >= 300) {
              results.push({
                id: `disc-${sliderSq}-${s}`,
                type: isCheck ? 'discovered_check' : 'discovered_attack',
                label: isCheck ? 'Discovered Check' : 'Discovered Attack',
                side,
                squares: [sliderSq, from, s],
                pieces: [`${sliderType}@${sliderSq}`, `${p.type}@${s}`],
                attackerSquare: sliderSq,
                targetSquares: [s],
                fen: fenAfter,
                supportingContinuation,
                evalScore,
                status,
                confidence: isCheck || see >= 100 ? 'verified' : 'heuristic',
                seeGainCp: see,
                explanation: `Moving from ${from} uncovers a ${sliderType.toUpperCase()} attack from ${sliderSq} onto ${p.type.toUpperCase()} on ${s}.`,
              });
            }
          }
          break;
        }
        af += df;
        ar += dr;
      }
    }
    return results;
  }
}
