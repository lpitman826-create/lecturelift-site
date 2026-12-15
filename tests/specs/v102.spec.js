// v102: Copy my plan shows a visible confirmation; the blog page puts post dates in Welsh when the site is Welsh.
const { test, expect } = require('@playwright/test');

test('@quick Copy my plan shows a tick and bold status', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {});
  await page.goto('/');
  await page.click('#copyPlan');
  await expect(page.locator('#copyPlan')).toHaveClass(/chip-ok/);
  await expect(page.locator('#copyStatus')).toHaveClass(/ok/);
  await expect(page.locator('#copyStatus')).not.toHaveText('');
});
