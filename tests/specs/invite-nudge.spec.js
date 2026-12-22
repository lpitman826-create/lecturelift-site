const { test, expect } = require('@playwright/test');
test('week-complete toast offers invite then recap', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(()=>{ window.LLToast('Week complete.','Invite a friend',()=>{ location.hash='#more'; },9000); });
  await expect(page.locator('#llToastBtn')).toHaveText('Invite a friend');
  await expect(page.locator('#appRefH')).toHaveCount(1);
  await expect(page.locator('#shareRecapBtn')).toHaveCount(1);
});
