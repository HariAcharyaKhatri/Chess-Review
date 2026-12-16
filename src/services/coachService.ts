import { MoveAnalysis, EngineScore } from '../types/chess';
import { AccuracyService } from '../chess/accuracy';
import { TacticalDetectionService, TacticalPattern } from './tacticalDetectionService';
import { ThreatAnalysisService, PositionThreatAnalysis } from './threatAnalysisService';
import { getMoveNumberFromAnalysis } from '../chess/fenUtils';

export type CoachLevel = 'beginner' | 'intermediate' | 'advanced' | 'expert';

export type CoachPromptType =
  | 'why_bad'
  | 'why_best_better'
  | 'opponent_threat'
  | 'what_missed'
  | 'explain_position';

export interface CoachExplanation {
  level: CoachLevel;
  headline: string;
  whatPlayed: string;
  whatChanged: string;
  whyGoodOrBad: string;
  tacticalEvidence: TacticalPattern[];
  opponentThreats: PositionThreatAnalysis;
  recommendedLine: string;
  lesson: string;
}

function formatEval(score?: EngineScore): string {
  if (!AccuracyService.isValidScore(score)) return 'N/A';
  if (score.type === 'mate') {
    const sign = score.value > 0 ? '+' : '-';
    return `${sign}M${Math.abs(score.value)}`;
  }
  const pawns = score.value / 100;
  return `${pawns >= 0 ? '+' : ''}${pawns.toFixed(2)}`;
}

