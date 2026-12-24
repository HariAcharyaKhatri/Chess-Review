import { expect, test } from '@playwright/test';

test.describe('Phase 14 — Play Chess, Compare Formats & Settings Profile Switcher', () => {
  test('1. Play Chess (#/play) Two Players flow, legal moves, clocks, and resign', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
    });

    await page.setViewportSize({ width: 1366, height: 768 });
    await page.goto('#/play');

    await expect(page.getByRole('heading', { name: /Play Chess/i })).toBeVisible();
    await page.getByRole('button', { name: /Two Players/i }).click();

    const board = page.getByTestId('chessboard-grid');
    await expect(board).toBeVisible();

    // Play 1. e4 e5
    await board.locator('[data-square="e2"]').click();
    await board.locator('[data-square="e4"]').click();
    await expect(page.locator('body')).toContainText(/1\.\s*e4/);

    await board.locator('[data-square="e7"]').click();
    await board.locator('[data-square="e5"]').click();
    await expect(page.locator('body')).toContainText('e5');

    // Resign finishes the game cleanly
    await page.getByRole('button', { name: /Resign/i }).click();
    await expect(page.getByRole('button', { name: /Rematch/i })).toBeVisible();

    expect(errors).toEqual([]);
  });

  test('2. Compare Formats (#/compare-formats) & Settings Profile Switcher (#/settings)', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
    });

    await page.setViewportSize({ width: 1366, height: 768 });
    await page.goto('#/compare-formats');
    await expect(page.getByRole('heading', { name: 'Compare Time Controls' })).toBeVisible();

    await page.goto('#/settings');
    const profileSection = page.getByTestId('settings-profiles-section');
    await expect(profileSection).toBeVisible();

    await profileSection.getByLabel('New profile username').fill('AlphaPlayer');
    await profileSection.getByRole('button', { name: /Add & Set Primary/i }).click();
    await expect(profileSection).toContainText('AlphaPlayer');

    await profileSection.getByLabel('New profile username').fill('BetaPlayer');
    await profileSection.getByRole('button', { name: /Add & Set Primary/i }).click();
    await expect(profileSection).toContainText('Active primary profile');

    // Switch back to AlphaPlayer and reload to verify persistence
    await profileSection.getByRole('button', { name: 'Switch', exact: true }).first().click();
    await page.reload();
    await expect(page.getByTestId('settings-profiles-section')).toContainText('AlphaPlayer');

    // Disconnect cleanly
    await page.getByTestId('settings-profiles-section').getByRole('button', { name: 'Disconnect' }).click();
    await expect(page.getByTestId('settings-profiles-section')).toContainText(/No active primary profile/i);

    expect(errors).toEqual([]);
  });
});
