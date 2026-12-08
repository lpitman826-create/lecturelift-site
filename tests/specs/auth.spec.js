// v89: staying signed in. Found on 8 Dec 2026: when the page opened with an out-of-date sign-in it asked to renew it
// several times at once; Supabase only lets each renewal key be used once, so the later ones failed and the site signed
// the person out, and the next visit started with the plan and weights wiped. Supabase is faked (mockAccounts).
const { test, expect } = require('@playwright/test');
const { watchErrors, mockAccounts, pageHidden } = require('./helpers');

const AUTH = 'll-auth-v1';
const ME = { id: 'uid-1', email: 'l@example.com', password: 'password123', name: 'Lewis' };
const USED = { error_description: 'Invalid Refresh Token: Already Used', error_code: 'refresh_token_already_used' };

// A phone that signed in yesterday: the sign-in has run out, so the first thing the page does is renew it.
async function signedInButExpired(page, context, state) {
  await mockAccounts(context, state);
  state.users[ME.email] = Object.assign({}, ME);
  await page.addInitScript((m) => {
    try {
      if (localStorage.getItem('ll-auth-v1') || sessionStorage.getItem('ll-test-once')) return;
      sessionStorage.setItem('ll-test-once', '1');
      localStorage.setItem('ll-auth-v1', JSON.stringify({ access_token: 'at-old', refresh_token: 'rt-old', user_id: m.id, email: m.email, name: m.name, expires_at: 1000 }));
      localStorage.setItem('ll-welcome-v1', '1');
      localStorage.setItem('lecturelift-log-v1', JSON.stringify({ 'Dumbbell bench press': { w: '40', d: '2026-12-07', b: 40, bd: '2026-12-07' } }));
    } catch (e) {}
  }, ME);
}
const auth = (page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || 'null'), AUTH);
const weights = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('lecturelift-log-v1') || 'null'));

test('an out-of-date sign-in is renewed once, even though the page asks for several things at the same moment', async ({ page, context }) => {
  const errors = watchErrors(page), state = {};
  await signedInButExpired(page, context, state);
  await page.goto('/#app');
  await expect.poll(() => state.refreshes).toBeGreaterThan(0);
  await expect.poll(async () => (await auth(page)).access_token).toBe('at-uid-1');
  await page.waitForTimeout(1200);                              // let every request that was waiting finish
  expect(state.refreshes).toBe(1);
  expect((await auth(page)).refresh_token).toBe('rt-uid-1');    // the new key was kept, so next time works too
  await expect(page.locator('#acctDl')).toContainText(ME.email);
  expect(errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([]);
});

test('a busy server when renewing does not sign anyone out or touch their weights', async ({ page, context }) => {
  const state = { refresh: () => ({ status: 503, json: { message: 'upstream busy' } }) };
  await signedInButExpired(page, context, state);
  await page.goto('/#app');
  await expect.poll(() => state.refreshes).toBeGreaterThan(0);
  await page.waitForTimeout(1200);
  expect((await auth(page)).refresh_token).toBe('rt-old');      // still signed in, ready to try again later
  await expect(page.locator('#acctDl')).toContainText(ME.email);
  expect((await weights(page))['Dumbbell bench press'].w).toBe('40');
  await expect(page).toHaveURL(/#app$/);
});

test('an internet drop when renewing does not sign anyone out', async ({ page, context }) => {
  const state = {};
  await signedInButExpired(page, context, state);
  await context.route(/auth\/v1\/token\?grant_type=refresh_token/, (r) => r.abort('internetdisconnected'));   // every try fails: the phone has no signal
  await page.goto('/#app');
  await page.waitForTimeout(1500);
  expect((await auth(page)).refresh_token).toBe('rt-old');
  await expect(page.locator('#acctDl')).toContainText(ME.email);
});

for (const reply of [{ status: 200, raw: '<html><body>Please log in to the gym wifi</body></html>' }, { status: 403, raw: '<html>Access denied</html>' }]) {
  test('a wifi login page or firewall answering instead of the server (status ' + reply.status + ') does not sign anyone out', async ({ page, context }) => {
    const state = { refresh: () => reply };
    await signedInButExpired(page, context, state);
    await page.goto('/#app');
    await expect.poll(() => state.refreshes).toBeGreaterThan(0);
    await page.waitForTimeout(800);
    expect((await auth(page)).refresh_token).toBe('rt-old');
    await expect(page.locator('#acctDl')).toContainText(ME.email);
  });
}

test('a request that never answers is given up on, the sign-in is kept, and the next try works', async ({ page, context }) => {
  const state = {};
  let hang = true;
  await signedInButExpired(page, context, state);
  await page.clock.setFixedTime(new Date('2026-12-07T10:00:00'));   // a Monday, which has a gym session in the example week
  await page.addInitScript(() => { window.LL_CONFIG = { accounts: { mode: 'supabase', url: 'https://iyztarsybpxyaqwicyni.supabase.co', anonKey: 'k', timeoutMs: 600 }, plus: { mode: 'preview', links: {} } }; });
  await context.route(/auth\/v1\/token\?grant_type=refresh_token/, (route) => { if (hang) return; return route.fallback(); });   // no answer at all
  await page.goto('/#app');
  await page.waitForTimeout(1800);                                // longer than the 600 ms limit
  expect((await auth(page)).refresh_token).toBe('rt-old');        // still signed in
  hang = false;                                                   // the network comes back; any later save renews the sign-in
  await page.locator('#appDayList details.det summary').first().click();
  await page.locator('#appDayList li.ex').first().locator('input.wlog').fill('41');
  await pageHidden(page);
  await expect.poll(async () => (await auth(page)).refresh_token).toBe('rt-uid-1');
});

test('a sign-in the server really refuses ends the session, as it should', async ({ page, context }) => {
  const state = { refresh: () => ({ status: 400, json: USED }) };
  await signedInButExpired(page, context, state);
  await page.goto('/#app');
  await expect.poll(() => auth(page)).toBeNull();
  await expect(page).toHaveURL(/#home$/);
});

test('if another tab renewed the sign-in first, this tab uses that one instead of signing out', async ({ page, context }) => {
  const state = {};
  state.refresh = async () => {
    // the other tab got in just before us: it has stored a fresh sign-in, and our old key is now refused
    await page.evaluate(() => localStorage.setItem('ll-auth-v1', JSON.stringify({ access_token: 'at-other', refresh_token: 'rt-other', user_id: 'uid-1', email: 'l@example.com', name: 'Lewis', expires_at: Date.now() + 3e6 })));
    return { status: 400, json: USED };
  };
  await signedInButExpired(page, context, state);
  await page.goto('/#app');
  await expect.poll(() => state.refreshes).toBeGreaterThan(0);
  await page.waitForTimeout(1200);
  expect((await auth(page)).refresh_token).toBe('rt-other');
  await expect(page.locator('#acctDl')).toContainText(ME.email);
  await expect(page).toHaveURL(/#app$/);
});
