// v128: "Your wins" on the Progress card, and sign-in links for an address this device has used before skip the question.
const { test, expect } = require('@playwright/test');
const { watchErrors, withProfile, mockAccounts } = require('./helpers');
const LOG = 'lecturelift-log-v1';
const data = { 'Goblet squat': { w: '24', d: '2026-12-07', b: 24, bd: '2026-12-07', h: [['2026-11-23', '16'], ['2026-11-30', '20']] }, 'Back squat': { w: '40', d: '2026-12-07' } };

async function open(page, lang) {
  await withProfile(page);
  await page.addInitScript(([k, v, l]) => { try { localStorage.setItem('ll-welcome-v1', '1'); localStorage.setItem(k, JSON.stringify(v)); if (l) localStorage.setItem('ll-lang-v1', l); } catch (e) {} }, [LOG, data, lang]);
  await page.goto('/#plus');
}

test('Your wins lists lifts that went up since last time', async ({ page }) => {
  const errors = watchErrors(page);
  await open(page);
  await expect(page.locator('#winList li')).toHaveCount(1);
  await expect(page.locator('#winList')).toContainText('Goblet squat');
  await expect(page.locator('#winList')).toContainText('Up 4 kg since last time');
  await expect(page.locator('#winEmpty')).toBeHidden();
  expect(errors).toEqual([]);
});

test('Your wins reads in Welsh', async ({ page }) => {
  await open(page, 'cy');
  await expect(page.locator('#winList')).toContainText('I fyny 4 kg ers y tro diwethaf');
});

const ME = { id: 'uid-1', email: 'l@example.com', password: 'password123', name: 'Lewis' };
const LINK = '/#access_token=at-uid-1&refresh_token=rt-uid-1&expires_in=3600&token_type=bearer&type=signup';
const auth = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('ll-auth-v1') || 'null'));

test('a sign-in link for an address this device used before signs in without asking', async ({ page, context }) => {
  const state = {};
  await mockAccounts(context, state);
  state.users[ME.email] = Object.assign({}, ME);
  await page.addInitScript(() => { try { if (!sessionStorage.getItem('o')) { sessionStorage.setItem('o', '1'); localStorage.setItem('ll-auth-emails-v1', JSON.stringify(['l@example.com'])); } } catch (e) {} });
  await page.goto(LINK);
  await expect.poll(async () => (await auth(page) || {}).access_token).toBe('at-uid-1');
  await expect(page.locator('#cpLinkOk')).toBeHidden();
});
