import { expect, test } from '@playwright/test';

test('Coach explains real Stockfish moves, retains a solve and scopes training to the selected user', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await page.goto('#/import');
  await page.locator('textarea').fill(`[Event "Coach test"]
[Site "Local"]
[Date "2026.12.12"]
[White "WhiteTest"]
[Black "BlackTest"]
[Result "1-0"]
[WhiteElo "1500"]
[BlackElo "1250"]
[TimeControl "600+5"]

1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7# 1-0`);
  await page
    .getByRole('button', { name: /Parse & Preview PGN/i })
    .first()
    .click();
  await page
    .getByRole('button', { name: /Quick \(d10\)/i })
    .first()
    .click();
  const card = page.getByTestId('acharya-hari');
  await expect(card).toBeVisible({ timeout: 90000 });
  await expect(card).toContainText('Acharya Hari');
  await card.getByRole('button', { name: 'Show me', exact: true }).click();
  const modal = page.getByRole('dialog', { name: 'Acharya Hari practice' });
  await expect(modal.getByTestId('chessboard-grid')).toBeVisible();
  await modal.getByRole('button', { name: 'Step' }).click();
  await expect(modal).toContainText('1 /');
  await page.keyboard.press('Escape');
  await card.getByRole('button', { name: 'Try again', exact: true }).click();
  await expect(modal).toContainText('Find the best move');
  await modal.getByRole('button', { name: 'Close practice' }).click();
  await card.getByRole('button', { name: 'Switch coach language' }).click();
  await expect(card).toContainText('लाइन देखो');
  await card.getByRole('button', { name: 'Switch coach language' }).click();
  await card.getByRole('link', { name: 'Acharya Hari' }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByTestId('coach-profile')).toHaveCount(0);
  await page.getByRole('button', { name: /BlackTest/ }).click();
  const profile = page.getByTestId('coach-profile');
  await expect(profile).toContainText('Recorded rating 1250');
  await expect(profile).toContainText('1/1 recent games used');
  await profile.getByRole('button', { name: 'Plan', exact: true }).click();
  await expect(profile).toContainText('Suggested reading');
  await profile.getByRole('button', { name: /Puzzles/ }).click();
  const practice = page.getByTestId('coach-practice');
  await expect(practice).toContainText('Black to move');
  const best = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve) => {
      const r = indexedDB.open('chess_player_analytics_db');
      r.onsuccess = () => resolve(r.result);
    });
    const [result] = await new Promise<any[]>((resolve) => {
      const r = db.transaction('analysisResults').objectStore('analysisResults').getAll();
      r.onsuccess = () => resolve(r.result);
    });
    db.close();
    return result.moves
      .filter((m: any) => m.turn === 'b')
      .sort((a: any, b: any) => b.centipawnLoss - a.centipawnLoss)[0].bestMove as string;
  });
  for (const square of [best.slice(0, 2), best.slice(2, 4)])
    await practice.locator('[data-square="' + square + '"]').click();
  await expect(practice).toContainText('Correct!');
  await expect(practice.getByTestId('chessboard-grid')).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth))
    .toBeLessThanOrEqual(0);
  await page.reload();
  await expect(profile).toContainText('Recorded rating 1250');
  expect(
    await page.evaluate(() =>
      Object.values(JSON.parse(localStorage.getItem('chess_review_puzzle_srs_v1') || '{}')).some(
        (p: any) => p.solvedCount === 1,
      ),
    ),
  ).toBe(true);
  await page.getByRole('button', { name: /\d+ ideas/ }).click();
  await page.getByRole('searchbox', { name: 'Search chess ideas' }).fill('Alekhine');
  await expect(page.getByText('Alekhine’s Gun', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Queen in front', exact: true }).click();
  await expect(page.getByText(/Here Black has Rxd5/)).toBeVisible();
  expect(errors).toEqual([]);
});
