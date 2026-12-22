// Launch pack (v87): term pass, club plan button, invite-a-friend free months, "free Plus ends" notice. Supabase is mocked.
const { test, expect } = require('@playwright/test');
const { watchErrors, withProfile, noSidewaysScroll } = require('./helpers');

const SB = 'https://sb.test';
function cfg(extra) {
  return Object.assign({
    accounts: { mode: 'supabase', url: SB, anonKey: 'k' },
    plus: { mode: 'supabase', links: { monthly: 'https://buy.test/m', yearly: 'https://buy.test/y', term: 'https://buy.test/t', club: 'https://buy.test/c' }, portal: 'https://portal.test/p' }
  }, extra || {});
}
async function signedIn(page, config, ent, club, claimRes) {
  await withProfile(page);
  await page.addInitScript((c) => {
    window.LL_CONFIG = c;
    localStorage.setItem('ll-auth-v1', JSON.stringify({ access_token: 't', refresh_token: 'r', user_id: 'u1', email: 'a@b.co', name: 'A', expires_at: Date.now() + 3e6 }));
  }, config);
  const calls = [];
  await page.route('https://buy.test/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: 'Stripe' }));   // a made-up address: nothing leaves the test
  await page.route(SB + '/**', async (route) => {
    const u = route.request().url(); calls.push(u.replace(SB, ''));
    if (u.includes('/rest/v1/entitlements')) return route.fulfill({ json: ent });
    if (u.includes('rpc/my_club_plus')) return route.fulfill({ json: !!club });
    if (u.includes('rpc/claim_referral')) return route.fulfill({ json: claimRes || 'ok' });
    if (u.includes('rpc/register_my_code')) return route.fulfill({ status: 204, body: '' });
    return route.fulfill({ json: [] });
  });
  return calls;
}

test('term pass: chip shows, summary is one payment, checkout link carries the account', async ({ page }) => {
  const errors = watchErrors(page);
  await signedIn(page, cfg(), []);
  await page.goto('/#checkout');
  await expect(page.locator('#coTerm')).toBeVisible();
  await page.click('#coTerm');
  await expect(page.locator('#coSummary')).toContainText('£7.99');
  await expect(page.locator('#coAgreeTerm')).toBeVisible();
  await expect(page.locator('#coAgreeSub')).toBeHidden();
  await expect(page.locator('#coSummary')).toContainText('nothing to cancel');
  await page.check('#coAgree');
  const [req] = await Promise.all([page.waitForRequest((r) => r.url().startsWith('https://buy.test/t')), page.click('#coPay')]);
  expect(req.url()).toContain('client_reference_id=u1');
  await noSidewaysScroll(page);
  expect(errors.filter((e) => !/buy\.test|ERR_|localStorage/.test(e))).toEqual([]);
});

test('term pass chip stays hidden when there is no term link', async ({ page }) => {
  const c = cfg(); c.plus.links.term = '';
  await signedIn(page, c, []);
  await page.goto('/#checkout');
  await expect(page.locator('#coMonthly')).toBeVisible();
  await expect(page.locator('#coTerm')).toBeHidden();
});

test('a paid term pass shows as Plus with an end date', async ({ page }) => {
  const end = new Date(Date.now() + 40 * 864e5).toISOString();
  await signedIn(page, cfg(), [{ status: 'active', plan: 'term', current_period_end: end, bonus_until: null }]);
  await page.goto('/#app');
  await expect(page.locator('#acctDl')).toContainText('Plus term pass');
  await expect(page.locator('#acctDl')).toContainText('Ends');
});

test('invite credits: free months give Plus, our code and the friend code are sent once', async ({ page }) => {
  const bonus = new Date(Date.now() + 20 * 864e5).toISOString();
  const calls = await signedIn(page, cfg(), [{ status: 'none', plan: null, current_period_end: null, bonus_until: bonus }]);
  await page.addInitScript(() => { localStorage.setItem('ll-ref-code-v1', 'MINE22'); localStorage.setItem('ll-ref-from-v1', 'FRND33'); });
  await page.goto('/#app');
  await expect(page.locator('#acctDl')).toContainText('free months from invites');
  expect(calls.some((c) => c.includes('rpc/register_my_code'))).toBe(true);
  expect(calls.filter((c) => c.includes('rpc/claim_referral')).length).toBe(1);
  expect(await page.evaluate(() => localStorage.getItem('ll-ref-done-v1'))).toBe('u1');
  await page.reload();
  await expect(page.locator('#acctDl')).toContainText('free months from invites');
  expect(calls.filter((c) => c.includes('rpc/claim_referral')).length).toBe(1);
});

test('a player in a paid club gets Plus', async ({ page }) => {
  await signedIn(page, cfg(), [], true);
  await page.goto('/#app');
  await expect(page.locator('#acctDl')).toContainText('through your club');
});

test('Club plan button appears on Pricing with a club link and goes to Stripe', async ({ page }) => {
  await signedIn(page, cfg(), []);
  await page.goto('/#pricing');
  await expect(page.locator('#clubBuy')).toBeVisible();
  await expect(page.locator('#clubReg')).toBeHidden();
  await page.click('#clubBuy');   // v140: through the payment page, like the other plans
  await page.check('#coAgree');
  const [req] = await Promise.all([page.waitForRequest((r) => r.url().startsWith('https://buy.test/c')), page.click('#coPay')]);
  expect(req.url()).toContain('client_reference_id=u1');
});

test('Pricing keeps "register interest" for the Club plan until a club link exists', async ({ page }) => {
  const c = cfg(); c.plus.links.club = '';
  await signedIn(page, c, []);
  await page.goto('/#pricing');
  await expect(page.locator('#clubReg')).toBeVisible();
  await expect(page.locator('#clubBuy')).toBeHidden();
});

test('preview mode shows a free-Plus-ends notice only when a date is set', async ({ page }) => {
  await withProfile(page);
  const future = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10);
  await page.addInitScript((d) => { window.LL_CONFIG = { accounts: { mode: 'local' }, plus: { mode: 'preview', endsOn: d, links: {} } }; }, future);
  await page.goto('/#club');
  await expect(page.locator('#plusBarTxt')).toContainText('Free Plus ends on');
});
