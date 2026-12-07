// First-visit "start here" card and the "Share my recap" picture.
const { test, expect } = require('@playwright/test');

test('start card shows once and Got it hides it for good', async ({ page }) => {
  await page.goto('/#home');
  await expect(page.locator('#startBar')).toBeVisible();
  await page.click('#sbX');
  await expect(page.locator('#startBar')).toBeHidden();
  await page.reload();
  await expect(page.locator('#startBar')).toBeHidden();
});

test('share my recap makes a png', async ({ page }) => {
  await page.addInitScript(() => {
    navigator.canShare = () => true;
    navigator.share = (d) => { window.__shared = { name: d.files[0].name, type: d.files[0].type, size: d.files[0].size }; return Promise.resolve(); };
  });
  await page.goto('/#app');
  await page.evaluate(() => document.getElementById('shareRecapBtn').click());
  await page.waitForFunction(() => window.__shared);
  const s = await page.evaluate(() => window.__shared);
  expect(s.name).toBe('my-recap-lecturelift.png');
  expect(s.type).toBe('image/png');
  expect(s.size).toBeGreaterThan(5000);
});
