const { test, expect } = require('@playwright/test');
const { noSidewaysScroll } = require('./helpers');
test('proof strip shows Ethan\'s paraphrased feedback, no quote marks', async ({ page }) => {
  await page.goto('/#home');
  const s = page.locator('#proof');
  await expect(s).toBeVisible();
  await expect(s).toContainText('Ethan');
  await expect(s).toContainText('Football player');
  expect(await s.innerText()).not.toMatch(/[“”"]/);
});
test('proof strip is in Welsh', async ({ page }) => {
  await page.addInitScript(() => { localStorage.setItem('ll-lang-v1', 'cy'); });
  await page.goto('/#home');
  await expect(page.locator('#proofH')).toHaveText('Yn syth gan chwaraewr');
  await expect(page.locator('#proof')).toContainText('Chwaraewr pêl-droed');
});
