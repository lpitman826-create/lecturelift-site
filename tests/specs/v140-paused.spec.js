// v140: monthly and yearly Plus are off sale (LL_CONFIG.plus.subs 'off') while the term pass and the gift stay on sale.
// These tests use the site's real settings, so they also catch the switch being flipped by accident. launch.spec.js covers the 'on' state.
const { test, expect } = require('@playwright/test');
const { watchErrors, withProfile, noSidewaysScroll } = require('./helpers');

const RENEWS = /£2\.99|£19\.99|per month\b|monthly|yearly/i;
// words on screen right now, leaving out the Club plan, Club+, union and sponsor cards (those prices are per month) and hidden text
const words = (page, sel, not) => page.evaluate(([s, n]) => {
  const out = [];
  document.querySelectorAll(s).forEach((root) => root.querySelectorAll('*').forEach((e) => {
    if (n && e.closest(n)) return;
    if ([...e.childNodes].some((c) => c.nodeType === 3 && c.nodeValue.trim()) && e.getClientRects().length) out.push(e.textContent.replace(/\s+/g, ' ').trim());
  }));
  return out;
}, [sel, not || '']);

async function signedIn(page, ent) {
  await withProfile(page);
  await page.addInitScript(() => {
    localStorage.setItem('ll-auth-v1', JSON.stringify({ access_token: 't', refresh_token: 'r', user_id: 'u1', email: 'a@b.co', name: 'A', expires_at: Date.now() + 3e6 }));
  });
  await page.route(/\.supabase\.co\//, (route) => {
    const u = route.request().url();
    if (u.includes('/rest/v1/entitlements')) return route.fulfill({ json: ent || [] });
    if (u.includes('rpc/my_club_plus')) return route.fulfill({ json: false });
    return route.fulfill({ json: [] });
  });
}

test('the site only offers the term pass: no monthly or yearly price anywhere people buy', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/#pricing');
  expect(await page.evaluate(() => [LLPlus.live(), LLPlus.paused(), LLPlus.hasLink('term'), LLPlus.hasLink('gift'), LLPlus.hasLink('monthly'), LLPlus.hasLink('yearly')])).toEqual([true, true, true, true, false, false]);
  const card = page.locator('#view-pricing .plan-card.plus');
  await expect(card).toContainText('£7.99');
  await expect(card.locator('.price.pausedonly')).toBeVisible();
  await expect(card).toContainText('One payment, about 67p a week.');
  await expect(page.locator('#prGift')).toBeVisible();
  await expect(page.locator('.trustrow .tr-cancel')).toHaveText(/Nothing to cancel/);
  await expect(page.locator('#plusBarTxt')).toHaveText('12 weeks of Plus for £7.99.');
  for (const v of ['pricing', 'checkout', 'plus', 'faq', 'home', 'captain', 'club']) {
    await page.goto('/#' + v);
    await expect(page.locator('#view-' + v)).toBeVisible();
    await page.evaluate(() => document.querySelectorAll('main:not([hidden]) details').forEach((d) => { d.open = true; }));
    const bad = (await words(page, 'main:not([hidden]), .plusbar', '.clubplan')).filter((t) => RENEWS.test(t));
    expect(bad, v).toEqual([]);
    await noSidewaysScroll(page);
  }
  expect(errors).toEqual([]);
});

