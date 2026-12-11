const { test, expect } = require('@playwright/test');
test('WhatsApp share links are tagged src=wa', async ({ page }) => {
  await page.goto('/');
  const href = await page.locator('#waFoot').getAttribute('href');
  expect(decodeURIComponent(href)).toContain('lecturelift.co.uk/?src=wa');
});
test('no sign-up nudge when signed in or already shown', async ({ page }) => {
  await page.addInitScript(() => { localStorage.setItem('ll-signup-nudge-v1', '1'); });
  await page.goto('/');
  await page.waitForTimeout(2500);
  await expect(page.locator('#llToastBtn')).toBeHidden();
});
