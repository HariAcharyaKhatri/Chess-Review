import { describe, it, expect } from 'vitest';
import { AccuracyService } from '../src/chess/accuracy';
import { PositionService } from '../src/chess/positionService';

describe('AccuracyService', () => {
  it('converts centipawns to win probability monotonically', () => {
    const probNeg500 = AccuracyService.centipawnsToWinProb(-500);
    const probZero = AccuracyService.centipawnsToWinProb(0);
    const probPos500 = AccuracyService.centipawnsToWinProb(500);

    expect(probZero).toBeCloseTo(50, 1);
    expect(probNeg500).toBeLessThan(probZero);
    expect(probPos500).toBeGreaterThan(probZero);
    expect(probPos500).toBeLessThanOrEqual(100);
    expect(probNeg500).toBeGreaterThanOrEqual(0);
  });

  it('handles mate scores gracefully', () => {
    const whiteMateIn1 = AccuracyService.scoreToCentipawns({ type: 'mate', value: 1 });
    const blackMateIn1 = AccuracyService.scoreToCentipawns({ type: 'mate', value: -1 });

    expect(whiteMateIn1).toBeGreaterThanOrEqual(1000);
    expect(blackMateIn1).toBeLessThanOrEqual(-1000);
  });

  it('calculates move accuracy bounded between 0 and 100', () => {
    // Zero win probability drop -> 100% accuracy
    const perfectAcc = AccuracyService.calculateMoveAccuracy(70, 70);
    expect(perfectAcc).toBe(100);

    // Minor loss
    const minorLossAcc = AccuracyService.calculateMoveAccuracy(60, 56);
    expect(minorLossAcc).toBeGreaterThan(80);
    expect(minorLossAcc).toBeLessThanOrEqual(100);

    // Severe blunder
    const blunderAcc = AccuracyService.calculateMoveAccuracy(85, 10);
    expect(blunderAcc).toBeLessThan(20);
    expect(blunderAcc).toBeGreaterThanOrEqual(0);
  });

  it('calculates player centipawn loss from correct perspective', () => {
    // White move: position was +100 cp, after move it became +50 cp -> CPL = 50
    const whiteCpl = AccuracyService.calculateCentipawnLoss(
      { type: 'cp', value: 100 },
      { type: 'cp', value: 50 },
      'w'
    );
    expect(whiteCpl).toBe(50);

    // Black move: position was -100 cp (White perspective), after move it became 0 -> CPL = 100 for Black
    const blackCpl = AccuracyService.calculateCentipawnLoss(
      { type: 'cp', value: -100 },
      { type: 'cp', value: 0 },
      'b'
    );
    expect(blackCpl).toBe(100);
  });

  it('aggregates accuracies and ACPL properly', () => {
    const res = AccuracyService.calculateAggregateMetrics([100, 90, 80], [0, 20, 40]);
    expect(res.accuracy).toBe(90);
    expect(res.acpl).toBe(20);
  });

  it('correctly models Grandmaster (Hikaru Nakamura) performance at 96-99% accuracy', () => {
    // A typical GM game consists of top engine moves, with minor variations and rare inaccuracies
    const gmAccuracies: Array<number | null> = [];
    const gmCpls: number[] = [];

    // 25 best / book moves
    for (let i = 0; i < 25; i++) {
      gmAccuracies.push(100);
      gmCpls.push(0);
    }
    // 4 excellent moves (deltaWinProb ~ 1%, CPL ~ 12)
    for (let i = 0; i < 4; i++) {
      const acc = AccuracyService.calculateMoveAccuracy(55, 54);
      gmAccuracies.push(acc);
      gmCpls.push(12);
    }
    // 1 minor inaccuracy (deltaWinProb ~ 5%, CPL ~ 45)
    const inacc = AccuracyService.calculateMoveAccuracy(55, 50);
    gmAccuracies.push(inacc);
    gmCpls.push(45);

    const metrics = AccuracyService.calculateAggregateMetrics(gmAccuracies, gmCpls);
    expect(metrics.accuracy).toBeGreaterThanOrEqual(96);
    expect(metrics.accuracy).toBeLessThanOrEqual(99.5);
    expect(metrics.acpl).toBeLessThan(10);
  });

  it('correctly reflects low accuracy in blunder-heavy games without artificial inflation', () => {
    const blunderAccuracies: Array<number | null> = [];
    const blunderCpls: number[] = [];

    // 2 opening moves
    for (let i = 0; i < 2; i++) {
      blunderAccuracies.push(100);
      blunderCpls.push(0);
    }
    // 5 mistakes (delta ~15%)
    for (let i = 0; i < 5; i++) {
      blunderAccuracies.push(AccuracyService.calculateMoveAccuracy(50, 35));
      blunderCpls.push(150);
    }
    // 8 blunders (delta ~35% - 50%)
    for (let i = 0; i < 8; i++) {
      blunderAccuracies.push(AccuracyService.calculateMoveAccuracy(50, 10));
      blunderCpls.push(400);
    }

    const metrics = AccuracyService.calculateAggregateMetrics(blunderAccuracies, blunderCpls);
    // Real blunder game should be low (~30-40%), not inflated
    expect(metrics.accuracy).toBeLessThan(45);
    expect(metrics.accuracy).toBeGreaterThan(20);
    expect(metrics.acpl).toBeGreaterThan(150);
  });

  it('correctly models 800 Elo performance in the realistic 65-80% range instead of inflated 90%+', () => {
    const elo800Accuracies: Array<number | null> = [];
    const elo800Cpls: number[] = [];

    // 4 sound opening / best moves
    for (let i = 0; i < 4; i++) {
      elo800Accuracies.push(100);
      elo800Cpls.push(0);
    }
    // 6 good playable moves (loss ~25 cp)
    for (let i = 0; i < 6; i++) {
      elo800Accuracies.push(AccuracyService.calculateMoveAccuracy(52, 50, 25));
      elo800Cpls.push(25);
    }
    // 4 minor inaccuracies (loss ~50 cp)
    for (let i = 0; i < 4; i++) {
      elo800Accuracies.push(AccuracyService.calculateMoveAccuracy(50, 46, 50));
      elo800Cpls.push(50);
    }
    // 3 mistakes (loss ~130 cp)
    for (let i = 0; i < 3; i++) {
      elo800Accuracies.push(AccuracyService.calculateMoveAccuracy(50, 38, 130));
      elo800Cpls.push(130);
    }
    // 3 blunders (loss ~300 cp)
    for (let i = 0; i < 3; i++) {
      elo800Accuracies.push(AccuracyService.calculateMoveAccuracy(50, 25, 300));
      elo800Cpls.push(300);
    }

    const metrics = AccuracyService.calculateAggregateMetrics(elo800Accuracies, elo800Cpls);
    // Typical 800-Elo game should be in the ~68-76% range, NEVER 90%+
    expect(metrics.accuracy).toBeGreaterThanOrEqual(65);
    expect(metrics.accuracy).toBeLessThanOrEqual(80);
    expect(metrics.acpl).toBeGreaterThanOrEqual(50);
    expect(metrics.acpl).toBeLessThanOrEqual(120);
  });

  it('maintains strict mathematical symmetry between White and Black win probabilities', () => {
    const whiteAdvScore = { type: 'cp' as const, value: 200 };
    const blackAdvScore = { type: 'cp' as const, value: -200 };

    const whiteWinProbWhenWhiteAhead = AccuracyService.getPlayerWinProbability(whiteAdvScore, 'w');
    const blackWinProbWhenWhiteAhead = AccuracyService.getPlayerWinProbability(whiteAdvScore, 'b');

    const whiteWinProbWhenBlackAhead = AccuracyService.getPlayerWinProbability(blackAdvScore, 'w');
    const blackWinProbWhenBlackAhead = AccuracyService.getPlayerWinProbability(blackAdvScore, 'b');

    expect(whiteWinProbWhenWhiteAhead + blackWinProbWhenWhiteAhead).toBeCloseTo(100, 5);
    expect(whiteWinProbWhenBlackAhead + blackWinProbWhenBlackAhead).toBeCloseTo(100, 5);
    expect(whiteWinProbWhenWhiteAhead).toBeCloseTo(blackWinProbWhenBlackAhead, 5);
    expect(blackWinProbWhenWhiteAhead).toBeCloseTo(whiteWinProbWhenBlackAhead, 5);
  });

  it('correctly distinguishes board-wide forced moves from single piece move counts', () => {
    // Starting position: 20 legal moves across the board -> NOT forced
    expect(
      PositionService.isForcedMove('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1')
    ).toBe(false);

    // Position with strictly 1 legal move across the whole board (Kxb7)
    const forcedFen = 'K1r5/1r6/8/8/8/8/8/7k w - - 0 1';
    const legalMoves = PositionService.getAllLegalMoves(forcedFen);
    expect(legalMoves.length).toBe(1);
    expect(PositionService.isForcedMove(forcedFen)).toBe(true);
  });

  it('calculates realistic performance ratings across skill tiers', () => {
    // Grandmaster level (98.5% accuracy, 7 ACPL)
    const gmPerf = AccuracyService.calculatePerformanceRating(98.5, 7);
    expect(gmPerf).toBeGreaterThanOrEqual(2600);

    // Master level (92% accuracy, 25 ACPL)
    const masterPerf = AccuracyService.calculatePerformanceRating(92, 25);
    expect(masterPerf).toBeGreaterThanOrEqual(2100);
    expect(masterPerf).toBeLessThan(2600);

    // Intermediate level (78% accuracy, 65 ACPL)
    const intermediatePerf = AccuracyService.calculatePerformanceRating(78, 65);
    expect(intermediatePerf).toBeGreaterThanOrEqual(1400);
    expect(intermediatePerf).toBeLessThan(1800);

    // Beginner level (60% accuracy, 120 ACPL)
    const beginnerPerf = AccuracyService.calculatePerformanceRating(60, 120);
    expect(beginnerPerf).toBeGreaterThanOrEqual(800);
    expect(beginnerPerf).toBeLessThan(1200);
  });

  it('uses the board material and FEN move number for a custom starting position', () => {
    const pawnEndgame = '4k3/8/8/8/8/8/4P3/4K3 b - - 0 42';
    const unnumberedPawnEndgame = pawnEndgame.replace(/42$/, '1');
    expect(PositionService.getGamePhase(pawnEndgame, 1)).toBe('endgame');
    expect(PositionService.getGamePhase(unnumberedPawnEndgame, 1)).toBe('endgame');

    const densePosition = 'r1bq1rk1/ppp2ppp/2np1n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQ1RK1 w - - 0 17';
    expect(PositionService.getGamePhase(densePosition, 1)).toBe('middlegame');
  });

  it('correctly classifies game phases and generates annotated PGN', () => {
    const startFen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
    expect(PositionService.getGamePhase(startFen, 4)).toBe('opening');

    // Late endgame FEN (only kings and 1 pawn each)
    const endgameFen = '4k3/8/8/4p3/4P3/8/8/4K3 w - - 0 45';
    expect(PositionService.getGamePhase(endgameFen, 45)).toBe('endgame');

    const sampleGame = {
      id: 'g-test',
      platform: 'chesscom' as const,
      white: 'Magnus',
      black: 'Hikaru',
      result: '1-0' as const,
      date: '2024.01.01',
      timeClass: 'blitz' as const,
      pgn: '1. e4 e5 1-0',
      plyCount: 2,
    };

    const sampleResult = {
      gameId: 'g-test',
      analyzedAt: '2024-01-01T00:00:00Z',
      engineVersion: 'Stockfish 16.1',
      targetDepth: 12,
      whiteAccuracy: 95,
      blackAccuracy: 90,
      whiteAcpl: 15,
      blackAcpl: 25,
      totalPlies: 2,
      whiteClassifications: { brilliant: 0, great: 0, best: 1, excellent: 0, good: 0, book: 0, inaccuracy: 0, mistake: 0, forced: 0, missed_win: 0, blunder: 0 },
      blackClassifications: { brilliant: 0, great: 0, best: 0, excellent: 1, good: 0, book: 0, inaccuracy: 0, mistake: 0, forced: 0, missed_win: 0, blunder: 0 },
      moves: [
        {
          ply: 1,
          turn: 'w' as const,
          san: 'e4',
          uci: 'e2e4',
          fenBefore: startFen,
          fenAfter: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1',
          evalBefore: { depth: 12, bestMove: 'e2e4', score: { type: 'cp' as const, value: 20 }, pv: ['e2e4'] },
          evalAfter: { depth: 12, bestMove: 'e7e5', score: { type: 'cp' as const, value: 25 }, pv: ['e7e5'] },
          bestMove: 'e2e4',
          bestMoveSan: 'e4',
          centipawnLoss: 0,
          winProbabilityBefore: 52,
          winProbabilityAfter: 53,
          accuracy: 100,
          classification: 'best' as const,
          commentary: 'Best move.',
          phase: 'opening' as const,
        },
      ],
    };

    const pgn = PositionService.generateAnnotatedPgn(sampleGame, sampleResult);
    expect(pgn).toContain('[White "Magnus"]');
    expect(pgn).toContain('[Black "Hikaru"]');
    expect(pgn).toContain('1. e4');
    expect(pgn).toContain('[%eval +0.25]');
  });

  it('calibrates high-precision GM games (e.g. Gukesh vs Sindarov) at ~94-97% despite minor engine depth variance', () => {
    const accuracies: Array<number | null> = [];
    const cpls: number[] = [];

    // 10 book/best moves (0 cp loss)
    for (let i = 0; i < 10; i++) {
      accuracies.push(100);
      cpls.push(0);
    }
    // 14 near-top moves with 10-18 cp WASM depth variance (~1.2% win prob delta)
    for (let i = 0; i < 14; i++) {
      const wpBefore = AccuracyService.getPlayerWinProbability({ type: 'cp', value: 25 }, 'w');
      const wpAfter = AccuracyService.getPlayerWinProbability({ type: 'cp', value: 10 }, 'w');
      accuracies.push(AccuracyService.calculateMoveAccuracy(wpBefore, wpAfter, 15));
      cpls.push(15);
    }
    // 4 solid GM positional alternatives (25 cp, ~2.3% delta)
    for (let i = 0; i < 4; i++) {
      const wpBefore = AccuracyService.getPlayerWinProbability({ type: 'cp', value: 30 }, 'w');
      const wpAfter = AccuracyService.getPlayerWinProbability({ type: 'cp', value: 5 }, 'w');
      accuracies.push(AccuracyService.calculateMoveAccuracy(wpBefore, wpAfter, 25));
      cpls.push(25);
    }
    // 2 minor inaccuracies (50 cp, ~4.5% delta)
    for (let i = 0; i < 2; i++) {
      const wpBefore = AccuracyService.getPlayerWinProbability({ type: 'cp', value: 40 }, 'w');
      const wpAfter = AccuracyService.getPlayerWinProbability({ type: 'cp', value: -10 }, 'w');
      accuracies.push(AccuracyService.calculateMoveAccuracy(wpBefore, wpAfter, 50));
      cpls.push(50);
    }

    const metrics = AccuracyService.calculateAggregateMetrics(accuracies, cpls);
    expect(metrics.accuracy).toBeGreaterThanOrEqual(93.5);
    expect(metrics.accuracy).toBeLessThanOrEqual(98.5);
  });

  it('converts UCI PV sequences to SAN and detects tactical sacrifices', () => {
    const startFen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
    const sanPv = PositionService.pvUciToSan(startFen, ['e2e4', 'e7e5', 'g1f3', 'b8c6']);
    expect(sanPv).toEqual(['e4', 'e5', 'Nf3', 'Nc6']);

    // Bishop sacrifice Bxh7+ into defended h7 square
    const greekGiftBefore = 'r1bq1rk1/ppp2ppp/2n1pn2/3p4/3P4/2NBPN2/PPP2PPP/R1BQK2R w KQ - 0 8';
    const greekGiftAfter = PositionService.applyMove(greekGiftBefore, 'd3h7')!;
    expect(PositionService.isMaterialSacrifice(greekGiftBefore, greekGiftAfter, 'd3h7')).toBe(true);
  });

  it('computes captured pieces and net material balance accurately', () => {
    // White is up a rook (Black missing rook on a8)
    const fen = '1nbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQk - 0 1';
    const balance = PositionService.getMaterialBalance(fen);
    expect(balance.whiteAdvantage).toBe(5);
    expect(balance.blackAdvantage).toBe(0);
    expect(balance.capturedByWhite).toEqual(['r']);
    expect(balance.capturedByBlack).toEqual([]);
  });

  it('returns null (unavailable) for invalid/non-finite evaluations and empty samples instead of 100% or 0%', () => {
    expect(AccuracyService.calculateMoveAccuracy(NaN, 50, 0)).toBeNull();
    expect(AccuracyService.calculateMoveAccuracy(80, Infinity, 0)).toBeNull();
    expect(AccuracyService.calculateMoveAccuracy(80, 75, NaN)).toBeNull();
    expect(AccuracyService.calculateMoveAccuracy(90, 0, 2000)).toBeGreaterThanOrEqual(0);
    expect(AccuracyService.calculateMoveAccuracy(50, 90, 0)).toBeLessThanOrEqual(100);
    expect(AccuracyService.isValidScore({ type: 'cp', value: 35 })).toBe(true);
    expect(AccuracyService.isValidScore({ type: 'cp', value: NaN })).toBe(false);
    expect(AccuracyService.isValidScore(null)).toBe(false);

    const emptyMetrics = AccuracyService.calculateAggregateMetrics([], []);
    expect(emptyMetrics.accuracy).toBeNull();
    expect(emptyMetrics.acpl).toBeNull();

    const allNullMetrics = AccuracyService.calculateAggregateMetrics([null, undefined, NaN], [null]);
    expect(allNullMetrics.accuracy).toBeNull();
    expect(allNullMetrics.acpl).toBeNull();

    expect(AccuracyService.calculatePerformanceRating(null, 20)).toBeNull();
    expect(AccuracyService.calculatePerformanceRating(90, null)).toBeNull();

    const filteredMetrics = AccuracyService.calculateAggregateMetrics([100, NaN, null, 80], [0, Infinity, 20]);
    expect(filteredMetrics.accuracy).toBe(90);
    expect(filteredMetrics.acpl).toBe(10);
  });

  it('computes White and Black accuracy independently so blunders by one player do not penalize the other', () => {
    const whiteAccs = [100, 100, AccuracyService.calculateMoveAccuracy(80, 10, 500)]; // 1 massive White blunder
    const whiteCpls = [0, 0, 500];
    const blackAccs = [100, 100, 100]; // Black played all best moves
    const blackCpls = [0, 0, 0];

    const whiteMetrics = AccuracyService.calculateAggregateMetrics(whiteAccs, whiteCpls);
    const blackMetrics = AccuracyService.calculateAggregateMetrics(blackAccs, blackCpls);

    expect(whiteMetrics.accuracy).toBeLessThan(75);
    expect(blackMetrics.accuracy).toBe(100);
    expect(blackMetrics.acpl).toBe(0);
  });

  it('assigns every move to strictly one phase without double-counting into middlegame (CR-04)', () => {
    const mkMove = (ply: number, isEndgame: boolean): any => ({
      ply,
      turn: ply % 2 === 1 ? 'w' : 'b',
      accuracy: 90,
      centipawnLoss: 10,
      phase: isEndgame ? 'endgame' : 'opening',
      fenBefore: isEndgame
        ? '4k3/8/8/8/8/8/4P3/4K3 w - - 0 1' // <= 10 non-king pieces (endgame)
        : 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3', // middlegame/opening piece count
    });

    // Only opening (ply <= 20) and endgame (low piece count), 0 true middlegame moves
    const moves = [mkMove(1, false), mkMove(2, false), mkMove(21, true), mkMove(22, true)];
    const phases = AccuracyService.calculatePhaseMetrics(moves);
    expect(phases.opening.plies).toBe(2);
    expect(phases.middlegame.plies).toBe(0);
    expect(phases.endgame.plies).toBe(2);
    expect(phases.opening.plies + phases.middlegame.plies + phases.endgame.plies).toBe(moves.length);
  });

  it('returns null accuracies for empty/unevaluated phases instead of 0% or 100%', () => {
    const phases = AccuracyService.calculatePhaseMetrics([]);
    expect(phases.opening.whiteAccuracy).toBeNull();
    expect(phases.opening.blackAccuracy).toBeNull();
    expect(phases.middlegame.whiteAccuracy).toBeNull();
    expect(phases.endgame.blackAccuracy).toBeNull();
  });

  it('validates mate evaluations, Black perspective, custom tolerances, and performance Elo', () => {
    // Mate-in-2 -> Mate-in-1 for White is an improvement (CPL = 0, accuracy = 100)
    const mate2 = { type: 'mate' as const, value: 2 };
    const mate1 = { type: 'mate' as const, value: 1 };
    expect(AccuracyService.calculateCentipawnLoss(mate2, mate1, 'w')).toBe(0);
    expect(
      AccuracyService.calculateMoveAccuracy(
        AccuracyService.getPlayerWinProbability(mate2, 'w'),
        AccuracyService.getPlayerWinProbability(mate1, 'w'),
        0
      )
    ).toBe(100);

    // Missing forced mate (mate-in-2 -> +100 cp) produces high CPL and low accuracy
    const cp100 = { type: 'cp' as const, value: 100 };
    const missMateCpl = AccuracyService.calculateCentipawnLoss(mate2, cp100, 'w');
    expect(missMateCpl).toBeGreaterThanOrEqual(2000);
    const missMateAcc = AccuracyService.calculateMoveAccuracy(
      AccuracyService.getPlayerWinProbability(mate2, 'w'),
      AccuracyService.getPlayerWinProbability(cp100, 'w'),
      missMateCpl
    );
    expect(missMateAcc).not.toBeNull();
    expect(missMateAcc!).toBeLessThan(20);

    // Black perspective: Black improves from +100 cp (White ahead) to -50 cp (Black ahead)
    expect(AccuracyService.calculateCentipawnLoss(cp100, { type: 'cp', value: -50 }, 'b')).toBe(0);

    // Custom tolerance band: deltaWinProb <= 0.65 && cpl <= 12 -> 100; above tolerance -> < 100
    expect(AccuracyService.calculateMoveAccuracy(50.6, 50.0, 12)).toBe(100);
    const aboveTol = AccuracyService.calculateMoveAccuracy(52.0, 50.0, 15);
    expect(aboveTol).not.toBeNull();
    expect(aboveTol!).toBeLessThan(100);

    // Performance Elo monotonicity & bounds
    const gmPerf = AccuracyService.calculatePerformanceRating(98.5, 8, 2700);
    const clubPerf = AccuracyService.calculatePerformanceRating(75, 45, 1400);
    expect(gmPerf).not.toBeNull();
    expect(clubPerf).not.toBeNull();
    expect(gmPerf!).toBeGreaterThan(clubPerf!);
    expect(gmPerf!).toBeLessThanOrEqual(2950);
    expect(clubPerf!).toBeGreaterThanOrEqual(400);
  });

  it('handles mate-in-0 scores and legacy saved analysis shapes safely', () => {
    expect(AccuracyService.scoreToCentipawns({ type: 'mate', value: 0 })).toBe(2500);
    expect(AccuracyService.scoreToCentipawns({ type: 'mate', value: -0 })).toBe(-2500);
    expect(AccuracyService.getPlayerWinProbability({ type: 'mate', value: 0 }, 'w')).toBeGreaterThan(99);
    expect(AccuracyService.getPlayerWinProbability({ type: 'mate', value: -0 }, 'b')).toBeGreaterThan(99);

    // Legacy saved MoveAnalysis missing optional phase or isEvaluated fields
    const legacyMoves: any[] = [
      { ply: 1, turn: 'w', accuracy: 95, centipawnLoss: 5 },
      { ply: 2, turn: 'b', accuracy: 88, centipawnLoss: 15 },
    ];
    const phases = AccuracyService.calculatePhaseMetrics(legacyMoves);
    expect(phases.opening.plies).toBe(2);
    expect(phases.opening.whiteAccuracy).toBe(95);
    expect(phases.opening.blackAccuracy).toBe(88);
    expect(phases.middlegame.whiteAccuracy).toBeNull();
  });
});
