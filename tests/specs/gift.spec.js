// v131: gift a term pass as a link
const { test, expect } = require('@playwright/test');
const { watchErrors, noSidewaysScroll } = require('./helpers');
const mk = (gift) => ({ accounts: { mode: 'supabase', url: 'https://sb.test', anonKey: 'k' }, plus: { mode: 'supabase', links: { monthly: 'https://buy.test/m', yearly: 'https://buy.test/y', term: 'https://buy.test/t', club: 'https://buy.test/c', gift }, portal: 'https://portal.test/p' } });
async function setup(page, gift, rpc) {
  await page.addInitScript((c) => { window.LL_CONFIG = c; }, mk(gift));
  await page.route('https://sb.test/**', (r) => {
    const u = r.request().url();
    const m = /rpc\/(\w+)/.exec(u);
    if (m && rpc && rpc[m[1]] !== undefined) return r.fulfill({ json: rpc[m[1]] });
    return r.fulfill({ json: [] });
  });
}
test('@gift Pricing shows the gift button, tagged as a gift, only when a gift link is set', async ({ page }) => {
  await setup(page, 'https://buy.test/g');
  await page.goto('/#pricing');
  await expect(page.locator('#prGift')).toBeVisible();
  await expect(page.locator('#prGiftLink')).toHaveAttribute('href', 'https://buy.test/g?client_reference_id=gift');
});
test('@gift no gift line without a gift link', async ({ page }) => {
  await setup(page, '');
  await page.goto('/#pricing');
  await expect(page.locator('#prGift')).toBeHidden();
});
test('@gift thank-you page shows the link to send', async ({ page }) => {
  await setup(page, 'https://buy.test/g', { get_gift_code: 'ABCD2345' });
  await page.goto('/?gift_session=cs_live_a1B2c3D4e5F6#gift-success');
  await expect(page.locator('#gfH')).toHaveText('Your gift is ready');
  await expect(page.locator('#gfLink')).toContainText('https://lecturelift.co.uk/?gift=ABCD2345');
  await expect(page.locator('#gfAct a')).toHaveAttribute('href', /wa\.me/);
});
test('@gift opening a gift link keeps the code and tells a signed-out visitor', async ({ page }) => {
  await setup(page, 'https://buy.test/g');
  await page.goto('/?gift=ABCD2345');
  expect(await page.evaluate(() => localStorage.getItem('ll-gift-code-v1'))).toBe('ABCD2345');
  await expect(page).toHaveURL(/^[^?]*$/);   // code stripped from the address bar
});

// v146: gifts can be 12 weeks or a year, so the site says the day Plus ends and never promises a length it doesn't know
async function claim(page, { ends, down, lang, own }) {
  await setup(page, 'https://buy.test/g', { claim_gift_code: 'ok', my_club_plus: false });
  await page.route('https://sb.test/rest/v1/entitlements**', (r) => (down ? r.abort() : r.fulfill({ json: [Object.assign({ status: 'none', plan: null, current_period_end: null, bonus_until: ends }, own)] })));
  await page.clock.install({ time: new Date('2027-01-11T10:00:00Z') });
  await page.addInitScript((l) => {
    localStorage.setItem('ll-auth-v1', JSON.stringify({ access_token: 't', refresh_token: 'r', user_id: 'u1', email: 'a@b.co', name: 'Sam', expires_at: Date.now() + 3e6 }));
    localStorage.setItem('lecturelift-profile-v1', JSON.stringify({ name: 'Sam' }));
    if (l) localStorage.setItem('ll-lang-v1', l);
  }, lang);
  await page.goto('/?gift=ABCD2345#app');
}
for (const [name, ends, day] of [['a year', '2028-01-11T10:00:00Z', '11 January 2028'], ['12 weeks', '2027-04-05T10:00:00Z', '5 April 2027']]) {
  test(`@gift a gift of ${name} says the day Plus ends`, async ({ page }) => {
    const errors = watchErrors(page);
    await claim(page, { ends });
    await expect(page.locator('#llToastTxt')).toHaveText(`Your gift is added. You have Plus until ${day}.`);
    await expect(page.locator('#acctDl')).toContainText('Plus (from a gift or invites)');
    await expect(page.locator('#acctDl')).toContainText(day);
    await expect(page.locator('#plusBar')).toBeHidden();          // someone with a year of Plus isn't asked to buy it
    await noSidewaysScroll(page);
    expect(await page.evaluate(() => localStorage.getItem('ll-gift-code-v1'))).toBeNull();
    expect(errors).toEqual([]);
  });
}
test('@gift the day Plus ends reads in Welsh too', async ({ page }) => {
  await claim(page, { ends: '2028-01-11T10:00:00Z', lang: 'cy' });
  await expect(page.locator('#llToastTxt')).toHaveText('Mae eich anrheg wedi’i hychwanegu. Mae gennych chi Plus tan 11 Ionawr 2028.');
});
test('@gift no date is made up if the server cannot be reached after claiming', async ({ page }) => {
  await claim(page, { down: true });
  await expect(page.locator('#llToastTxt')).toHaveText('Your gift is added. Enjoy Plus!');
});
test('@gift someone already paying is not given the wrong end date', async ({ page }) => {
  await claim(page, { ends: '2028-01-11T10:00:00Z', own: { status: 'active', plan: 'monthly', current_period_end: '2027-02-01T10:00:00Z' } });
  await expect(page.locator('#llToastTxt')).toHaveText('Your gift is added. Enjoy Plus!');
});
test('@gift the bar before signing in promises free Plus, not a length', async ({ page }) => {
  await setup(page, 'https://buy.test/g');
  await page.goto('/?gift=ABCD2345');
  await expect(page.locator('#giftBar')).toContainText('You have a gift: free Plus.');
  await expect(page.locator('#giftBar')).not.toContainText('12 weeks');
  await noSidewaysScroll(page);
});
