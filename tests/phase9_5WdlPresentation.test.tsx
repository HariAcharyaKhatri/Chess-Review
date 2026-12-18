import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { allocateWdlPercentages, formatWdlDisplay } from '../src/chess/wdlUtils';
import { UciParser } from '../src/engine/uciParser';
import { ReviewSummary } from '../src/components/ReviewSummary/ReviewSummary';
import { WdlBar } from '../src/components/WdlBar/WdlBar';
import { GameMetadata, MoveAnalysis } from '../src/types/chess';

describe('Phase 9.5 — CR-954 WDL Rounding & Percentage Totals Strictly Equal 100%', () => {
  afterEach(() => {
    cleanup();
  });

  it('guarantees integer and 1-decimal WDL allocations always sum cleanly to 100 or 100.0', () => {
    const trickyCases: Array<[number, number, number]> = [
      [6.8, 92.6, 0.6], // formerly rounded to 7 / 93 / 1 = 101!
      [33.34, 33.33, 33.33],
      [14.6, 70.8, 14.6],
      [0.6, 98.8, 0.6],
      [68, 926, 6],
      [334, 333, 333],
    ];

    for (const weights of trickyCases) {
      const intRes = allocateWdlPercentages(weights, 0)!;
      expect(intRes[0] + intRes[1] + intRes[2]).toBe(100);

      const decRes = allocateWdlPercentages(weights, 1)!;
      expect(Math.round((decRes[0] + decRes[1] + decRes[2]) * 10)).toBe(1000);
    }

    expect(formatWdlDisplay({ white: 0, draw: 0, black: 0, source: 'unavailable' }, 0).valid).toBe(false);
    expect(formatWdlDisplay(null, 0).tripletLabel).toBe('Unavailable');
  });

  it('ReviewSummary and WdlBar never render WDL sums exceeding 100% (no 7/93/1 = 101%)', () => {
    const trickyWdl = UciParser.normalizeWdlToWhite([68, 926, 6], 'w', 'stockfish_wdl');
    expect(trickyWdl.white + trickyWdl.draw + trickyWdl.black).toBeCloseTo(100, 1);

    const game: GameMetadata = {
      id: 'wdl_g',
      platform: 'pgn_upload',
      white: 'W',
      black: 'B',
      result: '*',
      date: '2026.12.16',
      timeClass: 'blitz',
      pgn: '1. e4 *',
      plyCount: 1,
    };

    const move: MoveAnalysis = {
      ply: 1,
      turn: 'w',
      san: 'e4',
      uci: 'e2e4',
      fenBefore: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
      fenAfter: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1',
      evalBefore: { depth: 12, bestMove: 'e2e4', score: { type: 'cp', value: 25 }, pv: ['e2e4'] },
      evalAfter: { depth: 12, bestMove: 'e7e5', score: { type: 'cp', value: 25 }, pv: ['e7e5'], wdl: trickyWdl },
      wdlAfter: trickyWdl,
      bestMove: 'e2e4',
      bestMoveSan: 'e4',
      centipawnLoss: 0,
      winProbabilityBefore: 52,
      winProbabilityAfter: 52,
      accuracy: 100,
      isEvaluated: true,
      classification: 'best',
      commentary: 'Best.',
      phase: 'opening',
    };

    render(<ReviewSummary game={game} activeMove={move} />);
    const displayed = screen.getByTestId('review-summary-wdl').textContent || '';
    expect(displayed).not.toBe('7/93/1');
    const parts = displayed.split('/').map(Number);
    expect(parts.length).toBe(3);
    expect(Math.round((parts[0] + parts[1] + parts[2]) * 10)).toBe(1000);

    cleanup();
    render(<WdlBar engineWdl={trickyWdl} depth={12} />);
    const barText = screen.getByTestId('wdl-bar').textContent || '';
    const matches = Array.from(barText.matchAll(/[WDB]\s+([\d.]+)%/g)).map((m) => Number(m[1]));
    expect(matches.length).toBe(3);
    expect(matches).toEqual(parts);
    expect(Math.round((matches[0] + matches[1] + matches[2]) * 10)).toBe(1000);

    // Checklist #04: 7% / 92.5% / 0.5% sample agrees identically between card and bar and sums to 100%
    cleanup();
    const wdl70 = UciParser.normalizeWdlToWhite([70, 925, 5], 'w', 'stockfish_wdl');
    const move70: MoveAnalysis = {
      ...move,
      wdlAfter: wdl70,
      evalAfter: { ...move.evalAfter, wdl: wdl70 },
    };
    render(
      <>
        <ReviewSummary game={game} activeMove={move70} />
        <WdlBar engineWdl={wdl70} depth={12} />
      </>
    );
    expect(screen.getByTestId('review-summary-wdl').textContent).toBe('7/92.5/0.5');
    const bar70 = screen.getByTestId('wdl-bar').textContent || '';
    const parts70 = Array.from(bar70.matchAll(/[WDB]\s+([\d.]+)%/g)).map((m) => Number(m[1]));
    expect(parts70).toEqual([7, 92.5, 0.5]);
    expect(parts70[0] + parts70[1] + parts70[2]).toBe(100);
  });
});
