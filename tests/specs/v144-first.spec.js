// v144: the first minute. Someone from Instagram sees the headline, the two questions and the button on one screen, their own week as they tap,
// then one finished week with one thing to do next. Sessions follow each person's lectures, and each step is counted for real visitors only.
const fs = require('fs'), path = require('path');
const { test, expect } = require('@playwright/test');
const { watchErrors, noSidewaysScroll, nothingLeaves, withProfile, noDates } = require('./helpers');
const { pack } = require('./week-mail');

const MON = new Date('2027-01-18T08:00:00');                                             // a Monday morning in term time
const PHONES = [[390, 664], [360, 616], [375, 553], [320, 568], [412, 732], [430, 760]];  // what is left of the screen inside Instagram's own browser
const days = async (page, list, when) => { for (const d of list) await page.click(`#startBar [data-qsday="${d}"]`); if (when) await page.click(`#startBar [data-qswhen="${when}"]`); };
const picture = (page, id) => page.locator(`${id} .qs-row:not(.qs-hours) .qs-cells`).evaluateAll((rows) => rows.map((r) => [...r.children].map((c) => c.className.slice(-1)).join('')));
const sessions = (page) => page.evaluate(() => LL.week().map((x) => `${LL.days[x.d]} ${x.time} ${x.run ? 'run' : 'gym'}`));

for (const lang of ['en', 'cy']) test(`the headline, both questions and the button fit on one screen (${lang})`, async ({ page }) => {
  const errors = watchErrors(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });       // where things settle, not halfway through the page sliding in
  await page.addInitScript((l) => { if (l === 'cy') localStorage.setItem('ll-lang-v1', 'cy'); }, lang);
  await page.goto('/plan/?src=ig'); await expect(page.locator('#qsGo')).toBeVisible();
  for (const [width, height] of PHONES) {
    await page.setViewportSize({ width, height }); await page.reload(); await expect(page.locator('#qsGo')).toBeVisible();
    const at = await page.evaluate(() => { const r = (q) => document.querySelector(q).getBoundingClientRect(); return { bar: r('header').bottom, title: r('h1').top, button: r('#qsGo').bottom, tall: Math.min(...[...document.querySelectorAll('#startBar .chip, #qsGo')].map((b) => Math.round(b.getBoundingClientRect().height))), cut: [...document.querySelectorAll('#startBar .chip')].filter((b) => b.scrollWidth > b.clientWidth + 1).map((b) => b.textContent) }; });
    expect(at.title, `${width}x${height}: headline under the top bar`).toBeGreaterThanOrEqual(at.bar);
    expect(at.button, `${width}x${height}: button on the screen`).toBeLessThanOrEqual(height);
    expect(at.tall).toBeGreaterThanOrEqual(44); expect(at.cut).toEqual([]); await noSidewaysScroll(page);
  }
  expect(errors).toEqual([]);
});

test('the example week turns into theirs as they tap', async ({ page }) => {
  const errors = watchErrors(page); await page.clock.setFixedTime(MON);
  await page.goto('/?src=ig');
  const example = await picture(page, '#qsEx'); await expect(page.locator('#qsExH')).toHaveText('Example week');
  await days(page, [0]);
  await expect(page.locator('#qsExH')).toHaveText('Your week'); await expect(page.locator('#qsEx')).toHaveAttribute('aria-label', /^Your week so far/);
  expect(await picture(page, '#qsEx')).toEqual(['lllflllg', 'frffffff', 'ffgfffff', 'frffffff', 'ffgfffff']);     // 9:00 to 16:00: lectures Mon 9 to 12 and 13 to 16, gym straight after
  await days(page, [2, 3], 'am');
  const theirs = ['lllgffff', 'frffffff', 'lllgffff', 'lllrffff', 'ffgfffff'];
  expect(await picture(page, '#qsEx')).toEqual(theirs);
  expect(await page.evaluate(() => localStorage.getItem('ll-start-v1'))).toBeNull();                               // only trying it on: nothing is saved yet
  await page.click('#qsGo'); expect(await picture(page, '#readyWeek')).toEqual(theirs);                              // and what they saw is what they get
  await page.click('#readyDays'); await days(page, [0, 2, 3]);
  await expect(page.locator('#qsExH')).toHaveText('Example week'); expect(await picture(page, '#qsEx')).toEqual(example);
  await page.click('#qsGo'); await expect(page.locator('#qsMsg')).toHaveText('Pick at least one day, or tap “Not sure”.');
  expect(errors).toEqual([]);
});

