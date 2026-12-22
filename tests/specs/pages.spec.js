// @quick: every page opens cleanly on a phone.
const { test, expect } = require('@playwright/test');
const { watchErrors, withProfile, noSidewaysScroll } = require('./helpers');

const VIEWS = ['home', 'about', 'captain', 'checkout', 'club', 'contact', 'exercises', 'faq', 'install',
  'login', 'mate', 'more', 'plus', 'plus-success', 'pricing', 'privacy', 'progress', 'safety', 'settings', 'start', 'terms', 'tips', 'whatsnew'];

for (const v of VIEWS) {
  test(`@quick #${v} opens with one heading, no errors, no sideways scroll`, async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/#' + v);
    await expect(page.locator('#view-' + v)).toBeVisible();
    await expect(page.locator('main:not([hidden])')).toHaveCount(1);
    await expect(page.locator('#view-' + v + ' h1:visible, #view-' + v + ' h2.about-h1:visible')).toHaveCount(1);
    await noSidewaysScroll(page);
    expect(errors).toEqual([]);
  });
}

test('@quick #app needs a profile and opens Today with one', async ({ page }) => {
  await page.goto('/#app');
  await expect(page.locator('#view-login')).toBeVisible();
  await withProfile(page);
  const errors = watchErrors(page);
  await page.goto('/#app');
  await page.reload();
  await expect(page.locator('#view-app')).toBeVisible();
  await expect(page.locator('main:not([hidden])')).toHaveCount(1);
  await expect(page.locator('#view-app h2#appDate')).toBeVisible();        // the page's own heading is the date
  await noSidewaysScroll(page);
  expect(errors).toEqual([]);
});

test('@quick no duplicate ids, every field and button has a name', async ({ page }) => {
  await page.goto('/#home');
  const dupes = await page.evaluate(() => {
    const c = {}; document.querySelectorAll('[id]').forEach((e) => { c[e.id] = (c[e.id] || 0) + 1; });
    return Object.keys(c).filter((k) => c[k] > 1);
  });
  expect(dupes).toEqual([]);
  const unnamed = await page.evaluate(() => {
    const bad = [];
    document.querySelectorAll('button, input:not([type=hidden]), select, textarea').forEach((el) => {
      if (el.closest('[hidden]') || el.offsetParent === null) return; // only what people can see
      const name = (el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') || el.textContent || el.title || el.placeholder || '').trim()
        || (el.id && document.querySelector('label[for="' + el.id + '"]')) || el.closest('label');
      if (!name) bad.push(el.outerHTML.slice(0, 80));
    });
    return bad;
  });
  expect(unnamed).toEqual([]);
});

test('skip link is a comfortable 44px tap target', async ({ page }) => {
  await page.goto('/#home');
  await page.keyboard.press('Tab');
  const box = await page.locator('a.skip').boundingBox();
  expect(box.height).toBeGreaterThanOrEqual(44);
});

test('@quick /blog/ page is built from HeyCatch; the app never loads Soro', async ({ page }) => {
  const html = require('fs').readFileSync(require('path').join(__dirname, '../../blog/index.html'), 'utf8');
  expect(html).not.toContain('trysoro.com');
  const app = require('fs').readFileSync(require('path').join(__dirname, '../../index.html'), 'utf8');
  expect(app).not.toContain('trysoro.com');
  await page.goto('/#home');
  await expect(page.locator('footer a[href="/blog/"]')).toHaveCount(1);
});
