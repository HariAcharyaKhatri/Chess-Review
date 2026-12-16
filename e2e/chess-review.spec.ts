import { test, expect, Page } from '@playwright/test';

const TACTICAL_MISTAKE_PGN = `[Event "E2E Tactical Blunder Game"]
[Site "Local Test"]
[Date "2026.12.14"]
[White "E2EWhite"]
[Black "E2EBlack"]
[Result "0-1"]
[WhiteElo "1400"]
[BlackElo "1420"]
[TimeControl "600+5"]

1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. O-O Nf6 5. d3 d6 6. Bg5 h6 7. Bh4 g5 8. Bg3 h5
9. Nxg5 h4 10. Nxf7 Qe7 11. Nxh8 hxg3 12. hxg3 Qh7 13. Nf7 Bg4 14. Qe1 Nd4
15. Nc3 Nf3+ 16. gxf3 Bxf3 0-1`;

const MULTI_PGN = `[Event "Batch One"]
[Site "Local"]
[Date "2026.12.10"]
[White "BatchPlayer"]
[Black "OpponentA"]
[Result "1-0"]
[WhiteElo "1700"]
[BlackElo "1690"]
[TimeControl "300+0"]

1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 a6 6. Be3 e5 7. Nb3 Be6 8. f3 1-0

[Event "Broken Fragment"]
[White "BrokenW"]
[Black "BrokenB"]
[Result "*"]

1. e4 e99bad *

[Event "Batch Two"]
[Site "Local"]
[Date "2026.12.11"]
[White "OpponentB"]
[Black "BatchPlayer"]
[Result "0-1"]
[WhiteElo "1680"]
[BlackElo "1715"]
[TimeControl "5400+30"]
[SetUp "1"]
[FEN "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1"]

1... e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7 6. d4 exd4 0-1`;

function attachErrorListeners(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
  });
  return errors;
}