test('sessions go around each person’s own lectures', async ({ page }) => {
  await page.clock.setFixedTime(MON); await page.goto('/#planner');
  const at = (hours, run) => page.evaluate((w) => { LL.unpackPlan(w); return LL.week().map((x) => x.time).join(); }, pack({ lectures: { 2: hours }, gym: run ? [] : [2], run: run ? [2] : [] }));
  for (const [hours, gym, run] of [
    [[9, 10, 11], '12:00', '12:00'],           // a morning of lectures: straight after
    [[14, 15], '12:00', '12:00'],              // an afternoon: two hours before
    [[12, 13], '10:00', '10:00'],
    [[9, 10, 14, 15], '11:00', '11:00'],       // a long gap: into it
    [[9, 11, 12], '13:00', '13:00'],           // a one-hour gap is lunch, not a gym session
    [[9, 13, 17], '10:00', '10:00'],
    [[8], '9:00', '9:00'],
    [[18, 19, 20, 21], '16:00', '16:00'],      // finishing late: before, not at ten at night
    [[], '11:00', '10:00'],                    // no lectures: late morning
  ]) { expect(await at(hours), `gym with lectures at ${hours}`).toBe(gym); expect(await at(hours, true), `run with lectures at ${hours}`).toBe(run); }
  await page.evaluate((w) => LL.unpackPlan(w), pack({ lectures: { 0: [9, 10, 11] } }));
  await page.selectOption('#when', 'eve'); expect((await sessions(page))[0]).toBe('Mon 18:00 gym');                // a time they choose themselves still wins
  await expect(page.locator('#when option[value="fit"]')).toHaveText('Around my lectures');
});

test('the finished week: what it says, what comes first, and one thing to do next', async ({ page }) => {
  const errors = watchErrors(page); await noDates(page); await page.clock.setFixedTime(MON);
  await page.goto('/?src=ig'); await days(page, [0, 2, 3], 'am'); await page.click('#qsGo');
  await expect(page.locator('#readyH')).toHaveText('Your week is sorted'); await expect(page.locator('#readyH')).toBeFocused();
  await expect(page.locator('#readySum')).toHaveText('3 gym sessions and 2 runs, fitted around your lectures on Mon, Wed and Thu.');
  await expect(page.locator('#readyFirst')).toHaveText('First up: today 12:00');
  for (const id of ['#readyH', '#readyWeek', '#readyFirst']) await expect(page.locator(id)).toBeInViewport({ ratio: 1 });
  await expect(page.locator('#readyDet')).toBeHidden(); await page.click('#readySee'); await expect(page.locator('#readyDet li').first()).toBeVisible(); await expect(page.locator('#readySee')).toHaveText('Hide it');
  await page.click('#readySee'); await expect(page.locator('#readyDet')).toBeHidden();
  // one ask: no price, no note popping up, no second box
  await expect(page.locator('#readyAsk > *:visible')).toHaveCount(1);
  for (const id of ['#plusCard', '.plusline', '#keepTip', '#toast', '#startBar', '#plusBar']) await expect(page.locator(id)).toBeHidden();
  await noSidewaysScroll(page);
  // it follows what they change underneath
  await page.click('button.c[data-d="0"][data-s="8"]');                                                             // Mon 13:00 to 15:00 is a lecture too
  await page.click('button.c[data-d="0"][data-s="7"]');
  await expect(page.locator('#readySum')).toHaveText('3 gym sessions and 2 runs, fitted around your 11 hours of lectures.'); await expect(page.locator('#readyFirst')).toHaveText('First up: today 15:00');
  expect((await picture(page, '#readyWeek'))[0]).toBe('lllfllgf');
  // v150: when they come back it opens on today's session, and Plus is offered from now on
  await page.goto('/?src=ig'); await expect(page.locator('#readyH')).toHaveText('Upper body today'); await expect(page.locator('#backWhen')).toHaveText('15:00, 45 min');
  await expect(page.locator('#startBar')).toBeHidden(); await expect(page.locator('#plusCard')).toBeVisible();
  expect((await sessions(page))[0]).toBe('Mon 15:00 gym');
  expect(errors).toEqual([]);
});

