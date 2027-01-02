// v151: four changes that help people on to the next step. The box after a plan asks when their lectures start again, and the week comes on the Sunday before.
// "Create account" ends on "Check your email". The first screen has "Not sure". And the page says which days somebody picked, not hours it had to guess.
// The page, the real function and the real database script run together, in the pretend world from week-mail.js. The function on its own is in v151-mail.spec.js.
const { test, expect } = require('@playwright/test');
const { world, pack, SITE, FN } = require('./week-mail');
const { watchErrors, noSidewaysScroll, nothingLeaves, mockAccounts, emailLink, noDates, checkEmail } = require('./helpers');

const SAT = '2027-01-02T15:00:00Z', ITEMS = [[0, 6, 0, 'Upper body', 45], [1, 4, 1, 'Easy run', 30]];
const MORNINGS = { 0: [9, 10, 11], 2: [9, 10, 11], 3: [9, 10, 11] }, PLAN = pack({ lectures: MORNINGS });
const FRIDAY_TOO = pack({ lectures: { ...MORNINGS, 4: [9, 10, 11] } });
let w;
test.beforeAll(async () => { w = await world(); });
test.beforeEach(async () => { await w.reset(SAT); });                 // a Saturday in the Christmas holidays
test.afterAll(async () => { await w.close(); });

const says = (page, id, words) => expect(page.locator(id)).toHaveText(words);
async function device(page) {
  await page.addInitScript(() => { delete Navigator.prototype.serviceWorker; });
  await page.context().route((u) => u.hostname !== 'localhost', async (route) => {
    const req = route.request(); if (!req.url().endsWith('/functions/v1/week-mail')) return route.fulfill({ status: 200, body: '' });
    const r = await w.run(new Request(FN, { method: req.method(), headers: { origin: SITE }, body: req.postData() }));
    return route.fulfill({ status: r.status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: await r.text() });
  });
  await page.clock.install({ time: new Date(w.now) }); return page;
}
const time = async (page, t) => { w.now = Date.parse(t); if (page) await page.clock.setSystemTime(new Date(w.now)); };
const sunday = async (page, d) => { await time(page, `${d}T17:00:10Z`); w.mails.length = 0; await w.sunday(); return w.mails.map((m) => m.subject); };
const linkIn = (words, mail = w.mails[w.mails.length - 1]) => mail.html.match(new RegExp(`href="${SITE}([^"]+)"[^>]*>${words}<`))[1].replace(/&amp;/g, '&');
const pick = async (page, days, when = 'am') => { for (const d of days) await page.click(`#startBar [data-qsday="${d}"]`); await page.click(`#startBar [data-qswhen="${when}"]`); await page.click('#qsGo'); };
const plan = async (page, url = '/plan/?src=ad') => { await page.goto(url); await pick(page, [0, 2, 3]); await expect(page.locator('#mailCard')).toBeVisible(); };
const chips = (page) => page.locator('#mcStart .chip').evaluateAll((l) => l.map((c) => c.textContent + (c.getAttribute('aria-pressed') === 'true' ? '*' : '')).join(', '));
const row = async () => { const r = await w.rows(); expect(r).toHaveLength(1); const day = (d) => d && d.toISOString().slice(0, 10); return { plan: r[0].plan, back: day(r[0].back_on), sunday: day(r[0].sunday_on) }; };
const thePlan = (page) => page.evaluate(() => LL.packPlan());

