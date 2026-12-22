// Club colours in Settings: accents, colour pairs and the header stripe.
const { test, expect } = require('@playwright/test');
const { watchErrors, withProfile, noSidewaysScroll } = require('./helpers');

function contrast(a, b) {
  const L = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
  const lum = (rgb) => 0.2126 * L(rgb[0]) + 0.7152 * L(rgb[1]) + 0.0722 * L(rgb[2]);
  const x = lum(a), y = lum(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));

test('@quick a club colour pair sets the accent and the stripe, a plain colour clears it', async ({ page }) => {
  await withProfile(page);
  const errors = watchErrors(page);
  await page.goto('/#settings');
  await expect(page.locator('#appPairs .pairbtn')).toHaveCount(8);
  await page.getByRole('button', { name: 'Navy and gold' }).click();
  const root = page.locator('html');
  await expect(root).toHaveAttribute('data-accent', 'navy');
  await expect(root).toHaveAttribute('data-pair', 'navy-gold');
  await expect(page.getByRole('button', { name: 'Navy and gold' })).toHaveAttribute('aria-pressed', 'true');
  const stripe = await page.evaluate(() => getComputedStyle(document.querySelector('header'), '::after').height);
  expect(stripe).toBe('4px');
  await page.reload();
  await expect(root).toHaveAttribute('data-pair', 'navy-gold');
  await page.getByRole('button', { name: 'Red', exact: true }).click();
  await expect(root).toHaveAttribute('data-accent', 'red');
  await expect(root).not.toHaveAttribute('data-pair', /.*/);
  await noSidewaysScroll(page);
  expect(errors).toEqual([]);
});

test('new accent colours keep readable button text', async ({ page }, info) => {
  const light = { navy: '#1e3a6e', maroon: '#8b1e3f', gold: '#8a5a00', black: '#1f2430' };
  const dark = { navy: ['#a9c1ef', '#0f1d38'], maroon: ['#f29ab6', '#3d0a1e'], gold: ['#f5c451', '#2e2003'], black: ['#d5d9e2', '#141821'] };
  for (const k of Object.keys(light)) {
    expect(contrast(hex(light[k]), [255, 255, 255]), k + ' light').toBeGreaterThanOrEqual(4.5);
    expect(contrast(hex(dark[k][0]), hex(dark[k][1])), k + ' dark').toBeGreaterThanOrEqual(4.5);
  }
});