test('first up says today, tomorrow or the day', async ({ page }) => {
  await page.goto('/?src=ig');
  for (const [now, words] of [['2027-01-18T13:30:00', 'First up: tomorrow 10:00'], ['2027-01-23T09:00:00', 'First up: Mon 12:00'], ['2027-01-24T20:00:00', 'First up: tomorrow 12:00']]) {
    await page.clock.setFixedTime(new Date(now)); await page.evaluate(() => localStorage.clear()); await page.goto('/?src=ig'); await page.reload();
    await days(page, [0], 'am'); await page.click('#qsGo'); await expect(page.locator('#readyFirst')).toHaveText(words);
  }
});

test('the full planner is one tap away, and stays open', async ({ page }) => {
  await page.goto('/?src=ig'); await expect(page.locator('#impOpen')).toBeHidden();
  await page.click('#sbX'); await expect(page.locator('#startBar')).toBeHidden(); await expect(page.locator('#impOpen')).toBeVisible();
  await page.goto('/?src=ig'); await expect(page.locator('#startBar')).toBeHidden(); await expect(page.locator('#impOpen')).toBeVisible();
});

test('other visitors, and people with an account, keep the page they know', async ({ page }) => {
  await page.goto('/'); await expect(page.locator('h1 .h-std')).toBeVisible(); await expect(page.locator('.btnrow .b-std')).toBeVisible(); await expect(page.locator('#impOpen')).toBeVisible();
  await withProfile(page); await page.goto('/plan/?src=ig');
  await expect(page.locator('#ready')).toBeHidden(); await expect(page.locator('#startBar')).toBeHidden(); expect(await page.evaluate(() => document.documentElement.classList.contains('first'))).toBe(false);
});

