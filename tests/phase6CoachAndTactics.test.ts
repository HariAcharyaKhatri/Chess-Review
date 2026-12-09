import { describe, it, expect, beforeEach } from 'vitest';
import { Chess } from 'chess.js';
import { TacticalDetectionService } from '../src/services/tacticalDetectionService';
import { ThreatAnalysisService } from '../src/services/threatAnalysisService';
import { CoachService } from '../src/services/coachService';
import { CriticalMomentsService } from '../src/services/criticalMomentsService';
import { PuzzleGenerationService } from '../src/services/puzzleGenerationService';
import { SkillAssessmentService } from '../src/services/skillAssessmentService';
import { AccuracyService } from '../src/chess/accuracy';
import { GameAnalysisResult, GameMetadata, MoveAnalysis } from '../src/types/chess';

describe('Phase 6: Tactical Detection & Threat Analysis', () => {
  it('detects a genuine knight fork and rejects a false-positive guarded capture', () => {
    // Positive: White Knight on c7 forks King on e8 and Rook on a8 (from Nb5 -> Nc7+)
    const forkFen = 'r3k3/8/8/1N6/8/8/8/4K3 w q - 0 1';
    const forkPatterns = TacticalDetectionService.detectPatternsForMove({
      fenBefore: forkFen,
      uciMove: 'b5c7',
      status: 'played',
    });
    expect(forkPatterns.some((p) => p.type === 'fork')).toBe(true);

    // Negative: Knight jumps to f7 where King on e8 captures it cleanly with no other winning target
    const falseFen = '4k3/8/8/6N1/8/8/8/4K3 w - - 0 1';
    const falsePatterns = TacticalDetectionService.detectPatternsForMove({
      fenBefore: falseFen,
      uciMove: 'g5f7',
      status: 'played',
    });
    expect(falsePatterns.some((p) => p.type === 'fork')).toBe(false);
  });

  it('detects absolute pin, skewer, discovered check, and back-rank mate', () => {
    // Absolute pin: Bb5 pins Nc6 to Ke8 (played Ba4 -> Bb5)
    const pinFen = '4k3/8/2n5/8/B7/8/8/4K3 w - - 0 1';
    const pinRes = TacticalDetectionService.detectPatternsForMove({ fenBefore: pinFen, uciMove: 'a4b5', status: 'played' });
    expect(pinRes.some((p) => p.type === 'absolute_pin')).toBe(true);

    // Skewer: Ra1 -> Re1+ skewers Ke5 and Qe8
    const skewerFen = '4q3/8/8/4k3/8/8/8/R6K w - - 0 1';
    const skewerRes = TacticalDetectionService.detectPatternsForMove({ fenBefore: skewerFen, uciMove: 'a1e1', status: 'played' });
    expect(skewerRes.some((p) => p.type === 'skewer')).toBe(true);

    // Back-rank checkmate: Rd1 -> Rd8#
    const mateFen = '6k1/5ppp/8/8/8/8/8/3R2K1 w - - 0 1';
    const mateRes = TacticalDetectionService.detectPatternsForMove({ fenBefore: mateFen, uciMove: 'd1d8', status: 'played' });
    expect(mateRes.some((p) => p.type === 'back_rank_mate')).toBe(true);
  });

  it('computes SEE and detects immediate mate threats', () => {
    // White has pawn on d4 attacking undefended Black knight on e5 -> SEE = +320
    const seeChess = new Chess('4k3/8/8/4n3/3P4/8/8/4K3 w - - 0 1');
    expect(TacticalDetectionService.estimateSeeCp(seeChess, 'e5', 'w')).toBe(320);

    // Immediate mate threat: Black to move, White has Qh5 + Bc4 threatening Qxf7#
    const threatFen = 'r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 3 3';
    const threats = ThreatAnalysisService.analyzeThreats(threatFen);
    expect(threats.hasImmediateMateThreat).toBe(true);
    expect(threats.arrows.length).toBeGreaterThan(0);
  });
});

