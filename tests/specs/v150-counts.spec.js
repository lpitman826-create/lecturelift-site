// v150: counting who comes back, without knowing who they are, and the switch on the Privacy page that turns every count off in this browser.
// The live address is served from this folder: nothing reaches the real site or the real counts.
const fs = require('fs'), path = require('path');
const { test, expect } = require('@playwright/test');
const { watchErrors, nothingLeaves, noSidewaysScroll } = require('./helpers');
const { pack } = require('./week-mail');

const LIVE = 'https://lecturelift.co.uk', WEEK = pack({ lectures: { 0: [9, 10, 11], 2: [9, 10, 11] } });
const on = (day) => new Date(`${day}T10:00:00`);
async function live(page) {
  const calls = [], other = [], root = path.join(__dirname, '../..'); await nothingLeaves(page);
  await page.addInitScript(() => Object.defineProperty(Navigator.prototype, 'webdriver', { configurable: true, get: () => false }));
  await page.route('**/rest/v1/rpc/track_event', (r) => { calls.push(JSON.parse(r.request().postData())); return r.fulfill({ status: 204, body: '' }); });
  await page.route(/cloudflareinsights|esm\.sh/, (r) => { other.push(new URL(r.request().url()).hostname); return r.fulfill({ contentType: 'text/javascript', body: /esm/.test(r.request().url()) ? 'export const analytics={init(){}};' : '' }); });
  await page.route(`${LIVE}/**`, (r) => { const p = new URL(r.request().url()).pathname, f = path.join(root, p.endsWith('/') ? p + 'index.html' : p); return fs.existsSync(f) ? r.fulfill({ path: f }) : r.fulfill({ status: 404, path: path.join(root, '404.html') }); });
  return { calls, other, back: () => calls.map((c) => c.p_event).filter((e) => /^back/.test(e)), names: () => calls.map((c) => c.p_event) };
}
const open = async (page, day, url = '/?src=ad', touch = true) => { await page.clock.setFixedTime(on(day)); await page.goto('about:blank'); await page.goto(LIVE + url); await page.waitForTimeout(150); if (touch) await page.keyboard.press('Shift'); await page.waitForTimeout(150); };
const make = async (page, day) => { await open(page, day, '/?src=ad'); await page.click('#startBar [data-qsday="0"]'); await page.click('#qsGo'); await expect(page.locator('#readyH')).toHaveText('Your week is sorted'); };

test('@quick back within a week is counted once, then once in each later week', async ({ page }) => {
  const { calls, back, names } = await live(page); await make(page, '2027-01-18');                                       // a Monday
  await open(page, '2027-01-18'); expect(back()).toEqual([]);                                                            // the same day isn't coming back
  await open(page, '2027-01-19', '/?src=ad', false); expect(back()).toEqual([]);                                         // opened, and nobody touched it
  await page.keyboard.press('Shift'); await expect.poll(back).toEqual(['back_7days']);
  await open(page, '2027-01-20'); await open(page, '2027-01-25'); expect(back()).toEqual(['back_7days']);                // up to seven days later
  await open(page, '2027-01-26'); expect(back()).toEqual(['back_7days', 'back_weekly']);
  await open(page, '2027-01-31'); expect(back()).toHaveLength(2); await open(page, '2027-02-01'); expect(back()).toEqual(['back_7days', 'back_weekly', 'back_weekly']);   // Sunday is the same week, Monday a new one
  // what is sent: the name of the count and the link's tag, never the day they made the plan
  expect(calls.every((c) => Object.keys(c).sort().join() === 'p_event,p_src')).toBe(true); expect(JSON.stringify(calls)).not.toMatch(/2027/);
  expect(names().filter((e) => e === 'plan_built')).toHaveLength(1);
});

test('not counted: someone with only the example week, and somebody who changes the example for the first time', async ({ page }) => {
  const { back } = await live(page); await open(page, '2027-01-18'); await page.click('#sbX'); await open(page, '2027-01-20'); await open(page, '2027-02-20'); expect(back()).toEqual([]);
  await page.click('#clr'); await page.click('button.c[data-s="3"]:visible'); await open(page, '2027-02-20'); expect(back()).toEqual([]); await open(page, '2027-02-21'); expect(back()).toEqual(['back_7days']);
});

test('a plan from before this release has no day on it, so it only joins the weekly count', async ({ page }) => {
  const { back } = await live(page); await make(page, '2027-01-18'); await page.evaluate(() => localStorage.setItem('ll-evt-once-v1', '{"plan_built":1}'));
  await open(page, '2027-01-19'); expect(back()).toEqual(['back_weekly']); await open(page, '2027-01-22'); expect(back()).toHaveLength(1);
});

