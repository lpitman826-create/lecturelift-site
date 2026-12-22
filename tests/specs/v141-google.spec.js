// v141: Continue with Google. Neither Google nor Supabase is ever really contacted: helpers.js stands in for both.
const { test, expect } = require('@playwright/test');
const { watchErrors, noSidewaysScroll, mockAccounts, withGoogle, signOut } = require('./helpers');

const google = (page) => page.locator('[data-google]:visible');

test('the button only shows once a Client ID is filled in', async ({ page, context }) => {
  await mockAccounts(context, {});
  await page.addInitScript(() => { let c; Object.defineProperty(window, 'LL_CONFIG', { configurable: true, get: () => c, set: (x) => { x.accounts.google = ''; c = x; } }); });
  await page.goto('/#signup');
  await expect(page.locator('#cpSuGo')).toBeVisible();
  await expect(google(page)).toHaveCount(0);
  await page.goto('/#privacy');
  await expect(page.locator('#privCloud')).not.toContainText('Continue with Google', { useInnerText: true });
});

test('someone new joins with one tap: no password, no email to confirm, and the plan they made is kept', async ({ page, context }) => {
  const errors = watchErrors(page), state = { confirm: true };
  await mockAccounts(context, state);
  const asked = await withGoogle(page, context);
  await page.clock.setFixedTime(new Date('2026-12-02T11:20:00'));
  await page.goto('/#home');
  await page.evaluate(() => { window.LL.blank(); const o = window.LL.exportData(); o.main.lect[0][3] = 1; o.main.train = [0, 1, 0, 0, 0, 0, 0]; window.LL.importData(o); });
  await page.goto('/#signup');
  await expect(google(page)).toHaveText('Continue with Google');
  await noSidewaysScroll(page);
  await google(page).click();
  await expect(page).toHaveURL(/#app$/);
  await expect(page.locator('#appHello')).toContainText('Siân');
  // what we asked Google for
  expect(asked).toHaveLength(1);
  expect(asked[0]).toMatchObject({ client_id: 'test-1.apps.googleusercontent.com', redirect_uri: 'http://localhost:8790/', response_type: 'id_token', scope: 'openid email profile', prompt: 'select_account' });
  expect(asked[0].nonce).toMatch(/^[0-9a-f]{64}$/);
  expect(asked[0].state).toMatch(/^[0-9a-f]{48}$/);
  // the first name is saved to the account, and the plan went with it
  await expect.poll(() => state.users['sian@example.com'].meta.display_name).toBe('Siân');
  await expect.poll(() => (state.userData['uid-1'] || { data: { main: { lect: [[]] } } }).data.main.lect[0][3]).toBe(1);
  expect(state.calls.some((c) => c.includes('/auth/v1/signup'))).toBe(false);
  // Google's note is not left in the address, on the phone or one tap of Back away
  expect(await page.evaluate(() => location.href + JSON.stringify(localStorage))).not.toContain('id_token');
  expect(await page.evaluate(() => localStorage.getItem('ll-google-v1'))).toBeNull();
  await page.goBack();
  expect(page.url()).not.toContain('id_token');
  expect(errors).toEqual([]);
});

test('someone who already has an account with that email keeps it, and goes back to what they came for', async ({ page, context }) => {
  const state = { users: { 'sian@example.com': { id: 'uid-9', email: 'sian@example.com', password: 'long-enough', name: 'Shan' } }, rpc: () => [], rest: () => undefined };
  await mockAccounts(context, state);
  await withGoogle(page, context);
  await page.goto('/#club');
  await page.click('#ssOutIn');
  await expect(page.locator('#cpWhy')).toContainText('straight back to your squad page');
  await google(page).click();
  await expect(page).toHaveURL(/#club$/);
  await expect(page.locator('#ssCreate')).toBeVisible();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('ll-auth-v1')))).toMatchObject({ user_id: 'uid-9', name: 'Shan' });
  await signOut(page);
  await expect(page.locator('html')).not.toHaveClass(/signedin/);
});

test('cancelling on Google’s page says so, and the button works again', async ({ page, context }) => {
  const state = {};
  await mockAccounts(context, state);
  await withGoogle(page, context, null);
  await page.goto('/#login');
  await google(page).click();
  await expect(page.locator('#cpLiMsg')).toHaveText('You’re not signed in. Tap “Continue with Google” to try again, or use your email.');
  await expect(google(page)).toBeEnabled();
  expect(state.calls.filter((c) => c.includes('/auth/'))).toEqual([]);
});

test('a note this phone never asked for is not used, so nobody can be signed in to someone else’s account', async ({ page, context }) => {
  const state = {};
  await mockAccounts(context, state);
  await withGoogle(page, context);
  await page.goto('/#id_token=a.eyJlbWFpbCI6ImV2aWxAZXhhbXBsZS5jb20ifQ.c&state=' + 'ab'.repeat(24));
  await expect(page.locator('#cpLiMsg')).toContainText('That Google sign-in ran out');
  expect(page.url()).toMatch(/#login$/);
  expect(state.calls.filter((c) => c.includes('/auth/'))).toEqual([]);
  await expect(page.locator('html')).not.toHaveClass(/signedin/);
});

test('a wrong password mentions Google', async ({ page, context }) => {
  await mockAccounts(context, {});
  await withGoogle(page, context);
  await page.goto('/#login');
  await page.fill('#cpLiEmail', 'sian@example.com'); await page.fill('#cpLiPass', 'not-it-at-all'); await page.click('#cpLiGo');
  await expect(page.locator('#cpLiMsg')).toContainText('If you joined with Google, tap “Continue with Google”');
});

test('inside Instagram’s own browser, where Google blocks it, the email way is offered instead', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, baseURL: 'http://localhost:8790', serviceWorkers: 'block',
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 360.0.0.30.109 (iPhone15,2; iOS 18_1; en_GB)' });
  const page = await context.newPage();
  await mockAccounts(context, {});
  await withGoogle(page, context);
  await page.goto('/#login');
  await expect(page.locator('#cpLiGo')).toBeVisible();
  await expect(google(page)).toHaveCount(0);
  await expect(page.locator('.gsi-no')).toBeVisible();
  await context.close();
});

test('the Google wording is in Welsh too', async ({ page, context }) => {
  await page.addInitScript(() => { localStorage.setItem('ll-lang-v1', 'cy'); window.__misses = []; window.__cyMiss = (kind, key, view) => window.__misses.push(view + ' | ' + kind + ' | ' + key); });
  await mockAccounts(context, {});
  await withGoogle(page, context, null);
  await page.goto('/#signup');
  await expect(google(page)).toHaveText('Parhau gyda Google');
  await google(page).click();
  await expect(page.locator('#cpLiMsg')).toContainText('Dydych chi ddim wedi mewngofnodi.');
  await page.goto('/#privacy');
  await expect(page.locator('#privCloud')).toContainText('Os byddwch chi’n dewis “Parhau gyda Google”');
  await page.waitForTimeout(200);
  expect(await page.evaluate(() => window.__misses)).toEqual([]);
});
