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

    // Check tablet (768x1024) and mobile (390x844) viewport layout overflow
    await page.setViewportSize({ width: 768, height: 1024 });
    await page.goto('#/');
    await page.waitForTimeout(150);
    const tabletOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    expect(tabletOverflow).toBe(false);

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

    // Verify independent White & Black accuracy + keyboard navigation + WDL agreement after flip + Skill Radar
    await expect(page.locator('body')).toContainText(/E2EWhite/);
    await expect(page.locator('body')).toContainText(/E2EBlack/);
    await page.keyboard.press('ArrowRight');
    const summaryWdlBefore = await page.getByTestId('review-summary-wdl').textContent();
    const wdlBarBefore = await page.getByTestId('wdl-bar').textContent();
    expect(summaryWdlBefore).toBeTruthy();
    const summaryParts = (summaryWdlBefore || '').split('/').map(Number);
    expect(summaryParts).toHaveLength(3);
    expect(Math.round((summaryParts[0] + summaryParts[1] + summaryParts[2]) * 10)).toBe(1000);
    const barPartsBefore = Array.from((wdlBarBefore || '').matchAll(/[WDB]\s+([\d.]+)%/g)).map((m) => Number(m[1]));
    expect(barPartsBefore).toEqual(summaryParts);

    await page.keyboard.press('f');
    const wdlBarAfterFlip = await page.getByTestId('wdl-bar').textContent();
    const barPartsAfterFlip = Array.from((wdlBarAfterFlip || '').matchAll(/[WDB]\s+([\d.]+)%/g)).map((m) => Number(m[1]));
    expect(barPartsAfterFlip).toEqual(summaryParts);
    expect(await page.getByTestId('review-summary-wdl').textContent()).toBe(summaryWdlBefore);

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

    // Reload Drills page and verify solved count + Streak persisted in storage
    await page.goto('#/drills');
    await page.reload();
    await expect(page.locator('body')).toContainText('1 mastered');
    await expect(page.locator('body')).toContainText(/Streak:\s*1/);
    await page.getByLabel('Filter by puzzle status').selectOption('solved');
    await expect(page.getByTestId('puzzle-solved-badge')).toBeVisible();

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

  test('7. Post-release Combined Patch: Duplicate & Replacement File PGNs, Home Direct Review, Stats Scope Reload, Date/Snapshot Compare & Tablet', async ({ page }) => {
    const errors = attachErrorListeners(page);
    await page.setViewportSize({ width: 1366, height: 768 });

    // A. Duplicate PGN preview + Clear Selection leaves IndexedDB clean across reload; invalid replacement clears actions
    await page.goto('#/import');
    const dupGame = '[Event "DupTest"]\n[White "DupE2EW"]\n[Black "DupE2EB"]\n[Result "*"]\n\n1. d4 d5 *';
    const brokenGame = '[Event "BrokenTest"]\n[Result "*"]\n\n1. e5 *';
    await page.locator('textarea').fill([dupGame, brokenGame, dupGame].join('\n\n'));
    await page.getByRole('button', { name: 'Parse & Preview PGN' }).click();
    await expect(page.getByTestId('pending-pgn-preview')).toBeVisible();
    await expect(page.locator('body')).toContainText(/1 repeated PGN entr/);
    await expect(page.getByTestId('pending-pgn-preview')).toContainText('Selected: 1/1');
    await page.getByRole('button', { name: 'Clear Selection' }).click();
    await page.reload();
    await expect(page.locator('body')).not.toContainText('DupE2EW');

    // Valid .pgn upload followed by invalid .pgn upload clears old import buttons immediately
    const fileInput = page.locator('input[accept=".pgn"]');
    await fileInput.setInputFiles({
      name: 'valid.pgn',
      mimeType: 'application/x-chess-pgn',
      buffer: Buffer.from('[Event "FileTest"]\n[White "FileValidW"]\n[Black "FileValidB"]\n[Result "*"]\n\n1. e4 e5 *'),
    });
    await expect(page.getByRole('button', { name: 'Import Selected (1)' })).toBeVisible();
    await fileInput.setInputFiles({
      name: 'invalid.pgn',
      mimeType: 'application/x-chess-pgn',
      buffer: Buffer.from('[Event "BadFile"]\n[Result "*"]\n\n1. e5 *'),
    });
    await expect(page.locator('body')).toContainText(/Failed to parse PGN/i);
    await expect(page.getByRole('button', { name: /^Import Selected/ })).not.toBeVisible();

    // B. Home direct PGN analysis still works cleanly (Checklist #03)
    await page.goto('#/');
    await expect(page.getByTestId('onboarding-modal')).toBeVisible();
    await page.getByRole('button', { name: /Continue as Guest/i }).click();
    await expect(page.getByTestId('onboarding-modal')).not.toBeVisible();
    await page.getByRole('button', { name: 'PGN Upload' }).click();
    await page.locator('textarea').fill('[Event "Home Direct"]\n[White "HomeDirectW"]\n[Black "HomeDirectB"]\n[Result "*"]\n\n1. e4 e5 *');
    await page.getByRole('button', { name: 'Parse PGN Games' }).click();
    await expect(page).toHaveURL(/#\/review\?gameId=.*autoReview=1/);
    await expect(page.locator('body')).toContainText('HomeDirectW');
    await page.waitForFunction(
      () => !document.body.innerText.includes('Reviewing Game') && !document.body.innerText.includes('Starting Stockfish'),
      { timeout: 60_000 }
    );

    // C. PlayerProfileView Complete Career scope + tab switch + reload persistence (sessionId stays absent)
    await page.evaluate(async () => {
      const req = indexedDB.open('chess_player_analytics_db', 3);
      await new Promise<void>((resolve, reject) => {
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(['playerIdentities', 'sessions', 'profileSnapshots', 'games'], 'readwrite');
          tx.objectStore('playerIdentities').put({
            playerId: 'local:scope_e2e',
            canonicalKey: 'local:scope_e2e',
            platform: 'local',
            username: 'ScopeE2E',
            usernameHistory: [],
            firstRecordedAt: '2026-12-01',
            linkedPlayerIds: [],
            importedGameCount: 1,
            analysedGameCount: 0,
            currentRatings: {},
          });
          tx.objectStore('sessions').put({
            id: 'e2e_batch_1',
            title: 'E2E Scope Session',
            platform: 'pgn_upload',
            createdAt: '2026-12-10T00:00:00Z',
            updatedAt: '2026-12-10T00:00:00Z',
            status: 'completed',
            gameIds: [],
            games: [],
            completedGameIds: [],
            currentGameIndex: 0,
            currentPly: 0,
            totalPliesInCurrentGame: 0,
            gameAccuracies: {},
            completedResults: {},
            settings: {
              preset: 'balanced', depth: 12, threads: 1, hashMb: 32,
              sessionTimeLimitMinutes: 0, boardTheme: 'green', soundEnabled: false,
            },
          });
          tx.objectStore('games').put({
            id: 'snap_e2e_g', platform: 'pgn_upload', white: 'SnapW', black: 'SnapB',
            result: '0-1', date: '2026.12.16', timeClass: 'unknown', pgn: '1. f3 e5 2. g4 Qh4# 0-1', plyCount: 4,
          });
          tx.objectStore('profileSnapshots').put({
            id: 'snap_a_w', playerId: 'local:SnapW', label: 'Review: SnapW vs SnapB (1g)',
            createdAt: '2026-12-16T10:00:00.000Z', reason: 'analysis_session',
            gameIdsIncluded: ['snap_e2e_g'], analysedCount: 1, methodologyKey: 'none',
            aggregate: { playerName: 'SnapW', analysedGames: 1 }, radarMetrics: [],
          });
          tx.objectStore('profileSnapshots').put({
            id: 'snap_b_b', playerId: 'local:SnapB', label: 'Review: SnapW vs SnapB (1g)',
            createdAt: '2026-12-16T10:00:00.000Z', reason: 'analysis_session',
            gameIdsIncluded: ['snap_e2e_g'], analysedCount: 1, methodologyKey: 'none',
            aggregate: { playerName: 'SnapB', analysedGames: 1 }, radarMetrics: [],
          });
          tx.oncomplete = () => { db.close(); resolve(); };
          tx.onerror = () => reject(tx.error);
        };
        req.onerror = () => reject(req.error);
      });
    });

    await page.goto('#/player/local%3Ascope_e2e?tab=overview&sessionId=e2e_batch_1&username=ScopeE2E');
    await page.getByRole('button', { name: 'Scope Filter' }).click();
    await expect(page.getByLabel('Profile scope mode')).toHaveValue('batch');
    await page.getByRole('button', { name: 'Reset to Complete Career' }).click();
    await page.getByRole('button', { name: /^Games$/ }).click();
    await page.reload();
    await expect(page).toHaveURL(/tab=games/);
    await expect(page).toHaveURL(/username=ScopeE2E/);
    await expect(page).not.toHaveURL(/sessionId=/);
    await page.getByRole('button', { name: 'Scope Filter' }).click();
    await expect(page.getByLabel('Profile scope mode')).toHaveValue('career');

    // D. Compare Snapshots player identification + Date Range presets + Tablet 768x1024 overflow check
    await page.setViewportSize({ width: 768, height: 1024 });
    await page.goto('#/compare');
    await page.getByRole('button', { name: 'Date Range & Snapshots' }).click();
    await expect(page.locator('#compare-snapshot-a')).toContainText('SnapW · Review: SnapW vs SnapB');
    await expect(page.locator('#compare-snapshot-a')).toContainText('SnapB · Review: SnapW vs SnapB');
    await page.locator('#compare-snapshot-a').selectOption('snap_a_w');
    await page.locator('#compare-snapshot-b').selectOption('snap_b_b');
    const legend = page.getByRole('group', { name: 'Player series legend' });
    await expect(legend).toContainText('SnapW ·');
    await expect(legend).toContainText('SnapB ·');
    const compareTabletOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    expect(compareTabletOverflow).toBe(false);

    expect(errors).toEqual([]);
  });

  test('Phase 10 Turning Points Review Studio workflow, pre-move landing, Better Move exploration, graph sync, deep links, and viewports', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));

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
          ] as Array<[string, string | null]>) {
            if (!db.objectStoreNames.contains(name)) {
              db.createObjectStore(name, key ? { keyPath: key } : undefined);
            }
          }
        };
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(['games', 'analysisResults'], 'readwrite');
          tx.objectStore('games').put({
            id: 'p10_e2e_scholars',
            platform: 'pgn_upload',
            white: 'WhiteTest',
            black: 'BlackTest',
            result: '1-0',
            date: '2026.12.18',
            timeClass: 'rapid',
            pgn: '1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7# 1-0',
            plyCount: 7,
          });
          tx.objectStore('analysisResults').put({
            gameId: 'p10_e2e_scholars',
            analyzedAt: '2026-12-18T12:00:00Z',
            engineVersion: 'Stockfish 19 NNUE',
            targetDepth: 15,
            whiteAccuracy: 96.4,
            blackAccuracy: 52.8,
            whiteAcpl: 8,
            blackAcpl: 190,
            totalPlies: 7,
            whiteClassifications: { brilliant: 0, great: 0, best: 3, excellent: 1, good: 0, book: 0, inaccuracy: 0, mistake: 0, blunder: 0, missed_win: 0, forced: 0, unevaluated: 0 },
            blackClassifications: { brilliant: 0, great: 0, best: 1, excellent: 1, good: 0, book: 0, inaccuracy: 0, mistake: 0, blunder: 1, missed_win: 0, forced: 0, unevaluated: 0 },
            moves: [
              { ply: 1, turn: 'w', san: 'e4', uci: 'e2e4', fenBefore: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', fenAfter: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1', evalBefore: { depth: 15, bestMove: 'e2e4', score: { type: 'cp', value: 25 }, pv: ['e2e4'] }, evalAfter: { depth: 15, bestMove: 'e7e5', score: { type: 'cp', value: 25 }, pv: ['e7e5'] }, wdlBefore: { white: 22, draw: 58, black: 20, source: 'stockfish_wdl' }, wdlAfter: { white: 22, draw: 58, black: 20, source: 'stockfish_wdl' }, bestMove: 'e2e4', bestMoveSan: 'e4', centipawnLoss: 0, winProbabilityBefore: 53, winProbabilityAfter: 53, accuracy: 100, isEvaluated: true, classification: 'best', commentary: '', phase: 'opening' },
              { ply: 2, turn: 'b', san: 'e5', uci: 'e7e5', fenBefore: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1', fenAfter: 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2', evalBefore: { depth: 15, bestMove: 'e7e5', score: { type: 'cp', value: 25 }, pv: ['e7e5'] }, evalAfter: { depth: 15, bestMove: 'f1c4', score: { type: 'cp', value: 28 }, pv: ['f1c4'] }, wdlBefore: { white: 22, draw: 58, black: 20, source: 'stockfish_wdl' }, wdlAfter: { white: 22, draw: 58, black: 20, source: 'stockfish_wdl' }, bestMove: 'e7e5', bestMoveSan: 'e5', centipawnLoss: 3, winProbabilityBefore: 47, winProbabilityAfter: 46.8, accuracy: 99, isEvaluated: true, classification: 'best', commentary: '', phase: 'opening' },
              { ply: 3, turn: 'w', san: 'Bc4', uci: 'f1c4', fenBefore: 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2', fenAfter: 'rnbqkbnr/pppp1ppp/8/4p3/2B1P3/8/PPPP1PPP/RNBQK1NR b KQkq - 1 2', evalBefore: { depth: 15, bestMove: 'f1c4', score: { type: 'cp', value: 28 }, pv: ['f1c4'] }, evalAfter: { depth: 15, bestMove: 'b8c6', score: { type: 'cp', value: 20 }, pv: ['b8c6'] }, wdlBefore: { white: 22, draw: 58, black: 20, source: 'stockfish_wdl' }, wdlAfter: { white: 21, draw: 58, black: 21, source: 'stockfish_wdl' }, bestMove: 'f1c4', bestMoveSan: 'Bc4', centipawnLoss: 8, winProbabilityBefore: 53, winProbabilityAfter: 52, accuracy: 98, isEvaluated: true, classification: 'excellent', commentary: '', phase: 'opening' },
              { ply: 4, turn: 'b', san: 'Nc6', uci: 'b8c6', fenBefore: 'rnbqkbnr/pppp1ppp/8/4p3/2B1P3/8/PPPP1PPP/RNBQK1NR b KQkq - 1 2', fenAfter: 'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/8/PPPP1PPP/RNBQK1NR w KQkq - 2 3', evalBefore: { depth: 15, bestMove: 'b8c6', score: { type: 'cp', value: 20 }, pv: ['b8c6'] }, evalAfter: { depth: 15, bestMove: 'd1h5', score: { type: 'cp', value: 22 }, pv: ['d1h5'] }, wdlBefore: { white: 21, draw: 58, black: 21, source: 'stockfish_wdl' }, wdlAfter: { white: 22, draw: 57, black: 21, source: 'stockfish_wdl' }, bestMove: 'b8c6', bestMoveSan: 'Nc6', centipawnLoss: 2, winProbabilityBefore: 48, winProbabilityAfter: 47.8, accuracy: 99, isEvaluated: true, classification: 'best', commentary: '', phase: 'opening' },
              { ply: 5, turn: 'w', san: 'Qh5', uci: 'd1h5', fenBefore: 'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/8/PPPP1PPP/RNBQK1NR w KQkq - 2 3', fenAfter: 'r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 3 3', evalBefore: { depth: 15, bestMove: 'g1f3', score: { type: 'cp', value: 22 }, pv: ['g1f3', 'g8f6'] }, evalAfter: { depth: 15, bestMove: 'g7g6', score: { type: 'cp', value: -35 }, pv: ['g7g6', 'h5f3'] }, wdlBefore: { white: 22, draw: 57, black: 21, source: 'stockfish_wdl' }, wdlAfter: { white: 14, draw: 54, black: 32, source: 'stockfish_wdl' }, bestMove: 'g1f3', bestMoveSan: 'Nf3', centipawnLoss: 57, winProbabilityBefore: 52.2, winProbabilityAfter: 46, accuracy: 86, isEvaluated: true, classification: 'inaccuracy', commentary: '', phase: 'opening' },
              { ply: 6, turn: 'b', san: 'Nf6', uci: 'g8f6', fenBefore: 'r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 3 3', fenAfter: 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4', evalBefore: { depth: 15, bestMove: 'g7g6', score: { type: 'cp', value: -35 }, pv: ['g7g6', 'h5f3', 'g8f6'] }, evalAfter: { depth: 15, bestMove: 'h5f7', score: { type: 'mate', value: 1 }, pv: ['h5f7'] }, playedMoveScore: { type: 'mate', value: 1 }, wdlBefore: { white: 14, draw: 54, black: 32, source: 'stockfish_wdl' }, wdlAfter: { white: 100, draw: 0, black: 0, source: 'stockfish_wdl' }, bestMove: 'g7g6', bestMoveSan: 'g6', centipawnLoss: 960, winProbabilityBefore: 54, winProbabilityAfter: 0, accuracy: 0, isEvaluated: true, classification: 'blunder', commentary: '', phase: 'opening' },
              { ply: 7, turn: 'w', san: 'Qxf7#', uci: 'h5f7', fenBefore: 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4', fenAfter: 'r1bqkb1r/pppp1Qpp/2n2n2/4p3/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 0 4', evalBefore: { depth: 15, bestMove: 'h5f7', score: { type: 'mate', value: 1 }, pv: ['h5f7'] }, evalAfter: { depth: 0, bestMove: '', score: { type: 'mate', value: 1 }, pv: [] }, wdlBefore: { white: 100, draw: 0, black: 0, source: 'stockfish_wdl' }, wdlAfter: { white: 100, draw: 0, black: 0, source: 'terminal' }, bestMove: 'h5f7', bestMoveSan: 'Qxf7#', centipawnLoss: 0, winProbabilityBefore: 100, winProbabilityAfter: 100, accuracy: 100, isEvaluated: true, classification: 'best', commentary: '', phase: 'opening' },
            ],
          });
          tx.oncomplete = () => { db.close(); resolve(); };
          tx.onerror = () => reject(tx.error);
        };
        req.onerror = () => reject(req.error);
      });
    });

    await page.setViewportSize({ width: 1366, height: 768 });
    await page.goto('#/review?gameId=p10_e2e_scholars');
    await expect(page.getByTestId('turning-points-panel')).toBeVisible();
    await expect(page.getByTestId('comparison-mode-label')).toContainText('Before 3... Nf6??');
    await expect(page.getByTestId('turning-point-card-1')).toContainText('Biggest Turning Point');

    // Verify Played Move -> Better Move -> Reset Position round-trip without mutating saved PGN
    await page.getByTestId('btn-compare-played').click();
    await expect(page.getByTestId('comparison-mode-label')).toContainText('Played 3... Nf6??');

    await page.getByTestId('btn-compare-better').click();
    await expect(page.getByTestId('comparison-mode-label')).toContainText('3... g6');

    await page.getByRole('button', { name: 'Reset Position' }).click();
    await expect(page.getByTestId('comparison-mode-label')).toContainText('Before 3... Nf6??');

    // Verify timeline marker click jumps cleanly and Next Mistake stops at Review Complete
    await page.getByTestId('timeline-tp-marker-2').first().click();
    await expect(page.getByTestId('mistake-counter')).toContainText('Mistake 1 of 2');
    await page.getByTestId('btn-next-mistake').click();
    await expect(page.getByTestId('review-complete-badge')).toBeVisible();

    // Verify mobile viewport has zero horizontal overflow
    await page.setViewportSize({ width: 390, height: 844 });
    const mobileOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    expect(mobileOverflow).toBe(false);

    // Verify original PGN untouched in IndexedDB
    const storedPgn = await page.evaluate(async () => {
      const req = indexedDB.open('chess_player_analytics_db', 3);
      return await new Promise<string>((resolve) => {
        req.onsuccess = () => {
          const tx = req.result.transaction('games', 'readonly');
          const g = tx.objectStore('games').get('p10_e2e_scholars');
          g.onsuccess = () => { req.result.close(); resolve(g.result?.pgn || ''); };
        };
      });
    });
    expect(storedPgn).toBe('1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7# 1-0');

    // Verify explicit ?ply=2 deep link is preserved rather than overridden
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.goto('#/review?gameId=p10_e2e_scholars&ply=2');
    await expect(page.getByTestId('comparison-mode-label')).toContainText('Game continuation (ply 2)');

    expect(errors).toEqual([]);
  });

  test('9. Phase 11 Responsive Navigation (6 viewports, Dark & Light), Tools/Library, Samay Personal Batch Pages & Black-to-move FEN Review', async ({ page }) => {
    const errors = attachErrorListeners(page);
    await page.goto('#/');

    // Seed deterministic Samay batch + Black-to-move custom FEN game in disposable IndexedDB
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
          const tx = db.transaction(['games', 'analysisResults', 'sessions', 'playerIdentities'], 'readwrite');
          const g1 = {
            id: 'p11_e2e_1', platform: 'chesscom', white: 'Samay', black: 'OppOne', result: '1-0',
            date: '2026.12.18', timeClass: 'rapid',
            pgn: '[White "Samay"]\n[Black "OppOne"]\n[Result "1-0"]\n\n1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7# 1-0',
            plyCount: 7,
          };
          const g2 = {
            id: 'p11_e2e_2', platform: 'chesscom', white: 'Samay', black: 'OppOne', result: '1-0',
            date: '2026.12.18', timeClass: 'rapid',
            pgn: '[White "Samay"]\n[Black "OppOne"]\n[Result "1-0"]\n\n1. d4 d5 2. c4 e6 1-0',
            plyCount: 4,
          };
          const g3 = {
            id: 'p11_e2e_3', platform: 'chesscom', white: 'OppTwo', black: 'Samay', result: '0-1',
            date: '2026.12.18', timeClass: 'rapid',
            initialFen: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1',
            pgn: '[White "OppTwo"]\n[Black "Samay"]\n[Result "0-1"]\n[SetUp "1"]\n[FEN "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1"]\n\n1... e5 2. Nf3 Nc6 0-1',
            plyCount: 3,
          };
          const g4 = {
            id: 'p11_e2e_4', platform: 'chesscom', white: 'OtherA', black: 'OtherB', result: '1/2-1/2',
            date: '2026.12.18', timeClass: 'rapid',
            pgn: '[White "OtherA"]\n[Black "OtherB"]\n[Result "1/2-1/2"]\n\n1. c4 c5 1/2-1/2',
            plyCount: 2,
          };
          for (const g of [g1, g2, g3, g4]) tx.objectStore('games').put(g);

          const cls = (b: number, m = 0) => ({
            brilliant: b, great: 0, best: 3, excellent: 1, good: 0, book: 0,
            inaccuracy: 0, mistake: m, blunder: 0, missed_win: 0, forced: 0, unevaluated: 0,
          });
          const mkRes = (gid: string, wA: number, bA: number, wBr: number, bBr: number) => ({
            gameId: gid, analyzedAt: '2026-12-18T12:00:00Z', engineVersion: 'Stockfish 19 Lite',
            targetDepth: 10, whiteAccuracy: wA, blackAccuracy: bA, whiteAcpl: 14, blackAcpl: 42,
            whiteClassifications: cls(wBr), blackClassifications: cls(bBr), totalPlies: 4, moves: [],
          });
          const r1 = mkRes('p11_e2e_1', 90, 40, 4, 5);
          const r2 = mkRes('p11_e2e_2', 80, 50, 3, 4);
          const r3 = mkRes('p11_e2e_3', 60, 70, 3, 3);
          for (const r of [r1, r2, r3]) tx.objectStore('analysisResults').put(r);

          tx.objectStore('sessions').put({
            id: 'p11_e2e_session', title: 'Samay Personal Batch', player: 'Samay',
            focusPlayerId: 'chesscom:samay', focusPlatform: 'chesscom', platform: 'chesscom',
            createdAt: '2026-12-18T12:00:00Z', updatedAt: '2026-12-18T12:00:00Z', status: 'paused',
            settings: { preset: 'fast', depth: 10, threads: 1, hashMb: 32, sessionTimeLimitMinutes: 0, boardTheme: 'green', soundEnabled: false },
            gameIds: ['p11_e2e_1', 'p11_e2e_2', 'p11_e2e_3', 'p11_e2e_4'],
            games: [g1, g2, g3, g4],
            completedGameIds: ['p11_e2e_1', 'p11_e2e_2', 'p11_e2e_3'],
            currentGameIndex: 3, currentPly: 0, totalPliesInCurrentGame: 2,
            completedResults: { p11_e2e_1: r1, p11_e2e_2: r2, p11_e2e_3: r3 },
            gameAccuracies: { p11_e2e_1: 90, p11_e2e_2: 80, p11_e2e_3: 70 },
            runningAverageAccuracy: 80,
          });
          tx.objectStore('playerIdentities').put({
            playerId: 'chesscom:samay', canonicalKey: 'chesscom:samay', platform: 'chesscom',
            username: 'Samay', usernameHistory: [], firstRecordedAt: '2026-12-18',
            importedGameCount: 3, analysedGameCount: 3, currentRatings: {},
          });
          tx.oncomplete = () => { db.close(); resolve(); };
          tx.onerror = () => reject(tx.error);
        };
      });
    });

    const viewports = [
      { width: 360, height: 800, isMobile: true },
      { width: 390, height: 844, isMobile: true },
      { width: 412, height: 915, isMobile: true },
      { width: 768, height: 1024, isMobile: false },
      { width: 1366, height: 768, isMobile: false },
      { width: 1920, height: 1080, isMobile: false },
    ];

    for (const theme of ['dark', 'light'] as const) {
      await page.goto('#/settings');
      await page.getByRole('button', { name: theme === 'light' ? /Light Day/i : /Dark Charcoal/i }).click();

      for (const vp of viewports) {
        await page.setViewportSize({ width: vp.width, height: vp.height });
        await page.goto('#/analysis/session/p11_e2e_session');
        await expect(page.getByTestId('personal-accuracy-headline')).toHaveText('80%');
        expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)).toBe(false);

        if (vp.isMobile) {
          await expect(page.getByTestId('mobile-bottom-nav')).toBeVisible();
          await expect(page.getByTestId('mobile-top-header')).toBeVisible();
          await expect(page.getByTestId('mobile-top-header')).not.toContainText(/\bLive\b/);
          await expect(page.getByTestId('mobile-top-header')).not.toContainText(/\bStats\b/);
        } else {
          await expect(page.getByTestId('mobile-bottom-nav')).toBeHidden();
          await expect(page.getByRole('navigation', { name: 'Primary Navigation' })).toBeVisible();
        }
      }
    }

    // Verify 360x800 first-viewport fits Focus, Progress, Headline, White/Black & Pause/Resume
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto('#/analysis/session/p11_e2e_session');
    const headlineBox = await page.getByTestId('personal-accuracy-headline').boundingBox();
    expect(headlineBox).toBeTruthy();
    expect(headlineBox!.y + headlineBox!.height).toBeLessThanOrEqual(730);

    // Check child batch subpages & Black-to-move custom FEN Review deep link
    await page.goto('#/analysis/session/p11_e2e_session/moves');
    await expect(page.getByRole('heading', { name: 'Move Statistics' })).toBeVisible();
    await expect(page.locator('body')).toContainText('10');

    await page.goto('#/analysis/session/p11_e2e_session/diagnostics');
    await expect(page.getByRole('heading', { name: 'Engine & Worker Diagnostics' })).toBeVisible();
    await expect(page.getByText(/Busy Workers/i).locator('..')).toContainText('0');

    await page.goto('#/analysis/session/p11_e2e_session/games');
    await expect(page.getByRole('heading', { name: 'Analysed Games' })).toBeVisible();
    await page.locator('a[href*="p11_e2e_3"]').first().click();
    await expect(page).toHaveURL(/#\/review\?gameId=p11_e2e_3/);
    await expect(page.locator('[data-square]').first()).toBeVisible();

    // Tools -> Library navigation + Settings dark restore
    await page.goto('#/tools');
    await expect(page.getByRole('link', { name: /Saved Library/i })).toBeVisible();
    await page.goto('#/settings');
    await page.getByRole('button', { name: /Dark Charcoal/i }).click();

    expect(errors).toEqual([]);
  });

  test('10. Phase 11 Real Parallel Stockfish Batch Execution & Reload Safety', async ({ page }) => {
    const errors = attachErrorListeners(page);
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.goto('#/import');

    const realBatchPgns = [
      '[Event "Parallel 1"]\n[White "ParUser"]\n[Black "ParOpp1"]\n[Result "1-0"]\n\n1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 1-0',
      '[Event "Parallel 2"]\n[White "ParOpp2"]\n[Black "ParUser"]\n[Result "0-1"]\n\n1. d4 Nf6 2. c4 e6 3. Nc3 Bb4 0-1',
      '[Event "Parallel 3"]\n[White "ParUser"]\n[Black "ParOpp1"]\n[Result "1/2-1/2"]\n\n1. c4 e5 2. Nc3 Nf6 1/2-1/2',
    ].join('\n\n');

    await page.locator('textarea').fill(realBatchPgns);
    await page.getByRole('button', { name: /Parse & Preview PGN/i }).click();
    await expect(page.getByTestId('pending-pgn-preview')).toBeVisible();
    await page.getByRole('button', { name: /Import & Analyse Selected \(3\)/i }).click();
    await expect(page).toHaveURL(/#\/analysis/);
    await expect(page.getByRole('heading', { name: 'Batch Analysis' })).toBeVisible({ timeout: 10000 });

    await expect(page.getByText('ParUser', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: /Advanced/i }).click();
    await page.getByRole('button', { name: /Fast \(d10\)/i }).click();
    await page.getByRole('button', { name: /Start Analysis/i }).click();
    await expect(page).toHaveURL(/#\/analysis\/session\//);

    await page.waitForFunction(
      () => /\b3\s*\/\s*3\s*Completed\b/i.test(document.body.innerText),
      { timeout: 120_000 }
    );
    await expect(page.getByTestId('session-status-badge')).toContainText(/Completed/i);

    // Reloading completed session must stay completed and never re-launch Stockfish workers
    await page.reload();
    await expect(page.getByTestId('session-status-badge')).toContainText(/Completed/i);
    await expect(page.getByTestId('personal-accuracy-headline')).not.toHaveText('—');

    expect(errors).toEqual([]);
  });
});
