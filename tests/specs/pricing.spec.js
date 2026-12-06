// Pricing page: term pass and students' union licence (both previews, nothing charged).
const { test, expect } = require('@playwright/test');
const { watchErrors, noSidewaysScroll } = require('./helpers');

test('@quick pricing shows the term pass and the union licence', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/#pricing');
  await expect(page.locator('#prTerm')).toContainText('£7.99 term pass');
  await expect(page.locator('#prTerm')).toContainText('Coming soon');
  const union = page.locator('#unionPlan');
  await expect(union).toBeVisible();
  await expect(union).toContainText('nothing is charged');
  const ask = page.getByRole('link', { name: 'Ask about a union licence' });
  await expect(ask).toHaveAttribute('href', /^mailto:hello@lecturelift\.co\.uk\?subject=Students/);
  expect((await ask.boundingBox()).height).toBeGreaterThanOrEqual(44);
  await noSidewaysScroll(page);
  expect(errors).toEqual([]);
});
