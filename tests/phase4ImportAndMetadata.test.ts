import { describe, it, expect, vi, afterEach } from 'vitest';
import { PgnParser } from '../src/chess/pgnParser';
import { ChessComImporter } from '../src/services/chessComImporter';
import { LichessImporter } from '../src/services/lichessImporter';
import { storageService } from '../src/storage/indexedDb';
import { GameMetadata } from '../src/types/chess';
import { buildAnalysisRoute, buildReviewRoute, buildReportRoute, parseGameIdsParam } from '../src/utils/routes';
import { sortGamesChronologically } from '../src/utils/gameSorting';

describe('Phase 4: Time Control Classification & Metadata Integrity', () => {
  it('classifies simple PGN time controls accurately', () => {
    expect(PgnParser.parseTimeClass('60')).toBe('bullet');
    expect(PgnParser.parseTimeClass('180+2')).toBe('blitz');
    expect(PgnParser.parseTimeClass('300+0')).toBe('blitz');
    expect(PgnParser.parseTimeClass('600+5')).toBe('rapid');
    expect(PgnParser.parseTimeClass('900+10')).toBe('rapid');
    expect(PgnParser.parseTimeClass('5400+30')).toBe('classical');
  });

  it('classifies multi-stage classical time controls accurately', () => {
    const details = PgnParser.parseTimeControlDetails('40/7200:1800+30');
    expect(details.timeClass).toBe('classical');
    expect(details.display).toContain('Classical');
  });

  it('classifies correspondence and untimed/missing/unknown time controls without falling back to blitz', () => {
    expect(PgnParser.parseTimeClass('1/86400')).toBe('daily');
    expect(PgnParser.parseTimeClass('-')).toBe('unknown');
    expect(PgnParser.parseTimeClass('?')).toBe('unknown');
    expect(PgnParser.parseTimeClass('')).toBe('unknown');
    expect(PgnParser.parseTimeClass(undefined)).toBe('unknown');
  });

  it('parses Gukesh-Sindarov classical PGN with multi-stage TimeControl as classical', () => {
    const pgn = `[Event "FIDE World Cup"]
[Site "Baku"]
[Date "2026.12.01"]
[Round "4.1"]
[White "Gukesh, Dommaraju"]
[Black "Sindarov, Javokhir"]
[Result "1/2-1/2"]
[TimeControl "40/5400+30:1800+30"]

1. e4 e5 2. Nf3 Nc6 1/2-1/2`;
    const parsed = PgnParser.parseGame(pgn, 'pgn');
    expect(parsed).not.toBeNull();
    expect(parsed!.metadata.timeClass).toBe('classical');
    expect(parsed!.metadata.round).toBe('4.1');
    expect(parsed!.metadata.timeControlDisplay).toContain('Classical');
  });
});

describe('Phase 4: Chess.com & Lichess Importers', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('traverses Chess.com archives in reverse chronological order and sorts by end_time', async () => {
    const mockFetch = vi.fn(async (url: string) => {
      if (url.endsWith('/games/archives')) {
        return new Response(
          JSON.stringify({
            archives: [
              'https://api.chess.com/pub/player/testuser/games/2026/11',
              'https://api.chess.com/pub/player/testuser/games/2026/12',
            ],
          }),
          { status: 200 }
        );
      }
      if (url.endsWith('/2026/12')) {
        return new Response(
          JSON.stringify({
            games: [
              {
                url: 'https://www.chess.com/game/live/101',
                pgn: '[Event "Live Chess"]\n[Date "2026.12.08"]\n[White "testuser"]\n[Black "opp1"]\n[Result "1-0"]\n\n1. e4 e5 1-0',
                time_control: '120+1',
                end_time: 1796700000,
                rules: 'chess',
                time_class: 'bullet',
                white: { username: 'testuser', rating: 1500 },
                black: { username: 'opp1', rating: 1490 },
              },
              {
                url: 'https://www.chess.com/game/live/102',
                pgn: '[Event "Live Chess"]\n[Date "2026.12.08"]\n[White "opp2"]\n[Black "testuser"]\n[Result "0-1"]\n\n1. d4 d5 0-1',
                time_control: '120+1',
                end_time: 1796719120,
                rules: 'chess',
                time_class: 'bullet',
                white: { username: 'opp2', rating: 1510 },
                black: { username: 'testuser', rating: 1505 },
              },
            ],
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ games: [] }), { status: 200 });
    });

    vi.stubGlobal('fetch', mockFetch);

    const res = await ChessComImporter.fetchGamesDetailed('testuser', 10);
    expect(res.games.length).toBe(2);
    // Newest end_time (1796719120) must come first
    expect(res.games[0].sourceGameId).toBe('102');
    expect(res.games[1].sourceGameId).toBe('101');
    expect(res.games[0].timeClass).toBe('bullet');
  });

  it('reports unsupported variants in Lichess NDJSON without failing valid games', async () => {
    const ndjson = [
      JSON.stringify({
        id: 'lic1',
        variant: 'standard',
        speed: 'rapid',
        pgn: '[Event "Rated Rapid"]\n[White "a"]\n[Black "b"]\n[Result "1-0"]\n\n1. e4 e5 1-0',
        players: { white: { user: { name: 'a' }, rating: 1600 }, black: { user: { name: 'b' }, rating: 1580 } },
        clock: { initial: 600, increment: 5 },
      }),
      JSON.stringify({
        id: 'lic2',
        variant: 'chess960',
        speed: 'blitz',
        pgn: '1. e4 e5 *',
      }),
    ].join('\n');

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(ndjson, { status: 200 }))
    );

    const res = await LichessImporter.fetchGamesDetailed('a', 10);
    expect(res.games.length).toBe(1);
    expect(res.unsupportedCount).toBe(1);
    expect(res.games[0].sourceGameId).toBe('lic1');
  });
});

