import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { PgnParser } from '../src/chess/pgnParser';
import { PositionService } from '../src/chess/positionService';
import { formatMoveLabel, getMoveDisplayMeta } from '../src/chess/fenUtils';
import { MoveList } from '../src/components/MoveList/MoveList';
import { storageService } from '../src/storage/indexedDb';
import { GameAnalysisResult, GameMetadata } from '../src/types/chess';

describe('Phase 9.5 — CR-959 TimeControl, CR-965 Headers, CR-966 Custom PGN Round-Trip, CR-968 Move Numbering', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    cleanup();
  });

  it('CR-959: Accurately classifies multi-stage, single-stage, reversed legacy, and unknown time controls without blitz fallback', () => {
    // Valid multi-stage classical
    const multi = PgnParser.parseTimeControlDetails('40/7200:1800+30');
    expect(multi.timeClass).toBe('classical');
    expect(multi.display).toContain('Classical');
    expect(multi.description).toContain('40 moves in 120 min');

    // Legacy reversed seconds/moves notation e.g. 7200/40:1800+30 must NOT misclassify as blitz
    const reversed = PgnParser.parseTimeControlDetails('7200/40:1800+30');
    expect(reversed.timeClass).toBe('classical');
    expect(reversed.display).toContain('Classical');
    expect(reversed.description).toContain('40 moves in 120 min');
    expect(reversed.description).toMatch(/normalized from legacy seconds\/moves/i);

    // Single-stage moves/seconds
    const singleStage = PgnParser.parseTimeControlDetails('40/7200');
    expect(singleStage.timeClass).toBe('classical');
    expect(singleStage.description).toContain('40 moves in 120 min');

    // Missing / '?' / '-' must never become blitz (even with non-blitz event name)
    expect(PgnParser.parseTimeControlDetails('?', 'Friendly Club Match').timeClass).toBe('unknown');
    expect(PgnParser.parseTimeControlDetails('-', 'Training').timeClass).toBe('unknown');
    expect(PgnParser.parseTimeControlDetails('-', 'Training').display).toContain('Untimed');

    // Explicit numeric time control wins over misleading event string
    expect(PgnParser.parseTimeControlDetails('5400+30', 'Blitz Warmup Event').timeClass).toBe('classical');
    expect(PgnParser.parseTimeControlDetails('60', 'World Championship Warmup').timeClass).toBe('bullet');
  });

  it('CR-959: Preserves Chess.com/Lichess authoritative timeClass during applyLibraryMetadataRepair & skips corrupt PGN safely', async () => {
    const chessComGame: GameMetadata = {
      id: 'cc_1',
      platform: 'chesscom',
      white: 'UserA',
      black: 'UserB',
      result: '1-0',
      date: '2026.12.10',
      endTime: 1796800000000,
      timeClass: 'blitz',
      timeControl: '180+2',
      timeControlDisplay: 'Blitz — 3+2',
      pgn: '[Event "Classical Warmup"]\n[White "UserA"]\n[Black "UserB"]\n[Result "1-0"]\n[TimeControl "?"]\n\n1. e4 e5 1-0',
      plyCount: 2,
    };
    const corruptPgnGame: GameMetadata = {
      id: 'bad_1',
      platform: 'pgn_upload',
      white: 'ErrW',
      black: 'ErrB',
      result: '*',
      date: '2026.12.10',
      timeClass: 'unknown',
      pgn: '[FEN "8/8/8/8/8/8/4k3/4K3 w - - 0 1"]\n\n*',
      plyCount: 0,
    };
    const brokenClassGame: GameMetadata = {
      id: 'repair_1',
      platform: 'pgn_upload',
      white: 'Gukesh',
      black: 'Sindarov',
      result: '1/2-1/2',
      date: '2026.12.12',
      round: undefined,
      timeClass: 'blitz', // stale wrong tag from old parser
      timeControl: '40/7200:1800+30',
      pgn: '[Event "WCC"]\n[Round "12"]\n[White "Gukesh"]\n[Black "Sindarov"]\n[Result "1/2-1/2"]\n[TimeControl "40/7200:1800+30"]\n\n1. e4 e5 1/2-1/2',
      plyCount: 2,
    };

    const saved = new Map<string, GameMetadata>([
      [chessComGame.id, chessComGame],
      [corruptPgnGame.id, corruptPgnGame],
      [brokenClassGame.id, brokenClassGame],
    ]);
    vi.spyOn(storageService, 'getAllGames').mockImplementation(async () => Array.from(saved.values()));
    vi.spyOn(storageService, 'saveGame').mockImplementation(async (g) => {
      saved.set(g.id, g);
    });

    const repair = await storageService.applyLibraryMetadataRepair();
    const updatedIds = Array.from(saved.values())
      .filter((g) => Boolean(g.updatedAt))
      .map((g) => g.id);
    expect(updatedIds).toEqual(['repair_1']);
    expect(repair.repairedCount).toBe(1);
    expect(saved.size).toBe(3); // no duplicates created
    expect(saved.get('repair_1')?.timeClass).toBe('classical');
    expect(saved.get('repair_1')?.round).toBe('12');
    expect(saved.get('cc_1')?.timeClass).toBe('blitz');
    expect(saved.get('cc_1')?.timeControlDisplay).toBe('Blitz — 3+2');
  });

  it('CR-965 & CR-966 & CR-968 Fixture G: Preserves headers, Round, TimeControl, [SetUp "1"], [FEN], fullmove 42+, and re-imports cleanly', () => {
    const fixtureGPgn = `[Event "Endgame Study"]
[Site "London"]
[Date "2026.12.15"]
[Round "7"]
[White "PlayerOne"]
[Black "PlayerTwo"]
[Result "1-0"]
[TimeControl "40/7200:1800+30"]
[SetUp "1"]
[FEN "4k3/8/8/8/8/8/4P3/4K3 w - - 0 42"]

42. e4 Kd7 43. Kf2 1-0`;

    const parsed = PgnParser.parseGame(fixtureGPgn, 'fixture_g');
    expect(parsed.metadata.round).toBe('7');
    expect(parsed.metadata.timeControl).toBe('40/7200:1800+30');
    expect(parsed.metadata.timeClass).toBe('classical');
    expect(parsed.metadata.initialFen).toBe('4k3/8/8/8/8/8/4P3/4K3 w - - 0 42');
    expect(parsed.moves.length).toBe(3);
    expect(parsed.moves[0].fenBefore).toBe('4k3/8/8/8/8/8/4P3/4K3 w - - 0 42');

    const analysis: GameAnalysisResult = {
      gameId: parsed.metadata.id,
      analyzedAt: '2026-12-16T10:00:00Z',
      engineVersion: 'Stockfish 19 NNUE',
      targetDepth: 12,
      whiteAccuracy: 94.5,
      blackAccuracy: 88.2,
      whiteAcpl: 12,
      blackAcpl: 24,
      totalPlies: 3,
      whiteClassifications: {
        brilliant: 0, great: 0, best: 2, excellent: 0, good: 0, book: 0,
        inaccuracy: 0, mistake: 0, blunder: 0, missed_win: 0, forced: 0, unevaluated: 0,
      },
      blackClassifications: {
        brilliant: 0, great: 0, best: 0, excellent: 0, good: 1, book: 0,
        inaccuracy: 0, mistake: 0, blunder: 0, missed_win: 0, forced: 0, unevaluated: 0,
      },
      moves: parsed.moves.map((m, idx) => ({
        ...m,
        evalBefore: { depth: 12, bestMove: m.uci, score: { type: 'cp', value: 80 }, pv: [m.uci] },
        evalAfter: { depth: 12, bestMove: '', score: { type: 'cp', value: 85 }, pv: [] },
        bestMove: m.uci,
        bestMoveSan: m.san,
        centipawnLoss: idx === 1 ? 18 : 0,
        winProbabilityBefore: 60,
        winProbabilityAfter: 60,
        accuracy: idx === 1 ? 88.2 : 100,
        isEvaluated: true,
        classification: idx === 1 ? 'good' : 'best',
        commentary: 'Calculated {endgame} nuance.',
        phase: 'endgame',
      })),
    };

    const annotated = PositionService.generateAnnotatedPgn(parsed.metadata, analysis);

    // Header & custom FEN round-trip checks (CR-965, CR-966)
    expect(annotated).toContain('[Round "7"]');
    expect(annotated).toContain('[TimeControl "40/7200:1800+30"]');
    expect(annotated).toContain('[SetUp "1"]');
    expect(annotated).toContain('[FEN "4k3/8/8/8/8/8/4P3/4K3 w - - 0 42"]');
    // Move numbering starts at 42, NOT 1 (CR-968)
    expect(annotated).toContain('42. e4');
    expect(annotated).toContain('42... Kd7');
    expect(annotated).toContain('43. Kf2');
    expect(annotated).not.toMatch(/\b1\.\s*e4/);
    // Curly braces in comments sanitized cleanly so PGN syntax remains valid
    expect(annotated).toContain('(endgame)');

    // Re-importing annotated PGN must parse accurately without failure or corruption
    const reimported = PgnParser.parseGame(annotated);
    expect(reimported.metadata.round).toBe('7');
    expect(reimported.metadata.timeControl).toBe('40/7200:1800+30');
    expect(reimported.metadata.initialFen).toBe('4k3/8/8/8/8/8/4P3/4K3 w - - 0 42');
    expect(reimported.moves.map((m) => m.san)).toEqual(['e4', 'Kd7', 'Kf2']);
    expect(reimported.moves[0].fenBefore).toBe('4k3/8/8/8/8/8/4P3/4K3 w - - 0 42');

    // Black-to-move custom start round-trip check
    const blackStartPgn = `[Event "Black First"]
[Round "3"]
[White "BFirstW"]
[Black "BFirstB"]
[Result "*"]
[SetUp "1"]
[FEN "4k3/8/8/8/4P3/8/8/4K3 b - - 0 27"]

27... Ke7 28. Kf2 *`;
    const parsedB = PgnParser.parseGame(blackStartPgn, 'black_first');
    const annotatedB = PositionService.generateAnnotatedPgn(parsedB.metadata, {
      ...analysis,
      moves: parsedB.moves.map((m) => ({
        ...m,
        evalBefore: { depth: 12, bestMove: m.uci, score: { type: 'cp', value: 0 }, pv: [m.uci] },
        evalAfter: { depth: 12, bestMove: '', score: { type: 'cp', value: 0 }, pv: [] },
        bestMove: m.uci,
        bestMoveSan: m.san,
        centipawnLoss: 0,
        winProbabilityBefore: 50,
        winProbabilityAfter: 50,
        accuracy: 100,
        isEvaluated: true,
        classification: 'best',
        commentary: 'Optimal.',
        phase: 'endgame',
      })),
    });
    expect(annotatedB).toContain('27... Ke7');
    expect(annotatedB).toContain('28. Kf2');
    const reimportedB = PgnParser.parseGame(annotatedB);
    expect(reimportedB.moves.map((m) => m.san)).toEqual(['Ke7', 'Kf2']);
  });

  it('CR-968: MoveList component renders move 42 and 43 rather than move 1 and 2 for Fixture G', () => {
    const fixtureGPgn = `[Event "Endgame Study"]
[White "PlayerOne"]
[Black "PlayerTwo"]
[Result "1-0"]
[SetUp "1"]
[FEN "4k3/8/8/8/8/8/4P3/4K3 w - - 0 42"]

42. e4 Kd7 43. Kf2 1-0`;
    const parsed = PgnParser.parseGame(fixtureGPgn, 'fixture_g_ui');
    const moves = parsed.moves.map((m) => ({
      ...m,
      evalBefore: { depth: 12, bestMove: m.uci, score: { type: 'cp' as const, value: 40 }, pv: [m.uci] },
      evalAfter: { depth: 12, bestMove: '', score: { type: 'cp' as const, value: 40 }, pv: [] },
      bestMove: m.uci,
      bestMoveSan: m.san,
      centipawnLoss: 0,
      winProbabilityBefore: 55,
      winProbabilityAfter: 55,
      accuracy: 100,
      isEvaluated: true,
      classification: 'best' as const,
      commentary: 'Good endgame move.',
      phase: 'endgame' as const,
    }));

    expect(formatMoveLabel(1, 'e4', parsed.metadata.initialFen)).toBe('42. e4');
    expect(getMoveDisplayMeta(2, parsed.metadata.initialFen).moveNumber).toBe(42);
    expect(getMoveDisplayMeta(3, parsed.metadata.initialFen).moveNumber).toBe(43);

    render(
      <MoveList
        moves={moves}
        currentPly={1}
        initialFen={parsed.metadata.initialFen}
        onSelectPly={() => {}}
      />
    );

    expect(screen.getByText('42.')).toBeInTheDocument();
    expect(screen.getByText('43.')).toBeInTheDocument();
    expect(screen.queryByText('1.')).not.toBeInTheDocument();
    expect(screen.queryByText('2.')).not.toBeInTheDocument();
  });
});
