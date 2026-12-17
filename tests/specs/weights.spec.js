// v89: weights you log must never be lost, and tapping a set must always work.
// Found on 8 Dec 2026: a typed weight was only saved when the box lost focus, and the first tap on a set after typing was lost
// because the "Last: ..." line appeared and pushed the set buttons down.
const { test, expect } = require('@playwright/test');
const { watchErrors, withProfile } = require('./helpers');

const MON = new Date('2026-12-07T10:00:00');
const NEXT_MON = new Date('2026-12-14T10:00:00');
const LOG = 'lecturelift-log-v1';
const stored = (page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || 'null'), LOG);

async function openSession(page, when = MON, extra) {
  await withProfile(page);
  await page.addInitScript((x) => { try { localStorage.setItem('ll-welcome-v1', '1'); if (x) localStorage.setItem('ll-lang-v1', x); } catch (e) {} }, extra || null);
  await page.clock.setFixedTime(when);
  await page.goto('/#app');
  await page.locator('#appDayList details.det summary').first().click();
  return page.locator('#appDayList li.ex').first();
}

test('a typed weight is saved as you type, without leaving the box', async ({ page }) => {
  const errors = watchErrors(page);
  const ex = await openSession(page);
  await ex.locator('input.wlog').fill('40');
  await expect.poll(async () => (await stored(page) || {})['Dumbbell bench press'] && (await stored(page))['Dumbbell bench press'].w).toBe('40');
  expect(errors).toEqual([]);
});

test('a weight typed just before the page is reloaded or hidden is still saved', async ({ page }) => {
  const ex = await openSession(page);
  await ex.locator('input.wlog').fill('45');
  // the phone is locked or the app swiped away straight after typing: nothing else happens first
  await page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
  const e = (await stored(page))['Dumbbell bench press'];
  expect(e.w).toBe('45');
  expect(e.b).toBe(45);                         // and the best is updated when the person has finished
  await page.reload();
  await page.locator('#appDayList details.det summary').first().click();
  await expect(page.locator('#appDayList li.ex').first().locator('input.wlog')).toHaveValue('45');
});

test('the first tap on a set, straight after typing a weight, ticks it', async ({ page }) => {
  const ex = await openSession(page);
  await ex.locator('input.wlog').tap();
  await page.keyboard.type('40');
  await ex.locator('.setb').first().tap();
  await expect(ex.locator('.setb').first()).toHaveAttribute('aria-pressed', 'true');
  const sets = await page.evaluate(() => JSON.parse(localStorage.getItem('lecturelift-sets-v1')));
  expect(sets.t['Dumbbell bench press'][0]).toBe(true);
});

test('saving a weight does not move the set buttons', async ({ page }) => {
  const ex = await openSession(page);
  // both boxes are measured in the same instant, so the page's fade-in on first view cannot upset the numbers
  const gap = () => page.evaluate(() => {
    const li = document.querySelector('#appDayList li.ex');
    return li.querySelector('.setb').getBoundingClientRect().top - li.querySelector('input.wlog').getBoundingClientRect().top;
  });
  const before = await gap();
  await ex.locator('input.wlog').fill('40');
  await ex.locator('input.wlog').blur();
  await expect(ex.locator('.wlast')).toContainText('Best: 40 kg');
  expect(Math.abs((await gap()) - before)).toBeLessThan(0.5);
});

test('set, rest and swap buttons and the weight box are 44px or bigger', async ({ page }) => {
  const ex = await openSession(page);
  for (const sel of ['.setb', '.restbtn', '.swapbtn', 'input.wlog']) {
    const b = await ex.locator(sel).first().boundingBox();
    expect(b.height, sel + ' height').toBeGreaterThanOrEqual(43.5);
    expect(b.width, sel + ' width').toBeGreaterThanOrEqual(43.5);
  }
});

