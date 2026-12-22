// v94: "Lift over time" chart on the Progress page next to Personal bests, built from the weights already saved on this device.
const { test, expect } = require('@playwright/test');
const { watchErrors, withProfile } = require('./helpers');
const LOG = 'lecturelift-log-v1';
const data = { 'Goblet squat': { w: '24', d: '2026-12-07', b: 24, bd: '2026-12-07', h: [['2026-11-23', '16'], ['2026-11-30', '20']] }, 'Back squat': { w: '40', d: '2026-12-07' } };

async function open(page, lang) {
  await withProfile(page);
  await page.addInitScript(([k, v, l]) => { try { localStorage.setItem('ll-welcome-v1', '1'); localStorage.setItem(k, JSON.stringify(v)); if (l) localStorage.setItem('ll-lang-v1', l); } catch (e) {} }, [LOG, data, lang || null]);
  await page.goto('/#progress');
}

test('chart shows only exercises logged on two or more days', async ({ page }) => {
  const errors = watchErrors(page);
  await open(page);
  await expect(page.locator('#ltBox')).toBeVisible();
  await expect(page.locator('#ltSel option')).toHaveCount(1);
  await expect(page.locator('#ltSel')).toHaveValue('Goblet squat');
  await expect(page.locator('#ltSvg circle')).toHaveCount(3);
  await expect(page.locator('#ltSum')).toContainText('24 kg');
  await expect(page.locator('#ltEmpty')).toBeHidden();
  expect(errors).toEqual([]);
});

test('chart shows the note when nothing has two days of weights', async ({ page }) => {
  await withProfile(page);
  await page.addInitScript(() => { try { localStorage.setItem('ll-welcome-v1', '1'); } catch (e) {} });
  await page.goto('/#progress');
  await expect(page.locator('#ltBox')).toBeHidden();
  await expect(page.locator('#ltEmpty')).toBeVisible();
});

test('chart works in Welsh and keeps the exercise value', async ({ page }) => {
  const errors = watchErrors(page);
  await open(page, 'cy');
  await expect(page.locator('#ltSum')).toContainText('Diweddaraf');
  await expect(page.locator('#ltSel')).toHaveValue('Goblet squat');
  await expect(page.locator('#ltSvg circle')).toHaveCount(3);
  expect(errors).toEqual([]);
});