describe('Phase 4: Duplicate Detection', () => {
  it('groups duplicate games by sourceGameId without merging unrelated games', () => {
    const base: GameMetadata = {
      id: 'g1',
      white: 'Gukesh',
      black: 'Sindarov',
      date: '2026.12.01',
      result: '1/2-1/2',
      timeClass: 'classical',
      pgn: '1. e4 e5 1/2-1/2',
      platform: 'manual',
      plyCount: 2,
      sourceGameId: 'fide-12',
    };
    const dup: GameMetadata = { ...base, id: 'g2' };
    const other: GameMetadata = { ...base, id: 'g3', sourceGameId: 'fide-13' };

    const groups = storageService.findPossibleDuplicates([base, dup, other]);
    expect(groups.length).toBe(1);
    expect(groups[0].games.map((g) => g.id)).toEqual(['g1', 'g2']);
  });
});

describe('Phase 4.1: Routes, Single-Stage Tournament TC & Chronological Sorting', () => {
  it('classifies single-stage tournament control 40/7200 as classical, not correspondence', () => {
    expect(PgnParser.parseTimeClass('40/7200')).toBe('classical');
    expect(PgnParser.parseTimeClass('40/5400')).toBe('classical');
    expect(PgnParser.parseTimeClass('1/259200')).toBe('correspondence');
  });

  it('builds valid typed routes for analysis, review, and report', () => {
    const analysisRoute = buildAnalysisRoute({ gameIds: ['g 1', 'g/2'], source: 'retrieved' });
    expect(analysisRoute.startsWith('/analysis?')).toBe(true);
    const qs = new URLSearchParams(analysisRoute.split('?')[1]);
    expect(parseGameIdsParam(qs)).toEqual(['g 1', 'g/2']);
    expect(qs.get('source')).toBe('retrieved');

    const reviewRoute = buildReviewRoute('id/with spaces', { autoReview: true, forceReanalyse: true, depth: 15 });
    expect(reviewRoute).toBe('/review?gameId=id%2Fwith+spaces&autoReview=1&forceReanalyse=1&depth=15');

    expect(buildReportRoute('id/1')).toBe('/report/id%2F1');
  });

  it('sorts games chronologically by endTime then date without relying on array order', () => {
    const gOld: GameMetadata = {
      id: 'a',
      white: 'W',
      black: 'B',
      date: '2026.12.01',
      result: '1-0',
      timeClass: 'blitz',
      pgn: '1. e4 e5 1-0',
      platform: 'chesscom',
      plyCount: 2,
      endTime: 1796000000000,
    };
    const gMid: GameMetadata = { ...gOld, id: 'b', date: '2026.12.08', endTime: 1796700000000 };
    const gNew: GameMetadata = { ...gOld, id: 'c', date: '2026.12.08', endTime: 1796719120000 };

    const newest = sortGamesChronologically([gOld, gNew, gMid], 'newest');
    expect(newest.map((g) => g.id)).toEqual(['c', 'b', 'a']);

    const oldest = sortGamesChronologically([gNew, gOld, gMid], 'oldest');
    expect(oldest.map((g) => g.id)).toEqual(['a', 'b', 'c']);
  });
});