// The live address, served from this folder: nothing reaches the real site or the real counts.
async function live(page, driven) {
  const calls = [], root = path.join(__dirname, '../..');
  const sent = await nothingLeaves(page);
  if (!driven) await page.addInitScript(() => Object.defineProperty(Navigator.prototype, 'webdriver', { configurable: true, get: () => false }));
  await page.route('**/rest/v1/rpc/track_event', (r) => { calls.push(JSON.parse(r.request().postData())); return r.fulfill({ status: 204, body: '' }); });
  await page.route('https://lecturelift.co.uk/**', (r) => { const p = new URL(r.request().url()).pathname, f = path.join(root, p.endsWith('/') ? p + 'index.html' : p); return fs.existsSync(f) ? r.fulfill({ path: f }) : r.fulfill({ status: 404, body: '' }); });
  return { calls, sent, names: () => calls.map((c) => c.p_event) };
}
test('each step from visit to plan is counted once', async ({ page }) => {
  const { calls, names } = await live(page, false);
  await page.goto('https://lecturelift.co.uk/plan/?src=ig'); await page.keyboard.press('Shift'); await expect.poll(names).toEqual(['visit']);
  await days(page, [0, 2], 'am'); await expect.poll(names).toEqual(['visit', 'day_tapped']);
  await page.click('#qsGo'); await expect.poll(names).toEqual(['visit', 'day_tapped', 'plan_built']);
  await page.click('#readyDays'); await days(page, [4]); await page.click('#qsGo');
  await page.reload(); await expect(page.locator('#saveCard')).toBeVisible(); await page.waitForTimeout(300);          // back again: now the free account is offered as well
  expect(names().sort()).toEqual(['day_tapped', 'plan_built', 'save_prompt_shown', 'visit']); expect([...new Set(calls.map((c) => c.p_src))]).toEqual(['ig']);
});
// v146: everyone who posts about us has their own tag (?src=ig-name), so their visits and plans can be counted apart.
test('a link tagged ig-name opens on the same first screen as our own, and is counted under that name', async ({ page }) => {
  const { calls, names } = await live(page, false);
  await page.goto('https://lecturelift.co.uk/plan/?src=ig-sam');
  await expect(page.locator('h1 .h-ad')).toBeVisible(); await expect(page.locator('h1 .h-std')).toBeHidden(); await expect(page.locator('#qsGo')).toBeInViewport({ ratio: 1 });
  await days(page, [0, 2], 'am'); await page.click('#qsGo');
  await expect.poll(names).toEqual(['visit', 'day_tapped', 'plan_built']); expect([...new Set(calls.map((c) => c.p_src))]).toEqual(['ig-sam']);
});
test('a tag that only starts with the letters ig keeps the usual page', async ({ page }) => {
  await page.goto('/?src=ignite'); await expect(page.locator('h1 .h-std')).toBeVisible(); await expect(page.locator('h1 .h-ad')).toBeHidden();
});
test('a browser driven by a program is not a visitor', async ({ page }) => {
  const { calls, sent } = await live(page, true);
  await page.goto('https://lecturelift.co.uk/plan/?src=ig'); await days(page, [0]); await page.click('#qsGo'); await expect(page.locator('#readyH')).toBeVisible();
  await page.goto('https://lecturelift.co.uk/blog/'); await page.waitForTimeout(400);
  expect(calls).toEqual([]); expect(sent).toEqual([]);
});

test('high contrast: the week keeps its colours and a pressed button keeps its words', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active' }); await page.goto('/?src=ig'); await days(page, [0]);
  const look = await page.evaluate(() => { const c = (q) => getComputedStyle(document.querySelector(q)); return { gym: c('#qsEx .dr-g').backgroundColor, lecture: c('#qsEx .dr-l').backgroundColor, run: c('#qsEx .dr-r').backgroundColor, on: c('[data-qsday="0"]').forcedColorAdjust, back: c('[data-qsday="0"]').backgroundColor, words: c('[data-qsday="0"]').color }; });
  expect(new Set([look.gym, look.lecture, look.run]).size).toBe(3); expect(look.on).toBe('none'); expect(look.back).not.toBe(look.words);
});

test('offline, their week is still there, and a private link is never kept in the offline copy', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, serviceWorkers: 'allow' });
  await context.route((u) => u.hostname !== 'localhost', (r) => r.fulfill({ status: 200, body: '' }));
  const page = await context.newPage(); await page.goto('/'); await page.evaluate(() => navigator.serviceWorker.ready); await page.reload();
  const week = pack({ lectures: { 1: [14, 15] } });
  await page.goto(`/?src=week&week=${week}&mail=0123456789abcdef0123456789abcdef`); await expect(page.locator('#readyH')).toBeVisible();
  const kept = await page.evaluate(async () => { const out = []; for (const n of await caches.keys()) for (const r of await (await caches.open(n)).keys()) out.push(r.url); return out; });
  expect(kept.length).toBeGreaterThan(5); expect(kept.filter((u) => /mail=|week=/.test(u))).toEqual([]);
  await context.setOffline(true); await page.goto('/?src=ig'); await expect(page.locator('#plan li').first()).toBeVisible(); expect(await page.evaluate(() => LL.packPlan())).toBe(week);
  await context.close();
});