test('@quick after a plan: the day lectures start again, and the week comes on the Sunday before', async ({ page }) => {
  const errors = watchErrors(page); await page.setViewportSize({ width: 390, height: 664 }); await device(page); await plan(page);
  await says(page, '#mcH', 'When do your lectures start again?'); expect(await chips(page)).toBe('Now, 11 Jan, 18 Jan, 25 Jan*, 1 Feb');
  await says(page, '#mcGo', 'Email it to me on Sunday 24 January'); await expect(page.locator('#mcGo')).toBeInViewport({ ratio: 1 }); await expect(page.locator('#mcOne')).toBeHidden(); await expect(page.locator('#mcTxt')).toBeHidden();
  await says(page, '#mcSmDay', 'You’ll get a copy now too. No password. Privacy'); await expect(page.locator('#mcSm')).toBeHidden(); await expect(page.locator('#mcTips')).not.toBeChecked();
  for (const b of await page.locator('#mcStart .chip, #mcIn, #mcGo').all()) expect((await b.boundingBox()).height).toBeGreaterThanOrEqual(44);
  await noSidewaysScroll(page);
  // the keyboard's own Return key can't answer for them, and an address with a slip in it goes nowhere
  await page.fill('#mcIn', 'sam@example'); await page.click('#mcGo'); await says(page, '#mcMsg', 'Check the address. It should look like name@example.com.');
  await page.fill('#mcIn', 'sam@example.com'); await page.press('#mcIn', 'Enter'); await says(page, '#mcMsg', 'Check the date, then tap the button.'); await expect(page.locator('#mcGo')).toBeFocused(); expect(w.mails).toHaveLength(0);
  await page.click('#mcStart [data-back="2027-02-01"]'); await says(page, '#mcGo', 'Email it to me on Sunday 31 January'); expect(await chips(page)).toBe('Now, 11 Jan, 18 Jan, 25 Jan, 1 Feb*'); await says(page, '#mcMsg', '');
  await page.click('#mcGo'); await says(page, '#mcH', 'You’re set for Sunday 31 January'); await expect(page.locator('#mcH')).toBeFocused(); await says(page, '#mcTo', 'sam@example.com');
  await says(page, '#mcTxt', 'There’s a copy in your inbox now. If it isn’t there in a few minutes, look in your junk folder.'); await expect(page.locator('#mcStart')).toBeHidden(); await expect(page.locator('#mcTipsL')).toBeHidden(); await noSidewaysScroll(page);
  expect(w.mails.map((m) => m.subject)).toEqual(['Your week: 3 gym sessions and 2 runs']); expect(await row()).toEqual({ plan: PLAN, back: '2027-01-31', sunday: null });
  // the next day they are not asked again, and nothing comes until the Sunday they chose
  await time(page, '2027-01-03T09:00:00Z'); await page.goto('/?src=ad'); await expect(page.locator('#backBox')).toBeVisible(); await expect(page.locator('#mailCard')).toBeHidden();
  expect(await sunday(null, '2027-01-24')).toEqual([]); expect(await sunday(null, '2027-01-31')).toEqual(['Your first week back: 3 gym sessions and 2 runs']);
  // once lectures are on, the every-Sunday question is there for them
  await time(page, '2027-02-01T09:00:00Z'); await page.goto('/?src=ad'); await expect(page.locator('#mailCard')).toBeVisible(); await says(page, '#mcH', 'Get your week every Sunday'); await expect(page.locator('#mcStart')).toBeHidden();
  expect(errors).toEqual([]);
});

test('“Now” is for lectures that are on already: every Sunday, or just this once', async ({ page }) => {
  await device(page); await plan(page); await page.click('#mcStart [data-back=""]');
  await says(page, '#mcH', 'When do your lectures start again?'); await says(page, '#mcTxt', 'One email on Sunday evening with the week ahead, so it’s easy to pick up again after a missed session. No password.');
  await says(page, '#mcGo', 'Email me every Sunday'); await says(page, '#mcOne', 'Just this once'); await expect(page.locator('#mcSm')).toBeVisible(); await expect(page.locator('#mcSmDay')).toBeHidden(); await noSidewaysScroll(page);
  await page.fill('#mcIn', 'sam@example.com'); await page.press('#mcIn', 'Enter'); await says(page, '#mcMsg', 'Every Sunday, or just this once?'); await page.click('#mcGo'); await says(page, '#mcH', 'You’re set for Sundays');
  await expect(page.locator('#mcTxt')).toContainText('the next one comes on Sunday 3 January.'); expect(await row()).toEqual({ plan: PLAN, back: null, sunday: '2027-01-02' });      // the day they asked
  // the same box for another address, just this once
  await page.click('#mcAgain'); await says(page, '#mcH', 'When do your lectures start again?'); await expect(page.locator('#mcIn')).toBeFocused(); await page.click('#mcStart [data-back=""]');
  await w.reset(SAT); await page.fill('#mcIn', 'ela@example.com'); await page.click('#mcOne'); await says(page, '#mcH', 'Sent. Check your inbox.'); expect(await row()).toEqual({ plan: null, back: null, sunday: null });      // no more emails to come, so we don't keep the week
});

