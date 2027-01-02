// v111: a guest keeps their week between visits, a quick start builds a first plan from lecture days,
// lecturelift.co.uk/plan opens the planner, and blog visits are counted.
const { test, expect } = require('@playwright/test');
const { watchErrors } = require('./helpers');

// Written for the free-preview days: these tests need Plus unlocked, so they pin preview mode (live mode is covered by the launch spec).
test.beforeEach(async ({ page }, info) => {
  if (info.title.startsWith('every page reads in Welsh')) return;
  await page.addInitScript(() => { window.LL_CONFIG = { accounts: { mode: 'supabase', url: 'https://iyztarsybpxyaqwicyni.supabase.co', anonKey: 'sb_publishable_pJUM7YkcC2IKWuxA0CxEBA_AGtXN2fN' }, plus: { mode: 'preview', links: {} } }; });
});


const MONDAY = new Date('2026-12-07T10:00:00');
const EXAMPLE_MON = [0, 0, 0, 1, 1, 0, 0, 0, 1, 1, 0, 0, 0, 0, 0, 0];   // Monday in the example week

const savedWeek = (p) => p.evaluate(() => { const w = JSON.parse(localStorage.getItem('lecturelift-week-v3') || 'null'); return w && w.lect; });
const marked = (lect) => { const out = []; lect.forEach((row, d) => row.forEach((v, s) => { if (v === 1) out.push(d + ':' + s); })); return out.sort(); };

test('@quick quick start builds a week from lecture days and mornings or afternoons', async ({ page }) => {
  const errors = watchErrors(page);
  await page.clock.setFixedTime(MONDAY);
  await page.goto('/#planner');
  const sb = page.locator('#startBar');
  await expect(sb).toBeVisible();
  await page.click('#qsGo');                                   // nothing picked yet
  await expect(page.locator('#qsMsg')).toHaveText('Pick at least one day, or tap “Not sure”.');
  await page.click('#startBar [data-qsday="1"]');             // Tue
  await page.click('#startBar [data-qsday="3"]');             // Thu
  await expect(page.locator('#qsMsg')).toBeHidden();
  await page.click('#startBar [data-qswhen="am"]');
  await expect(page.locator('#startBar [data-qswhen="am"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#startBar [data-qswhen="both"]')).toHaveAttribute('aria-pressed', 'false');
  await page.click('#qsGo');
  await expect(sb).toBeHidden();
  expect(marked(await savedWeek(page))).toEqual(['1:3', '1:4', '1:5', '3:3', '3:4', '3:5']);   // 9:00 to 12:00 on Tue and Thu
  await expect(page.locator('#readyH')).toHaveText('Your week is sorted');                          // v144: the finished week, instead of a note over the grid
  await expect(page.locator('#readySum')).toHaveText('3 gym sessions and 2 runs, fitted around your lectures on Tue and Thu.');
  await expect(page.locator('#toast')).toBeHidden();
  await expect(page.locator('.chip[data-mode="week"]')).toHaveAttribute('aria-pressed', 'true');   // v130: the result shows the whole week
  await expect(page.locator('#plan li').first()).toBeVisible();                                       // sessions were placed
  await page.reload();
  await expect(sb).toBeHidden();                               // it stays away once used
  expect(errors).toEqual([]);
});

test('@quick Both marks mornings and afternoons, and a week marked by hand can be brought back', async ({ page }) => {
  await page.goto('/#planner');
  await page.click('#startBar [data-qsday="4"]');             // Fri, Both is already picked
  await page.click('#qsGo');
  const FRI = ['4:3', '4:4', '4:5', '4:7', '4:8', '4:9'];
  expect(marked(await savedWeek(page))).toEqual(FRI);         // 12:00 stays free
  // v144: going round again changes nothing they made themselves, so there is nothing to undo
  await page.click('#readyDays');
  await page.click('#startBar [data-qsday="1"]'); await page.click('#startBar [data-qsday="4"]');
  await page.click('#qsGo');
  expect(marked(await savedWeek(page))).toEqual(FRI.map((k) => '1' + k.slice(1)));
  await expect(page.locator('#toast')).toBeHidden();
  // once they have marked a slot by hand, it is their own week, and Undo gives it back
  await page.click('button.c[data-d="2"][data-s="2"]');       // Wed 8:00
  const own = await savedWeek(page); expect(marked(own)).toContain('2:2');
  await page.click('#readyDays'); await page.click('#qsGo');
  await expect(page.locator('#toastMsg')).toHaveText('That replaced the week you had here.');
  expect(marked(await savedWeek(page))).not.toContain('2:2');
  await page.click('#toastBtn');
  expect(await savedWeek(page)).toEqual(own);
});

