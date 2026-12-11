import { test, expect } from '@playwright/test';

test('wall boots with 60 stalls and a sealed green mark', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.stall-card')).toHaveCount(60);
  // At least one official mark host exists and is visible.
  const marks = page.locator('[data-official-mark="1"]');
  expect(await marks.count()).toBe(60);
  const firstGreen = page.locator('.stall-card[data-green="1"] [data-official-mark="1"]').first();
  await expect(firstGreen).toBeVisible();
});