test('each date goes by itself on the Sunday its email would have left, and then the box asks about every Sunday', async ({ page }) => {
  await page.goto('/'); const set = await page.evaluate(() => LL_CONFIG.weekMail); expect(set.starts.length).toBeGreaterThan(0); expect(set.starts).toContain(set.usual); expect([...set.starts].sort()).toEqual(set.starts);
  for (const d of set.starts) { expect(new Date(d + 'T12:00:00Z').getUTCDay(), `${d} is a Monday`).toBe(1); expect(d).toMatch(/^20\d\d-\d\d-\d\d$/); }
  await page.addInitScript(() => { window.LL_TRACK_TEST = false; }); await device(page);
  for (const [at, want] of [['2026-11-02T09:00:00Z', 'Now*, 11 Jan'],      // ten weeks before: only as far ahead as the function goes, and with the usual date out of reach it starts on "Now"
    ['2027-01-09T23:30:00Z', 'Now, 11 Jan, 18 Jan, 25 Jan*, 1 Feb'], ['2027-01-10T00:30:00Z', 'Now, 18 Jan, 25 Jan*, 1 Feb'], ['2027-01-23T12:00:00Z', 'Now, 25 Jan*, 1 Feb'], ['2027-01-24T12:00:00Z', 'Now*, 1 Feb'], ['2027-01-31T08:00:00Z', ''], ['2027-03-08T08:00:00Z', '']]) {
    await time(page, at); await page.goto('/plan/?src=ad'); await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); }); await plan(page);
    expect(await chips(page), at).toBe(want); await says(page, '#mcH', want ? 'When do your lectures start again?' : 'Get your week every Sunday'); await says(page, '#mcGo', /25 Jan\*/.test(want) ? 'Email it to me on Sunday 24 January' : 'Email me every Sunday');
  }
  // and with that answer there is nothing to pick, so the first session stays above the box, as it was
  const y = async (id) => (await page.locator(id).boundingBox()).y; expect(await y('#readyNext')).toBeLessThan(await y('#mailCard'));
});

test('a page left open past the Sunday they picked asks again, and sends nothing until they tap', async ({ page }) => {
  await w.reset('2027-01-09T22:00:00Z'); await device(page); await plan(page); await page.click('#mcStart [data-back="2027-01-11"]'); await page.fill('#mcIn', 'sam@example.com');
  await time(page, '2027-01-10T09:00:00Z'); await page.click('#mcGo'); await says(page, '#mcMsg', 'Check the date, then tap the button.'); expect(await chips(page)).toBe('Now, 18 Jan, 25 Jan*, 1 Feb'); expect(w.mails).toHaveLength(0);
  await expect(page.locator('#mcIn')).toHaveValue('sam@example.com'); await page.click('#mcGo'); await says(page, '#mcH', 'You’re set for Sunday 24 January'); expect(await row()).toEqual({ plan: PLAN, back: '2027-01-24', sunday: null });
});

test('a week they change after sending it: the box offers the new one, and one address keeps one week', async ({ page }) => {
  await device(page); await plan(page); await page.fill('#mcIn', 'sam@example.com'); await page.click('#mcGo'); await says(page, '#mcH', 'You’re set for Sunday 24 January');
  await page.click('#readyDays'); await pick(page, [4]); await says(page, '#mcMsg', 'You’ve changed your week since then. Send the new one?'); await expect(page.locator('#mcIn')).toHaveValue('sam@example.com'); expect(await chips(page)).toBe('Now, 11 Jan, 18 Jan, 25 Jan*, 1 Feb');
  expect(await row()).toMatchObject({ plan: PLAN });                                                                                       // nothing goes without a tap
  await page.click('#readyDays'); await pick(page, [4]); await says(page, '#mcH', 'You’re set for Sunday 24 January'); await says(page, '#mcMsg', '');       // back as it was: nothing to send
  await page.click('#readyDays'); await pick(page, [4]); await page.click('#mcStart [data-back="2027-01-18"]'); await page.click('#mcGo'); await says(page, '#mcH', 'You’re set for Sunday 17 January');
  expect(await row()).toEqual({ plan: FRIDAY_TOO, back: '2027-01-17', sunday: null }); expect(w.mails).toHaveLength(2);
  // the plain button further down the page still sends the week again, without the dates
  await page.evaluate(() => document.getElementById('mailOpen').click()); await says(page, '#mcH', 'Get your week every Sunday'); await expect(page.locator('#mcStart')).toBeHidden();
});

