// The 404 page that GitHub Pages shows for a broken link.
const { test, expect } = require('@playwright/test');
const { watchErrors, noSidewaysScroll } = require('./helpers');

test('@quick 404 page has a way back and big tap targets', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/404.html');
  await expect(page.locator('h1')).toHaveText(/doesn.t exist/);
  const main = page.getByRole('link', { name: 'Open the planner' });
  await expect(main).toHaveAttribute('href', '/#app');
  for (const name of ['Exercises', 'FAQ', 'Club mode', 'Contact']) {
    const link = page.getByRole('navigation').getByRole('link', { name });
    await expect(link).toBeVisible();
    expect((await link.boundingBox()).height).toBeGreaterThanOrEqual(44);
  }
  await expect(page.getByRole('link', { name: 'Tell us' })).toHaveAttribute('href', /^mailto:hello@lecturelift\.co\.uk/);
  await noSidewaysScroll(page);
  expect(errors).toEqual([]);
});
