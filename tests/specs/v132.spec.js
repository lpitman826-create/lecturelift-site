// v132: "Save your plan" card for guests after a first plan
const { test, expect } = require('@playwright/test');
const CFG = { accounts: { mode: 'supabase', url: 'https://sb.test', anonKey: 'k' }, plus: { mode: 'supabase', links: { monthly: 'https://buy.test/m', yearly: 'https://buy.test/y', term: 'https://buy.test/t', club: 'https://buy.test/c' }, portal: 'https://portal.test/p' } };
async function build(page, url, evs = []) {
  await page.addInitScript((c) => { window.LL_CONFIG = c; window.LL_TRACK_TEST = true; }, CFG);
  await page.route('https://sb.test/**', (r) => {
    if (/rpc\/track_event/.test(r.request().url())) { evs.push(JSON.parse(r.request().postData()).p_event); return r.fulfill({ status: 204, body: '' }); }
    r.fulfill({ json: [] });
  });
  await page.goto(url);
}
test('@save card hidden on the example week, shown after a plan, tracks shown + click, leads to sign-up', async ({ page }) => {
  const evs = [];
  await build(page, '/?src=ig#planner', evs);
  await expect(page.locator('#saveCard')).toBeHidden();
  await page.click('#startBar [data-qsday="1"]');
  await page.click('#qsGo');
  const c = page.locator('#saveCard');
  await expect(c).toBeVisible();
  expect((await page.locator('#svGo').boundingBox()).height).toBeGreaterThanOrEqual(44);
  await page.click('#svGo');
  await expect(page).toHaveURL(/#signup/);
  expect(evs).toContain('save_prompt_shown');
  expect(evs).toContain('save_prompt_clicked');
});
test('@save card hidden for signed-in people', async ({ page }) => {
  await page.addInitScript(() => { localStorage.setItem('ll-auth-v1', '{}'); });
  await build(page, '/#planner');
  await page.click('#startBar [data-qsday="1"]');
  await page.click('#qsGo');
  await expect(page.locator('#plusCard')).toBeAttached();
  await expect(page.locator('#saveCard')).toBeHidden();
});
