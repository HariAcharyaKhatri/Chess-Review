import { describe, it, expect } from 'vitest';
import { ThreatAnalysisService } from '../src/services/threatAnalysisService';
import { TacticalDetectionService } from '../src/services/tacticalDetectionService';
import { CoachService } from '../src/services/coachService';
import { MoveAnalysis } from '../src/types/chess';

describe('Phase 9.5 — CR-957 Side-to-Move Threat Perspective & Scholar/Back-Rank Distinction', () => {
  it('CR-957 Fixture B (3...Nf6): identifies White immediate Qxf7# mate rather than misleading Opponent threatens Nxh5', () => {
    // Position after 1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 — White is to move with 4. Qxf7#
    const fenAfterNf6 = 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4';
    const fenAfterQxf7 = 'r1bqkb1r/pppp1Qpp/2n2n2/4p3/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 0 4';

    const threats = ThreatAnalysisService.analyzeThreats(fenAfterNf6);
    expect(threats.sideToMove).toBe('w');
    expect(threats.hasSideToMoveImmediateMate).toBe(true);
    expect(threats.summary).toMatch(/White can immediately play Qxf7#.*checkmate/i);
    expect(threats.summary).not.toMatch(/Opponent threatens Nxh5/i);
    expect(threats.threats[0]?.san).toBe('Qxf7#');
    expect(threats.threats[0]?.threateningSide).toBe('w');

    // CoachService explaining Black's blunder 3...Nf6 must state White delivers Qxf7#, not opponent Nxh5
    const blunderMove: MoveAnalysis = {
      ply: 6,
      turn: 'b',
      san: 'Nf6',
      uci: 'g8f6',
      fenBefore: 'r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 3 3',
      fenAfter: fenAfterNf6,
      evalBefore: { depth: 12, bestMove: 'g7g6', score: { type: 'cp', value: 45 }, pv: ['g7g6'] },
      evalAfter: { depth: 12, bestMove: 'h5f7', score: { type: 'mate', value: 1 }, pv: ['h5f7'] },
      bestMove: 'g7g6',
      bestMoveSan: 'g6',
      centipawnLoss: 900,
      winProbabilityBefore: 48,
      winProbabilityAfter: 0,
      accuracy: 0,
      isEvaluated: true,
      classification: 'blunder',
      commentary: 'Blunders mate in one.',
      phase: 'opening',
    };

    const coach = CoachService.explainMove(blunderMove, 'intermediate');
    expect(coach.whyGoodOrBad).toMatch(/White to play immediate checkmate \(Qxf7#\)/i);
    expect(coach.whyGoodOrBad).not.toContain('Nxh5');

    // Scholar's Mate 4. Qxf7# is a Queen-Bishop diagonal mate, NEVER Back-Rank Checkmate
    const matePatterns = TacticalDetectionService.detectPatternsForMove({
      fenBefore: fenAfterNf6,
      uciMove: 'h5f7',
      status: 'played',
    });
    expect(matePatterns.some((p) => p.label === 'Checkmate' && p.type === 'forced_mate')).toBe(true);
    expect(matePatterns.some((p) => p.type === 'back_rank_mate')).toBe(false);

    // After checkmate, no open threats remain
    expect(ThreatAnalysisService.analyzeThreats(fenAfterQxf7).summary).toBe('Game is already over.');
  });

  it('CR-957: Still detects genuine Back-Rank Checkmate and opponent immediate mates accurately', () => {
    const backRankFen = '6k1/5ppp/8/8/8/8/8/3R2K1 w - - 0 1';
    const br = TacticalDetectionService.detectPatternsForMove({
      fenBefore: backRankFen,
      uciMove: 'd1d8',
      status: 'played',
    });
    expect(br.some((p) => p.type === 'back_rank_mate' && p.label === 'Back-Rank Checkmate')).toBe(true);

    // Black to move before 3...Nf6, facing White's Qxf7# threat
    const beforeNf6Fen = 'r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 3 3';
    const oppThreat = ThreatAnalysisService.analyzeThreats(beforeNf6Fen);
    expect(oppThreat.hasImmediateMateThreat).toBe(true);
    expect(oppThreat.hasSideToMoveImmediateMate).toBe(false);
    expect(oppThreat.summary).toMatch(/White threatens immediate checkmate with Qxf7#/i);
  });
});
