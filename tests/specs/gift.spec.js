// v131: gift a term pass
const { test, expect } = require('@playwright/test');
const mk = (gift) => ({ accounts: { mode: 'supabase', url: 'https://sb.test', anonKey: 'k' }, plus: { mode: 'supabase', links: { monthly: 'https://buy.test/m', yearly: 'https://buy.test/y', term: 'https://buy.test/t', club: 'https://buy.test/c', gift }, portal: 'https://portal.test/p' } });
test('@gift Pricing shows the gift link only when a gift link is set', async ({ page }) => {
  await page.addInitScript((c) => { window.LL_CONFIG = c; }, mk('https://buy.test/g'));
  await page.route('https://sb.test/**', (r) => r.fulfill({ json: [] }));
  await page.goto('/#pricing');
  await expect(page.locator('#prGift')).toBeVisible();
  await expect(page.locator('#prGiftLink')).toHaveAttribute('href', 'https://buy.test/g');
});
test('@gift no gift line without a gift link', async ({ page }) => {
  await page.addInitScript((c) => { window.LL_CONFIG = c; }, mk(''));
  await page.route('https://sb.test/**', (r) => r.fulfill({ json: [] }));
  await page.goto('/#pricing');
  await expect(page.locator('#prGift')).toBeHidden();
});