test('a plan opened from an email on another device counts from the day it was made, and not as a new plan', async ({ page }) => {
  const { back, names } = await live(page); await page.route('**/week-mail', (r) => r.fulfill({ json: { ok: true, sunday: true, plan: WEEK } }));
  await open(page, '2027-01-20', `/?src=week&week=${WEEK}&mail=0123456789abcdef0123456789abcdef&on=2027-01-18`); await expect(page.locator('#backBox')).toBeVisible();
  await expect.poll(back).toEqual(['back_7days']); expect(names()).not.toContain('plan_built'); expect(page.url()).toBe(`${LIVE}/?src=week`);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('ll-evt-once-v1')).plan_built)).toBe('2027-01-18');
});

test('@quick the switch on the Privacy page: every count stops in this browser, on every page, and stays stopped', async ({ page }) => {
  const errors = watchErrors(page), { calls, other } = await live(page); await make(page, '2027-01-18'); expect(calls.length).toBeGreaterThan(0); await expect.poll(() => other.length).toBeGreaterThan(0);
  await page.goto(`${LIVE}/#privacy`); await page.click('#ncJump'); await expect(page.locator('#ncGo')).toBeFocused(); await expect(page.locator('#ncGo')).toBeInViewport({ ratio: 1 });
  await expect(page.locator('#ncGo')).toHaveText('Don’t count my visits'); await page.click('#ncGo'); await expect(page.locator('#ncGo')).toHaveText('Count my visits again'); await expect(page.locator('#ncMsg')).toHaveText('Done. That starts the next time you open LectureLift.'); await noSidewaysScroll(page);
  expect(await page.evaluate(() => [localStorage.getItem('ll-evt-once-v1'), sessionStorage.getItem('ll-src-v1'), sessionStorage.getItem('ll-visit-sent')])).toEqual([null, null, null]);          // and what was kept for counting is gone
  calls.length = other.length = 0;
  for (const url of ['/?src=ad', '/#privacy', '/blog/', '/captain/', '/club/', '/rugby-gym-programme/', '/plan/?src=ig']) { await open(page, '2027-01-20', url); expect([calls, other], url).toEqual([[], []]); }
  await page.evaluate(() => { LLTrack('plan_shared'); LLTrackOnce('plan_built'); LLBack(); }); await page.keyboard.press('Shift'); await page.waitForTimeout(200); expect(calls).toEqual([]); expect(await page.evaluate(() => localStorage.getItem('ll-evt-once-v1'))).toBeNull();
  // it says so when they look again, and deleting everything else doesn't turn the counting back on
  await open(page, '2027-01-20', '/#privacy'); await expect(page.locator('#ncMsg')).toHaveText('Your visits aren’t counted in this browser.');
  await page.click('#delAsk'); await page.click('#delYes'); await expect.poll(() => page.evaluate(() => Object.keys(localStorage).filter((k) => !/^ll-(start|ref)/.test(k)))).toEqual(['ll-nocount-v1']);
  // and back on again
  await open(page, '2027-01-21', '/#privacy'); await page.click('#ncGo'); await expect(page.locator('#ncGo')).toHaveText('Don’t count my visits'); calls.length = 0;
  await open(page, '2027-01-22'); expect(calls.map((c) => c.p_event)).toContain('visit'); expect(errors.filter((e) => !/404/.test(e))).toEqual([]);
});

test('the Privacy page says what is counted, what is kept and how to turn it off, in both languages', async ({ page }) => {
  await page.goto('/#privacy'); await expect(page.locator('#privCounts')).toContainText('coming back to it on a later day'); await expect(page.locator('#privCounts')).toContainText('your browser remembers the day you made your plan');
  await expect(page.locator('#privNoCount')).toContainText('turn them off here'); await expect(page.locator('#privMail, #view-privacy').first()).toContainText('stop after the second Sunday');
  await page.evaluate(() => localStorage.setItem('ll-lang-v1', 'cy')); await page.reload(); await expect(page.locator('#privCounts')).toContainText('dod yn ôl ato ar ddiwrnod arall'); await expect(page.locator('#ncGo')).toHaveText('Peidio â chyfrif fy ymweliadau');
  await page.goto('/#faq'); await expect(page.locator('#view-faq')).toContainText('botwm i roi’r gorau i gyfrif eich ymweliadau');
});
