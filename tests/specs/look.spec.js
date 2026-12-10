// v105 look refresh: the site font loads from this site, and the Plus bar stays on one line on a phone.
const { test, expect } = require('@playwright/test');
const { watchErrors, noSidewaysScroll } = require('./helpers');

test('@quick the site font loads and the Plus bar close button sits beside its text', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/#exercises');
  await page.evaluate(() => document.fonts.ready);
  expect(await page.evaluate(() => document.fonts.check('16px "Plus Jakarta Sans"'))).toBe(true);
  const bar = page.locator('#plusBar');
  await expect(bar).toBeVisible();
  const x = await page.locator('#plusBarX').boundingBox(), go = await page.locator('#plusBarLink').boundingBox();
  expect(Math.abs((x.y + x.height / 2) - (go.y + go.height / 2))).toBeLessThan(6);
  expect((await bar.boundingBox()).height).toBeLessThan(70);
  await noSidewaysScroll(page);
  expect(errors).toEqual([]);
});

test('the Welsh menu fits a phone screen without scrolling sideways', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('ll-lang-v1', 'cy'));
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('lang', 'cy');
  const nav = await page.evaluate(() => { const n = document.querySelector('header nav'); return n.scrollWidth - n.clientWidth; });
  expect(nav).toBeLessThanOrEqual(1);
});
