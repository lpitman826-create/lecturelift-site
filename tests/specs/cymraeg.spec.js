// Cymraeg: the footer switch translates the main pages, is remembered, and switches back cleanly.
const { test, expect } = require('@playwright/test');
const { watchErrors, withProfile, noSidewaysScroll } = require('./helpers');

test('switches the planner to Welsh and back to English', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/#home');
  await page.click('#langBtn');
  await expect(page.locator('html')).toHaveAttribute('lang', 'cy');
  await expect(page.locator('header nav')).toContainText('Ymarferion');
  await expect(page.locator('#langBtn')).toHaveText('English');
  await expect(page.locator('#view-home h1.pub')).toContainText('Cynlluniau campfa');
  await noSidewaysScroll(page);
  await page.click('#langBtn');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en-GB');
  await expect(page.locator('header nav')).toContainText('Exercises');
  await expect(page.locator('#view-home h1.pub')).toContainText('Gym plans that fit');
  await expect(page.locator('#langBtn')).toHaveText('Cymraeg');
  expect(errors).toEqual([]);
});

test('the choice is remembered and new content is translated too', async ({ page }) => {
  await withProfile(page, 'Lewis');
  await page.addInitScript(() => { localStorage.setItem('ll-lang-v1', 'cy'); });
  await page.goto('/#app');
  await expect(page.locator('html')).toHaveAttribute('lang', 'cy');
  await expect(page.locator('#appRefH')).toHaveText('Gwahodd ffrind, cael mis am ddim');
  await expect(page.locator('#appHello')).toContainText(/(Bore da|Prynhawn da|Noswaith dda), Lewis/);
  await page.goto('/#home');
  await expect(page.locator('#grid')).toContainText('Darlith');
});

test('pages not yet in Welsh show a short note', async ({ page }) => {
  await page.addInitScript(() => { localStorage.setItem('ll-lang-v1', 'cy'); });
  await page.goto('/#faq');
  await expect(page.locator('#cyNote')).toBeVisible();
  await page.goto('/#home');
  await expect(page.locator('#cyNote')).toBeHidden();
});
