// v140: the plans that renew (monthly and yearly Plus, and the Club plan), with the facts UK law wants next to the pay button,
// the cancel page, and the switch that takes those plans off sale (LL_CONFIG.plus.subs: 'on', 'off' or a last day).
// These tests run on the site's real settings, with only that switch changed.
const { test, expect } = require('@playwright/test');
const { watchErrors, withProfile, noSidewaysScroll } = require('./helpers');
const N = require('../../supabase/functions/stripe-webhook/notices.ts');   // the emails, so the page and the emails can be compared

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

// the site's own settings, with the plans that renew on sale, off sale or on sale until a day
const sale = (page, v) => page.addInitScript((subs) => { let c; Object.defineProperty(window, 'LL_CONFIG', { configurable: true, get: () => c, set: (x) => { x.plus.subs = subs; c = x; } }); }, v);
const paid = (plan, days = 20, status = 'active') => [{ status, plan, current_period_end: new Date(Date.now() + days * 864e5).toISOString(), bonus_until: null }];
const stripePage = (page) => page.route(/buy\.stripe\.com/, (r) => r.fulfill({ status: 200, contentType: 'text/html', body: 'Stripe' }));
const toStripe = (page, act) => Promise.all([page.waitForRequest((r) => /buy\.stripe\.com/.test(r.url())), act()]).then((a) => a[0].url());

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

// ---------- on sale ----------
test('the switch is set to something the site understands', async ({ page }) => {
  await page.goto('/#home');
  expect(await page.evaluate(() => LL_CONFIG.plus.subs)).toMatch(/^(on|off|\d{4}-\d\d-\d\d)$/);
});

test('before paying, one box shows the price, how to cancel, reminders and the 14 days, and it matches the emails', async ({ page }) => {
  const errors = watchErrors(page);
  await sale(page, 'on'); await signedIn(page); await page.goto('/#checkout');
  const box = page.locator('#coSummary'), main = `${N.MAIN[1]} to ${N.MAIN[0]} days before`, early = `${N.EARLY[1]} to ${N.EARLY[0]} days before each yearly payment`;
  const always = ['How to cancel', 'lecturelift.co.uk/cancel', N.HELLO, 'with no notice', `Cancel within ${N.REFUND_DAYS} days of starting and you get all of your money back`, `at least ${N.PRICE_NOTICE} days before`];
  for (const [chip, plan, pence, facts] of [
    ['#coMonthly', 'monthly', 299, ['£2.99 today, then £2.99 every month until you cancel', '£2.99, for one month', main, 'about every six months']],
    ['#coYearly', 'yearly', 1999, ['£19.99 today, then £19.99 every year until you cancel', 'about £1.67 a month', '£19.99, for one year', early, `again ${main}`, `the same ${N.REFUND_DAYS} days again each time it renews`]],
  ]) {
    await page.click(chip);
    for (const t of [...always, ...facts]) await expect(box).toContainText(t);
    // nothing in the box needs a tap to be read, and the box comes before the button
    expect(await box.evaluate((e) => [...e.children].every((x) => x.getClientRects().length > 0) && !!(e.compareDocumentPosition(document.getElementById('coPay')) & Node.DOCUMENT_POSITION_FOLLOWING))).toBe(true);
    // the words on Stripe's own page say the same
    const stripe = N.buttonWords(plan, pence);
    for (const t of [facts[0].split(' until')[0], `${N.PRICE_NOTICE} days before`, 'lecturelift.co.uk/cancel', N.HELLO, main, ...(plan === 'yearly' ? [early] : [])]) expect(stripe).toContain(t);
    await expect(page.locator('#coAgreeSub')).toContainText('it renews, and I keep paying, until I cancel');
    await noSidewaysScroll(page);
  }
  // the full details open on the same page, with who is selling and the address
  await expect(page.locator('#coFull .adbody')).toBeHidden();
  await page.click('#coFull summary');
  for (const t of ['Lewis James Pitman, trading as LectureLift', await page.evaluate(() => LL_CONFIG.business.address), `within ${N.REPLY_DAYS} working days`, 'Consumer Rights Act 2015', 'We email you within 24 hours to confirm it', 'You don’t have to give a reason']) await expect(page.locator('#coFull')).toContainText(t);
  // the Terms give the same days
  await page.goto('/#terms');
  for (const t of [main, early, 'within 24 hours', `at least ${N.PRICE_NOTICE} days before`, `within ${N.REFUND_DAYS} days of starting a plan`, `within ${N.REPLY_DAYS} working days`, await page.evaluate(() => LL_CONFIG.business.address)]) await expect(page.locator('#view-terms')).toContainText(t);
  expect(errors).toEqual([]);
});

