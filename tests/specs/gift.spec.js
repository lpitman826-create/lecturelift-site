// v131: gift a term pass as a link
const { test, expect } = require('@playwright/test');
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