test('checkout goes straight to the term pass, and an old monthly choice does too', async ({ page }) => {
  await signedIn(page);
  await page.goto('/#checkout');
  await expect(page.locator('#coMonthly')).toBeHidden();
  await expect(page.locator('#coTerm')).toBeHidden();
  await expect(page.locator('#coSummary')).toContainText('£7.99, one payment');
  await expect(page.locator('#coAgreeTerm')).toBeVisible();
  await expect(page.locator('#coPolicyTerm')).toBeVisible();
  await expect(page.locator('#coPay')).toHaveAttribute('data-plan', 'term');
  // a choice remembered from before the pause
  await page.evaluate(() => LLCheckoutPlan('monthly'));
  await expect(page.locator('#coPay')).toHaveAttribute('data-plan', 'term');
  await page.check('#coAgree');
  const term = await page.evaluate(() => LL_CONFIG.plus.links.term);
  await page.route(/buy\.stripe\.com/, (r) => r.fulfill({ status: 200, contentType: 'text/html', body: 'Stripe' }));
  const [req] = await Promise.all([page.waitForRequest((r) => /buy\.stripe\.com/.test(r.url())), page.click('#coPay')]);
  expect(req.url().startsWith(term)).toBe(true);
  expect(req.url()).toContain('client_reference_id=u1');
  await page.goto('/#checkout');
  const [req2] = await Promise.all([page.waitForRequest((r) => /buy\.stripe\.com/.test(r.url())), page.evaluate(() => LLPlus.startCheckout('yearly'))]);
  expect(req2.url().startsWith(term)).toBe(true);
});

test('someone who already pays monthly still sees their plan and can manage it', async ({ page }) => {
  await signedIn(page, [{ status: 'active', plan: 'monthly', current_period_end: new Date(Date.now() + 20 * 864e5).toISOString(), bonus_until: null }]);
  await page.goto('/#app');
  await expect(page.locator('#acctDl')).toContainText('Plus, monthly');
  await expect(page.locator('#acctDl')).toContainText('Renews');
  await expect(page.locator('#acctManage')).toBeVisible();
  expect(await page.evaluate(() => LLPlus.isPlus())).toBe(true);
});

test('a free account that taps a Plus feature sees the term pass price', async ({ page }) => {
  await signedIn(page);
  await page.goto('/#plus');
  await expect.poll(() => page.evaluate(() => document.getElementById('wkSave').classList.contains('plus-locked'))).toBe(true);
  await page.click('#wkSave');
  await expect(page.locator('#pnTxt')).toHaveText('Plus is £7.99 for 12 weeks. It’s one payment, with nothing to cancel.');
});

test('the plan-to-Plus card and the Terms match what is on sale', async ({ page }) => {
  await page.goto('/#home');
  await page.evaluate(() => { document.getElementById('plusCard').hidden = false; });
  await expect(page.locator('#pcTerm')).toBeVisible();
  await expect(page.locator('#pcMonth')).toBeHidden();
  await expect(page.locator('#plusCard .pc-sub:visible')).toHaveText('One payment for 12 weeks of Plus, with nothing to cancel.');
  await page.goto('/#terms');
  await expect(page.locator('#termsPlus')).toContainText('The monthly and yearly Plus plans are not on sale at the moment.');
  await expect(page.locator('#view-terms')).toContainText('Gift passes.');
  await expect(page.locator('#view-terms')).not.toContainText('early test version');
});

test('the Privacy page covers squad replies, the squad page, gifts and how to complain', async ({ page }) => {
  await page.goto('/#privacy');
  const p = page.locator('#view-privacy');
  for (const t of ['whether you say you can make each session', 'Each squad also has its own page', 'If you buy a gift pass', 'We will confirm we have it within 30 days']) await expect(p).toContainText(t);
});

test('clearing the progress history is free, and can be undone', async ({ page }) => {
  await signedIn(page);
  await page.goto('/#plus');
  await page.evaluate(() => localStorage.setItem('lecturelift-plus-v1', JSON.stringify(Object.assign(JSON.parse(localStorage.getItem('lecturelift-plus-v1') || '{}'), { history: [{ on: '2026-12-13', planned: 5, done: 4, mins: 180 }] }))));
  await page.reload();
  await expect(page.locator('#pgBars .bar-col')).toHaveCount(1);
  await page.click('#pgReset');
  await expect(page.locator('#pgBars .bar-col')).toHaveCount(0);
  await page.click('#toastBtn');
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
  await expect(hint).toBeVisible();
  await page.locator('#planner button', { hasText: /^Day$/ }).click();
  await expect(hint).toBeHidden();
  const today = page.locator('.chip[data-today]');
  expect(await today.evaluate((e) => parseFloat(getComputedStyle(e, '::after').marginLeft))).toBeGreaterThan(2);
});