test('opened from the copy: nobody is asked about Sundays while one is waiting, and a change goes with it', async ({ page }) => {
  const errors = watchErrors(page); await w.ask({ do: 'send', to: 'sam@example.com', plan: PLAN, lang: 'en', items: ITEMS, later: '2027-01-25' });
  await device(page); await page.goto(linkIn('Open my week')); await expect(page.locator('#readyH')).toBeVisible(); await page.waitForTimeout(300);
  await expect(page.locator('#mailNote')).toBeHidden(); await expect(page.locator('#mailCard')).toBeHidden(); expect(await thePlan(page)).toBe(PLAN);
  await page.click('#readyDays'); await pick(page, [4]); await expect.poll(() => thePlan(page)).toBe(FRIDAY_TOO); await page.clock.runFor(4500); await expect.poll(async () => (await row()).plan).toBe(FRIDAY_TOO);
  expect((await row()).back).toBe('2027-01-24'); await expect(page.locator('#mailCard')).toBeHidden();
  expect(await sunday(page, '2027-01-24')).toEqual(['Your first week back: 3 gym sessions and 2 runs']); expect(w.mails[0].text).toContain(`week=${FRIDAY_TOO}`);
  expect(errors).toEqual([]);
});

for (const mine of [false, true]) test(`the copy opened where there is another week: ${mine ? 'the one here takes over' : 'the one from the email stays'}`, async ({ page }) => {
  await device(page); await page.goto('/plan/?src=ad'); await pick(page, [1], 'pm'); const here = await thePlan(page);
  await w.ask({ do: 'send', to: 'sam@example.com', plan: PLAN, lang: 'en', items: ITEMS, later: '2027-01-25' }); await page.goto(linkIn('Open my week')); await says(page, '#mnH', 'Which week do you want?');
  await page.click(mine ? '#mnNo' : '#mnGo'); await expect(page.locator('#mailNote')).toBeHidden(); await page.clock.runFor(5000); expect(await thePlan(page)).toBe(mine ? here : PLAN);
  await expect.poll(async () => (await row()).plan).toBe(mine ? here : PLAN); expect((await row()).back).toBe('2027-01-24');
});

test('the email on the Sunday before: change the days, an easier week, or every Sunday from now on', async ({ page }) => {
  await w.ask({ do: 'send', to: 'sam@example.com', plan: PLAN, lang: 'en', items: ITEMS, later: '2027-01-25' }); await sunday(null, '2027-01-24'); const mail = w.mails[0];
  await time(null, '2027-01-25T08:00:00Z'); await device(page); await page.goto(linkIn('Change your lecture days', mail));
  // the two questions are open, with their own answers in
  await expect(page.locator('#qsGo')).toBeInViewport(); expect(await page.locator('#startBar [data-qsday][aria-pressed="true"]').evaluateAll((l) => l.map((b) => b.textContent))).toEqual(['Mon', 'Wed', 'Thu']); await expect(page.locator('#startBar [data-qswhen="am"]')).toHaveAttribute('aria-pressed', 'true');
  expect(new URL(page.url()).search).toBe('?src=term'); await pick(page, [0, 1], 'pm'); await says(page, '#readySum', '3 gym sessions and 2 runs, fitted around your lectures on Tue, Wed and Thu.');
  // and the Sunday emails, from the same one
  await page.goto(linkIn('Yes, email me on Sundays', mail)); await page.click('#mnNo'); await says(page, '#mnH', 'Want the week ahead every Sunday?'); await page.click('#mnGo'); await says(page, '#mnH', 'Sunday emails are on');
  expect(await row()).toMatchObject({ sunday: '2027-01-25', back: null }); expect(await sunday(page, '2027-01-31')).toEqual([expect.stringMatching(/^Your week ahead/)]);
});