test('@quick a guest keeps their week when they open the site again in a new tab', async ({ page, context }) => {
  await page.goto('/#planner');
  await page.click('#startBar [data-qsday="0"]');
  await page.click('#startBar [data-qswhen="pm"]');
  await page.click('#qsGo');
  const before = await savedWeek(page);
  expect(marked(before)).toEqual(['0:7', '0:8', '0:9']);
  const tab = await context.newPage();                          // a new tab is a new visit
  await tab.goto('/#planner');
  expect(await savedWeek(tab)).toEqual(before);
  await expect(tab.locator('#startBar')).toBeHidden();
  await expect(tab.locator('#lecHint')).toBeHidden();
});

test('@quick after signing out, the next visit goes back to the example week', async ({ page, context }) => {
  await page.goto('/#home');
  await page.evaluate(() => {
    const w = Array.from({ length: 7 }, () => Array(16).fill(0)); w[4][8] = 1;   // only Fri 14:00
    localStorage.setItem('lecturelift-week-v3', JSON.stringify({ lect: w }));
    localStorage.setItem('lecturelift-profile-v1', JSON.stringify({ name: 'Sam' }));
  });
  await page.reload();
  expect(marked(await savedWeek(page))).toEqual(['4:8']);
  await page.evaluate(() => document.getElementById('appOut').click());
  expect(await page.evaluate(() => localStorage.getItem('ll-forget-v1'))).toBe('1');
  const tab = await context.newPage();
  await tab.goto('/#planner');
  expect((await savedWeek(tab))[0]).toEqual(EXAMPLE_MON);
  expect(await tab.evaluate(() => localStorage.getItem('ll-forget-v1'))).toBeNull();
});

test('@quick lecturelift.co.uk/plan opens the planner and keeps the source tag', async ({ page }) => {
  await page.goto('/plan/?src=ig');
  await page.waitForURL(/\/\?src=ig$/);                       // v144: the top of the page, where the headline and the two questions fit on one screen
  await expect(page.locator('#qsGo')).toBeInViewport();
  await page.goto('/plan/');
  await page.waitForURL(/\/\?src=plan$/);
  await expect(page.locator('#startBar')).toBeVisible();
  await expect(page.locator('#startBar')).toBeInViewport();
});

test('@quick blog visits count once per visit, and blog readers carry src blog into the planner', async ({ page }) => {
  const calls = [];
  await page.addInitScript(() => { window.LL_TRACK_TEST = true; });
  await page.route('**/rest/v1/rpc/track_event', r => { calls.push(JSON.parse(r.request().postData())); r.fulfill({ status: 204, body: '' }); });
  await page.route('https://app.trysoro.com/**', r => r.fulfill({ status: 200, contentType: 'application/javascript', body: '' }));
  await page.goto('/blog/');
  await page.keyboard.press('Shift');   // v145: a visit counts once someone does something
  await expect.poll(() => calls).toEqual([{ p_event: 'visit', p_src: 'blog-page' }]);
  await page.reload();
  await page.keyboard.press('Shift');
  await page.waitForTimeout(300);
  expect(calls).toHaveLength(1);
  await page.click('a.back');
  await page.waitForURL((u) => u.pathname === '/');
  await page.keyboard.press('Shift');
  await expect.poll(() => calls.slice(1)).toEqual([{ p_event: 'visit', p_src: 'blog' }]);
});

test('quick start and its messages read in Welsh', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('ll-lang-v1', 'cy');
    window.__misses = [];
    window.__cyMiss = (kind, key, view) => { window.__misses.push(view + ' | ' + kind + ' | ' + key); };
  });
  await page.goto('/#planner');
  await expect(page.locator('#startBar')).toContainText('Enghraifft');
  await page.click('#qsGo');
  await expect(page.locator('#qsMsg')).toHaveText('Dewiswch o leiaf un diwrnod, neu tapiwch “Ansicr”.');
  await page.click('#startBar [data-qsday="2"]');
  await page.click('#qsGo');
  await expect(page.locator('#readyH')).toHaveText('Mae’ch wythnos yn barod');
  await expect(page.locator('#readySum')).toHaveText('3 sesiwn gampfa a 2 rediad, wedi’u ffitio o gwmpas eich darlithoedd ar ddydd Mercher.');
  expect(await page.evaluate(() => window.__misses)).toEqual([]);
});

test('@quick v120 quick start lands on the finished week, not the grid', async ({ page }) => {
  await page.goto('/#planner');
  await page.click('#startBar [data-qsday="0"]');
  await page.click('#qsGo');
  await expect(page.locator('#readyH')).toBeInViewport();     // v144: the week in colour, and what comes first
  await expect(page.locator('#readyWeek')).toBeInViewport({ ratio: 1 });
  await expect(page.locator('#readyFirst')).toBeInViewport();
  await expect(page.locator('#plan li').first()).toBeVisible();
});
