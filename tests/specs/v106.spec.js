// v106 professional pass: sure-of-itself wording, real app screens, a closing section, trust row on Pricing.
const { test, expect } = require('@playwright/test');
const { watchErrors, noSidewaysScroll } = require('./helpers');

test('@quick home shows the real app screens on phones and ends with one clear next step', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/');
  const shot = page.locator('.appshots .shot-en');
  await shot.scrollIntoViewIfNeeded();
  await expect(shot).toBeVisible();
  await expect.poll(() => shot.evaluate((i) => i.complete && i.naturalWidth)).toBeGreaterThan(0);
  await expect(page.locator('.heroshots')).toBeHidden();
  const join = page.locator('#join');
  await expect(join.locator('h2')).toHaveText('Plan your week in two minutes');
  await expect(join.locator('a.btn')).toHaveAttribute('href', '#planner');
  await expect(join.locator('.ctalist a')).toHaveText('Join the list');
  await noSidewaysScroll(page);
  expect(errors).toEqual([]);
});

test('Plus and Pricing no longer read like a test project, and Pricing shows the trust row', async ({ page }) => {
  await page.goto('/#plus');
  await expect(page.locator('#view-plus')).not.toContainText('while we test');
  await page.goto('/#pricing');
  const pricing = page.locator('#view-pricing');
  await expect(pricing).not.toContainText(/while we test|feels fair|planned at/);
  const cancel = await page.evaluate(() => (LLPlus.paused() ? 'Nothing to cancel' : 'Cancel any time'));   // v140: depends on whether plans that renew are on sale
  await expect(page.locator('.trustrow li')).toHaveText(['Secure payment by Stripe', cancel, 'No tracking cookies', 'Built in Cardiff'], { useInnerText: true });
  await noSidewaysScroll(page);
});

test('in Welsh the Welsh app screens show and the new lines are translated', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('ll-lang-v1', 'cy'));
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('lang', 'cy');
  await expect(page.locator('.appshots .shot-cy')).toBeVisible();
  await expect(page.locator('.appshots .shot-en')).toBeHidden();
  await expect(page.locator('#join h2')).toHaveText('Cynlluniwch eich wythnos mewn dwy funud');
  await page.goto('/#pricing');
  await expect(page.locator('.trustrow li').first()).toHaveText('Taliad diogel drwy Stripe');
});
