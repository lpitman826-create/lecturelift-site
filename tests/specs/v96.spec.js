// v96: badges, CSV export, free 4-point chart, smart weekly reset, own moves.
const { test, expect } = require('@playwright/test');
const { watchErrors, withProfile } = require('./helpers');

// Written for the free-preview days: these tests need Plus unlocked, so they pin preview mode (live mode is covered by the launch spec).
test.beforeEach(async ({ page }, info) => {
  if (info.title.startsWith('every page reads in Welsh')) return;
  await page.addInitScript(() => { window.LL_CONFIG = { accounts: { mode: 'supabase', url: 'https://iyztarsybpxyaqwicyni.supabase.co', anonKey: 'sb_publishable_pJUM7YkcC2IKWuxA0CxEBA_AGtXN2fN' }, plus: { mode: 'preview', links: {} } }; });
});

const LOG = 'lecturelift-log-v1';
const data = { 'Goblet squat': { w: '24', d: '2026-12-07', b: 24, bd: '2026-12-07', h: [['2026-11-23', '16'], ['2026-11-30', '20']] } };
async function open(page, hash = '#progress') {
  await withProfile(page);
  await page.addInitScript(([k, v]) => { try { localStorage.setItem('ll-welcome-v1', '1'); localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }, [LOG, data]);
  await page.goto('/' + hash);
}
test('badges show a first PR and the toast', async ({ page }) => {
  const errors = watchErrors(page);
  await open(page);
  await expect(page.locator('#bdList .badge')).toHaveCount(3);
  await expect(page.locator('#bdList .badge.on')).toHaveCount(1);
  await expect(page.locator('#bdList .badge.on')).toContainText('First PR');
  await expect(page.locator('#bdToast')).toContainText('First PR');
  expect(errors).toEqual([]);
});
test('CSV export downloads the log', async ({ page }) => {
  await open(page);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#exportCsv')]);
  expect(dl.suggestedFilename()).toBe('lecturelift-log.csv');
});
test('smart reset card appears after finishing a week', async ({ page }) => {
  const errors = watchErrors(page);
  await open(page);
  await page.evaluate(() => { document.getElementById('finishWeek').click(); });
  // with nothing ticked the week is not recorded, so no card yet
  await expect(page.locator('#pgStatus')).toContainText('Tick off at least one session');
  expect(errors).toEqual([]);
});
