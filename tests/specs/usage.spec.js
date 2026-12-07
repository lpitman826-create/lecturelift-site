// Visit-count line on the home page: hidden until the count reaches 100.
const { test, expect } = require('@playwright/test');
test('usage line is hidden below 100 visits', async ({ page }) => {
  await page.route('**/stats.json*', r => r.fulfill({ json: { visits30: 40 } }));
  await page.goto('/#home'); await page.waitForTimeout(300);
  await expect(page.locator('#usageLine')).toBeHidden();
});
test('usage line shows from 100 visits', async ({ page }) => {
  await page.route('**/stats.json*', r => r.fulfill({ json: { visits30: 1234 } }));
  await page.goto('/#home');
  await expect(page.locator('#usageN')).toHaveText('1,234');
});
