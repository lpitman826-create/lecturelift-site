// "Share this session" in the planner's session panel.
const { test, expect } = require('@playwright/test');

async function openSession(page) {
  await page.goto('/#home');
  await page.evaluate(() => (document.querySelector('#grid button.c.g') || document.querySelector('#grid button.c.r')).click());
  await expect(page.locator('#sessInfo')).toBeVisible();
}

test('uses the phone share sheet with the session and a link', async ({ page }) => {
  await page.addInitScript(() => { navigator.share = (d) => { window.__shared = d; return Promise.resolve(); }; });
  await openSession(page);
  await page.click('#sessShare');
  const shared = await page.evaluate(() => window.__shared);
  expect(shared.title).toBe('My LectureLift session');
  expect(shared.text).toMatch(/^\w+day \d{1,2}:\d\d: /);
  expect(shared.text).toContain('\n- ');
  expect(shared.text).toContain('https://lecturelift.co.uk');
});

test('cancelling the share sheet shows nothing', async ({ page }) => {
  await page.addInitScript(() => { navigator.share = () => { const e = new Error('cancel'); e.name = 'AbortError'; return Promise.reject(e); }; });
  await openSession(page);
  await page.click('#sessShare');
  await page.waitForTimeout(200);
  await expect(page.locator('#sessShareMsg')).toHaveText('');
  await expect(page.locator('#sessShareBox')).toBeHidden();
});

test('copies to the clipboard without a share sheet', async ({ page }) => {
  await page.addInitScript(() => {
    delete Navigator.prototype.share;
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: (t) => { window.__copied = t; return Promise.resolve(); } } });
  });
  await openSession(page);
  await page.click('#sessShare');
  await expect(page.locator('#sessShareMsg')).toHaveText(/Copied/);
  expect(await page.evaluate(() => window.__copied)).toContain('LectureLift');
});

test('shows text to copy by hand when nothing else works', async ({ page }) => {
  await page.addInitScript(() => {
    delete Navigator.prototype.share;
    Object.defineProperty(navigator, 'clipboard', { value: undefined });
  });
  await openSession(page);
  await page.click('#sessShare');
  await expect(page.locator('#sessShareTxt')).toBeVisible();
  await expect(page.locator('#sessShareTxt')).toHaveValue(/lecturelift\.co\.uk/);
});
