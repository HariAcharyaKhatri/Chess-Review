import { describe, expect, it, vi } from 'vitest';
import { Chess } from 'chess.js';
import type { MoveAnalysis, GameAnalysisResult, GameMetadata, PositionEvaluation } from '../src/types/chess';
import { spokenMoves } from '../src/coach/speech';
import { PositionService } from '../src/chess/positionService';
import { facts } from '../src/coach/position';
import { principles } from '../src/coach/principles';
import { coachMove, engineLine } from '../src/coach/advice';
import { personalTraining, recentGames, roster } from '../src/coach/training';
import { SharedEvalCache } from '../src/analysis/sharedEvalCache';

function play(board: Chess, uci: string, ply = 1, best = uci): MoveAnalysis {
  const played = board.move(uci);
  const evaluation: PositionEvaluation = {
    bestMove: best,
    pv: [best],
    score: { type: 'cp', value: 0 },
    depth: 14,
  };
  return {
    fenBefore: played.before,
    fenAfter: played.after,
    ply,
    san: played.san,
    turn: played.color,
    uci,
    bestMove: best,
    bestMoveSan: best,
    winProbabilityBefore: 50,
    winProbabilityAfter: 50,
    accuracy: 90,
    commentary: '',
    evalBefore: evaluation,
    evalAfter: { ...evaluation, pv: [] },
    isEvaluated: true,
    phase: 'opening',
    centipawnLoss: best === uci ? 0 : 300,
    classification: best === uci ? 'best' : 'blunder',
  };
}
const result = (moves: MoveAnalysis[], gameId = 'game') => ({ moves, gameId }) as GameAnalysisResult;