test('last session\'s weight is still shown after you log today\'s, and kept as history', async ({ page }) => {
  let ex = await openSession(page, MON);
  await ex.locator('input.wlog').fill('40');
  await ex.locator('input.wlog').blur();
  await expect(ex.locator('.wlast')).toHaveText('Best: 40 kg');        // nothing earlier to compare with yet

  await page.clock.setFixedTime(NEXT_MON);
  await page.reload();
  await page.locator('#appDayList details.det summary').first().click();
  ex = page.locator('#appDayList li.ex').first();
  await expect(ex.locator('input.wlog')).toHaveValue('40');
  await expect(ex.locator('.wlast')).toHaveText('Last: 40 kg · 7 Dec · Best: 40 kg');

  await ex.locator('input.wlog').fill('42.5');
  await ex.locator('input.wlog').blur();
  await expect(ex.locator('.wlast')).toHaveText('Last: 40 kg · 7 Dec · Best: 42.5 kg · New best! +2.5 kg');
  const e = (await stored(page))['Dumbbell bench press'];
  expect(e).toMatchObject({ w: '42.5', d: '2026-12-14', b: 42.5, h: [['2026-12-07', '40']] });

  await page.reload();
  await page.locator('#appDayList details.det summary').first().click();
  await expect(page.locator('#appDayList li.ex').first().locator('.wlast')).toHaveText('Last: 40 kg · 7 Dec · Best: 42.5 kg');
});

test('clearing the box and typing again keeps last session\'s weight', async ({ page }) => {
  let ex = await openSession(page, MON);
  await ex.locator('input.wlog').fill('40'); await ex.locator('input.wlog').blur();
  await page.clock.setFixedTime(NEXT_MON);
  await page.reload();
  await page.locator('#appDayList details.det summary').first().click();
  ex = page.locator('#appDayList li.ex').first();
  await ex.locator('input.wlog').fill('');                      // the person deletes the old number...
  await expect.poll(async () => (await stored(page))['Dumbbell bench press'].w).toBe('');   // ...pauses long enough for it to be saved empty...
  await ex.locator('input.wlog').fill('45'); await ex.locator('input.wlog').blur();   // ...then types the new one
  await expect(ex.locator('.wlast')).toHaveText('Last: 40 kg · 7 Dec · Best: 45 kg · New best! +5 kg');
});

test('a slip of the finger while typing never becomes the best', async ({ page }) => {
  const ex = await openSession(page);
  await ex.locator('input.wlog').fill('400');
  await expect.poll(async () => (await stored(page) || {})['Dumbbell bench press'] && (await stored(page))['Dumbbell bench press'].w).toBe('400');   // saved as you type
  expect((await stored(page))['Dumbbell bench press'].b).toBeUndefined();
  await ex.locator('input.wlog').fill('40');
  await ex.locator('input.wlog').blur();
  expect((await stored(page))['Dumbbell bench press'].b).toBe(40);
});

test('in Welsh the weights show and are kept under the English move name', async ({ page }) => {
  let ex = await openSession(page, MON, 'cy');
  await expect(ex.locator('input.wlog')).toHaveAttribute('data-ex', 'Dumbbell bench press');
  await ex.locator('input.wlog').fill('40'); await ex.locator('input.wlog').blur();
  await page.clock.setFixedTime(NEXT_MON);
  await page.reload();
  await page.locator('#appDayList details.det summary').first().click();
  ex = page.locator('#appDayList li.ex').first();
  await ex.locator('input.wlog').fill('42.5'); await ex.locator('input.wlog').blur();
  await expect(ex.locator('.wlast')).toHaveText('Diwethaf: 40 kg · 7 Rhag · Gorau: 42.5 kg · Gorau newydd! +2.5 kg');
  expect(Object.keys(await stored(page))).toEqual(['Dumbbell bench press']);
});

