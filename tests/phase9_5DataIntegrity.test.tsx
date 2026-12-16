import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { SettingsPage } from '../src/pages/SettingsPage';
import { ReviewPage } from '../src/pages/ReviewPage';
import { DEFAULT_SETTINGS, storageService } from '../src/storage/indexedDb';
import { PgnParser } from '../src/chess/pgnParser';
import {
  IncompatibleGameUpdateError,
  validateOngoingGameUpdate,
} from '../src/chess/gameCompatibility';
import { engineClient } from '../src/engine/engineClient';
import { GameMetadata } from '../src/types/chess';

function createTransactionalFakeDb(initial?: {
  games?: GameMetadata[];
  settings?: any;
  failOnPutGameId?: string;
}) {
  const stores: Record<string, Map<string, any>> = {
    games: new Map((initial?.games || []).map((g) => [g.id, g])),
    analysisResults: new Map(),
    playerProfiles: new Map(),
    sessions: new Map(),
    settings: new Map(initial?.settings ? [['engine_settings', initial.settings]] : []),
    benchmarks: new Map(),
    playerIdentities: new Map(),
    ratingSnapshots: new Map(),
    gameSummaries: new Map(),
    profileSnapshots: new Map(),
    syncCheckpoints: new Map(),
    liveBroadcasts: new Map(),
  };

  const getPk = (store: string, val: any, explicitKey?: any) => {
    if (explicitKey !== undefined) return String(explicitKey);
    if (store === 'games' || store === 'sessions' || store === 'liveBroadcasts' || store === 'ratingSnapshots' || store === 'profileSnapshots') {
      return val.id;
    }
    if (store === 'analysisResults' || store === 'gameSummaries') return val.gameId;
    if (store === 'playerIdentities' || store === 'syncCheckpoints') return val.playerId;
    if (store === 'playerProfiles') return val.username;
    if (store === 'benchmarks') return val.date;
    return String(val?.id || 'default');
  };

  const snapshotStores = () =>
    Object.fromEntries(
      Object.entries(stores).map(([k, map]) => [k, JSON.stringify(Array.from(map.entries()))])
    );

  const db: any = {
    getAll: async (store: string) => Array.from(stores[store].values()),
    get: async (store: string, key: string) => stores[store].get(key),
    put: async (store: string, val: any, key?: any) => {
      if (store === 'games' && initial?.failOnPutGameId && val?.id === initial.failOnPutGameId) {
        throw new Error('Simulated IDB write quota error');
      }
      stores[store].set(getPk(store, val, key), structuredClone(val));
    },
    delete: async (store: string, key: string) => {
      stores[store].delete(key);
    },
    transaction: (storeNames: string | string[], _mode?: string) => {
      const undo = new Map<string, Array<[string, any]>>();
      for (const [name, map] of Object.entries(stores)) {
        undo.set(name, structuredClone(Array.from(map.entries())));
      }
      const rollback = () => {
        for (const [name, entries] of undo.entries()) {
          stores[name] = new Map(entries);
        }
      };
      const makeStore = (name: string) => ({
        clear: async () => {
          stores[name].clear();
        },
        put: async (val: any, key?: any) => {
          if (name === 'games' && initial?.failOnPutGameId && val?.id === initial.failOnPutGameId) {
            rollback();
            throw new Error('Simulated IDB write failure inside tx');
          }
          stores[name].set(getPk(name, val, key), structuredClone(val));
        },
        get: async (k: string) => stores[name].get(k),
        getAll: async () => Array.from(stores[name].values()),
        delete: async (k: string) => {
          stores[name].delete(k);
        },
      });
      const firstStoreName = Array.isArray(storeNames) ? storeNames[0] : storeNames;
      return {
        store: makeStore(firstStoreName),
        objectStore: (name: string) => makeStore(name),
        abort: () => rollback(),
        done: Promise.resolve(),
      };
    },
  };

  return { db, stores, snapshotStores };
}