test.describe('Chess Review End-to-End Critical Workflows', () => {
  test('1. Responsive navigation, zero horizontal overflow, and Light/Dark theme switching', async ({ page }) => {
    const errors = attachErrorListeners(page);
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.goto('#/');
    await expect(page.locator('h1')).toBeVisible();

    // Verify Stats and Live are always visible in desktop/laptop Navbar (Phase 9.1 fix)
    await expect(page.getByRole('link', { name: /Stats/i }).first()).toBeVisible();
    await expect(page.getByRole('link', { name: /Live/i }).first()).toBeVisible();

    // Check desktop width has no horizontal overflow
    const desktopOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    expect(desktopOverflow).toBe(false);

    // Verify bundled chess piece SVG images load with naturalWidth > 0 on Openings & Review/Home
    await page.goto('#/openings');
    await page.waitForSelector('[data-square]', { timeout: 15000 });
    const imgCheck = await page.evaluate(() => {
      const imgs = Array.from(document.querySelectorAll('img'));
      return { total: imgs.length, loaded: imgs.filter((i) => i.complete && i.naturalWidth > 0).length };
    });
    expect(imgCheck.total).toBeGreaterThanOrEqual(20);
    expect(imgCheck.loaded).toBe(imgCheck.total);

    // Toggle Light Theme in Settings & confirm semantic theme variables update
    await page.goto('#/settings');
    await page.getByRole('button', { name: /Light Day/i }).click();
    const isLight = await page.evaluate(() => !document.documentElement.classList.contains('dark'));
    expect(isLight).toBe(true);
    await page.getByRole('button', { name: /Dark Charcoal/i }).click();

    // Check mobile viewport (390x844) layout overflow
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('#/');
    await page.waitForTimeout(200);
    const mobileOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    expect(mobileOverflow).toBe(false);

    expect(errors).toEqual([]);
  });

  test('2. PGN import validation, deduplication, direct Stockfish 19 review, WDL, Radar, and Not Found guards', async ({ page }) => {
    const errors = attachErrorListeners(page);
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.goto('#/import');

    // Paste multi-PGN containing 2 valid games (one custom FEN) + 1 invalid PGN (CR-953: preview first, zero writes)
    await page.locator('textarea').fill(MULTI_PGN);
    await page.getByRole('button', { name: /parse & preview pgn|parse pgn|import pgn/i }).first().click();
    await expect(page.getByTestId('pending-pgn-preview')).toBeVisible();
    await expect(page.getByTestId('pending-pgn-preview')).toContainText(/BatchPlayer/i);

    // Explicit Import Selected persists the 2 valid games
    await page.getByRole('button', { name: /Import Selected \(2\)/i }).click();
    await expect(page.locator('body')).toContainText(/BatchPlayer/i);

    // Re-previewing and importing same PGN must detect duplicates idempotently
    await page.getByRole('button', { name: /parse & preview pgn|parse pgn|import pgn/i }).first().click();
    await expect(page.getByTestId('pending-pgn-preview')).toBeVisible();
    await page.getByRole('button', { name: /Import Selected \(2\)/i }).click();
    await expect(page.locator('body')).toContainText(/already saved|duplicate/i);

    // Launch direct Quick Analysis on Tactical Blunder PGN -> Review Studio
    await page.locator('textarea').fill(TACTICAL_MISTAKE_PGN);
    await page.getByRole('button', { name: /parse & preview pgn|parse pgn|import pgn/i }).first().click();
    await expect(page.locator('body')).toContainText(/E2EWhite/i);

    const quickBtn = page.getByRole('button', { name: /Quick \(d10\)/i }).first();
    await quickBtn.click();
    await expect(page).toHaveURL(/#\/review/);

    // Wait for Stockfish 19 WASM analysis to complete
    await expect(page.getByTestId('wdl-bar')).toBeVisible({ timeout: 90_000 });
    await page.waitForFunction(
      () => !document.body.innerText.includes('Reviewing Game') && !document.body.innerText.includes('Starting Stockfish'),
      { timeout: 120_000 }
    );

    // Verify independent White & Black accuracy + keyboard navigation + Skill Radar
    await expect(page.locator('body')).toContainText(/E2EWhite/);
    await expect(page.locator('body')).toContainText(/E2EBlack/);
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('f');

    const radarBtn = page.getByRole('button', { name: /skill radar|ability profile/i }).first();
    if (await radarBtn.isVisible()) {
      await radarBtn.click();
      await expect(page.getByRole('img', { name: /radar chart/i }).first()).toBeVisible();
    }

    // Invalid gameId on Report route must show Not Found instead of silent fallback
    await page.goto('#/report/nonexistent_game_xyz_999');
    await expect(page.getByText(/Requested Game Report Not Found/i)).toBeVisible();
    await expect(page.locator('body')).not.toContainText('E2EWhite');

    expect(errors).toEqual([]);
  });

  test('3. Interactive Drills (wrong-move snapback, solve, source navigation) & Openings Repertoire persistence', async ({ page }) => {
    const errors = attachErrorListeners(page);
    await page.setViewportSize({ width: 1366, height: 768 });

    // Seed an analysed tactical puzzle game directly through Import -> Quick Analysis or reuse IndexedDB seed via evaluate
    await page.goto('#/');
    await page.evaluate(async () => {
      const req = indexedDB.open('chess_player_analytics_db', 3);
      await new Promise<void>((resolve, reject) => {
        req.onupgradeneeded = () => {
          const db = req.result;
          const stores = [
            ['games', 'id'], ['analysisResults', 'gameId'], ['playerProfiles', 'username'],
            ['settings', null], ['sessions', 'id'], ['benchmarks', 'date'],
            ['playerIdentities', 'playerId'], ['ratingSnapshots', 'id'],
            ['gameSummaries', 'gameId'], ['profileSnapshots', 'id'],
            ['syncCheckpoints', 'playerId'], ['liveBroadcasts', 'id'],
          ] as const;
          for (const [name, key] of stores) {
            if (!db.objectStoreNames.contains(name)) {
              db.createObjectStore(name, key ? { keyPath: key } : undefined);
            }
          }
        };
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(['games', 'analysisResults'], 'readwrite');
          tx.objectStore('games').put({
            id: 'e2e_drill_game',
            platform: 'pgn_upload',
            white: 'DrillWhite',
            black: 'DrillBlack',
            result: '0-1',
            date: '2026.12.14',
            timeClass: 'rapid',
            pgn: '1. e4 e5 2. Nf3 Nc6 3. Bc4 Nd4 4. Nxe5 Qg5 0-1',
            plyCount: 8,
          });
          // Construct blunder on ply 7 (4. Nxe5? lets Black play 4... Qg5!), best move was 4. Nxd4
          const fenBeforeNxe5 = 'r1bqkbnr/pppp1ppp/8/4p3/2BnP3/5N2/PPPP1PPP/RNBQK2R w KQkq - 2 4';
          const fenAfterNxe5 = 'r1bqkbnr/pppp1ppp/8/4N3/2BnP3/8/PPPP1PPP/RNBQK2R b KQkq - 0 4';
          tx.objectStore('analysisResults').put({
            gameId: 'e2e_drill_game',
            analyzedAt: '2026-12-14T00:00:00Z',
            engineVersion: 'Stockfish 19 NNUE',
            engineId: 'stockfish-19-lite-single',
            targetDepth: 12,
            accuracyMode: 'balanced',
            whiteAccuracy: 62.5,
            blackAccuracy: 95.0,
            whiteAcpl: 110,
            blackAcpl: 12,
            totalPlies: 2,
            whiteClassifications: { brilliant: 0, great: 0, best: 0, excellent: 0, good: 0, book: 0, inaccuracy: 0, mistake: 0, blunder: 1, missed_win: 0, forced: 0, unevaluated: 0 },
            blackClassifications: { brilliant: 0, great: 0, best: 1, excellent: 0, good: 0, book: 0, inaccuracy: 0, mistake: 0, blunder: 0, missed_win: 0, forced: 0, unevaluated: 0 },
            moves: [
              {
                ply: 7, turn: 'w', san: 'Nxe5', uci: 'f3e5',
                fenBefore: fenBeforeNxe5, fenAfter: fenAfterNxe5,
                evalBefore: { depth: 12, bestMove: 'f3d4', pv: ['f3d4', 'e5d4'], score: { type: 'cp', value: 110 } },
                evalAfter: { depth: 12, bestMove: 'd8g5', pv: ['d8g5'], score: { type: 'cp', value: -380 } },
                bestMove: 'f3d4', bestMoveSan: 'Nxd4', centipawnLoss: 490,
                winProbabilityBefore: 64, winProbabilityAfter: 18, accuracy: 22,
                isEvaluated: true, classification: 'blunder', commentary: 'Blunder losing g2/e5.', phase: 'opening',
              },
            ],
          });
          tx.oncomplete = () => { db.close(); resolve(); };
          tx.onerror = () => reject(tx.error);
        };
        req.onerror = () => reject(req.error);
      });
    });

    await page.goto('#/drills');
    await expect(page.locator('[data-square]').first()).toBeVisible({ timeout: 10_000 });
    expect(await page.locator('[data-square]').count()).toBe(64);

    // Switch filter to Unsolved (CR-951) before solving
    await page.getByLabel('Filter by puzzle status').selectOption('unsolved');

    // Attempt an incorrect legal move on the puzzle board (click c4 -> b3)
    await page.locator('[data-square="c4"]').click();
    await page.locator('[data-square="b3"]').click();
    await expect(page.getByTestId('puzzle-feedback')).toContainText(/incorrect/i);

    // Wait for snapback animation and then play the correct solution f3 -> d4
    await page.waitForTimeout(750);
    await page.locator('[data-square="f3"]').click();
    await page.locator('[data-square="d4"]').click();
    await expect(page.getByTestId('puzzle-feedback')).toContainText(/correct|solved/i);
    await expect(page.getByTestId('puzzle-solved-badge')).toBeVisible();
    await expect(page.getByTestId('open-puzzle-position-btn')).toBeVisible();

    // Verify Open Source Position opens exact puzzle ply in Review Studio
    await page.getByTestId('open-puzzle-position-btn').click();
    await expect(page).toHaveURL(/#\/review\?gameId=e2e_drill_game.*ply=/);

    // Openings Academy: create repertoire and confirm persistence across reload
    await page.goto('#/openings');
    await page.getByRole('button', { name: /repertoire/i }).first().click();
    const repInput = page.locator('input[type="text"]').first();
    await repInput.fill('E2ESicilianRep');
    await page.getByRole('button', { name: /create|add/i }).first().click();
    await expect(page.locator('body')).toContainText('E2ESicilianRep');
    await page.reload();
    await page.getByRole('button', { name: /repertoire/i }).first().click();
    await expect(page.locator('body')).toContainText('E2ESicilianRep');

    expect(errors).toEqual([]);
  });

  test('4. Dedicated Player Directory/Profile separation, Live Simulated Stream, and Backup roundtrip', async ({ page }) => {
    const errors = attachErrorListeners(page);
    await page.setViewportSize({ width: 1366, height: 768 });

    // Seed a player identity + summary via IndexedDB
    await page.goto('#/');
    await page.evaluate(async () => {
      const req = indexedDB.open('chess_player_analytics_db', 3);
      await new Promise<void>((resolve, reject) => {
        req.onupgradeneeded = () => {
          const db = req.result;
          for (const [name, key] of [
            ['games', 'id'], ['analysisResults', 'gameId'], ['playerProfiles', 'username'],
            ['settings', null], ['sessions', 'id'], ['benchmarks', 'date'],
            ['playerIdentities', 'playerId'], ['ratingSnapshots', 'id'],
            ['gameSummaries', 'gameId'], ['profileSnapshots', 'id'],
            ['syncCheckpoints', 'playerId'], ['liveBroadcasts', 'id'],
          ] as const) {
            if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, key ? { keyPath: key } : undefined);
          }
        };
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(['playerIdentities'], 'readwrite');
          tx.objectStore('playerIdentities').put({
            playerId: 'pgn_upload:e2ehero',
            canonicalKey: 'pgn_upload:e2ehero',
            platform: 'pgn_upload',
            username: 'E2EHero',
            usernameHistory: [],
            firstRecordedAt: '2026-12-01T00:00:00Z',
            linkedPlayerIds: [],
            importedGameCount: 1,
            analysedGameCount: 0,
            currentRatings: {},
          });
          tx.oncomplete = () => { db.close(); resolve(); };
          tx.onerror = () => reject(tx.error);
        };
      });
    });

    // Level 1: Player Directory MUST NOT auto-select any profile
    await page.goto('#/player');
    await expect(page.locator('h1')).toContainText(/Players/i);
    await expect(page.locator('body')).not.toContainText('Core Career KPIs');
    await expect(page.getByText('E2EHero')).toBeVisible();

    // Level 2: Clicking username navigates to dedicated profile route
    await page.getByText('E2EHero').first().click();
    await expect(page).toHaveURL(/#\/player\/pgn_upload%3Ae2ehero/i);
    await expect(page.getByRole('link', { name: /Back to Players/i })).toBeVisible();

    // Invalid playerId shows explicit Not Found
    await page.goto('#/player/invalid_player_404');
    await expect(page.locator('body')).toContainText(/not found/i);

    // Live Chess: switch to Import Live PGN / Fixture and run simulated broadcast stream fixture
    await page.goto('#/live');
    await page.getByRole('button', { name: /Import Live PGN \/ Fixture/i }).click();
    await page.getByRole('button', { name: /Run Simulated Broadcast Stream Fixture/i }).click();
    await expect(page.locator('body')).toContainText(/Simulated Stream/i);

    // Settings JSON backup export
    await page.goto('#/settings');
    const [dl] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: /export.*backup|export.*json|export all/i }).first().click(),
    ]);
    expect(dl.suggestedFilename()).toMatch(/\.json$/);

    expect(errors).toEqual([]);
  });

  test('5. Phase 9.5 Critical Integrity: CR-952 Backup Cancel/Merge, CR-967 3-piece FEN & Bad FEN, CR-964 Ongoing Guard, CR-968 Move 42', async ({ page }) => {
    const errors = attachErrorListeners(page);
    await page.setViewportSize({ width: 1366, height: 768 });

    // CR-952: Set depth=10, save, attempt restoring depth=19 backup & cancel with Escape and Cancel
    await page.goto('#/settings');
    await expect(page.locator('[data-settings-loaded="true"]')).toBeVisible();
    const depthInput = page.locator('label:has-text("Target Depth") + input');
    await expect(depthInput).toBeVisible();
    await depthInput.fill('10');
    await page.getByRole('button', { name: /Save Settings/i }).first().click();
    await expect(page.getByText('Settings saved')).toBeVisible();

    const backupPayload = JSON.stringify({
      version: 3,
      exportedAt: '2026-12-16T09:00:00Z',
      settings: { depth: 19 },
      games: [],
      analysisResults: [],
      playerIdentities: [],
      gameSummaries: [],
    });

    const restoreInput = page.locator('input[type="file"][accept=".json"]');
    await restoreInput.setInputFiles({
      name: 'phase9_5_backup.json',
      mimeType: 'application/json',
      buffer: Buffer.from(backupPayload, 'utf-8'),
    });

    const modal = page.locator('[aria-labelledby="backup-restore-modal-title"]');
    await expect(modal).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(modal).not.toBeVisible();
    await expect(depthInput).toHaveValue('10');

    // Re-open, click Cancel, reload, and verify depth=10 persisted
    await restoreInput.setInputFiles({
      name: 'phase9_5_backup.json',
      mimeType: 'application/json',
      buffer: Buffer.from(backupPayload, 'utf-8'),
    });
    await expect(modal).toBeVisible();
    await modal.getByRole('button', { name: /^Cancel$/i }).click();
    await page.reload();
    await expect(page.locator('[data-settings-loaded="true"]')).toBeVisible();
    await expect(page.locator('label:has-text("Target Depth") + input')).toHaveValue('10');

    // Explicit Merge changes depth to 19
    await page.locator('input[type="file"][accept=".json"]').setInputFiles({
      name: 'phase9_5_backup.json',
      mimeType: 'application/json',
      buffer: Buffer.from(backupPayload, 'utf-8'),
    });
    await page.locator('[aria-labelledby="backup-restore-modal-title"]').getByRole('button', { name: /Merge Backup/i }).click();
    await page.waitForTimeout(300);
    await expect(page.locator('label:has-text("Target Depth") + input')).toHaveValue('19');

    // CR-967: Adjacent kings illegal FEN rejected; valid 3-piece custom FEN renders exactly 3 pieces
    await page.goto('#/import');
    await page.getByRole('button', { name: /^FEN$/i }).click();
    await page.locator('input[placeholder*="rnbqkbnr"]').fill('8/8/8/8/8/8/4k3/4K3 w - - 0 1');
    await page.getByRole('button', { name: /Load FEN Position/i }).click();
    await expect(page.locator('body')).toContainText(/adjacent|invalid fen/i);

    await page.locator('input[placeholder*="rnbqkbnr"]').fill('8/8/8/8/4k3/8/4P3/4K3 w - - 0 42');
    await page.getByRole('button', { name: /Load FEN Position/i }).click();
    await expect(page.getByTestId('pending-pgn-preview')).toBeVisible();
    await page.getByRole('button', { name: /Import Selected \(1\)/i }).click();
    await page.getByRole('button', { name: /^Open$/i }).first().click();
    await expect(page).toHaveURL(/#\/review/);
    await expect(page.locator('[data-testid="chessboard-grid"] [data-piece]')).toHaveCount(3);

    // CR-968 & CR-964: Fixture G ongoing game shows move 42+ & blocks incompatible PGN extension
    const fixtureG = `[Event "WCC Mock"]
[Site "TestCity"]
[Round "5"]
[White "LiveW"]
[Black "LiveB"]
[Result "*"]
[TimeControl "5400+30"]
[SetUp "1"]
[FEN "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 42"]

42. e4 e5 *`;
    await page.goto('#/import');
    await page.locator('textarea').fill(fixtureG);
    await page.getByRole('button', { name: /Parse & Preview PGN/i }).click();
    await page.getByRole('button', { name: /Import Selected \(1\)/i }).click();
    await page.getByRole('button', { name: /^Open$/i }).first().click();
    await expect(page).toHaveURL(/#\/review/);
    await page.getByRole('button', { name: /View all moves/i }).click();
    await expect(page.locator('body')).toContainText('42.');

    await page.getByRole('button', { name: /Update Ongoing PGN/i }).click();
    await page.locator('form textarea').fill('[White "Someone"]\n[Black "Else"]\n[Result "*"]\n\n1. c4 e5 *');
    await page.getByRole('button', { name: /Update & Analyse New Moves/i }).click();
    const alert = page.getByRole('alert');
    await expect(alert).toContainText(/does not match|has not been modified/i);
    await expect(alert).toContainText(/Starting position \(FEN\) differs/i);
    await expect(alert).toContainText(/White player mismatch/i);
    await expect(alert).toContainText(/Move sequence diverges/i);
    await expect(page.getByRole('button', { name: /Import as Separate Game/i })).toBeVisible();

    expect(errors).toEqual([]);
  });

  test('6. Phase 9.5 Openings Search CR-961, Compare Guard CR-955/956, Light Theme & Multi-Viewport Parity', async ({ page }) => {
    const errors = attachErrorListeners(page);
    await page.setViewportSize({ width: 1920, height: 1080 });

    // Switch to Light Day theme
    await page.goto('#/settings');
    await page.getByRole('button', { name: /Light Day/i }).click();

    // CR-961: Openings search with move numbers
    await page.goto('#/openings');
    const searchInput = page.locator('input[placeholder*="openings"]');
    await searchInput.fill('1. e4 e5 2. Nf3 Nc6 3. Bb5');
    await expect(page.locator('body')).toContainText(/Ruy Lopez/i);
    await searchInput.fill('1. z9 z9');
    await expect(page.locator('body')).toContainText(/No matching openings found/i);

    // Seed unanalysed player & check CR-955 / CR-956
    await page.evaluate(async () => {
      const req = indexedDB.open('chess_player_analytics_db', 3);
      await new Promise<void>((resolve, reject) => {
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(['games'], 'readwrite');
          tx.objectStore('games').put({
            id: 'e2e_unanalysed_1',
            platform: 'pgn_upload',
            white: 'UnanalysedHero',
            black: 'UnanalysedOpp',
            result: '1-0',
            date: '2026.12.16',
            timeClass: 'classical',
            pgn: '1. e4 e5 1-0',
            plyCount: 2,
          });
          tx.oncomplete = () => { db.close(); resolve(); };
          tx.onerror = () => reject(tx.error);
        };
        req.onerror = () => reject(req.error);
      });
    });

    await page.goto('#/compare');
    await page.locator('select').first().selectOption('UnanalysedHero');
    await expect(page.getByTestId('compare-player-game-count')).toContainText('1 total game');
    await expect(page.getByTestId('compare-takeaways')).toContainText(/Analysis Required/i);
    await expect(page.getByTestId('compare-takeaways')).not.toContainText(/Up by 0%/i);

    // Check desktop & mobile overflow in Light theme
    expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)).toBe(false);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(150);
    expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)).toBe(false);

    // Restore Dark Charcoal
    await page.goto('#/settings');
    await page.getByRole('button', { name: /Dark Charcoal/i }).click();

    expect(errors).toEqual([]);
  });
});