test('old saved weights without history still load, and junk history is dropped', async ({ page }) => {
  await withProfile(page);
  await page.addInitScript((k) => {
    localStorage.setItem('ll-welcome-v1', '1');
    localStorage.setItem(k, JSON.stringify({
      'Dumbbell bench press': { w: '40', d: '2026-12-01', b: 40, bd: '2026-12-01' },                                           // before v89
      'Lat pulldown': { w: '50', d: '2026-12-05', h: [['2026-12-01', '45'], ['bad', 'x'], ['2026-12-09', '99'], 'nope', ['2026-12-01', '46']] }, // junk mixed in
    }));
  }, LOG);
  await page.clock.setFixedTime(MON);
  await page.goto('/#app');
  await page.locator('#appDayList details.det summary').first().click();
  const bench = page.locator('#appDayList li.ex').filter({ hasText: 'Dumbbell bench press' });
  await expect(bench.locator('.wlast')).toHaveText('Last: 40 kg · 1 Dec · Best: 40 kg');
  const lat = page.locator('#appDayList li.ex').filter({ hasText: 'Lat pulldown' });
  await expect(lat.locator('.wlast')).toHaveText('Last: 50 kg · 5 Dec');
  const e = (await stored(page)) || {};
  expect(Object.keys(e).length).toBeGreaterThan(0);
});

test('markup in an imported backup (weights, history, swapped moves) is shown as plain text and never runs', async ({ page }) => {
  const errors = watchErrors(page);
  const evil = '"><img src=x onerror=window.__pwned=1>';
  await withProfile(page);
  await page.addInitScript(() => localStorage.setItem('ll-welcome-v1', '1'));
  await page.clock.setFixedTime(MON);
  await page.goto('/#app');
  const ok = await page.evaluate((e) => {
    const b = window.LL.exportData();
    b.log = { 'Dumbbell bench press': { w: e.slice(0, 10), d: '2026-12-01', b: 40, bd: '2026-12-01', h: [['2026-11-24', e.slice(0, 10)]] } };
    b.swaps = { 'Lat pulldown': e, [e]: 'Seated cable row' };
    return window.LL.importData(b);
  }, evil);
  expect(ok).toBe(true);
  await page.goto('/#home'); await page.goto('/#app');
  await page.locator('#appDayList details.det summary').first().click();
  await expect(page.locator('#appDayList li.ex').first().locator('.wlast')).toBeVisible();
  const state = await page.evaluate(() => ({ pwned: window.__pwned === 1, injected: document.querySelectorAll('#appDayList img, #pbList img, #sessList img').length }));
  expect(state).toEqual({ pwned: false, injected: 0 });
  expect(errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([]);
});

test('a weight logged in another tab is not lost when an older tab that was already open saves a weight', async ({ page, context }) => {
  const errors = watchErrors(page);
  await openSession(page);                                       // the older tab: it stays open and is never reloaded
  const other = await context.newPage();
  await other.clock.setFixedTime(MON);
  await other.goto('/#app');
  await other.locator('#appDayList details.det summary').first().click();
  const otherBox = other.locator('#appDayList li.ex').nth(0).locator('input.wlog');
  await otherBox.fill('40');
  await otherBox.blur();
  await expect.poll(async () => ((await stored(other)) || {})['Dumbbell bench press']).toMatchObject({ w: '40' });
  // back in the older tab a different move is logged
  await page.bringToFront();
  const second = page.locator('#appDayList li.ex').nth(1);
  const name = await second.locator('input.wlog').getAttribute('data-ex');
  await second.locator('input.wlog').fill('50');
  await second.locator('input.wlog').blur();
  await expect.poll(async () => Object.keys((await stored(page)) || {}).sort()).toEqual(['Dumbbell bench press', name].sort());
  await expect(page.locator('#appDayList li.ex').first().locator('input.wlog')).toHaveValue('40');   // and the first move shows the other tab's weight
  expect(errors).toEqual([]);
});

test('coming back to a tab picks up weights saved meanwhile, even when the browser did not tell the tab', async ({ page }) => {
  const ex = await openSession(page);
  await page.evaluate((k) => {                                    // written straight to storage: this tab gets no storage event for its own writes
    localStorage.setItem(k, JSON.stringify({ 'Dumbbell bench press': { w: '40', d: '2026-12-07', b: 40, bd: '2026-12-07' } }));
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  }, LOG);
  await expect(ex.locator('input.wlog')).toHaveValue('40');
  const second = page.locator('#appDayList li.ex').nth(1);
  await second.locator('input.wlog').fill('50');
  await second.locator('input.wlog').blur();
  await expect.poll(async () => Object.keys((await stored(page)) || {}).length).toBe(2);
});