test('paying for a plan needs the tick, and goes to the right Stripe page', async ({ page }) => {
  await sale(page, 'on'); await signedIn(page); await stripePage(page); await page.goto('/#checkout');
  await page.click('#coYearly'); await page.click('#coPay');
  await expect(page.locator('#coAgreeMsg')).toHaveText('Please tick the box to confirm before you pay.');
  await page.check('#coAgree');
  const link = await page.evaluate(() => LL_CONFIG.plus.links.yearly), url = await toStripe(page, () => page.click('#coPay'));
  expect(url.startsWith(link)).toBe(true); expect(url).toContain('client_reference_id=u1');
});

test('the Club plan is bought through the same page, with its own price and rules', async ({ page }) => {
  await sale(page, 'on'); await signedIn(page); await stripePage(page); await page.goto('/#checkout');
  await expect(page.locator('#coClub')).toBeHidden();
  await page.goto('/#pricing'); await page.click('#clubBuy');
  await expect(page).toHaveURL(/#checkout$/);
  await expect(page.locator('#coClub')).toHaveAttribute('aria-pressed', 'true');
  for (const t of ['Club plan, for up to 30 players', '£30 today, then £30 every month until you cancel', '£30, for one month', 'How to cancel']) await expect(page.locator('#coSummary')).toContainText(t);
  await expect(page.locator('#coBoth')).toBeHidden();
  await page.check('#coAgree');
  const link = await page.evaluate(() => LL_CONFIG.plus.links.club);
  expect((await toStripe(page, () => page.click('#coPay'))).startsWith(link)).toBe(true);
});

test('someone on monthly Plus is told not to pay twice when they pick the Club plan', async ({ page }) => {
  await sale(page, 'on'); await signedIn(page, paid('monthly')); await page.goto('/#pricing');
  await expect.poll(() => page.evaluate(() => LLPlus.isPaid())).toBe(true);
  await page.click('#clubBuy');
  await expect(page.locator('#coBoth')).toBeVisible();
  await expect(page.locator('#coPay')).toBeEnabled();
  await page.click('#coYearly');
  await expect(page.locator('#coBoth')).toBeHidden();
  await expect(page.locator('#coPay')).toHaveText('You already have Plus'); await expect(page.locator('#coPay')).toBeDisabled();
});

test('a coach who has the Club plan can’t buy it again', async ({ page }) => {
  await sale(page, 'on'); await signedIn(page, paid('club')); await page.goto('/#pricing');
  await expect.poll(() => page.evaluate(() => LLPlus.isClub())).toBe(true);
  await page.click('#clubBuy');
  await expect(page.locator('#coPay')).toHaveText('You already have the Club plan'); await expect(page.locator('#coPay')).toBeDisabled();
});

// ---------- cancelling ----------
test('the cancel page works without logging in, from the footer and from lecturelift.co.uk/cancel', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/#home');
  await page.click('.sitefoot a[href="#cancel"]');
  await expect(page.locator('#view-cancel')).toBeVisible();
  await expect(page).toHaveTitle('Cancel your plan · LectureLift');
  expect(await page.locator('#cnGo').getAttribute('href')).toBe(await page.evaluate(() => LL_CONFIG.plus.portal));
  await expect(page.locator('#cnNow')).toBeHidden();
  for (const t of ['You don’t have to give a reason', 'We email you within 24 hours to confirm it', `within ${N.REFUND_DAYS} days of starting a plan`, `within ${N.REFUND_DAYS} days of each yearly renewal`, 'We don’t take anything off']) await expect(page.locator('#view-cancel')).toContainText(t);
  for (const a of await page.locator('#view-cancel a[href^="mailto:"]').all()) expect(await a.getAttribute('href')).toContain('hello@lecturelift.co.uk?subject=Cancel');
  await noSidewaysScroll(page);
  await page.goto('/cancel/?src=email');
  await expect(page.locator('#view-cancel')).toBeVisible();
  expect(errors).toEqual([]);
});
for (const [name, ent, text] of [
  ['monthly Plus', paid('monthly'), /^You have monthly Plus\. It is paid up to \d+ \w+ \d{4}\.$/],
  ['the Club plan', paid('club'), /^You have the Club plan\. It is paid up to /],
  ['a term pass', paid('term'), /^You have a term pass\. It ends by itself on .+, so there is nothing to cancel\.$/],
  ['no plan', [], /^The account you are logged in to has no plan that renews\./],
]) test('the cancel page says what a logged-in person has: ' + name, async ({ page }) => {
  await signedIn(page, ent); await page.goto('/#cancel');
  await expect(page.locator('#cnNow')).toHaveText(text);
  await expect(page.locator('#cnGo')).toHaveAttribute('href', /prefilled_email=a%40b\.co/);
  await expect(page.locator('#cnGo')).toBeVisible();
});
test('Settings has a "Manage or cancel" button for a plan that is running', async ({ page }) => {
  await signedIn(page, paid('yearly')); await page.goto('/#settings');
  await expect(page.locator('#acctDl')).toContainText('Plus, yearly'); await expect(page.locator('#acctDl')).toContainText('Renews');
  await expect(page.locator('#acctManage')).toHaveText('Manage or cancel');
  await expect(page.locator('#acctManage')).toHaveAttribute('href', /^https:\/\/billing\.stripe\.com\//);
});

// ---------- off sale ----------
test('on sale until a day: the plans go off sale by themselves when that day ends in the UK', async ({ page }) => {
  await sale(page, '2026-12-31'); await signedIn(page);
  await page.clock.setFixedTime(new Date('2026-12-31T23:30:00Z')); await page.goto('/#checkout');
  await expect(page.locator('#coMonthly')).toBeVisible(); await expect(page.locator('#coSummary')).toContainText('£2.99 today');
  await page.check('#coAgree');
  await page.clock.setFixedTime(new Date('2027-01-01T00:05:00Z'));   // the page was left open past midnight
  await page.click('#coPay');
  await expect(page.locator('#coMonthly')).toBeHidden(); await expect(page.locator('#coSummary')).toContainText('£7.99, one payment');
});

test('the site only offers the term pass: no monthly or yearly price anywhere people buy', async ({ page }) => {
  const errors = watchErrors(page);
  await sale(page, 'off'); await page.goto('/#pricing');
  expect(await page.evaluate(() => [LLPlus.live(), LLPlus.paused(), LLPlus.hasLink('term'), LLPlus.hasLink('gift'), LLPlus.hasLink('monthly'), LLPlus.hasLink('yearly'), LLPlus.hasLink('club')])).toEqual([true, true, true, true, false, false, false]);
  await expect(page.locator('#clubBuy')).toBeHidden(); await expect(page.locator('#clubReg')).toBeVisible();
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
  await sale(page, 'off'); await signedIn(page); await stripePage(page);
  await page.goto('/#checkout');
  await expect(page.locator('#coMonthly')).toBeHidden();
  await expect(page.locator('#coTerm')).toBeHidden();
  await expect(page.locator('#coSummary')).toContainText('£7.99, one payment');
  await expect(page.locator('#coAgreeTerm')).toBeVisible();
  await expect(page.locator('#coFull .notterm').first()).toBeHidden();
  await expect(page.locator('#coPay')).toHaveAttribute('data-plan', 'term');
  // a choice remembered from before the pause
  await page.evaluate(() => LLCheckoutPlan('monthly'));
  await expect(page.locator('#coPay')).toHaveAttribute('data-plan', 'term');
  await page.check('#coAgree');
  const term = await page.evaluate(() => LL_CONFIG.plus.links.term);
  const url = await toStripe(page, () => page.click('#coPay'));
  expect(url.startsWith(term)).toBe(true); expect(url).toContain('client_reference_id=u1');
});

test('someone who already pays monthly still sees their plan and can manage it', async ({ page }) => {
  await sale(page, 'off'); await signedIn(page, paid('monthly'));
  await page.goto('/#settings');
  await expect(page.locator('#acctDl')).toContainText('Plus, monthly');
  await expect(page.locator('#acctDl')).toContainText('Renews');
  await expect(page.locator('#acctManage')).toBeVisible();
  expect(await page.evaluate(() => LLPlus.isPlus())).toBe(true);
});

test('a free account that taps a Plus feature sees the term pass price', async ({ page }) => {
  await sale(page, 'off'); await signedIn(page);
  await page.goto('/#plus');
  await expect.poll(() => page.evaluate(() => document.getElementById('wkSave').classList.contains('plus-locked'))).toBe(true);
  await page.click('#wkSave', { force: true });   // marked as locked, but still tappable: the tap explains Plus
  await expect(page.locator('#pnTxt')).toHaveText('Plus is £7.99 for 12 weeks. It’s one payment, with nothing to cancel.');
});

test('the plan-to-Plus card and the Terms match what is on sale', async ({ page }) => {
  await sale(page, 'off'); await page.goto('/#planner');
  await page.click('#startBar [data-qsday="1"]'); await page.click('#qsGo');   // the card shows after a first plan
  await expect(page.locator('#pcTerm')).toBeVisible();
  await expect(page.locator('#pcMonth')).toBeHidden();
  await expect(page.locator('#plusCard .pc-sub:visible')).toHaveText('One payment for 12 weeks of Plus, with nothing to cancel.');
  await page.goto('/#terms');
  await expect(page.locator('#termsPlus')).toContainText('(monthly Plus, yearly Plus and the Club plan) are not on sale at the moment');
  await expect(page.locator('#view-terms')).toContainText('Gift passes.');
  await expect(page.locator('#view-terms')).not.toContainText('early test version');
});