describe('Phase 6: Intelligent Coach & Critical Moments', () => {
  const sampleMove: MoveAnalysis = {
    ply: 8,
    turn: 'b',
    san: 'f5',
    uci: 'f7f5',
    fenBefore: 'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 3 4',
    fenAfter: 'r1bqkbnr/pppp2pp/2n5/4pp2/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 0 5',
    evalBefore: { score: { type: 'cp', value: -20 }, depth: 12, bestMove: 'g8f6', pv: ['g8f6', 'd2d3'], pvSan: ['Nf6', 'd3'] },
    evalAfter: { score: { type: 'cp', value: 180 }, depth: 12, bestMove: 'd2d4', pv: ['d2d4'] },
    playedMoveScore: { type: 'cp', value: 180 },
    bestMove: 'g8f6',
    bestMoveSan: 'Nf6',
    centipawnLoss: 200,
    winProbabilityBefore: 51.8,
    winProbabilityAfter: 33.9,
    accuracy: 42.1,
    isEvaluated: true,
    classification: 'mistake',
    commentary: 'Mistake.',
    phase: 'opening',
  };

  it('produces grounded coach explanations across beginner and advanced levels', () => {
    const beg = CoachService.explainMove(sampleMove, 'beginner');
    const adv = CoachService.explainMove(sampleMove, 'advanced');
    expect(beg.whatPlayed).toContain('f5');
    expect(beg.recommendedLine).toContain('Nf6');
    expect(adv.lesson).toContain('depth 12');
    expect(CoachService.answerPrompt('why_best_better', sampleMove, 'intermediate')).toContain('200 centipawns');
  });

  it('identifies critical moments and builds a factual GameStory', () => {
    const game: GameMetadata = {
      id: 'g-cm',
      white: 'White',
      black: 'Black',
      date: '2026.12.08',
      result: '1-0',
      timeClass: 'blitz',
      pgn: '1. e4 e5 1-0',
      platform: 'manual',
      plyCount: 1,
    };
    const res: GameAnalysisResult = {
      gameId: 'g-cm',
      analyzedAt: '2026-12-08T00:00:00Z',
      engineVersion: 'Stockfish 19',
      targetDepth: 12,
      whiteAccuracy: 90,
      blackAccuracy: 60,
      whiteAcpl: 10,
      blackAcpl: 200,
      totalPlies: 1,
      whiteClassifications: { brilliant: 0, great: 0, best: 0, excellent: 0, good: 0, inaccuracy: 0, mistake: 0, blunder: 0, missed_win: 0, forced: 0, book: 0 },
      blackClassifications: { brilliant: 0, great: 0, best: 0, excellent: 0, good: 0, inaccuracy: 0, mistake: 1, blunder: 0, missed_win: 0, forced: 0, book: 0 },
      moves: [sampleMove],
    };
    const story = CriticalMomentsService.analyzeGame(game, res);
    expect(story.criticalMoments.length).toBeGreaterThan(0);
    expect(story.criticalMoments[0].kind).toBe('first_major_mistake');
  });
});

