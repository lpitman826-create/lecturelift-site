// v128: example week + ad-matched landing
const { test, expect } = require('@playwright/test');
const { watchErrors } = require('./helpers');

test('@landing ad visitors see the ad headline and the quick start straight away', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/?src=ig');
  await expect(page.locator('h1 .h-ad')).toBeVisible();
  await expect(page.locator('h1 .h-std')).toBeHidden();
  await expect(page.locator('h1')).toContainText('Lectures all day? Still train.');
  await expect(page.locator('#startBar')).toBeVisible();          // v144: no button to find it first
  await expect(page.locator('.hero .btnrow')).toBeHidden();
  const b = page.locator('#qsGo');
  await expect(b).toBeInViewport({ ratio: 1 });
  expect((await b.boundingBox()).height).toBeGreaterThanOrEqual(44);
  // someone from the ad who closed the questions gets the ad headline and its button instead
  await page.click('#sbX'); await page.goto('/?src=ig');
  await expect(page.locator('h1 .h-ad')).toBeVisible();
  await expect(page.locator('.btnrow .b-ad')).toBeVisible(); await expect(page.locator('.btnrow .b-std')).toBeHidden();
  // v150: and someone who already has a plan here gets their own week, not the advert again
  await page.evaluate(() => localStorage.clear()); await page.goto('/?src=ig'); await page.reload();
  await page.click('#startBar [data-qsday="1"]'); await b.click(); await page.goto('/?src=ig');
  await expect(page.locator('#backWeekH')).toBeVisible(); await expect(page.locator('h1 .h-ad')).toBeHidden(); await expect(page.locator('#startBar')).toBeHidden();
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

// v129: plan-to-Plus card (guest, live payments, no account)
const CFG = { accounts: { mode: 'supabase', url: 'https://sb.test', anonKey: 'k' }, plus: { mode: 'supabase', links: { monthly: 'https://buy.test/m', yearly: 'https://buy.test/y', term: 'https://buy.test/t', club: 'https://buy.test/c' }, portal: 'https://portal.test/p' } };
test('@landing Plus card appears when they come back to their plan, offers term pass first, and asks for an account', async ({ page }) => {
  await page.addInitScript((c) => { window.LL_CONFIG = c; }, CFG);
  await page.route('https://sb.test/**', (r) => r.fulfill({ json: [] }));
  await page.goto('/#planner');
  await expect(page.locator('#plusCard')).toBeHidden();          // example week: not yet
  await page.click('#startBar [data-qsday="1"]');
  await page.click('#qsGo');
  const c = page.locator('#plusCard');
  await expect(page.locator('#saveCard')).toBeVisible();         // guest: save-plan card shown (v132)
  await expect(c).toBeHidden();                                  // v144: one ask at a time
  await page.reload();
  await expect(c).toBeVisible();
  await expect(page.locator('#saveCard')).toBeVisible();
  for (const id of ['#pcTerm', '#pcMonth']) expect((await page.locator(id).boundingBox()).height).toBeGreaterThanOrEqual(44);
  await page.click('#pcTerm');
  await expect(page).toHaveURL(/#checkout/);
  await expect(page.locator('#coTerm')).toHaveAttribute('aria-pressed', 'true');
});
test('@landing no Plus card in free preview mode', async ({ page }) => {
  await page.addInitScript(() => { window.LL_CONFIG = { accounts: { mode: 'supabase', url: 'https://sb.test', anonKey: 'k' }, plus: { mode: 'preview', links: {} } }; });
  await page.route('https://sb.test/**', (r) => r.fulfill({ json: [] }));
  await page.goto('/#planner');
  await page.click('#startBar [data-qsday="1"]');
  await page.click('#qsGo');
  await expect(page.locator('#plusCard')).toBeHidden();
  await page.reload();
  await expect(page.locator('#plan li').first()).toBeVisible();
  await expect(page.locator('#plusCard')).toBeHidden();
});

// v130: quick start shows the whole week on phones, one toast at a time, Plus card after the plan actions
test('@landing quick start result shows the whole week on a phone and Plus card sits below the actions', async ({ page }) => {
  await page.addInitScript((c) => { window.LL_CONFIG = c; }, CFG);
  await page.route('https://sb.test/**', (r) => r.fulfill({ json: [] }));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#planner');
  for (const d of [0, 2, 4]) await page.click('#startBar [data-qsday="' + d + '"]');
  await page.click('#qsGo');
  await expect(page.locator('.chip[data-mode="week"]')).toHaveAttribute('aria-pressed', 'true');
  expect(await page.locator('#plan li').count()).toBeGreaterThan(1);
  await page.reload();                                           // v144: Plus is offered from the second visit
  await expect(page.locator('#plusCard')).toBeVisible();
  const after = await page.evaluate(() => !!(document.getElementById('copyPlan').closest('.actions').compareDocumentPosition(document.getElementById('plusCard')) & Node.DOCUMENT_POSITION_FOLLOWING));
  expect(after).toBe(true);
});