describe('Acharya Hari • position evidence', () => {
  it('speaks moves, captures, castling and promotions without spelling out SAN', () => {
    expect(spokenMoves('Nf6 Qxf7#', 'en')).toBe('knight to F 6 queen takes F 7, checkmate');
    expect(spokenMoves('O-O-O Nf6 e8=Q+', 'hi')).toBe(
      'लंबी किलेबंदी घोड़ा एफ़ छह पर प्यादा ई आठ पर, प्रमोशन से वज़ीर, शह',
    );
  });
  it('has over 100 distinct bilingual, predicate-backed ideas', () => {
    expect(principles.length).toBeGreaterThan(100);
    for (const field of ['title', 'hi', 'en'] as const)
      expect(new Set(principles.map((r) => r[field])).size).toBe(principles.length);
    expect(principles.every((p) => /[अ-ह]/.test(p.hi) && p.en.length > 20)).toBe(true);
  });
  it.each([
    ['7k/8/8/8/3R4/3R4/8/1Q5K w - - 0 1', 'b1d1'],
    ['1q5k/8/3r4/3r4/8/8/8/7K b - - 0 42', 'b8d8'],
  ])('sees a queen behind both rooks for either colour %s', (fen, uci) => {
    const m = play(new Chess(fen), uci);
    expect(coachMove(result([m]), 1, 'en')?.title).toMatch(/Alekhine/);
    expect(coachMove(result([m]), 1, 'hi')?.text).toMatch(/वज़ीर/);
  });
  it('does not count a blocked line or label the queen leading the rooks as an error', () => {
    const m = play(new Chess('7k/8/8/8/3R4/3R4/3P4/1Q5K w - - 0 1'), 'b1d1');
    expect(facts(m, m.uci).gun).toBe(false);
    const q = play(new Chess('7k/8/8/1Q6/3R4/3R4/8/7K w - - 0 1'), 'b5d5');
    expect(coachMove(result([q]), 1, 'en')).toMatchObject({ title: 'Queen in front', bad: false });
  });
  it('identifies a queen reinforcing a single rook and rejects a pinned recapture', () => {
    const q = play(new Chess('7k/8/8/8/3R4/8/8/1Q5K w - - 0 1'), 'b1d1');
    expect(coachMove(result([q]), 1, 'en')?.title).toBe('Queen behind a rook');
    const pinned = play(new Chess('4k3/4p3/8/8/8/8/8/3QR2K w - - 0 1'), 'd1d6');
    expect(PositionService.isMaterialSacrifice(pinned.fenBefore, pinned.fenAfter, pinned.uci)).toBe(false);
    const loose = play(new Chess('4k3/4p3/8/8/8/8/8/3Q3K w - - 0 1'), 'd1d6');
    expect(PositionService.isMaterialSacrifice(loose.fenBefore, loose.fenAfter, loose.uci)).toBe(true);
  });
  it('recognizes doubling, and distinguishes development with tempo', () => {
    const rook = play(new Chess('7k/8/8/8/3R4/8/8/R6K w - - 0 1'), 'a1d1');
    expect(coachMove(result([rook]), 1, 'en')?.title).toContain('Double rooks');
    const b = new Chess();
    const moves = ['e2e4', 'd7d5', 'e4d5', 'd8d5', 'b1c3'].map((u, i) => play(b, u, i + 1));
    expect(coachMove(result(moves), 5, 'en')?.title).toBe('Develop with tempo · d5');
  });
  it('uses the legal reply, with mate ahead of material and correct sides', () => {
    const b = new Chess();
    const moves = ['e2e4', 'e7e5', 'f1c4', 'b8c6', 'd1h5', 'g8f6', 'h5f7'].map((u, i) =>
      play(b, u, i + 1, i === 5 ? 'g7g6' : u),
    );
    moves[5].evalAfter.pv = ['f6h5'];
    expect(coachMove(result(moves), 6, 'en')).toMatchObject({
      title: 'Mate in one',
      best: 'g6',
      bad: true,
      why: expect.stringContaining('queen on h5'),
      text: expect.stringContaining('Qxf7#'),
    });
    expect(coachMove(result(moves), 7, 'en')?.title).toBe('Checkmate');
  });
  it('praises a supported rook offer only after the actual capture and verified line', () => {
    const b = new Chess('r5k1/4Rppp/8/8/8/8/8/4R1K1 w - - 0 1');
    const m = play(b, 'e7e8'),
      take = play(b, 'a8e8', 2);
    m.evalAfter.score = { type: 'mate', value: 1 };
    m.evalAfter.pv = ['a8e8', 'e1e8'];
    expect(coachMove(result([m]), 1, 'en')?.title).not.toBe('Rook sacrifice');
    expect(coachMove(result([m, take]), 1, 'en')).toMatchObject({
      title: 'Rook sacrifice',
      text: expect.stringContaining('Rxe8#'),
    });
    m.evalAfter.score.value = -1;
    expect(coachMove(result([m, take]), 1, 'en')?.title).not.toBe('Rook sacrifice');
  });
  it('stops at the first illegal continuation and never guesses a move for missing analysis', () => {
    const m = play(new Chess(), 'a2a3', 1, 'e2e4');
    m.evalBefore.pv = ['e2e4', 'e7e5', 'e1e8', 'g1f3'];
    expect(engineLine(m).map((s) => s.san)).toEqual(['e4', 'e5']);
    m.isEvaluated = false;
    expect(coachMove(result([m]), 1, 'en')).toMatchObject({ bad: false, best: undefined, line: [] });
    m.fenAfter = new Chess().fen();
    expect(coachMove(result([m]), 1, 'en')).toBeNull();
  });
});

const player = { name: 'Hari', platform: 'chesscom' as const };
const games = Array.from(
  { length: 51 },
  (_, i) =>
    ({
      id: String(i),
      white: i % 2 ? 'hari' : 'Guest',
      black: i % 2 ? 'Guest' : 'Hari',
      platform: 'chesscom',
      timeClass: 'rapid',
      endTime: i + 1,
      plyCount: 2,
    }) as GameMetadata,
);
function analysed(g: GameMetadata) {
  const b = new Chess();
  const r = result([play(b, 'a2a3', 1, 'e2e4'), play(b, 'a7a6', 2)], g.id);
  const details = { sufficientData: true, rating: 1300 };
  return { ...r, whitePerformanceDetails: details, blackPerformanceDetails: details } as GameAnalysisResult;
}
const report = (games: GameMetadata[]) =>
  personalTraining({ games, player, results: games.map(analysed), lang: 'en' });
