import { GameAnalysisResult, GameMetadata, MoveAnalysis } from '../types/chess';
import { AccuracyService } from '../chess/accuracy';
import { TacticalDetectionService, TacticalPattern } from './tacticalDetectionService';
import { getMoveNumberFromAnalysis } from '../chess/fenUtils';

export type CriticalMomentKind =
  | 'first_major_mistake'
  | 'largest_swing'
  | 'missed_win'
  | 'missed_mate'
  | 'tactical_combination'
  | 'conversion_error'
  | 'defensive_turning_point';

export interface CriticalMoment {
  id: string;
  ply: number;
  moveNumber: number;
  turn: 'w' | 'b';
  san: string;
  bestMoveSan: string;
  kind: CriticalMomentKind;
  title: string;
  severityScore: number;
  cpBefore: number;
  cpAfter: number;
  centipawnLoss: number;
  patterns: TacticalPattern[];
  summary: string;
}

export interface GameStory {
  headline: string;
  phases: string[];
  criticalMoments: CriticalMoment[];
}

export class CriticalMomentsService {
  static analyzeGame(game: GameMetadata, result: GameAnalysisResult): GameStory {
    const moves = result.moves || [];
    if (moves.length === 0) {
      return {
        headline: 'No analysed moves available.',
        phases: [],
        criticalMoments: [],
      };
    }

    const startingFen = moves[0]?.fenBefore;
    const moments: CriticalMoment[] = [];
    let firstMajorMistakeFound = false;
    let largestSwingMove: { move: MoveAnalysis; swing: number } | null = null;

    for (const m of moves) {
      if (!m.isEvaluated || !AccuracyService.isValidScore(m.evalBefore?.score)) continue;
      const afterScore = m.playedMoveScore || m.evalAfter?.score;
      if (!AccuracyService.isValidScore(afterScore)) continue;

      const cpBefore = AccuracyService.scoreToCentipawns(m.evalBefore.score);
      const cpAfter = AccuracyService.scoreToCentipawns(afterScore);
      const swing = Math.abs(cpAfter - cpBefore);

      if (!largestSwingMove || swing > largestSwingMove.swing) {
        largestSwingMove = { move: m, swing };
      }

      const moveNumber = getMoveNumberFromAnalysis(m, startingFen);
      const playerLabel = m.turn === 'w' ? 'White' : 'Black';

      // Missed mate
      const hadMate =
        m.evalBefore.score.type === 'mate' &&
        ((m.turn === 'w' && m.evalBefore.score.value > 0) || (m.turn === 'b' && m.evalBefore.score.value < 0));
      const keptMate =
        afterScore.type === 'mate' &&
        ((m.turn === 'w' && afterScore.value > 0) || (m.turn === 'b' && afterScore.value < 0));

      if (hadMate && !keptMate) {
        const patterns = m.bestMove
          ? TacticalDetectionService.detectPatternsForMove({
              fenBefore: m.fenBefore,
              uciMove: m.bestMove,
              status: 'missed',
              evalScore: m.evalBefore.score,
            })
          : [];
        moments.push({
          id: `cm-mate-${m.ply}`,
          ply: m.ply,
          moveNumber,
          turn: m.turn,
          san: m.san,
          bestMoveSan: m.bestMoveSan || m.bestMove,
          kind: 'missed_mate',
          title: `${moveNumber}${m.turn === 'w' ? '.' : '...'} ${m.san} — Missed Forced Mate`,
          severityScore: 1000,
          cpBefore,
          cpAfter,
          centipawnLoss: m.centipawnLoss,
          patterns,
          summary: `${playerLabel} missed a forced checkmate (${m.bestMoveSan || m.bestMove}).`,
        });
        continue;
      }

      // First major mistake
      if (!firstMajorMistakeFound && (m.classification === 'blunder' || m.classification === 'mistake') && m.centipawnLoss >= 120) {
        firstMajorMistakeFound = true;
        const missedPatterns = m.bestMove
          ? TacticalDetectionService.detectPatternsForMove({
              fenBefore: m.fenBefore,
              uciMove: m.bestMove,
              status: 'missed',
            })
          : [];
        moments.push({
          id: `cm-first-${m.ply}`,
          ply: m.ply,
          moveNumber,
          turn: m.turn,
          san: m.san,
          bestMoveSan: m.bestMoveSan || m.bestMove,
          kind: 'first_major_mistake',
          title: `${moveNumber}${m.turn === 'w' ? '.' : '...'} ${m.san} — First Major Mistake`,
          severityScore: 600 + Math.min(300, m.centipawnLoss),
          cpBefore,
          cpAfter,
          centipawnLoss: m.centipawnLoss,
          patterns: missedPatterns,
          summary: `${playerLabel} lost ${m.centipawnLoss} cp; ${m.bestMoveSan || m.bestMove} was stronger.`,
        });
        continue;
      }

      // Conversion failure in dominant position
      if (m.winProbabilityBefore >= 80 && m.centipawnLoss >= 150) {
        moments.push({
          id: `cm-conv-${m.ply}`,
          ply: m.ply,
          moveNumber,
          turn: m.turn,
          san: m.san,
          bestMoveSan: m.bestMoveSan || m.bestMove,
          kind: 'conversion_error',
          title: `${moveNumber}${m.turn === 'w' ? '.' : '...'} ${m.san} — Conversion Slip`,
          severityScore: 400 + Math.min(300, m.centipawnLoss),
          cpBefore,
          cpAfter,
          centipawnLoss: m.centipawnLoss,
          patterns: [],
          summary: `${playerLabel} remained ahead but conceded ${m.centipawnLoss} cp instead of ${m.bestMoveSan || m.bestMove}.`,
        });
        continue;
      }

      // Successful tactical combination
      if (m.centipawnLoss <= 15 && m.uci) {
        const playedPatterns = TacticalDetectionService.detectPatternsForMove({
          fenBefore: m.fenBefore,
          uciMove: m.uci,
          status: 'played',
          evalScore: m.evalBefore.score,
        }).filter((p) => p.type !== 'pawn_promotion' && p.confidence === 'verified');
        if (playedPatterns.length > 0) {
          moments.push({
            id: `cm-tac-${m.ply}`,
            ply: m.ply,
            moveNumber,
            turn: m.turn,
            san: m.san,
            bestMoveSan: m.bestMoveSan || m.bestMove,
            kind: 'tactical_combination',
            title: `${moveNumber}${m.turn === 'w' ? '.' : '...'} ${m.san} — ${playedPatterns[0].label}`,
            severityScore: 500 + (playedPatterns[0].seeGainCp || 150),
            cpBefore,
            cpAfter,
            centipawnLoss: m.centipawnLoss,
            patterns: playedPatterns,
            summary: playedPatterns[0].explanation,
          });
        }
      }
    }

    if (largestSwingMove && !moments.some((m) => m.ply === largestSwingMove!.move.ply) && largestSwingMove.swing >= 150) {
      const m = largestSwingMove.move;
      const moveNumber = getMoveNumberFromAnalysis(m, startingFen);
      moments.push({
        id: `cm-swing-${m.ply}`,
        ply: m.ply,
        moveNumber,
        turn: m.turn,
        san: m.san,
        bestMoveSan: m.bestMoveSan || m.bestMove,
        kind: 'largest_swing',
        title: `${moveNumber}${m.turn === 'w' ? '.' : '...'} ${m.san} — Largest Swing`,
        severityScore: 550 + Math.min(350, largestSwingMove.swing),
        cpBefore: AccuracyService.scoreToCentipawns(m.evalBefore.score),
        cpAfter: AccuracyService.scoreToCentipawns(m.playedMoveScore || m.evalAfter.score),
        centipawnLoss: m.centipawnLoss,
        patterns: [],
        summary: `Evaluation shifted by ${(largestSwingMove.swing / 100).toFixed(1)} pawns on ${m.san}.`,
      });
    }

    moments.sort((a, b) => b.severityScore - a.severityScore);
    const topMoments = moments.slice(0, 8).sort((a, b) => a.ply - b.ply);

    // Build factual narrative phases
    const phases: string[] = [];
    const opening = result.phaseMetrics?.opening;
    if (opening && opening.plies > 0) {
      phases.push(
        `Opening (${opening.plies} plies): White ${AccuracyService.formatAccuracy(opening.whiteAccuracy)} / Black ${AccuracyService.formatAccuracy(opening.blackAccuracy)}.`
      );
    }
    const middle = result.phaseMetrics?.middlegame;
    if (middle && middle.plies > 0) {
      phases.push(
        `Middlegame (${middle.plies} plies): White ${AccuracyService.formatAccuracy(middle.whiteAccuracy)} / Black ${AccuracyService.formatAccuracy(middle.blackAccuracy)}.`
      );
    }
    const endgame = result.phaseMetrics?.endgame;
    if (endgame && endgame.plies > 0) {
      phases.push(
        `Endgame (${endgame.plies} plies): White ${AccuracyService.formatAccuracy(endgame.whiteAccuracy)} / Black ${AccuracyService.formatAccuracy(endgame.blackAccuracy)}.`
      );
    }

    const resultText =
      game.result === '1-0'
        ? `${game.white} won (1-0)`
        : game.result === '0-1'
        ? `${game.black} won (0-1)`
        : game.result === '1/2-1/2'
        ? 'Drawn (1/2-1/2)'
        : 'Game in progress (*)';

    return {
      headline: `${resultText} • ${topMoments.length} key turning point(s) identified`,
      phases,
      criticalMoments: topMoments,
    };
  }
}