test('“Not sure” puts in a typical week, says so, and is counted once', async ({ page }) => {
  const errors = watchErrors(page), counted = []; await page.setViewportSize({ width: 390, height: 664 }); await page.addInitScript(() => { window.LL_TRACK_TEST = true; }); await nothingLeaves(page);
  await page.route(/rpc\/track_event/, (r) => { counted.push(JSON.parse(r.request().postData()).p_event); return r.fulfill({ status: 204, body: '' }); });
  const on = () => page.locator('#startBar [data-qsday][aria-pressed="true"]').evaluateAll((l) => l.map((b) => b.textContent).join(' ')), sum = (t) => says(page, '#readySum', `3 gym sessions and 2 runs, fitted around ${t}.`);
  await page.goto('/plan/?src=ad'); await page.click('#qsGo'); await says(page, '#qsMsg', 'Pick at least one day, or tap “Not sure”.'); await expect(page.locator('#qsGo')).toBeVisible();
  const q = await page.locator('#qsDaysL').boundingBox(), n = await page.locator('#qsNot').boundingBox(); expect(n.y).toBeLessThan(q.y + q.height); expect(n.height).toBeGreaterThanOrEqual(36); expect(n.x).toBeGreaterThan(q.x + q.width - 1);      // beside the question
  await page.click('#qsNot'); expect(await on()).toBe('Mon Tue Thu'); await says(page, '#qsExH', 'A typical week'); await says(page, '#qsMsg', 'We’ve put in a typical week. Tap the days to change it.'); await expect(page.locator('#qsMsg')).toHaveClass(/\bvh\b/);      // heard, and the title shows it
  await page.click('#qsNot'); await page.click('#qsGo'); await sum('a typical week of lectures'); await expect(page.locator('#summary')).toContainText('lectures on 3 days');
  await page.click('#readyDays'); await says(page, '#qsExH', 'A typical week'); expect(await on()).toBe('Mon Tue Thu');
  await page.click('#startBar [data-qsday="4"]'); await says(page, '#qsExH', 'Your week'); await expect(page.locator('#qsMsg')).toBeHidden(); await page.click('#qsGo'); await sum('your lectures on Mon, Tue, Thu and Fri');
  await expect.poll(() => counted.filter((e) => e !== 'save_prompt_shown')).toEqual(['visit', 'day_tapped', 'not_sure', 'plan_built']); expect(errors).toEqual([]);
});

test('the page says the days they picked, and hours only once somebody has set them', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2027-01-18T08:00:00Z')); await nothingLeaves(page);
  const sum = (t) => says(page, '#readySum', `3 gym sessions and 2 runs, fitted around your ${t}.`), line = (t) => expect(page.locator('#summary')).toContainText(t);
  const days = async (d, when = 'both') => { await page.goto('/?src=ig'); await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); }); await page.goto('/plan/?src=ig'); await pick(page, d, when); };
  await days([4]); await sum('lectures on Fri'); await line(', lectures on 1 day, and about ');
  await days([1, 3], 'pm'); await sum('lectures on Tue and Thu'); await days([0, 1, 2, 3, 4]); await sum('lectures on Mon, Tue, Wed, Thu and Fri'); await line(/^This week: 3 gym sessions, 2 runs \(about .+ of training\), lectures on 5 days, and about \d+ hours of free time\.$/);
  await page.click('[data-mode="day"]'); await line(/^Monday: .+, lectures, and about \d+ hours? of free time\.$/); await page.click('[data-mode="week"]');
  // one hour changed in the grid, and the hours are theirs
  await page.locator('button.c.l').first().click(); await line(', 29 hours of lectures, and '); await expect(page.locator('#summary')).not.toContainText('about 29');
  // with nothing on a day, it says that
  await days([0]); await page.click('[data-mode="day"]'); await page.click('[data-showday="1"]'); await line(/^Tuesday: .+, no lectures, and about /);
});

