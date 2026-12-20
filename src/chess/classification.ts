import { MoveClassification, EngineScore } from '../types/chess';
import { AccuracyService } from './accuracy';

export interface MoveContext {
  san: string;
  uci: string;
  bestMove: string;
  bestMoveSan?: string;
  turn: 'w' | 'b';
  evalBefore: EngineScore;
  evalAfter: EngineScore;
  centipawnLoss: number;
  winProbBefore: number;
  winProbAfter: number;
  legalMoveCount: number;
  ply: number;
  isCapture: boolean;
  pieceType?: string;
  isBook?: boolean;
  isSacrifice?: boolean;
  isOnlyMove?: boolean;
  phase?: 'opening' | 'middlegame' | 'endgame';
}

export class ClassificationService {
  /**
   * Classifies a move based on position context, CPL, and win probability delta.
   */
  static classifyMove(context: MoveContext): { classification: MoveClassification; commentary: string } {
    const {
      san,
      bestMove,
      bestMoveSan,
      centipawnLoss,
      winProbBefore,
      winProbAfter,
      legalMoveCount,
      evalBefore,
      evalAfter,
      isBook,
    } = context;

    // 1. Forced move check (only 1 legal move available)
    if (legalMoveCount === 1) {
      return {
        classification: 'forced',
        commentary: 'Forced move. There was only one legal option available.',
      };
    }

    // 2. Unevaluated check when engine score is unavailable
    if (!AccuracyService.isValidScore(evalBefore) || !AccuracyService.isValidScore(evalAfter)) {
      return {
        classification: 'unevaluated',
        commentary: 'Engine evaluation unavailable for this move.',
      };
    }

    // 3. Engine First Choice Check (Must always take priority over blunder/mistake thresholds)
    // NOTE: Phase 11.1 — Catalogue membership (`isBook`) is tracked independently from engine quality.
    // A recorded opening move (e.g. traps, Fool's Mate 2.g4) MUST NEVER hide a forced, missed-win,
    // mate, blunder, mistake, or inaccuracy verdict or award automatic 100% accuracy.
    const isEngineFirstChoice =
      Boolean(context.uci && bestMove && context.uci.toLowerCase() === bestMove.toLowerCase()) ||
      Boolean(bestMoveSan && san === bestMoveSan);

    const playerHasMateBefore =
      evalBefore.type === 'mate' &&
      (context.turn === 'w' ? evalBefore.value > 0 : evalBefore.value < 0);
    const playerHasMateAfter =
      evalAfter.type === 'mate' &&
      (context.turn === 'w' ? evalAfter.value > 0 : evalAfter.value < 0);
    const opponentHasMateAfter =
      evalAfter.type === 'mate' &&
      (context.turn === 'w' ? evalAfter.value < 0 : evalAfter.value > 0);

    // 4. Brilliant move check: tactical piece sacrifice in a non-trivial position that secures an advantage or mate
    const alreadyCompletelyWon = winProbBefore >= 92 && !(playerHasMateAfter && !playerHasMateBefore);
    if (
      (isEngineFirstChoice || centipawnLoss <= 10) &&
      !alreadyCompletelyWon &&
      context.isSacrifice &&
      (winProbAfter >= 60 || playerHasMateAfter)
    ) {
      return {
        classification: 'brilliant',
        commentary: `Brilliant move! A tactical piece sacrifice (${san}) that dismantles the opponent's defense.`,
      };
    }

    // 5. Great move check: critical turning-point or sharp tactical find
    if (
      (isEngineFirstChoice || centipawnLoss <= 8) &&
      (context.isOnlyMove ||
        (context.legalMoveCount >= 3 &&
          ((winProbBefore <= 38 && winProbAfter >= 50) || winProbAfter - winProbBefore >= 12) &&
          centipawnLoss <= 8))
    ) {
      return {
        classification: 'great',
        commentary: `Great move! The critical continuation in this position (${san}).`,
      };
    }

    // 6. Best move: matches top engine line or has virtually zero loss
    if (isEngineFirstChoice || centipawnLoss <= 10) {
      return {
        classification: 'best',
        commentary: isBook
          ? `Best move (recorded opening line: ${san}). Finds Stockfish's top continuation.`
          : `Best move. Finds Stockfish's top continuation (${san}).`,
      };
    }

    // Non-best moves: determine error severity based on delta win probability and positions
    const deltaWinProb = Math.max(0, winProbBefore - winProbAfter);
    const wasWinning = winProbBefore >= 75 || playerHasMateBefore;
    const nowEqualOrLosing = winProbAfter <= 55 && !playerHasMateAfter;

    const bestTxt = bestMoveSan ? ` Best was ${bestMoveSan}.` : '';

    // 7. Missed win: missed a forced mate or surrendered a winning advantage back to equal/losing
    if ((playerHasMateBefore && !playerHasMateAfter) || (wasWinning && nowEqualOrLosing && (deltaWinProb >= 20 || centipawnLoss >= 180))) {
      return {
        classification: 'missed_win',
        commentary: playerHasMateBefore
          ? `Missed win. A forced checkmate sequence was missed.${bestTxt}`
          : `Missed win. A winning tactical advantage was let slip.${bestTxt}`,
      };
    }

    // 8. Decisive Advantage Handling (Winning Simplification vs Conversion Error)
    if (winProbBefore >= 85 && winProbAfter >= 80) {
      if (centipawnLoss <= 40 || deltaWinProb <= 2) {
        return {
          classification: 'excellent',
          commentary: 'Excellent move. Simplifies the position while retaining a crushing advantage.',
        };
      }
      if (centipawnLoss < 120 && deltaWinProb <= 6) {
        return {
          classification: 'good',
          commentary: 'Good move. Maintains a decisive winning advantage.',
        };
      }
      if (centipawnLoss >= 300) {
        return {
          classification: 'mistake',
          commentary: `Mistake. Loses substantial advantage (${centipawnLoss} cp) despite remaining ahead.${bestTxt}`,
        };
      }
      return {
        classification: 'inaccuracy',
        commentary: `Inaccuracy. Slower than the engine's quickest winning line.${bestTxt}`,
      };
    }

    // 9. Blunder: massive drop in win probability or high damage error
    if (deltaWinProb >= 25 || (centipawnLoss >= 250 && winProbAfter <= 65)) {
      const isMateThreat = opponentHasMateAfter;
      const commentary = isMateThreat
        ? `Blunder. ${san} allows a forced checkmating sequence.${bestTxt}`
        : `Blunder. ${san} severely damages the position, conceding critical material or initiative.${bestTxt}`;
      return {
        classification: 'blunder',
        commentary,
      };
    }

    // 10. Mistake: substantial error
    if (deltaWinProb >= 12 || (centipawnLoss >= 130 && winProbAfter <= 75)) {
      return {
        classification: 'mistake',
        commentary: `Mistake. ${san} surrenders the initiative and lets the opponent counterattack.${bestTxt}`,
      };
    }

    // 11. Inaccuracy: minor mistake
    if (deltaWinProb >= 6 || centipawnLoss >= 60) {
      return {
        classification: 'inaccuracy',
        commentary: `Inaccuracy. ${san} is slightly suboptimal and releases some positional pressure.${bestTxt}`,
      };
    }

    // 11. Excellent: close to best
    if (centipawnLoss <= 25 || deltaWinProb <= 2.5) {
      return {
        classification: 'excellent',
        commentary: 'Excellent move. Nearly as strong as the top engine line.',
      };
    }

    // 12. Good: solid playable move
    return {
      classification: 'good',
      commentary: 'Good move. Keeps a solid and playable position.',
    };
  }