describe('Personal practice', () => {
  it('takes the latest 50 by identity and platform, never a substring or duplicate', () => {
    const other = { ...games[1], id: 'other', endTime: 800, white: 'Hari2' };
    const all = [...games, games[50], other, { ...games[50], platform: 'lichess' as const }];
    const list = recentGames(all, player);
    expect(list).toHaveLength(50);
    expect(list[0].id).toBe('50');
    expect(list.at(-1)?.id).toBe('1');
    expect(roster(all).some((g) => g.name === 'Hari2')).toBe(true);
  });
  it('counts the selected colour only and deduplicates repeated puzzles', () => {
    const summary = report(games);
    expect(summary).toMatchObject({ analysed: 50, decisions: 50, errors: 25, priority: 'opening' });
    expect(summary.puzzles.map((p) => p.id)).toEqual(['puz_49_1']);
    expect(report(games.slice(0, 2)).priority).toBeUndefined();
  });
  it('uses the latest recorded rating for that time control even before analysis', () => {
    const data = personalTraining({
      player,
      games: [{ ...games[0], blackElo: 1440, whiteElo: 2200 }],
      results: [],
      lang: 'hi',
    });
    expect(data).toMatchObject({ rating: 1440, analysed: 0, missing: ['0'] });
    expect(data.estimate).toBeUndefined();
  });
  it('requires 10 usable performance estimates from the same time control', () => {
    expect(report(games.slice(0, 2)).estimate).toBeUndefined();
    expect(report(games.slice(0, 9)).trend).toBeNull();
    expect(report([{ ...games[0], timeClass: 'blitz' }, ...games.slice(1, 10)]).estimate).toBeUndefined();
    expect(report(games.slice(0, 10)).estimate).toBe(1300);
  });
});

describe('Identical node-budget reuse', () => {
  const options = {
    engineId: 'sf19',
    fen: new Chess().fen(),
    depth: 15,
    depthPriority: true,
    nodeLimit: 2000,
    timeLimitMs: 0,
    multipv: 1,
  };
  const value = { depth: 11, nodes: 2012, score: { type: 'cp', value: 8 } } as PositionEvaluation;
  it('keeps achieved depth and rejects mismatched budgets, builds or repetition contexts', () => {
    const c = new SharedEvalCache();
    c.set(options, { ...value, nodes: 1500 });
    expect(c.get(options)).toBeUndefined();
    c.set(options, value);
    expect(c.get(options)?.depth).toBe(11);
    for (const key of [
      { depth: 16 },
      { multipv: 2 },
      { nodeLimit: 2200 },
      { engineBuild: 'new' },
      { hasRepetitionContext: true },
      { hasSearchMovesRestriction: true },
    ]) {
      expect(c.get({ ...options, ...key })).toBeUndefined();
    }
  });
  it('detaches an aborted waiter without interrupting the owner', async () => {
    const c = new SharedEvalCache(),
      ctrl = new AbortController();
    let finish!: (v: PositionEvaluation) => void;
    const owner = c.evaluate(
      options,
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const waiting = c.evaluate(options, async () => value, ctrl.signal);
    ctrl.abort();
    await expect(waiting).rejects.toMatchObject({ name: 'AbortError' });
    finish(value);
    await expect(owner).resolves.toEqual(value);
    expect(c.get(options)).toEqual(value);
  });
  it('shares in-flight evaluations while allowing recovery from a failed owner', async () => {
    const c = new SharedEvalCache(),
      search = vi.fn(async () => value);
    await Promise.all([c.evaluate(options, search), c.evaluate(options, search)]);
    expect(search).toHaveBeenCalledTimes(1);
    c.clear();
    const owner = c.evaluate(options, async () => {
      throw Error('stopped');
    });
    const second = c.evaluate(options, search);
    await expect(owner).rejects.toThrow('stopped');
    await expect(second).resolves.toEqual(value);
    expect(search).toHaveBeenCalledTimes(2);
  });
});