test('a job instead of lectures: no dates and no “Not sure”', async ({ page }) => {
  await device(page); await page.goto('/gym/'); await expect(page.locator('#qsNot')).toBeHidden(); await page.click('#qsGo'); await says(page, '#qsMsg', 'Pick at least one day.'); await pick(page, [0, 1]); await expect(page.locator('#mailCard')).toBeVisible();
  await expect(page.locator('#mcStart')).toBeHidden(); await says(page, '#mcH', 'Get your week every Sunday'); await says(page, '#mcGo', 'Email me every Sunday'); await says(page, '#readySum', '3 gym sessions and 2 runs, fitted around your work on Mon and Tue.');
});

// ---------- "Check your email" ----------
const form = async (page, to = 'sam@example.com') => { await page.fill('#cpSuName', 'Sam'); await page.fill('#cpSuEmail', to); await page.fill('#cpSuPass', 'long-enough'); await page.check('#cpSuTerms'); await page.click('#cpSuGo'); };
test('@quick “Create account” ends on one clear job: check your email', async ({ page, context }) => {
  const errors = watchErrors(page), state = { confirm: true }; await page.setViewportSize({ width: 390, height: 664 }); await mockAccounts(context, state); await page.clock.install({ time: new Date(SAT) });
  await page.goto('/plan/?src=ad'); await pick(page, [0, 2, 3]); await page.goto('/#signup'); await form(page); await checkEmail(page);
  await says(page, '#cpSeH', 'Check your email'); await expect(page.locator('#cpSeH')).toBeFocused(); await expect(page.locator('#cpSent')).toBeInViewport({ ratio: 1 }); await says(page, '#cpSePlan', 'We sent a link to sam@example.com. Tap it and you’re in, with the plan you just made.'); await expect(page.locator('#cpSeOnly')).toBeHidden();
  await expect(page.locator('#cpSent')).toContainText('If you already have an account with this address, no link will come, so log in instead.'); await expect(page.locator('#cpWhy')).toBeHidden(); await noSidewaysScroll(page);
  // one link a minute is all an address can have, so the button says how long
  const again = page.locator('#cpSeAgain'); await expect(again).toBeDisabled(); await expect(again).toHaveText(/^Send it again in (60|59)s$/); await page.clock.runFor(30000); await expect(again).toHaveText(/^Send it again in (30|29)s$/); await page.clock.runFor(31000); await expect(again).toHaveText('Send it again'); await expect(again).toBeEnabled();
  await again.click(); await says(page, '#cpSeMsg', 'If that address still needs confirming, we’ve sent a new link. Check your inbox and your junk folder.'); expect(state.resent).toEqual([{ type: 'signup', email: 'sam@example.com' }]); await expect(again).toBeDisabled();
  // looking elsewhere and coming back finds the same card, and the link in the email signs them in with the plan
  await page.goto('/#pricing'); await page.goto('/#signup'); await checkEmail(page); const mine = await thePlan(page);
  await page.goto(emailLink(state)); const yes = page.locator('#cpLoYes'); if (await yes.isVisible().catch(() => false)) await yes.click(); await expect(page).toHaveURL(/#app$/); expect(await thePlan(page)).toBe(mine); await expect(page.locator('#cpSent')).toBeHidden(); expect(errors).toEqual([]);
});

test('a slip in the address, no signal, and too many tries', async ({ page, context }) => {
  const state = { confirm: true }; let answer = null; await mockAccounts(context, state); await page.clock.install({ time: new Date(SAT) });
  await page.route(/auth\/v1\/resend/, (r) => (answer === 'off' ? r.abort('failed') : answer ? r.fulfill({ status: 429, contentType: 'application/json', body: JSON.stringify({ code: 429, error_code: 'over_email_send_rate_limit', msg: 'For security purposes, you can only request this after 41 seconds.' }) }) : r.fallback()));
  await page.goto('/#signup'); await form(page, 'sma@example.com'); await checkEmail(page, 'sma@example.com'); await says(page, '#cpSeOnly', 'We sent a link to sma@example.com. Tap it and you’re in.'); await expect(page.locator('#cpSePlan')).toBeHidden();      // no plan yet, so no word of one
  await page.click('#cpSeOther'); await expect(page.locator('#cpSent')).toBeHidden(); await expect(page.locator('#cpSuEmail')).toBeFocused(); await expect(page.locator('#cpSuName')).toHaveValue('Sam'); await form(page); await checkEmail(page);
  const again = page.locator('#cpSeAgain'); await page.clock.runFor(61000);
  answer = 'off'; await again.click(); await expect(page.locator('#cpSeMsg')).toBeVisible(); await expect(again).toBeEnabled(); await expect(again).toHaveText('Send it again');       // nothing went, so nothing to wait for
  answer = 'full'; await again.click(); await says(page, '#cpSeMsg', 'Too many tries. Please wait a minute and try again.'); await expect(again).toBeDisabled();
  await page.click('#cpSent a[href="#login"]'); await expect(page.locator('#cpLogin')).toBeVisible(); await expect(page.locator('#cpSent')).toBeHidden();
});

test('an account that needs no email goes straight in', async ({ page, context }) => {
  await mockAccounts(context, {}); await page.goto('/#signup'); await form(page); await expect(page).toHaveURL(/#app$/); await expect(page.locator('#cpSent')).toBeHidden();
});

test('a plan is counted where it was made, and not again when it arrives somewhere else', async ({ page, context, browser, baseURL }) => {
  const state = { confirm: true }, counts = async (p) => { const l = []; await p.addInitScript(() => { window.LL_TRACK_TEST = true; }); await p.route(/rpc\/track_event/, (r) => { l.push(JSON.parse(r.request().postData()).p_event); return r.fulfill({ status: 204, body: '' }); }); return l; };
  await mockAccounts(context, state); const first = await counts(page); await page.goto('/plan/?src=ad'); await pick(page, [0, 2, 3]); await expect.poll(() => first).toContain('plan_built'); await page.goto('/#signup'); await form(page); await checkEmail(page); const code = await page.evaluate(() => LL.packPlan());
  // the link in the email opens in another browser, as it does on most phones
  const c = await browser.newContext({ baseURL, serviceWorkers: 'block' }); await mockAccounts(c, state); const other = await c.newPage(), second = await counts(other);
  await other.goto(emailLink(state)); const yes = other.locator('#cpLoYes'); if (await yes.isVisible().catch(() => false)) await yes.click(); await expect(other).toHaveURL(/#app$/); await expect.poll(() => thePlan(other)).toBe(code); await other.waitForTimeout(400);
  expect(second).not.toContain('plan_built'); expect(await other.evaluate(() => JSON.parse(localStorage.getItem('ll-evt-once-v1') || '{}').plan_built)).toBeTruthy();      // remembered, so a change there doesn't count it either
  await c.close();
});

// ---------- how it looks ----------
for (const lang of ['en', 'cy']) test(`the week, the question and its button fit on one phone screen (${lang})`, async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' }); await device(page); if (lang === 'cy') await page.addInitScript(() => localStorage.setItem('ll-lang-v1', 'cy'));
  for (const [width, height] of [[390, 664], [360, 616], [375, 553], [412, 732], [430, 760], ...(lang === 'cy' ? [] : [[320, 568]])]) {
    await page.setViewportSize({ width, height }); await page.goto('/plan/?src=ad'); await page.evaluate(() => { const l = localStorage.getItem('ll-lang-v1'); localStorage.clear(); sessionStorage.clear(); if (l) localStorage.setItem('ll-lang-v1', l); }); await page.reload(); await pick(page, [0, 1, 3], 'both');
    await expect(page.locator('#mcGo')).toBeVisible(); await page.evaluate(() => window.scrollTo(0, 0));
    const at = await page.evaluate(() => { const r = (q) => document.querySelector(q).getBoundingClientRect(), line = (q) => { const e = document.querySelector(q); return e.scrollHeight < parseFloat(getComputedStyle(e).fontSize) * 2.3; }; return { title: r('#readyH').top, bar: r('header').bottom, go: r('#mcGo').bottom, one: line('#readyH') && line('#mcH'), rows: new Set([...document.querySelectorAll('#mcStart .chip')].map((c) => Math.round(c.getBoundingClientRect().top))).size, cut: [...document.querySelectorAll('#mcStart .chip, #mcGo')].filter((b) => b.scrollWidth > b.clientWidth + 1).map((b) => b.textContent) }; });
    expect(at.title, `${width}: title clear of the bar`).toBeGreaterThanOrEqual(at.bar); expect(at.go, `${width}x${height}: button on the screen`).toBeLessThanOrEqual(height); expect(at, `${width}`).toMatchObject({ rows: 1, one: true, cut: [] }); await noSidewaysScroll(page);
  }
});

test('large text, a narrow phone and a laptop: nothing is cut off or pushed sideways', async ({ page, context }) => {
  await mockAccounts(context, { confirm: true }); await device(page);
  for (const [width, height, size] of [[320, 568, 16], [390, 844, 26], [1280, 800, 16]]) {
    await page.setViewportSize({ width, height }); await page.addInitScript((s) => { addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = s + 'px'; }); }, size);
    await page.goto('/plan/?src=ad'); await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); }); await page.reload(); await noSidewaysScroll(page); await page.click('#qsNot'); await page.click('#qsGo'); await noSidewaysScroll(page);
    const cut = () => page.evaluate(() => [...document.querySelectorAll('#mcStart .chip, #mailCard .btn, #cpSent .btn, #cpSent p')].filter((b) => b.offsetParent && b.scrollWidth > b.clientWidth + 1).map((b) => b.id || b.textContent)); expect(await cut(), `${width} at ${size}`).toEqual([]);
    await page.goto('/#signup'); await form(page, 'a.very.long.address.for.a.narrow.phone@students.example.ac.uk'); await expect(page.locator('#cpSent')).toBeVisible(); await noSidewaysScroll(page); expect(await cut(), `${width} at ${size}`).toEqual([]);
  }
});

