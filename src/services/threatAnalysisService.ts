import { Chess, Color, Square } from 'chess.js';
import { TacticalDetectionService, TacticalPattern } from './tacticalDetectionService';

export interface ThreatItem {
  id: string;
  kind: 'mate_threat' | 'check' | 'capture' | 'promotion' | 'hanging_piece';
  severity: 'critical' | 'high' | 'moderate';
  threateningSide?: Color;
  isSideToMoveAction?: boolean;
  from?: string;
  to: string;
  san?: string;
  uci?: string;
  seeGainCp?: number;
  explanation: string;
}

export interface PositionThreatAnalysis {
  fen: string;
  sideToMove: Color;
  opponentColor: Color;
  hasImmediateMateThreat: boolean;
  hasSideToMoveImmediateMate?: boolean;
  threats: ThreatItem[];
  hangingPieces: TacticalPattern[];
  arrows: Array<{ from: string; to: string; color: string; label: string }>;
  summary: string;
}

/**
 * Analyzes immediate legal threats and forcing tactics in a position (`CR-957`).
 * Always inspects immediate checkmates by the active `sideToMove` FIRST before computing
 * hypothetical null-turn opponent threats, and explicitly names `White` vs `Black`.
 */
export class ThreatAnalysisService {
  static analyzeThreats(fen: string): PositionThreatAnalysis {
    const empty: PositionThreatAnalysis = {
      fen,
      sideToMove: 'w',
      opponentColor: 'b',
      hasImmediateMateThreat: false,
      hasSideToMoveImmediateMate: false,
      threats: [],
      hangingPieces: [],
      arrows: [],
      summary: 'No immediate tactical threats detected.',
    };

    try {
      const chess = new Chess(fen);
      const sideToMove = chess.turn();
      const opponentColor: Color = sideToMove === 'w' ? 'b' : 'w';
      const sideLabel = sideToMove === 'w' ? 'White' : 'Black';
      const oppLabel = opponentColor === 'w' ? 'White' : 'Black';

      if (chess.isGameOver()) {
        return { ...empty, sideToMove, opponentColor, summary: 'Game is already over.' };
      }

      const threats: ThreatItem[] = [];
      let hasSideToMoveImmediateMate = false;

      // 1. Always inspect legal moves of the CURRENT side to move first for immediate mate-in-1
      const currentLegalMoves = chess.moves({ verbose: true });
      for (const m of currentLegalMoves) {
        const nextBoard = new Chess(fen);
        nextBoard.move(m);
        if (nextBoard.isCheckmate()) {
          hasSideToMoveImmediateMate = true;
          const uci = m.from + m.to + (m.promotion || '');
          threats.push({
            id: `win-mate-${uci}`,
            kind: 'mate_threat',
            severity: 'critical',
            threateningSide: sideToMove,
            isSideToMoveAction: true,
            from: m.from,
            to: m.to,
            san: m.san,
            uci,
            explanation: `${sideLabel} can immediately play ${m.san}, delivering checkmate.`,
          });
        }
      }

      const hangingPieces = TacticalDetectionService.detectHangingPieces(fen, opponentColor);

      // 2. If sideToMove does NOT have immediate mate and is not in check, inspect opponent's threats
      if (!hasSideToMoveImmediateMate && !chess.inCheck()) {
        const parts = fen.split(' ');
        if (parts.length >= 4) {
          parts[1] = opponentColor;
          parts[3] = '-'; // clear en passant square on flipped turn
          const oppFen = parts.join(' ');
          try {
            const oppChess = new Chess(oppFen);
            const oppMoves = oppChess.moves({ verbose: true });

            for (const m of oppMoves) {
              const test = new Chess(oppFen);
              test.move(m);
              const uci = m.from + m.to + (m.promotion || '');

              if (test.isCheckmate()) {
                threats.push({
                  id: `mate-${uci}`,
                  kind: 'mate_threat',
                  severity: 'critical',
                  threateningSide: opponentColor,
                  isSideToMoveAction: false,
                  from: m.from,
                  to: m.to,
                  san: m.san,
                  uci,
                  explanation: `${oppLabel} threatens immediate checkmate with ${m.san}.`,
                });
                continue;
              }

              if (m.promotion) {
                threats.push({
                  id: `promo-${uci}`,
                  kind: 'promotion',
                  severity: 'high',
                  threateningSide: opponentColor,
                  isSideToMoveAction: false,
                  from: m.from,
                  to: m.to,
                  san: m.san,
                  uci,
                  explanation: `${oppLabel} threatens pawn promotion (${m.san}).`,
                });
                continue;
              }

              if (m.captured) {
                const see = TacticalDetectionService.estimateSeeCp(chess, m.to as Square, opponentColor);
                if (see >= 100) {
                  threats.push({
                    id: `cap-${uci}`,
                    kind: 'capture',
                    severity: see >= 300 ? 'high' : 'moderate',
                    threateningSide: opponentColor,
                    isSideToMoveAction: false,
                    from: m.from,
                    to: m.to,
                    san: m.san,
                    uci,
                    seeGainCp: see,
                    explanation: `${oppLabel} threatens ${m.san} winning material (+${(see / 100).toFixed(1)} pawns).`,
                  });
                }
              } else if (test.inCheck()) {
                threats.push({
                  id: `chk-${uci}`,
                  kind: 'check',
                  severity: 'moderate',
                  threateningSide: opponentColor,
                  isSideToMoveAction: false,
                  from: m.from,
                  to: m.to,
                  san: m.san,
                  uci,
                  explanation: `${oppLabel} has a forcing check with ${m.san}.`,
                });
              }
            }
          } catch {
            // Skip invalid null-turn FEN edge cases
          }
        }
      }

      // Sort threats: side-to-move immediate mates first, then critical -> high -> moderate, then by SEE gain
      const rankSeverity = { critical: 3, high: 2, moderate: 1 };
      threats.sort((a, b) => {
        if (Boolean(a.isSideToMoveAction) !== Boolean(b.isSideToMoveAction)) {
          return a.isSideToMoveAction ? -1 : 1;
        }
        const diff = rankSeverity[b.severity] - rankSeverity[a.severity];
        if (diff !== 0) return diff;
        return (b.seeGainCp || 0) - (a.seeGainCp || 0);
      });

      const topThreats = threats.slice(0, 5);
      const arrows = topThreats
        .filter((t) => Boolean(t.from))
        .slice(0, 3)
        .map((t) => ({
          from: t.from!,
          to: t.to,
          color: t.severity === 'critical' ? '#ef4444' : t.severity === 'high' ? '#f97316' : '#eab308',
          label: t.san || t.kind,
        }));

      const hasImmediateMateThreat = topThreats.some((t) => t.kind === 'mate_threat');
      const summary = hasImmediateMateThreat
        ? topThreats[0].explanation
        : topThreats.length > 0
        ? topThreats[0].explanation
        : hangingPieces.length > 0
        ? hangingPieces[0].explanation
        : 'No immediate tactical threats detected.';

      return {
        fen,
        sideToMove,
        opponentColor,
        hasImmediateMateThreat,
        hasSideToMoveImmediateMate,
        threats: topThreats,
        hangingPieces,
        arrows,
        summary,
      };
    } catch {
      return empty;
    }
  }
}