describe('Phase 9.5 Part A — CR-952 Backup Safety & CR-964 Ongoing Game Compatibility', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    cleanup();
    localStorage.clear();
  });

  it('CR-952: Cancel / Close / Escape on backup restore modal never mutates depth=10 or existing DB', async () => {
    const existingGame: GameMetadata = {
      id: 'existing_g1',
      platform: 'pgn_upload',
      white: 'ExistingW',
      black: 'ExistingB',
      result: '1-0',
      date: '2026.12.10',
      timeClass: 'rapid',
      pgn: '[Event "Test"]\n[White "ExistingW"]\n[Black "ExistingB"]\n[Result "1-0"]\n\n1. e4 e5 1-0',
      plyCount: 2,
    };

    const { db, stores, snapshotStores } = createTransactionalFakeDb({
      games: [existingGame],
      settings: { ...DEFAULT_SETTINGS, depth: 10 },
    });
    vi.spyOn(storageService as any, 'getDB').mockResolvedValue(db);
    vi.spyOn(storageService as any, 'emitChange').mockImplementation(() => {});
    const importSpy = vi.spyOn(storageService, 'importData');

    const beforeHash = snapshotStores();

    render(
      <MemoryRouter initialEntries={['/settings']}>
        <SettingsPage />
      </MemoryRouter>
    );

    await waitFor(() => expect(screen.getByText('Restore Backup JSON')).toBeInTheDocument());

    const backupPayload = JSON.stringify({
      version: 4,
      exportedAt: '2026-12-16T10:00:00Z',
      games: [
        {
          id: 'backup_g2',
          platform: 'pgn_upload',
          white: 'BackupW',
          black: 'BackupB',
          result: '0-1',
          date: '2026.12.15',
          timeClass: 'blitz',
          pgn: '1. d4 d5 0-1',
          plyCount: 2,
        },
      ],
      analysisResults: [],
      settings: { ...DEFAULT_SETTINGS, depth: 19 },
    });

    const input = document.querySelector('input[type="file"][accept=".json"]') as HTMLInputElement;
    expect(input).toBeTruthy();

    const file = new File([backupPayload], 'depth19-backup.json', { type: 'application/json' });
    fireEvent.change(input, { target: { files: [file] } });

    await waitFor(() =>
      expect(screen.getByText('Review Backup Before Restoring')).toBeInTheDocument()
    );
    expect(screen.getByText(/depth19-backup\.json/i)).toBeInTheDocument();
    expect(screen.getByText(/Analysis Depth:/i)).toBeInTheDocument();
    expect(screen.getByText('19')).toBeInTheDocument();

    // 1. Click explicit Cancel
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() =>
      expect(screen.queryByText('Review Backup Before Restoring')).not.toBeInTheDocument()
    );
    expect(importSpy).not.toHaveBeenCalled();
    expect(snapshotStores()).toEqual(beforeHash);
    expect((await storageService.getSettings()).depth).toBe(10);
    expect(screen.getByText(/Backup restore cancelled/i)).toBeInTheDocument();

    // 2. Re-open same backup and press Escape
    fireEvent.change(input, {
      target: { files: [new File([backupPayload], 'depth19-backup.json', { type: 'application/json' })] },
    });
    await waitFor(() =>
      expect(screen.getByText('Review Backup Before Restoring')).toBeInTheDocument()
    );
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() =>
      expect(screen.queryByText('Review Backup Before Restoring')).not.toBeInTheDocument()
    );
    expect(importSpy).not.toHaveBeenCalled();
    expect(snapshotStores()).toEqual(beforeHash);
    expect((await storageService.getSettings()).depth).toBe(10);

    // 3. Explicit Merge applies backup accurately when user confirms Merge
    fireEvent.change(input, {
      target: { files: [new File([backupPayload], 'depth19-backup.json', { type: 'application/json' })] },
    });
    await waitFor(() =>
      expect(screen.getByText('Review Backup Before Restoring')).toBeInTheDocument()
    );
    fireEvent.click(screen.getByRole('button', { name: 'Merge Backup' }));

    await waitFor(() => expect(importSpy).toHaveBeenCalledTimes(1));
    expect((await storageService.getSettings()).depth).toBe(19);
    expect(stores.games.has('existing_g1')).toBe(true);
    expect(stores.games.has('backup_g2')).toBe(true);
  });

  it('CR-952: Rejects invalid mode, corrupt backups before writing, and rolls back on partial failure', async () => {
    const existingGame: GameMetadata = {
      id: 'keep_g1',
      platform: 'pgn_upload',
      white: 'KeepW',
      black: 'KeepB',
      result: '1-0',
      date: '2026.12.10',
      timeClass: 'rapid',
      pgn: '1. e4 e5 1-0',
      plyCount: 2,
    };

    localStorage.setItem('chess_review_repertoires_v1', JSON.stringify([{ id: 'rep_1', name: 'Sicilian', color: 'b', lines: [] }]));

    const { db, stores, snapshotStores } = createTransactionalFakeDb({
      games: [existingGame],
      settings: { ...DEFAULT_SETTINGS, depth: 10 },
      failOnPutGameId: 'boom_g2',
    });
    vi.spyOn(storageService as any, 'getDB').mockResolvedValue(db);
    vi.spyOn(storageService as any, 'emitChange').mockImplementation(() => {});

    const baseline = snapshotStores();

    // Corrupt JSON
    await expect(storageService.importData('{broken json', 'merge')).rejects.toThrow();
    expect(snapshotStores()).toEqual(baseline);

    // Unsupported version
    await expect(
      storageService.importData(JSON.stringify({ version: 99, games: [] }), 'replace')
    ).rejects.toThrow(/Unsupported backup schema version/i);
    expect(snapshotStores()).toEqual(baseline);

    // Invalid boolean/omitted mode must never coerce to merge or replace
    await expect(
      storageService.importData(JSON.stringify({ version: 4, games: [] }), false as any)
    ).rejects.toThrow(/Invalid backup restore mode/i);
    expect(snapshotStores()).toEqual(baseline);

    // Mid-transaction failure under replace must roll back cleared IndexedDB stores AND keep localStorage intact
    const failingPayload = JSON.stringify({
      version: 4,
      games: [
        { id: 'ok_g1', platform: 'pgn_upload', white: 'A', black: 'B', result: '*', date: '2026.12.16', timeClass: 'blitz', pgn: '1. e4 *', plyCount: 1 },
        { id: 'boom_g2', platform: 'pgn_upload', white: 'C', black: 'D', result: '*', date: '2026.12.16', timeClass: 'blitz', pgn: '1. d4 *', plyCount: 1 },
      ],
      settings: { ...DEFAULT_SETTINGS, depth: 19 },
      repertoires: [],
    });

    await expect(storageService.importData(failingPayload, 'replace')).rejects.toThrow(/Simulated IDB write failure/i);
    expect(stores.games.has('keep_g1')).toBe(true);
    expect(stores.games.has('ok_g1')).toBe(false);
    expect((await storageService.getSettings()).depth).toBe(10);
    expect(localStorage.getItem('chess_review_repertoires_v1')).toContain('rep_1');
  });

  it('CR-964 Fixture I: Blocks unrelated PGN from overwriting ongoing game in DB and ReviewPage UI', async () => {
    const ongoingPgn = `[Event "Live Game"]
[Site "Chess Review"]
[Date "2026.12.15"]
[White "PlayerA"]
[Black "PlayerB"]
[Result "*"]

1. e4 e5 *`;

    const unrelatedPgn = `[Event "Other Game"]
[Site "Chess Review"]
[Date "2026.12.15"]
[White "PlayerC"]
[Black "PlayerD"]
[Result "1-0"]

1. d4 d5 1-0`;

    const extendedPgn = `[Event "Live Game"]
[Site "Chess Review"]
[Date "2026.12.15"]
[White "PlayerA"]
[Black "PlayerB"]
[Result "1-0"]

1. e4 e5 2. Nf3 Nc6 1-0`;

    const existingMeta = PgnParser.parseGame(ongoingPgn, 'ongoing_fixture_i').metadata;
    const unrelatedMeta = PgnParser.parseGame(unrelatedPgn).metadata;
    const extendedMeta = PgnParser.parseGame(extendedPgn, 'ongoing_fixture_i').metadata;

    // 1. Direct validator checks
    const incompat = validateOngoingGameUpdate(existingMeta, unrelatedMeta);
    expect(incompat.compatible).toBe(false);
    expect(incompat.isExtension).toBe(false);
    expect(incompat.reasons.length).toBeGreaterThanOrEqual(2);

    const compat = validateOngoingGameUpdate(existingMeta, extendedMeta);
    expect(compat.compatible).toBe(true);
    expect(compat.isExtension).toBe(true);
    expect(compat.addedPlies).toBe(2);

    // 2. Database-level enforcement (blocks overwriting existing ongoing_fixture_i ID)
    const { db, stores } = createTransactionalFakeDb({ games: [existingMeta] });
    vi.spyOn(storageService as any, 'getDB').mockResolvedValue(db);
    vi.spyOn(storageService as any, 'emitChange').mockImplementation(() => {});

    await expect(
      storageService.updateOngoingGame({ ...unrelatedMeta, id: existingMeta.id })
    ).rejects.toThrow(IncompatibleGameUpdateError);
    expect(stores.games.get(existingMeta.id)?.white).toBe('PlayerA');
    expect(stores.games.get(existingMeta.id)?.plyCount).toBe(2);

    // 3. ReviewPage UI enforcement + Import as Separate Game option
    vi.spyOn(engineClient, 'onProgress').mockImplementation(() => () => {});
    vi.spyOn(storageService, 'getAllGames').mockImplementation(async () => Array.from(stores.games.values()));
    vi.spyOn(storageService, 'getAnalysisResult').mockResolvedValue(undefined);
    vi.spyOn(storageService, 'getSettings').mockResolvedValue(DEFAULT_SETTINGS);

    render(
      <MemoryRouter initialEntries={[`/review?gameId=${existingMeta.id}`]}>
        <Routes>
          <Route path="/review" element={<ReviewPage />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Update Ongoing PGN' })).toBeInTheDocument()
    );

    fireEvent.click(screen.getByRole('button', { name: 'Update Ongoing PGN' }));
    const textarea = await screen.findByRole('textbox');
    fireEvent.change(textarea, { target: { value: unrelatedPgn } });
    fireEvent.click(screen.getByRole('button', { name: /Update & Analyse New Moves/i }));

    await waitFor(() =>
      expect(
        screen.getByText(/This PGN does not match the currently selected game\. Your existing game has not been modified\./i)
      ).toBeInTheDocument()
    );
    expect(screen.getByRole('button', { name: 'Import as Separate Game' })).toBeInTheDocument();
    expect(stores.games.get(existingMeta.id)?.white).toBe('PlayerA');

    // Clicking Import as Separate Game stores the new game under its own ID without modifying Fixture I
    fireEvent.click(screen.getByRole('button', { name: 'Import as Separate Game' }));
    await waitFor(() => expect(stores.games.size).toBe(2));
    expect(stores.games.get(existingMeta.id)?.white).toBe('PlayerA');
    expect(
      Array.from(stores.games.values()).some((g) => g.white === 'PlayerC' && g.id !== existingMeta.id)
    ).toBe(true);
  });
});