test('all of it reads in Welsh', async ({ page, context }) => {
  test.setTimeout(60000); const missed = []; await page.exposeFunction('__miss', (m) => { missed.push(m); }); await mockAccounts(context, { confirm: true }); await device(page);
  await page.addInitScript(() => { localStorage.setItem('ll-lang-v1', 'cy'); window.__cyMiss = (kind, key, view) => window.__miss(`${view} | ${kind} | ${key}`); });
  await page.goto('/plan/?src=ad'); await says(page, '#qsNot', 'Ansicr'); await page.click('#qsGo'); await says(page, '#qsMsg', 'Dewiswch o leiaf un diwrnod, neu tapiwch “Ansicr”.'); await page.click('#qsNot'); await page.click('#qsGo');
  await says(page, '#readySum', /^3 sesiwn gampfa a 2 rediad, .*wythnos arferol.*\.$/); await expect(page.locator('#summary')).toContainText('darlithoedd ar 3 diwrnod'); await says(page, '#mcH', 'Pryd mae darlithoedd yn ailddechrau?'); expect(await chips(page)).toBe('Nawr, 11 Ion, 18 Ion, 25 Ion*, 1 Chwef'); await says(page, '#mcGo', 'E-bostiwch hi ddydd Sul 24 Ionawr');
  await page.click('#mcStart [data-back="2027-02-01"]'); await says(page, '#mcGo', 'E-bostiwch hi ddydd Sul 31 Ionawr'); await page.click('#mcStart [data-back=""]'); await says(page, '#mcGo', 'E-bostiwch fi bob dydd Sul'); await page.click('#mcStart [data-back="2027-01-25"]');
  await page.fill('#mcIn', 'ela@example.com'); await page.press('#mcIn', 'Enter'); await expect(page.locator('#mcMsg')).not.toBeEmpty(); await page.click('#mcGo'); await expect(page.locator('#mcH')).toContainText('24 Ionawr'); expect(w.mails[0].subject).toMatch(/^Eich wythnos/);
  await page.click('#readyDays'); await pick(page, [4]); await expect(page.locator('#mcMsg')).not.toBeEmpty(); await page.click('[data-mode="day"]'); await page.click('[data-mode="week"]');
  await page.goto('/#signup'); await form(page); await expect(page.locator('#cpSent')).toBeVisible(); await page.clock.runFor(61000); await page.click('#cpSeAgain'); await expect(page.locator('#cpSeMsg')).toBeVisible(); await page.clock.runFor(2000);
  for (const v of ['privacy', 'whatsnew', 'faq']) { await page.goto('/#' + v); await page.waitForTimeout(250); }
  expect([...new Set(missed)]).toEqual([]);
});
