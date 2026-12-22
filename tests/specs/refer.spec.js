// "Invite a friend" on the More page: personal code, share link, and arriving from someone's link.
const { test, expect } = require('@playwright/test');
const { watchErrors, withProfile, noSidewaysScroll } = require('./helpers');

test('shows a stable six-character code and shares a link with it', async ({ page }) => {
  const errors = watchErrors(page);
  await withProfile(page);
  await page.addInitScript(() => { navigator.share = (d) => { window.__shared = d; return Promise.resolve(); }; });
  await page.goto('/#more');
  const code = page.locator('#refCode');
  await expect(code).toHaveText(/^[A-HJ-NP-Z2-9]{6}$/);
  await expect(page.locator('#refBox')).toBeHidden();
  const first = await code.textContent();
  await page.click('#refShare');
  const shared = await page.evaluate(() => window.__shared);
  expect(shared.url).toBe('https://lecturelift.co.uk/?ref=' + first);
  expect(await page.locator('#refWa').getAttribute('href')).toContain(encodeURIComponent('?ref=' + first));
  await page.reload();
  await expect(code).toHaveText(first);
  await noSidewaysScroll(page);
  expect(errors).toEqual([]);
});

test('copies the link when there is no share sheet', async ({ page }) => {
  await withProfile(page);
  await page.addInitScript(() => {
    delete Navigator.prototype.share;
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: (t) => { window.__copied = t; return Promise.resolve(); } } });
  });
  await page.goto('/#more');
  await page.click('#refShare');
  await expect(page.locator('#refMsg')).toHaveText(/copied/);
  expect(await page.evaluate(() => window.__copied)).toContain('lecturelift.co.uk/?ref=');
});

test('an invite link is remembered, tidied from the address and shown', async ({ page }) => {
  await withProfile(page);
  await page.goto('/?ref=abc234#app');
  expect(page.url()).not.toContain('ref=');
  expect(page.url()).toContain('#app');
  expect(await page.evaluate(() => localStorage.getItem('ll-ref-from-v1'))).toBe('ABC234');
  await page.goto('/#more');
  await expect(page.locator('#refFrom')).toBeVisible();
  await expect(page.locator('#refFrom')).toContainText('ABC234');
});

test('a bad or own code is ignored', async ({ page }) => {
  await withProfile(page);
  await page.addInitScript(() => { localStorage.setItem('ll-ref-code-v1', 'QQQ222'); });
  await page.goto('/?ref=QQQ222#app');
  expect(await page.evaluate(() => localStorage.getItem('ll-ref-from-v1'))).toBeNull();
  await page.goto('/?ref=<b>x#app');
  expect(await page.evaluate(() => localStorage.getItem('ll-ref-from-v1'))).toBeNull();
  await page.goto('/#more');
  await expect(page.locator('#refCode')).toBeVisible();
  await expect(page.locator('#refFrom')).toBeHidden();
});
