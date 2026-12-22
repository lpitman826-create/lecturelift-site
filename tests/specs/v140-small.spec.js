// v140: small fixes. The Privacy page covers what the site really does, history can be cleared and brought back, and fold-outs look like fold-outs.
const { test, expect } = require('@playwright/test');
const { withProfile } = require('./helpers');

test('the Privacy page covers squad replies, the squad page, gifts and how to complain', async ({ page }) => {
  await page.goto('/#privacy');
  const p = page.locator('#view-privacy');
  for (const t of ['whether you say you can make each session', 'Each squad also has its own page', 'If you buy a gift pass', 'We will confirm we have it within 30 days']) await expect(p).toContainText(t);
});

test('clearing the progress history is free, and can be undone', async ({ page }) => {
  await withProfile(page);
  await page.goto('/#progress');
  await page.evaluate(() => localStorage.setItem('lecturelift-plus-v1', JSON.stringify(Object.assign(JSON.parse(localStorage.getItem('lecturelift-plus-v1') || '{}'), { history: [{ on: '2026-12-13', planned: 5, done: 4, mins: 180 }] }))));
  await page.reload();
  await expect(page.locator('#pgBars .bar-col')).toHaveCount(1);
  await page.click('#pgReset');
  await expect(page.locator('#pgBars .bar-col')).toHaveCount(0);
  await page.click('#llToastBtn');
  await expect(page.locator('#pgBars .bar-col')).toHaveCount(1);
});

test('fold-outs show a sign that they open, and the day view does not ask people to swipe', async ({ page }) => {
  await page.goto('/#home');
  const none = await page.evaluate(() => [...document.querySelectorAll('summary')].filter((s) => {
    const has = (w) => { const c = getComputedStyle(s, w).content; return c !== 'none' && c !== 'normal'; };
    return has('::before') === has('::after');               // no sign at all, or two of them
  }).map((s) => s.textContent.trim().slice(0, 60)));
  expect(none).toEqual([]);
  const hint = page.locator('#planner .swipehint').first();
  await page.locator('#planner button', { hasText: /^Week$/ }).click();
  await expect(hint).toBeVisible();
  await page.locator('#planner button', { hasText: /^Day$/ }).click();
  await expect(hint).toBeHidden();
  const today = page.locator('.chip[data-today]');               // a dot marks today on a phone (v141), and the button says so out loud
  expect(await today.evaluate((e) => { const c = getComputedStyle(e, '::after'); return [c.content, parseFloat(c.width) > 3]; })).toEqual(['""', true]);
  await expect(today).toHaveAttribute('aria-label', /\(today\)$/);
});
test('a page change moves the focus to the heading, but not away from a box someone has already tapped', async ({ page }) => {
  const focus = () => page.evaluate(() => { const a = document.activeElement; return a.id || a.tagName; });
  const open = (hash, tap) => page.evaluate(([h, id]) => new Promise((done) => { addEventListener('hashchange', () => { if (id) document.getElementById(id).focus(); setTimeout(done, 200); }, { once: true }); location.hash = h; }), [hash, tap]);
  await page.goto('/#about');
  await open('#plus');
  expect(await page.evaluate(() => { const a = document.activeElement; return [/^H[12]$/.test(a.tagName), a.closest('main').id]; })).toEqual([true, 'view-plus']);
  await open('#about');
  await open('#progress', 'bwIn');
  expect(await focus()).toBe('bwIn');
});
