// v128: example week + ad-matched landing
const { test, expect } = require('@playwright/test');
const { watchErrors } = require('./helpers');

test('@landing ad visitors see the ad headline and Plan my week free', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/?src=ig');
  await expect(page.locator('h1 .h-ad')).toBeVisible();
  await expect(page.locator('h1 .h-std')).toBeHidden();
  await expect(page.locator('h1')).toContainText('Lectures all day? Still train.');
  const b = page.locator('.btnrow .b-ad');
  await expect(b).toBeVisible();
  await expect(page.locator('.btnrow .b-std')).toBeHidden();
  expect((await b.boundingBox()).height).toBeGreaterThanOrEqual(44);
  await b.click();
  await expect(page.locator('#startBar')).toBeVisible();
  expect(errors).toEqual([]);
});

test('@landing normal visitors keep the standard headline', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('h1 .h-std')).toBeVisible();
  await expect(page.locator('.btnrow .b-std')).toBeVisible();
  await expect(page.locator('.btnrow .b-ad')).toBeHidden();
});

test('@landing quick start shows an example week above the two questions', async ({ page }) => {
  await page.goto('/?src=plan#planner');
  await expect(page.locator('#qsExH')).toBeVisible();
  await expect(page.locator('#startBar .qs-row')).toHaveCount(5);
  await page.click('#startBar [data-qsday="1"]');
  await page.click('#qsGo');
  await expect(page.locator('#startBar')).toBeHidden();
});