describe('Phase 6: Puzzles, Skill Profile & Synchronized Recalculation', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('deduplicates puzzles, accepts equivalent alternatives, and updates spaced repetition', () => {
    const game: GameMetadata = {
      id: 'g-puz',
      white: 'W',
      black: 'B',
      date: '2026.12.08',
      result: '1-0',
      timeClass: 'blitz',
      pgn: '1. e4 e5 1-0',
      platform: 'manual',
      plyCount: 2,
    };
    const moveWithAlt: MoveAnalysis = {
      ply: 5,
      turn: 'w',
      san: 'a3',
      uci: 'a2a3',
      fenBefore: 'rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 0 3',
      fenAfter: 'rnbqkbnr/pppp1ppp/8/4p3/4P3/P4N2/1PPP1PPP/RNBQKB1R b KQkq - 0 3',
      evalBefore: {
        score: { type: 'cp', value: 40 },
        depth: 12,
        bestMove: 'f1b5',
        pv: ['f1b5'],
        topLines: [
          { multipv: 1, bestMove: 'f1b5', score: { type: 'cp', value: 40 }, depth: 12, pv: ['f1b5'] },
          { multipv: 2, bestMove: 'f1c4', score: { type: 'cp', value: 25 }, depth: 12, pv: ['f1c4'] },
        ],
      },
      evalAfter: { score: { type: 'cp', value: -140 }, depth: 12, bestMove: 'd7d5', pv: ['d7d5'] },
      bestMove: 'f1b5',
      bestMoveSan: 'Bb5',
      centipawnLoss: 180,
      winProbabilityBefore: 54,
      winProbabilityAfter: 38,
      accuracy: 45,
      isEvaluated: true,
      classification: 'mistake',
      commentary: 'Mistake',
      phase: 'opening',
    };
    const res: GameAnalysisResult = {
      gameId: 'g-puz',
      analyzedAt: '2026-12-08T00:00:00Z',
      engineVersion: 'Stockfish 19',
      targetDepth: 12,
      whiteAccuracy: 70,
      blackAccuracy: 90,
      whiteAcpl: 180,
      blackAcpl: 10,
      totalPlies: 1,
      whiteClassifications: { brilliant: 0, great: 0, best: 0, excellent: 0, good: 0, inaccuracy: 0, mistake: 1, blunder: 0, missed_win: 0, forced: 0, book: 0 },
      blackClassifications: { brilliant: 0, great: 0, best: 0, excellent: 0, good: 0, inaccuracy: 0, mistake: 0, blunder: 0, missed_win: 0, forced: 0, book: 0 },
      moves: [moveWithAlt],
    };

    const puzzles = PuzzleGenerationService.generateFromGames([game], [res, res]);
    expect(puzzles.length).toBe(1); // deduplicated by FEN
    expect(PuzzleGenerationService.validateMoveAttempt(puzzles[0], 'f1c4')).toEqual({ correct: true, isAlternative: true });
    expect(PuzzleGenerationService.validateMoveAttempt(puzzles[0], 'a2a3')).toEqual({ correct: false, isAlternative: false });

    const srs = PuzzleGenerationService.recordAttempt(puzzles[0].id, true);
    expect(srs.attempts).toBe(1);
    expect(srs.intervalDays).toBe(1);
  });

  it('returns Insufficient data (null) in SkillAssessmentService when sample is too small and syncs recalculation', () => {
    const profile = SkillAssessmentService.assessPlayer([], []);
    expect(profile.gamesAnalysed).toBe(0);
    expect(profile.skills.every((s) => s.score === null)).toBe(true);

    const base: GameAnalysisResult = {
      gameId: 'sync-1',
      analyzedAt: '2026-12-08T00:00:00Z',
      engineVersion: 'Stockfish 19',
      targetDepth: 12,
      whiteAccuracy: 90,
      blackAccuracy: 90,
      whiteAcpl: 20,
      blackAcpl: 20,
      totalPlies: 2,
      whiteClassifications: { brilliant: 0, great: 0, best: 1, excellent: 0, good: 0, inaccuracy: 0, mistake: 0, blunder: 0, missed_win: 0, forced: 0, book: 0 },
      blackClassifications: { brilliant: 0, great: 0, best: 0, excellent: 0, good: 0, inaccuracy: 0, mistake: 1, blunder: 0, missed_win: 0, forced: 0, book: 0 },
      moves: [
        {
          ply: 1, turn: 'w', san: 'e4', uci: 'e2e4',
          fenBefore: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
          fenAfter: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1',
          evalBefore: { score: { type: 'cp', value: 20 }, depth: 12, bestMove: 'e2e4', pv: ['e2e4'] },
          evalAfter: { score: { type: 'cp', value: 20 }, depth: 12, bestMove: 'e7e5', pv: ['e7e5'] },
          bestMove: 'e2e4', bestMoveSan: 'e4', centipawnLoss: 0,
          winProbabilityBefore: 52, winProbabilityAfter: 52, accuracy: 100, isEvaluated: true,
          classification: 'best', commentary: 'Best', phase: 'opening',
        },
        {
          ply: 2, turn: 'b', san: 'a6', uci: 'a7a6',
          fenBefore: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1',
          fenAfter: 'rnbqkbnr/1ppppppp/p7/8/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2',
          evalBefore: { score: { type: 'cp', value: -20 }, depth: 12, bestMove: 'e7e5', pv: ['e7e5'] },
          evalAfter: { score: { type: 'cp', value: 220 }, depth: 12, bestMove: 'd2d4', pv: ['d2d4'] },
          bestMove: 'e7e5', bestMoveSan: 'e5', centipawnLoss: 240,
          winProbabilityBefore: 52, winProbabilityAfter: 30, accuracy: 40, isEvaluated: true,
          classification: 'mistake', commentary: 'Mistake', phase: 'opening',
        },
      ],
    };

    const recalc = AccuracyService.recalculateGameAccuracy(base, 'balanced');
    expect(recalc.whiteBestMoveRate).toBe(100);
    expect(recalc.blackBestMoveRate).toBe(0);
    expect(recalc.phaseMetrics?.opening.blackAccuracy).toBe(recalc.blackAccuracy);
    expect(recalc.blackPerformanceDetails?.method).toBe('experimental_move_quality_v3');
  });
});
