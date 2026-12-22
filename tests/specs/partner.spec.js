// v97 training partner mode. The database is mocked, so these tests never touch Supabase.
const { test, expect } = require('@playwright/test');
const { watchErrors, withProfile, noSidewaysScroll } = require('./helpers');

// Written for the free-preview days: these tests need Plus unlocked, so they pin preview mode (live mode is covered by the launch spec).
test.beforeEach(async ({ page }, info) => {
  if (info.title.startsWith('every page reads in Welsh')) return;
  await page.addInitScript(() => { window.LL_CONFIG = { accounts: { mode: 'supabase', url: 'https://iyztarsybpxyaqwicyni.supabase.co', anonKey: 'sb_publishable_pJUM7YkcC2IKWuxA0CxEBA_AGtXN2fN' }, plus: { mode: 'preview', links: {} } }; });
});


async function setup(page, state, lang) {
  await withProfile(page, 'Sam');
  await page.addInitScript((l) => {
    localStorage.setItem('ll-welcome-v1', '1');
    if (l) { localStorage.setItem('ll-lang-v1', l); window.__misses = []; window.__cyMiss = (k, key, v) => window.__misses.push(v + ' | ' + k + ' | ' + key); }
    localStorage.setItem('ll-auth-v1', JSON.stringify({ access_token: 'x', refresh_token: 'y', user_id: 'u-1', email: 's@example.com', name: 'Sam', expires_at: Date.now() + 3600000 }));
  }, lang);
  await page.route(/supabase\.co\//, async (route) => {
    const u = route.request().url();
    const json = (b) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });
    const body = () => { try { return JSON.parse(route.request().postData() || '{}'); } catch (e) { return {}; } };
    if (u.includes('/rpc/get_partner')) return json(state.row ? [state.row] : []);
    if (u.includes('/rpc/create_partner_invite')) { state.created = body(); state.row = { paired: false, code: 'ABCD2345' }; return json('ABCD2345'); }
    if (u.includes('/rpc/partner_invite_by_code')) return json('Priya');
    if (u.includes('/rpc/accept_partner')) { state.accepted = body(); state.row = { paired: true, code: 'ABCD2345', partner_name: 'Priya', done: 3, planned: 4, streak: 2, badges: 1, last_pr: 'Back squat' }; return json('Priya'); }
    if (u.includes('/rpc/push_partner_status')) { state.pushed = body(); return json(null); }
    if (u.includes('/rpc/nudge_partner')) { state.nudged = true; return json(null); }
    if (u.includes('/rpc/unlink_partner')) { state.unlinked = true; state.row = null; return json(null); }
    return json([]);
  });
}

test('invite a partner shows a share link and only shares counts once paired', async ({ page }) => {
  const errors = watchErrors(page), state = {};
  await setup(page, state);
  await page.goto('/#mate');
  await page.click('#ptBody .btn');
  await expect(page.locator('#ptLink')).toHaveValue('https://lecturelift.co.uk/?partner=ABCD2345');
  expect(state.created.p_name).toBe('Sam');
  expect(state.pushed).toBeUndefined();
  await noSidewaysScroll(page);
  expect(errors).toEqual([]);
});

test('a partner link is remembered, tidied, and joining shows the partner numbers', async ({ page }) => {
  const errors = watchErrors(page), state = {};
  await setup(page, state);
  await page.goto('/?partner=abcd2345');
  expect(page.url()).not.toContain('partner=');
  await expect(page.locator('#ptBody')).toContainText('Priya invited you');
  await page.click('#ptBody .btn');
  await expect(page.locator('#ptBody')).toContainText('3 of 4');
  await expect(page.locator('#ptBody')).toContainText('Back squat');
  expect(state.accepted).toEqual({ p_code: 'ABCD2345', p_name: 'Sam' });
  await expect.poll(() => state.pushed && Object.keys(state.pushed).sort().join()).toBe('p_badges,p_done,p_last_pr,p_name,p_planned,p_streak');
  await page.getByRole('button', { name: 'Nudge' }).click();
  await expect.poll(() => state.nudged).toBe(true);
  await page.getByRole('button', { name: 'Unlink' }).click();
  await expect.poll(() => state.unlinked).toBe(true);
  expect(errors).toEqual([]);
});

test('partner card reads in Welsh with nothing left in English', async ({ page }) => {
  const state = { row: { paired: true, code: 'ABCD2345', partner_name: 'Priya', done: 3, planned: 4, streak: 2, badges: 1, last_pr: 'Back squat' } };
  await setup(page, state, 'cy');
  await page.goto('/#mate');
  await expect(page.locator('#ptBody')).toContainText('Priya');
  expect((await page.evaluate(() => window.__misses)).filter((m) => m.startsWith('mate |'))).toEqual([]);
});

test('invite panel reads in Welsh', async ({ page }) => {
  const state = {};
  await setup(page, state, 'cy');
  await page.goto('/?partner=ABCD2345');
  await expect(page.locator('#ptBody')).toContainText('Priya');
  expect((await page.evaluate(() => window.__misses)).filter((m) => m.startsWith('mate |'))).toEqual([]);
});