  /**
   * Helper badge color and label for UI rendering.
   */
  static getBadgeDetails(classification: MoveClassification): { label: string; bgClass: string; textClass: string; icon: string } {
    switch (classification) {
      case 'brilliant':
        return { label: 'Brilliant', bgClass: 'bg-cyan-500/20 border-cyan-500/50', textClass: 'text-cyan-400', icon: '!!' };
      case 'great':
        return { label: 'Great', bgClass: 'bg-indigo-500/20 border-indigo-500/50', textClass: 'text-indigo-400', icon: '!' };
      case 'best':
        return { label: 'Best', bgClass: 'bg-emerald-500/20 border-emerald-500/50', textClass: 'text-emerald-400', icon: '★' };
      case 'excellent':
        return { label: 'Excellent', bgClass: 'bg-teal-500/20 border-teal-500/50', textClass: 'text-teal-400', icon: '✓' };
      case 'good':
        return { label: 'Good', bgClass: 'bg-blue-500/20 border-blue-500/50', textClass: 'text-blue-400', icon: '✓' };
      case 'book':
        return { label: 'Book', bgClass: 'bg-amber-600/20 border-amber-600/50', textClass: 'text-amber-500', icon: '📖' };
      case 'forced':
        return { label: 'Forced', bgClass: 'bg-slate-500/20 border-slate-500/50', textClass: 'text-slate-400', icon: '—' };
      case 'inaccuracy':
        return { label: 'Inaccuracy', bgClass: 'bg-yellow-500/20 border-yellow-500/50', textClass: 'text-yellow-400', icon: '?!' };
      case 'mistake':
        return { label: 'Mistake', bgClass: 'bg-orange-500/20 border-orange-500/50', textClass: 'text-orange-400', icon: '?' };
      case 'missed_win':
        return { label: 'Missed Win', bgClass: 'bg-rose-500/20 border-rose-500/50', textClass: 'text-rose-400', icon: '✖' };
      case 'unevaluated':
        return { label: 'Unavailable', bgClass: 'bg-slate-500/15 border-slate-500/35', textClass: 'text-slate-400', icon: '·' };
      case 'blunder':
      default:
        return { label: 'Blunder', bgClass: 'bg-red-500/20 border-red-500/50', textClass: 'text-red-400', icon: '??' };
    }
  }
}
