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
  expect(where).toEqual({ tag: expect.stringMatching(/^H[12]$/), inView: true });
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

test('a long notice at the bottom of the screen wraps inside its box instead of running off the phone', async ({ page }) => {
  const errors = watchErrors(page);
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto('/#home');
  await page.waitForFunction(() => !!window.LLToast);
  for (const [msg, label] of [['You are offline. Everything you change is kept on this device.', null], ['Welcome back, Lewis. Picking up where you left off.', 'Go to My space']]) {
    await page.evaluate(([m, l]) => window.LLToast(m, l, l ? function () {} : null, 20000), [msg, label]);
    await expect(page.locator('#llToast')).toBeVisible();
    await page.waitForTimeout(450);                                // it slides in
    const r = await page.evaluate(() => {
      const box = document.getElementById('llToast').getBoundingClientRect(), txt = document.getElementById('llToastTxt').getBoundingClientRect();
      const btn = document.getElementById('llToastBtn'), br = btn.hidden ? null : btn.getBoundingClientRect();
      return { left: box.left, right: box.right, txtRight: txt.right, btnRight: br ? br.right : 0, btnH: br ? br.height : 0, vw: document.documentElement.clientWidth };
    });
    expect(r.left, msg).toBeGreaterThanOrEqual(0);
    expect(r.right, msg).toBeLessThanOrEqual(r.vw);
    expect(r.txtRight, msg).toBeLessThanOrEqual(r.right + 0.5);     // the words are inside the dark box (they used to run past the screen edge)
    expect(r.btnRight, msg).toBeLessThanOrEqual(r.right + 0.5);
    if (label) { expect(r.btnH, 'the action stays on one line').toBeLessThanOrEqual(48); }
  }
  expect(errors).toEqual([]);
});

test('the planner notice (week cleared, new week started) uses the width it needs instead of being squeezed to half the screen', async ({ page }) => {
  const errors = watchErrors(page);
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto('/#home');
  await page.waitForSelector('#toast', { state: 'attached' });
  const r = await page.evaluate(() => {
    const t = document.getElementById('toast');
    document.getElementById('toastMsg').textContent = 'Last week: 3 of 5 sessions done. Fresh week started.';
    document.getElementById('toastBtn').hidden = true; t.hidden = false;
    const b = t.getBoundingClientRect();
    return { w: b.width, h: b.height, left: b.left, right: b.right, vw: document.documentElement.clientWidth };
  });
  expect(r.w).toBeGreaterThan(300);                              // it was about 195px wide and wrapped onto three lines
  expect(r.h).toBeLessThan(70);
  expect(r.left).toBeGreaterThanOrEqual(0);
  expect(r.right).toBeLessThanOrEqual(r.vw);
  expect(errors).toEqual([]);
});
