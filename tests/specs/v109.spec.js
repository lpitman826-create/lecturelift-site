// v109: fixes from the full test on 10 Dec 2026 (see /mnt/project-files/audit/full-test-10-dec.md).
const { test, expect } = require('@playwright/test');
const { watchErrors, withProfile, mockAccounts } = require('./helpers');

test('the "Join the list" link in the dark closing banner is white, in light and dark mode', async ({ page }) => {
  await page.goto('/');
  const link = page.locator('#join .ctalist a');
  await link.scrollIntoViewIfNeeded();
  await expect(link).toHaveCSS('color', 'rgb(255, 255, 255)');
});

test('big headings keep a real gap between words', async ({ page }) => {
  await page.goto('/');
  const ws = await page.locator('#view-home h1.pub').evaluate((h) => parseFloat(getComputedStyle(h).wordSpacing));
  expect(ws).toBeGreaterThan(2);
  const ws2 = await page.locator('#join h2').evaluate((h) => parseFloat(getComputedStyle(h).wordSpacing));
  expect(ws2).toBeGreaterThan(0);
});

test('@quick tapping a planned session while adding lectures offers "Mark as lecture" first, and it works', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/#planner');
  await page.click('#clr');
  await page.click('[data-showday="0"]');
  const cell = page.locator('#grid button[data-d="0"][data-s="6"]');
  await expect(cell).toContainText('Gym');
  await cell.click();
  const busy = page.locator('#sessBlock');
  await expect(busy).toHaveText('Mark as lecture');
  // the button is on screen straight away, not below a long list of exercises
  await expect.poll(() => busy.evaluate((b) => { const r = b.getBoundingClientRect(); return r.top > 0 && r.bottom < window.innerHeight; })).toBe(true);
  // opening a session changes nothing, so no "Saved" note
  await page.waitForTimeout(1000);
  await expect(page.locator('#llToast')).toBeHidden();
  await busy.click();
  await expect(cell).toContainText('Lecture');
  await expect(page.locator('#sessInfo')).toBeHidden();
  // with "Match" picked under the grid, the button says so
  await page.click('.chip[data-mark="3"]');
  await page.click('[data-showday="1"]');
  await page.locator('#grid button[data-d="1"][data-s="6"]').click();
  await expect(busy).toHaveText('Mark as match');
  expect(errors).toEqual([]);
});

test('the Undo note and a second note do not sit on top of each other', async ({ page }) => {
  await page.goto('/#planner');
  await page.click('#clr');
  await expect(page.locator('#toast')).toBeVisible();
  await page.evaluate(() => window.LLToast('Saved'));
  await page.waitForTimeout(500);   // let both notes finish sliding in
  const a = await page.locator('#toast').boundingBox(), b = await page.locator('#llToast').boundingBox();
  expect(b.y + b.height).toBeLessThanOrEqual(a.y + 1);
});

test('My space shows the date the British way', async ({ page }) => {
  await withProfile(page);
  await page.clock.setFixedTime(new Date('2026-12-10T10:00:00'));
  await page.goto('/#app');
  await expect(page.locator('#appDate')).toHaveText('Thursday 10 December');
});

test('footer headings sit at the right level for screen readers', async ({ page }) => {
  await page.goto('/');
  const levels = await page.locator('.sitefoot h4').evaluateAll((hs) => hs.map((h) => h.getAttribute('aria-level')));
  expect(levels.length).toBeGreaterThan(0);
  expect(levels.every((l) => l === '2')).toBe(true);
});

test('the site will not run inside another website\'s frame', async ({ page, baseURL }) => {
  // tests/fixtures/framed.html, opened at 127.0.0.1, puts the site (at localhost, so another origin) in a frame
  const outside = baseURL.replace('localhost', '127.0.0.1') + 'tests/fixtures/framed.html';
  await page.goto(outside);
  await expect.poll(async () => {
    const f = page.frames().find((x) => x !== page.mainFrame() && x.url().startsWith(baseURL));
    return f ? f.evaluate(() => getComputedStyle(document.documentElement).display).catch(() => 'loading') : 'no frame yet';
  }).toBe('none');
  expect(page.url()).toBe(outside);   // and it never takes over the other page without a click
});

// Sign-in links from emails. Supabase is faked (mockAccounts).
const ME = { id: 'uid-1', email: 'l@example.com', password: 'password123', name: 'Lewis' };
const LINK = '/#access_token=at-uid-1&refresh_token=rt-uid-1&expires_in=3600&token_type=bearer&type=signup';
const auth = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('ll-auth-v1') || 'null'));

test('@quick a sign-in link this device did not ask for says whose account it opens, and waits for a yes', async ({ page, context }) => {
  const errors = watchErrors(page), state = {};
  await mockAccounts(context, state);
  state.users[ME.email] = Object.assign({}, ME);
  await page.goto(LINK);
  const card = page.locator('#cpLinkOk');
  await expect(card).toBeVisible();
  await expect(page.locator('#cpLoWho')).toHaveText('l@example.com');
  expect(await auth(page)).toBeNull();
  await page.click('#cpLoYes');
  await expect.poll(async () => (await auth(page) || {}).access_token).toBe('at-uid-1');
  await expect(card).toBeHidden();
  expect(errors).toEqual([]);
});

test('saying "No, this is not me" to a sign-in link leaves the device signed out', async ({ page, context }) => {
  const state = {};
  await mockAccounts(context, state);
  state.users[ME.email] = Object.assign({}, ME);
  await page.goto(LINK);
  await page.click('#cpLoNo');
  await expect(page.locator('#cpLinkOk')).toBeHidden();
  await expect(page.locator('#cpLiMsg')).toHaveText('You are not signed in. Log in below if you meant to.');
  await page.waitForTimeout(500);
  expect(await auth(page)).toBeNull();
});

test('a confirm link on the device that just signed up still signs in straight away', async ({ page, context }) => {
  const state = {};
  await mockAccounts(context, state);
  state.users[ME.email] = Object.assign({}, ME);
  await page.addInitScript(() => localStorage.setItem('ll-auth-asked-v1', String(Date.now())));
  await page.goto(LINK);
  await expect.poll(async () => (await auth(page) || {}).access_token).toBe('at-uid-1');
  await expect(page.locator('#cpLinkOk')).toBeHidden();
  expect(await page.evaluate(() => localStorage.getItem('ll-auth-asked-v1'))).toBeNull();
});

test('in Welsh the new planner and sign-in lines are translated', async ({ page, context }) => {
  const state = {};
  await mockAccounts(context, state);
  state.users[ME.email] = Object.assign({}, ME);
  await page.addInitScript(() => localStorage.setItem('ll-lang-v1', 'cy'));
  await page.goto('/#planner');
  await expect(page.locator('html')).toHaveAttribute('lang', 'cy');
  await page.click('#clr');
  await page.click('[data-showday="0"]');
  await page.locator('#grid button[data-d="0"][data-s="6"]').click();
  await expect(page.locator('#sessBlock')).toHaveText('Marcio fel darlith');
  await expect(page.locator('.sess-busy span')).toHaveText('Yn brysur ar yr adeg hon?');
  await page.goto(LINK);
  await expect(page.locator('#cpLinkOk h3')).toHaveText('Ai eich cyfrif chi yw hwn?');
  await expect(page.locator('#cpLoYes')).toHaveText('Ie, mewngofnodi');
});
