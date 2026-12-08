// v89 small fixes found while testing every feature on 8 Dec 2026.
const { test, expect } = require('@playwright/test');
const { watchErrors, withProfile } = require('./helpers');

const MON = new Date('2026-12-07T10:00:00');

test('the skip link goes to the top of the page you are on, and stays on that page', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/#pricing');
  await expect(page.locator('main#view-pricing')).toBeVisible();
  await page.keyboard.press('Tab');
  const skip = page.locator('a.skip');
  await expect(skip).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#pricing$/);                     // it used to send people to Home
  const where = await page.evaluate(() => { const a = document.activeElement; return { tag: a.tagName, inView: !!a.closest('main:not([hidden])') }; });
  expect(where).toEqual({ tag: 'H1', inView: true });
  expect(errors).toEqual([]);
});

test('the toast sits above the rest timer instead of covering it', async ({ page }) => {
  await withProfile(page);
  await page.addInitScript(() => localStorage.setItem('ll-welcome-v1', '1'));
  await page.clock.setFixedTime(MON);
  await page.goto('/#app');
  await page.locator('#appDayList details.det summary').first().click();
  await page.locator('#appDayList li.ex').first().locator('.restbtn').tap();
  const bar = page.locator('#restBar');
  await expect(bar).toBeVisible();
  await page.evaluate(() => window.LLToast('Copied to your clipboard', null, null, 20000));
  const toast = page.locator('#llToast');
  await expect(toast).toBeVisible();
  await page.waitForTimeout(450);                                 // the toast slides in
  const t = await toast.boundingBox(), b = await bar.boundingBox();
  expect(t.y + t.height, 'toast bottom is above the timer top').toBeLessThanOrEqual(b.y + 0.5);
});

test('the club message for the team chat includes the kick-off time', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/#club');
  await page.click('#clTry');
  await page.fill('#sqClub', 'Met Rugby');
  await page.fill('#sqNames', 'Sam\nJordan');
  await page.click('#sqSave');
  await page.evaluate(() => document.querySelectorAll('details.adsec').forEach((d) => { d.open = true; }));
  await page.fill('#fxOpp', 'Cardiff 2nds');
  await page.fill('#fxDate', '2026-12-12');
  await page.fill('#fxTime', '14:00');
  await page.click('#fxAdd');
  await page.click('#shBuild');
  const text = await page.locator('#shText').inputValue();
  expect(text).toMatch(/Fixtures:\n.*12.* 14:00 v Cardiff 2nds/);
  expect(errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([]);
});