export class CoachService {
  /**
   * Generates a strictly evidence-grounded coaching explanation for an analysed move.
   * Never fabricates strategic claims not supported by board geometry or Stockfish evaluations.
   */
  static explainMove(move: MoveAnalysis, level: CoachLevel = 'intermediate'): CoachExplanation {
    const scoreBefore = move.evalBefore?.score;
    const scoreAfter = move.playedMoveScore || move.evalAfter?.score;
    const evalBeforeStr = formatEval(scoreBefore);
    const evalAfterStr = formatEval(scoreAfter);
    const bestSan = move.bestMoveSan || move.bestMove || 'the top engine move';
    const player = move.turn === 'w' ? 'White' : 'Black';

    const playedPatterns = move.uci
      ? TacticalDetectionService.detectPatternsForMove({
          fenBefore: move.fenBefore,
          uciMove: move.uci,
          status: 'played',
          evalScore: scoreAfter,
        })
      : [];

    const missedPatterns =
      move.bestMove && move.bestMove !== move.uci && move.centipawnLoss >= 40
        ? TacticalDetectionService.detectPatternsForMove({
            fenBefore: move.fenBefore,
            uciMove: move.bestMove,
            status: 'missed',
            evalScore: scoreBefore,
          })
        : [];

    const threatsAfter = ThreatAnalysisService.analyzeThreats(move.fenAfter);
    const tacticalEvidence = [...playedPatterns, ...missedPatterns];

    const pvText =
      move.evalBefore?.pvSan && move.evalBefore.pvSan.length > 0
        ? move.evalBefore.pvSan.slice(0, level === 'beginner' ? 3 : 6).join(' ')
        : bestSan;

    const whatPlayed = `${player} played ${move.san} (move ${getMoveNumberFromAnalysis(move)}).`;
    const whatChanged = move.isEvaluated
      ? `Evaluation moved from ${evalBeforeStr} to ${evalAfterStr} (${move.centipawnLoss} cp loss, ${
          move.accuracy !== null ? `${move.accuracy}%` : 'N/A'
        } move accuracy).`
      : 'Engine evaluation is unavailable for this position.';

    let whyGoodOrBad = move.commentary;
    if (move.classification === 'best' || move.classification === 'great' || move.classification === 'brilliant') {
      if (playedPatterns.length > 0) {
        whyGoodOrBad = `${playedPatterns[0].explanation} This keeps full control (${evalAfterStr}).`;
      } else {
        whyGoodOrBad = `${move.san} matches Stockfish's top choice at depth ${move.achievedDepth || move.evalBefore.depth}, preserving ${evalAfterStr}.`;
      }
    } else if (missedPatterns.length > 0) {
      whyGoodOrBad = `Missing ${bestSan} overlooked a tactical motif: ${missedPatterns[0].explanation}`;
    } else if (threatsAfter.hasSideToMoveImmediateMate) {
      const winnerSide = threatsAfter.sideToMove === 'w' ? 'White' : 'Black';
      whyGoodOrBad = `${move.san} allows ${winnerSide} to play immediate checkmate (${threatsAfter.threats[0]?.san}).`;
    } else if (threatsAfter.hasImmediateMateThreat) {
      whyGoodOrBad = `${move.san} leaves an immediate checkmate threat (${threatsAfter.threats[0]?.san}).`;
    } else if (threatsAfter.threats.length > 0 && move.centipawnLoss >= 60) {
      whyGoodOrBad = `${move.san} leaves ${threatsAfter.threats[0].explanation}`;
    } else if (move.winProbabilityBefore >= 80 && move.centipawnLoss >= 120) {
      whyGoodOrBad = `Even though ${player} remains ahead (${evalAfterStr}), ${move.san} gives back ${move.centipawnLoss} cp compared to ${bestSan}.`;
    }

    const recommendedLine =
      move.centipawnLoss <= 10
        ? `Engine line: ${pvText} (${evalBeforeStr}).`
        : `Recommended: ${bestSan} (continuation: ${pvText}, maintaining ${evalBeforeStr}).`;

    let lesson = 'Check opponent checks, captures, and threats before committing.';
    if (level === 'beginner') {
      if (threatsAfter.threats.length > 0) {
        lesson = `Watch out: after ${move.san}, your opponent can threaten ${threatsAfter.threats[0].san || 'a capture'}. Always scan for undefended pieces first.`;
      } else if (missedPatterns.length > 0) {
        lesson = `Look for ${missedPatterns[0].label.toLowerCase()} tactics before playing a quiet move.`;
      } else if (move.centipawnLoss <= 15) {
        lesson = `Good discipline — ${move.san} keeps your pieces safe and active.`;
      }
    } else if (level === 'advanced' || level === 'expert') {
      lesson =
        move.centipawnLoss >= 100
          ? `Concrete calculation check: compare candidate ${move.san} (${evalAfterStr}) against ${pvText} (${evalBeforeStr}) at depth ${move.achievedDepth || move.evalBefore.depth}.`
          : `Accurate decision-making: ${move.san} keeps expected score at ${move.winProbabilityAfter}%.`;
    }

    return {
      level,
      headline: `${move.san} — ${move.classification.replace('_', ' ').toUpperCase()}`,
      whatPlayed,
      whatChanged,
      whyGoodOrBad,
      tacticalEvidence,
      opponentThreats: threatsAfter,
      recommendedLine,
      lesson,
    };
  }

  /**
   * Answers specific contextual coach questions grounded in the move & position.
   */
  static answerPrompt(prompt: CoachPromptType, move: MoveAnalysis, level: CoachLevel = 'intermediate'): string {
    const exp = this.explainMove(move, level);
    switch (prompt) {
      case 'why_bad':
        return `${exp.whatChanged} ${exp.whyGoodOrBad}`;
      case 'why_best_better':
        return `${exp.recommendedLine} ${
          move.centipawnLoss > 0
            ? `It saves ${move.centipawnLoss} centipawns compared to ${move.san}.`
            : `${move.san} is already the engine's top move.`
        }`;
      case 'opponent_threat':
        return exp.opponentThreats.summary;
      case 'what_missed':
        return exp.tacticalEvidence.some((t) => t.status === 'missed')
          ? exp.tacticalEvidence
              .filter((t) => t.status === 'missed')
              .map((t) => t.explanation)
              .join(' ')
          : `No specific single-move tactical motif was flagged; the main difference was ${move.centipawnLoss} cp in positional/calculation value (${exp.recommendedLine}).`;
      case 'explain_position':
      default:
        return `${exp.whatPlayed} ${exp.whatChanged} ${exp.opponentThreats.summary} ${exp.lesson}`;
    }
  }
}
