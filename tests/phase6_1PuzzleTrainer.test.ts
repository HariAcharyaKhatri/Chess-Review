import { describe, it, expect, beforeEach } from 'vitest';
import { buildReviewRoute, buildDrillsRoute } from '../src/utils/routes';
import { PuzzleGenerationService, PersonalPuzzle } from '../src/services/puzzleGenerationService';

describe('Phase 6.1: Source Position Routes & Puzzle Trainer Validation', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('builds exact source position and return-to-puzzle routes', () => {
    // Move ply 49 -> position before mistake is review ply 48
    const beforeMistakeUrl = buildReviewRoute('chesscom_189028275404', {
      ply: 49 - 1,
      source: 'drill',
      puzzleId: 'puz_chesscom_189028275404_49',
    });
    expect(beforeMistakeUrl).toBe(
      '/review?gameId=chesscom_189028275404&ply=48&source=drill&puzzleId=puz_chesscom_189028275404_49'
    );

    const afterMistakeUrl = buildReviewRoute('chesscom_189028275404', {
      ply: 49,
      source: 'drill',
      puzzleId: 'puz_chesscom_189028275404_49',
    });
    expect(afterMistakeUrl).toBe(
      '/review?gameId=chesscom_189028275404&ply=49&source=drill&puzzleId=puz_chesscom_189028275404_49'
    );

    expect(buildDrillsRoute({ puzzleId: 'puz_chesscom_189028275404_49' })).toBe(
      '/drills?puzzleId=puz_chesscom_189028275404_49'
    );
  });

  it('validates primary, alternative, promotion, and wrong moves accurately', () => {
    const promoPuzzle: PersonalPuzzle = {
      id: 'puz_promo_1',
      sourceGameId: 'g1',
      sourceTitle: 'W vs B',
      moveNumber: 40,
      ply: 79,
      fen: '4k3/P7/8/8/8/8/8/4K3 w - - 0 40',
      sideToMove: 'w',
      category: 'find_best_move',
      themes: ['Pawn Promotion'],
      verifiedSolutionUci: 'a7a8q',
      verifiedSolutionSan: 'a8=Q+',
      solutionLineUci: ['a7a8q'],
      solutionLineSan: ['a8=Q+'],
      acceptableAlternativesUci: ['a7a8r'],
      playedBadMoveSan: 'Kd2',
      centipawnLoss: 800,
      difficulty: 'easy',
      supportingPv: ['a8=Q+'],
      sourceAnalysisVersion: 'v3',
    };

    expect(PuzzleGenerationService.validateMoveAttempt(promoPuzzle, 'a7a8q')).toEqual({
      correct: true,
      isAlternative: false,
    });
    expect(PuzzleGenerationService.validateMoveAttempt(promoPuzzle, 'a7a8r')).toEqual({
      correct: true,
      isAlternative: true,
    });
    expect(PuzzleGenerationService.validateMoveAttempt(promoPuzzle, 'a7a8n')).toEqual({
      correct: false,
      isAlternative: false,
    });
  });
});
