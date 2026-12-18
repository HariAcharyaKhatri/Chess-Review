import { afterEach, expect, it, vi } from 'vitest';
import { PgnParser } from '../src/chess/pgnParser';
import { storageService } from '../src/storage/indexedDb';

afterEach(() => vi.restoreAllMocks());

it('previews later games even when an older saved game has an invalid FEN', async () => {
  const pgn = '[White "Test White"]\n[Black "Test Black"]\n[TimeControl "7200/40:1800+30"]\n[Result "*"]\n\n1. e4 e5 *';
  const valid = PgnParser.parseGame(pgn).metadata;
  const legacy = {
    ...valid,
    id: 'legacy',
    pgn: '[SetUp "1"]\n[FEN "8/8/8/8/8/8/4k3/4K3 w - - 0 1"]\n\n*',
  };
  vi.spyOn(storageService, 'getAllGames').mockResolvedValue([
    legacy,
    { ...valid, id: 'valid', timeControlDisplay: 'Classical — 1m/7200 + 30+30' },
  ]);

  const previews = await storageService.previewLibraryMetadataRepair();
  expect(previews).toHaveLength(1);
  expect(previews[0]).toMatchObject({
    gameId: 'valid',
    changes: expect.arrayContaining([
      expect.objectContaining({ field: 'timeControlDisplay', after: 'Classical — 120m/40 + 30+30' }),
    ]),
  });
});
