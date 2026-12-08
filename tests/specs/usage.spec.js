// Visit-count line on the home page: hidden until the weekly job has filled in a count.
const { test, expect } = require('@playwright/test');
test('usage line is hidden before the first update', async ({ page }) => {
  await page.route('**/stats.json*', r => r.fulfill({ json: { visits30: 0, updated: '' } }));
  await page.goto('/#home'); await page.waitForTimeout(300);
  await expect(page.locator('#usageLine')).toBeHidden();
});
test('usage line shows once there is a count', async ({ page }) => {
  await page.route('**/stats.json*', r => r.fulfill({ json: { visits30: 1234, updated: '2026-12-08' } }));
  await page.goto('/#home');
  await expect(page.locator('#usageN')).toHaveText('1,234');
});
