// v141: the Plus page. Without Plus it shows a day on a programme, a price and one button. With Plus it is the tools.
const { test, expect } = require('@playwright/test');
const { watchErrors, noSidewaysScroll, samsWeek: signedIn, onSale } = require('./helpers');

const TERM = { status: 'active', plan: 'term', current_period_end: '2027-02-20T00:00:00Z', bonus_until: null };
const day = (page) => page.locator('#pitchDay > li').evaluateAll((l) => l.map((e) => [e.querySelector('.tl-t').textContent, (e.querySelector('.tl-n') || e.querySelector('.tl-k')).textContent].join(' ')));
const buttons = (page) => page.locator('#view-plus a.btn:visible').evaluateAll((l) => l.map((e) => e.textContent));

test('without Plus: an example day, one price, one button, and nothing that is switched off', async ({ page }) => {
  const errors = watchErrors(page);
  await onSale(page, 'off');
  await page.goto('/#plus');
  await expect(page.locator('#pitchDayH')).toHaveText('An example day on');
  expect(await day(page)).toEqual(['9:00 Lectures until 11:00', '11:00 Upper A', '18:00 Squad training']);
  await expect(page.locator('#pitchDay .pm li')).toHaveText(['Bench press or chest press machine3 × 6–8', 'Seated cable row3 × 8–10', 'Overhead press3 × 8', 'and 3 more']);
  // the locked tools are not on the page, and neither is the Get Plus bar
  for (const id of ['#wkSave', '#gymProg', '#icsBtn', '#plusBar']) await expect(page.locator(id)).toBeHidden();
  // the only price is the one on sale
  await expect(page.locator('.pr:visible')).toHaveText(['Term pass, 12 weeksOne payment, never renews£7.99']);
  expect(await page.evaluate(() => document.getElementById('view-plus').innerText)).not.toMatch(/£2\.99|£19\.99|each month|each year/i);
  expect([...new Set(await buttons(page))]).toEqual(['Get the term pass']);
  await expect(page.locator('.cmp tbody tr')).toHaveCount(8);
  await expect(page.locator('.lc-p')).toHaveAttribute('aria-label', /30 kg in week 1 to 42\.5 kg in week 12/);
  await noSidewaysScroll(page);
  await page.click('#pitchBuy a.btn');
  await expect(page).toHaveURL(/#checkout$/);
  await expect(page.locator('#coPay')).toHaveAttribute('data-plan', 'term');
  expect(errors).toEqual([]);
});

test('on a laptop the price stays in view beside the example, with a single button', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await onSale(page, 'off');
  await page.goto('/#plus');
  expect(await buttons(page)).toEqual(['Get the term pass']);
  await page.locator('.cmp').scrollIntoViewIfNeeded();
  await page.locator('.pitch .faq').scrollIntoViewIfNeeded();
  await expect(page.locator('#pitchBuy a.btn')).toBeInViewport();
});

test('when the plans that renew are on sale, all three prices show, with the term pass first and picked', async ({ page }) => {
  await onSale(page, 'on');
  await page.goto('/#plus');
  await expect(page.locator('.pr:visible b')).toHaveText(['£7.99', '£19.99', '£2.99']);
  await expect(page.locator('#pitchBuy input[value="term"]')).toBeChecked();
  for (const [name, label, plan] of [['Yearly', 'Get Plus for a year', 'yearly'], ['Monthly', 'Get Plus monthly', 'monthly'], ['Term pass', 'Get the term pass', 'term']]) {
    await page.locator('.pr', { hasText: name }).click();
    expect([...new Set(await buttons(page))]).toEqual([label]);
    await page.click('#pitchBuy a.btn');
    await expect(page.locator('#coPay')).toHaveAttribute('data-plan', plan);      // the payment page opens on the plan that was picked
    await page.goBack();
  }
});

test('someone with a timetable sees their own next session, on any programme', async ({ page, context }) => {
  const errors = watchErrors(page);
  await signedIn(page, context);
  await page.goto('/#app');
  await expect(page.locator('#appDayList')).toContainText('Training');
  await page.click('.tabbar a[href="#more"]'); await page.click('#view-more .rows a[href="#plus"]');
  await expect(page).toHaveURL(/#plus$/);
  await expect(page.locator('#pitchDayH')).toHaveText('Your Wednesday on');
  await expect.poll(() => day(page)).toEqual(['9:00 Lectures until 12:00', '12:00 Lower A', '18:00 Squad training']);
  await expect(page.locator('#pitchDay .tl-i.gym')).toContainText('45 minutes, 6 moves');
  // every programme can be picked, and each one shows something to do
  const all = await page.locator('#pitchProg option').evaluateAll((l) => l.map((o) => o.value));
  expect(all).toHaveLength(21);
  for (const v of all) { await page.selectOption('#pitchProg', v); expect(await page.locator('#pitchDay .pm li').count()).toBeGreaterThan(2); }
  await page.selectOption('#pitchProg', 'run:fivek');
  await expect(page.locator('#pitchDayH')).toHaveText('Your Thursday on');       // the next run
  expect(await day(page)).toEqual(['11:00 Lectures until 13:00', '13:00 Intervals']);
  await expect(page.locator('#pitchDay .tl-i.run')).toHaveCount(1);
  // looking does not change the plan
  expect(await page.evaluate(() => { const w = JSON.parse(localStorage.getItem('lecturelift-week-v3')); return [w.gymProg, w.runProg]; })).toEqual(['none', 'none']);
  expect(errors).toEqual([]);
});

test('with Plus the page is the tools, and says which plan it is and when it ends', async ({ page, context }) => {
  const errors = watchErrors(page);
  await signedIn(page, context, { paid: TERM });
  await page.goto('/#plus');
  await expect(page.locator('.pitch')).toBeHidden();
  await expect(page.locator('#plusDl')).toHaveText('PlanPlus term passEnds20 February 2027');
  await page.selectOption('#gymProg', 'split');
  await page.fill('#wkName', 'Exam week'); await page.click('#wkSave');
  await expect(page.locator('#wkList')).toContainText('Exam week');
  await noSidewaysScroll(page);
  await page.click('#plusMine a');
  await expect(page).toHaveURL(/#settings$/);
  // and it is the right page from the start on the next visit, not the offer for a moment first
  await page.goto('/#plus'); await page.reload({ waitUntil: 'commit' });
  await page.waitForFunction(() => document.getElementById('view-plus'));
  expect(await page.evaluate(() => document.documentElement.classList.contains('plus-paid'))).toBe(true);
  expect(errors).toEqual([]);
});

test('the Plus page reads in Welsh, on every programme', async ({ page, context }) => {
  await page.addInitScript(() => { window.__misses = []; window.__cyMiss = (kind, key, view) => { window.__misses.push(view + ' | ' + kind + ' | ' + key); }; });
  await signedIn(page, context, { lang: 'cy', sale: 'on' });
  await page.goto('/#plus');
  await expect(page.locator('#pitchDayH')).toHaveText('Eich dydd Mercher ar');
  await expect(page.locator('#pitchDay .tl-i.gym .tl-n')).toHaveText('Isaf A');
  for (const v of await page.locator('#pitchProg option').evaluateAll((l) => l.map((o) => o.value))) await page.selectOption('#pitchProg', v);
  for (const p of ['yearly', 'monthly']) await page.locator(`.pr:has([value="${p}"])`).click();
  await expect(page.locator('#pitchBuy a.btn')).toHaveText('Cael Plus bob mis');
  await noSidewaysScroll(page);
  expect((await page.evaluate(() => window.__misses)).filter((m) => m.startsWith('plus |'))).toEqual([]);
});
