// Names typed by other people (squad name, player names) must show as plain text, never run as code.
const { test, expect } = require('@playwright/test');
const { watchErrors, withProfile } = require('./helpers');

const EVIL = '<img src=x onerror="window.__pwned=1">';

test('a squad name and player names with HTML in them stay plain text', async ({ page }) => {
  const errors = watchErrors(page);
  await withProfile(page, 'Sam');
  await page.addInitScript(() => {
    localStorage.setItem('ll-auth-v1', JSON.stringify({ access_token: 'x', refresh_token: 'y', user_id: 'u-1', email: 's@example.com', name: 'Sam', expires_at: Date.now() + 3600000 }));
  });
  await page.route(/supabase\.co\//, async (route) => {
    const u = route.request().url(), m = route.request().method();
    const json = (b) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });
    if (u.includes('/rest/v1/squads') && m === 'GET') return json([{ id: 's1', name: EVIL, join_code: 'ABCD2345', squad_members: [{ count: 1 }] }]);
    if (u.includes('squad_members?select=display_name,busy')) return json([{ display_name: EVIL, busy: ['0 1'] }]);
    if (u.includes('/rest/v1/squad_members') && m === 'GET') return json([{ squad_id: 's1', display_name: EVIL, squads: { name: EVIL, join_code: 'ABCD2345' } }]);
    return json([]);
  });
  await page.goto('/#club');
  await expect(page.locator('#jnList h2')).toHaveText(EVIL);
  await page.click('#roleCoach');
  await expect(page.locator('#ssList .sq h2')).toHaveText(EVIL);
  await page.locator('#ssList .sq #adSum2').click();
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => window.__pwned)).toBeUndefined();
  expect(await page.locator('#ssList img, #jnList img, #clubAdmin img').count()).toBe(0);
  expect(errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([]);
});
