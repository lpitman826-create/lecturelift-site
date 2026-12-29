// v148: the page behind the poster for ordinary gyms. Someone new from it (?src=ig-gym, or the typed address /gym/) is asked about work, not lectures.
// The same planner sits underneath, and students, members and anyone with a plan already keep the page they know.
const fs = require('fs'), path = require('path');
const { test, expect } = require('@playwright/test');
const { watchErrors, noSidewaysScroll, nothingLeaves, withProfile, samsWeek, mockAccounts, emailLink } = require('./helpers');
const { world, pack, SITE, FN } = require('./week-mail');

const MON = new Date('2027-01-18T05:30:00');                                             // a Monday, before the early shift
const PHONES = [[390, 664], [360, 616], [375, 553], [320, 568], [412, 732], [430, 760]];  // as in v144-first: what is left of the screen inside another app's browser
const days = async (page, list, when) => { for (const d of list) await page.click(`#startBar [data-qsday="${d}"]`); if (when) await page.click(`#startBar [data-qswhen="${when}"]`); };
const picture = (page, id) => page.locator(`${id} .qs-row:not(.qs-hours) .qs-cells`).evaluateAll((rows) => rows.map((r) => [...r.children].map((c) => c.className.slice(-1)).join('')));
const forWork = (page) => page.evaluate(() => document.documentElement.classList.contains('for-work'));
const now = (page, work) => (work ? expect(page.locator('html')).toHaveClass(/for-work/) : expect(page.locator('html')).not.toHaveClass(/for-work/));      // waits, also while the page loads again
const span = (from, to) => [...Array(to - from)].map((_, i) => from + i);

for (const lang of ['en', 'cy']) test(`the headline, both questions and the button fit on one screen (${lang})`, async ({ page }) => {
  const errors = watchErrors(page); await page.emulateMedia({ reducedMotion: 'reduce' });       // the words slide in, so measure without that
  await page.addInitScript((l) => { if (l === 'cy') localStorage.setItem('ll-lang-v1', 'cy'); }, lang);
  await page.goto('/gym/'); await expect(page.locator('#qsGo')).toBeVisible();
  for (const [width, height] of PHONES) {
    await page.setViewportSize({ width, height }); await page.reload(); await expect(page.locator('#qsGo')).toBeVisible();
    const at = await page.evaluate(() => { const r = (q) => document.querySelector(q).getBoundingClientRect(), chips = [...document.querySelectorAll('#startBar .chip')]; return { bar: r('header').bottom, title: r('h1').top, button: r('#qsGo').bottom, tall: Math.min(...chips.map((b) => Math.round(b.getBoundingClientRect().height))), cut: chips.filter((b) => b.scrollWidth > b.clientWidth).map((b) => b.textContent) }; });
    expect(at.title, `${width}x${height}: headline under the top bar`).toBeGreaterThanOrEqual(at.bar);
    expect(at.button, `${width}x${height}: button on the screen`).toBeLessThanOrEqual(height);
    expect(at.tall).toBeGreaterThanOrEqual(44); expect(at.cut).toEqual([]); await noSidewaysScroll(page);
  }
  expect(errors).toEqual([]);
});

test('it asks about work, and the example is a week the planner would make', async ({ page }) => {
  const errors = watchErrors(page); await page.clock.setFixedTime(MON); await page.goto('/?src=ig-gym');
  await expect(page.locator('h1 .h-ad')).toHaveText('Busy all day? Still train.'); await expect(page.locator('h1 .h-ad')).toBeVisible();
  await expect(page.locator('#qsDaysL')).toHaveText('Which days do you work?'); await expect(page.locator('#startBar .dayrow .chip')).toHaveText(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
  await expect(page.locator('#qsWhenL')).toHaveText('What are your usual hours?'); await expect(page.locator('#startBar .qs-when .chip')).toHaveText(['Early shift', '9 to 5', 'Late shift']);
  await expect(page.locator('#startBar .qs-when [aria-pressed="true"]')).toHaveText('9 to 5'); await expect(page.locator('#startBar .qs-key')).toHaveText('WorkGymRun');
  // the planner's own example, 7:00 to 18:00
  const made = await page.evaluate(() => { const w = LL.lectures().grid.map((r) => r.map((v) => (v ? 'l' : 'f'))); LL.week().forEach((x) => { w[x.d][parseInt(x.time, 10) - 6] = x.run ? 'r' : 'g'; }); return w.map((r) => r.slice(1, 13).join('')); });
  expect(await picture(page, '#qsEx')).toEqual(made); expect(await page.evaluate(() => LL.isSample())).toBe(true);
  expect(errors).toEqual([]);
});

test('early, 9 to 5 or late: the plan goes around the shift, with an hour to get to the gym', async ({ page }) => {
  await page.clock.setFixedTime(MON); await page.goto('/?src=ig-gym');
  for (const [when, first, row, up, at] of [
    ['am', 'Your week', 'llllllllfgff', 'today 15:00', '15:00'],       // 6:00 to 14:00, so the picture starts at 6:00
    ['both', 'Your week', 'ffllllllllfg', 'today 18:00', '18:00'],     // 9:00 to 17:00, picture from 7:00
    ['pm', 'Your week', 'ffgfllllllll', 'today 12:00', '12:00'],       // 14:00 to 22:00, picture from 10:00: two hours before it starts
  ]) {
    await days(page, [0, 1, 2, 3, 4], when);
    await expect(page.locator('#qsExH')).toHaveText(first); await expect(page.locator('#qsEx')).toHaveAttribute('aria-label', 'Your week so far: work in grey, gym sessions in blue, runs in orange, fitted around each other');
    const run = row.replace('g', 'r'); expect(await picture(page, '#qsEx')).toEqual([row, run, row, run, row, 'f'.repeat(12), 'f'.repeat(12)]);
    await page.click('#qsGo');
    await expect(page.locator('#readySum')).toHaveText('3 gym sessions and 2 runs, fitted around your 40 hours of work.'); await expect(page.locator('#readyFirst')).toHaveText('First up: ' + up);
    expect(await page.evaluate(() => LL.week().map((x) => x.time))).toEqual(Array(5).fill(at));
    // the last hour in the picture stays inside its card
    const out = await page.evaluate(() => document.querySelector('#readyWeek .qs-hours .qs-cells').lastChild.getBoundingClientRect().right - document.querySelector('#readyWeek').getBoundingClientRect().right); expect(out).toBeLessThanOrEqual(1);
    await noSidewaysScroll(page); await page.click('#readyDays'); await days(page, [0, 1, 2, 3, 4]);
  }
  // weekends count as well
  await days(page, [5, 6], 'both'); await page.click('#qsGo'); await expect(page.locator('#readySum')).toHaveText('3 gym sessions and 2 runs, fitted around your 16 hours of work.'); expect(await picture(page, '#readyWeek')).toHaveLength(7);
});

test('a long unbroken day leaves an hour, for anyone; shorter days do not change', async ({ page }) => {
  await page.clock.setFixedTime(MON); await page.goto('/#planner');
  const at = (hours) => page.evaluate((w) => { LL.unpackPlan(w); return LL.week()[0].time; }, pack({ lectures: { 2: hours }, gym: [2], run: [] }));
  for (const [hours, time] of [
    [span(9, 17), '18:00'], [span(6, 14), '15:00'], [span(9, 16), '17:00'],
    [span(9, 15), '15:00'],                    // six hours: straight after, as before
    [span(14, 22), '12:00'],                   // a late start: two hours before, as before
    [span(11, 19), '9:00'], [span(8, 20), '7:00'],       // finishing late: before work, not at eight or nine at night
    [span(9, 17).filter((h) => h !== 12), '17:00'],      // lunch marked as free: not one unbroken stretch
  ]) expect(await at(hours), `${hours}`).toBe(time);
});

// What someone can read on the page. The way back for students and Lewis's own story are the only places that should still say lectures.
const reads = (page, id) => page.evaluate((i) => document.getElementById(i).innerText.replace(/LectureLift/g, '').replace('Plan around your lectures', '').replace(/^Built by Lewis.*$/m, '').split('\n').filter((l) => /lectur|student/i.test(l)), id);
test('from the first screen to the finished week and the full planner, nothing says lectures', async ({ page }) => {
  const errors = watchErrors(page); await page.clock.setFixedTime(MON); await page.goto('/gym/');
  expect(await reads(page, 'view-home')).toEqual([]);
  await expect(page.locator('.sitefoot')).not.toContainText(/lectures|for students/); expect(await page.title()).toBe('LectureLift: gym plans that fit around your job');
  await days(page, [0, 1, 2]); await page.click('#qsGo'); expect(await reads(page, 'view-home')).toEqual([]);
  await expect(page.locator('#readyTimes')).toHaveText('Set exact work hours'); await expect(page.locator('#impWrap')).toBeHidden();
  await expect(page.locator('#summary')).toContainText(/hours of work/); await expect(page.locator('button.c.l').first()).toHaveText('Work');
  await expect(page.locator('#when option[value="fit"]')).toHaveText('Around my work hours');
  // no room left on Monday
  await page.evaluate((w) => LL.unpackPlan(w), pack({ lectures: { 0: span(6, 22) } })); await page.click('[data-mode="week"]');
  await expect(page.locator('#plan')).toContainText('Mon: no room for a gym session. Remove some work hours or a commitment to make room.');
  // back another day, with no tag
  await page.goto('/'); expect(await reads(page, 'view-home')).toEqual([]); await expect(page.locator('h1 .h-std')).toHaveText('Gym plans that fit around your job, not the other way round.');
  expect(errors).toEqual([]);
});

test('all of it has Welsh', async ({ page }) => {
  test.setTimeout(60000);
  await page.addInitScript(() => { localStorage.setItem('ll-lang-v1', 'cy'); window.__misses = []; window.__cyMiss = (kind, key, view) => { window.__misses.push(view + ' | ' + kind + ' | ' + key); }; });
  const none = async (where) => { await page.waitForTimeout(250); expect(await page.evaluate(() => [...new Set(window.__misses)]), where).toEqual([]); };
  await page.goto('/gym/'); await expect(page.locator('h1 .h-ad')).toHaveText('Prysur drwy’r dydd? Dal i hyfforddi.'); await none('the first screen');
  await days(page, [0, 1, 2], 'am'); await none('their week so far'); await page.click('#qsGo');
  await expect(page.locator('#readySum')).toHaveText('3 sesiwn gampfa a 2 rediad, wedi’u ffitio o gwmpas eich 24 awr o waith.'); await expect(page.locator('#mcIn')).toHaveAttribute('placeholder', 'Eich e-bost'); await none('the finished week');
  await page.click('[data-mode="week"]'); await expect(page.locator('#summary')).toContainText('24 awr o waith'); await expect(page.locator('button.c.l').first()).toHaveText('Gwaith');
  await page.locator('button.c.g').first().click(); await expect(page.locator('#sessBlock')).toHaveText('Marcio fel gwaith'); await none('a session');
  await page.goto('/'); await expect(page.locator('h1 .h-std')).toContainText('o gwmpas eich gwaith'); await none('the usual front page');
  for (const v of ['plus', 'start', 'pricing']) { await page.goto('/#' + v); await expect(page.locator('#view-' + v)).toBeVisible(); await none(v); }
  // sentences the page puts together
  const cy = await page.evaluate((l) => l.map((s) => LLLang.t(s)), ['Work until 17:00', 'Work (3 hours)', 'Mon: no room for a run. Remove some work hours or a commitment to make room.', 'Calendar file ready (5 events). Open it to add them. Work hours are not included.', 'Planned around work with LectureLift, free:',
    'Add your work hours and we’ll fill your week.', 'I plan my gym sessions around work with LectureLift. It’s free. Join with my link and we both get a free month of Plus:', 'I have been using LectureLift, a free planner that fits gym and running around work. Have a look:', 'Free gym and running plans that fit around your job.', 'Free gym planner']);
  expect(cy.filter((s) => !s)).toEqual([]); expect(cy[0]).toBe('Gwaith tan 17:00');
});

// The live address, served from this folder: nothing reaches the real site or the real counts.
async function live(page) {
  const calls = [], root = path.join(__dirname, '../..');
  await nothingLeaves(page); await page.addInitScript(() => Object.defineProperty(Navigator.prototype, 'webdriver', { configurable: true, get: () => false }));
  await page.route('**/rest/v1/rpc/track_event', (r) => { calls.push(JSON.parse(r.request().postData())); return r.fulfill({ status: 204, body: '' }); });
  await page.route('https://lecturelift.co.uk/**', (r) => { const p = new URL(r.request().url()).pathname, f = path.join(root, p.endsWith('/') ? p + 'index.html' : p); return fs.existsSync(f) ? r.fulfill({ path: f }) : r.fulfill({ status: 404, body: '' }); });
  return () => calls.map((c) => `${c.p_src}: ${c.p_event}`);
}
test('scans, typed addresses and students who switch are counted apart', async ({ page, context }) => {
  const scan = await live(page);
  await page.goto('https://lecturelift.co.uk/?src=ig-gym'); await days(page, [0]); await page.click('#qsGo');
  await expect.poll(scan).toEqual(['ig-gym: visit', 'ig-gym: day_tapped', 'ig-gym: plan_built']);
  // the address typed by hand, on another phone
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  const second = await context.newPage(), typed = await live(second);
  await second.goto('https://lecturelift.co.uk/gym/'); await expect(second.locator('#qsDaysL')).toHaveText('Which days do you work?'); await expect(second.locator('#qsGo')).toBeInViewport({ ratio: 1 });
  await second.click('text=Plan around your lectures');
  await expect(second.locator('#qsDaysL')).toHaveText('Which days do you have lectures?'); await expect(second.locator('h1 .h-ad')).toHaveText('Lectures all day? Still train.');
  await days(second, [0], 'am'); await second.click('#qsGo'); await expect(second.locator('#readySum')).toContainText('3 hours of lectures');
  await expect.poll(typed).toEqual(['gym: visit', 'ig-gym-uni: day_tapped', 'ig-gym-uni: plan_built']);
});

test('until there is a plan the link decides, and after that nothing switches it', async ({ page }) => {
  await page.goto('/'); expect(await forWork(page)).toBe(false);
  const open = async (to) => { await page.evaluate(() => sessionStorage.clear()); await page.goto(to); return forWork(page); };
  expect(await open('/gym/?src=story')).toBe(true); expect(new URL(page.url()).searchParams.get('src')).toBe('story');        // /gym/ keeps a tag of its own
  expect(await open('/')).toBe(true);                                                                                          // remembered
  expect(await open('/?src=ig-poster')).toBe(false); await expect(page.locator('#qsDaysL')).toHaveText('Which days do you have lectures?');   // our poster for students
  expect(await open('/?src=ig-gym')).toBe(true); await days(page, [0]); await page.click('#qsGo');
  for (const to of ['/?src=ig', '/plan/', '/']) expect(await open(to), to).toBe(true);
  // a student with a plan who scans the gym poster keeps their lectures, and so does anyone with an account
  await page.evaluate(() => localStorage.clear()); await open('/?src=ig'); await days(page, [0], 'am'); await page.click('#qsGo');
  expect(await open('/?src=ig-gym')).toBe(false); await expect(page.locator('button.c.l').first()).toHaveText('Lecture');
  await page.evaluate(() => localStorage.clear()); await withProfile(page); expect(await open('/gym/')).toBe(false);
});

test('Today, sharing and the app pictures say work too', async ({ page, context }) => {
  await samsWeek(page, context, { squad: false }); await page.addInitScript(() => localStorage.setItem('lecturelift-for-v1', 'work'));
  await page.goto('/#app'); await expect(page.locator('#appDayList')).toContainText(/Work until \d+:00/); await expect(page.locator('#appDayList')).not.toContainText('Lecture');
  await page.evaluate(() => { window.sent = []; navigator.share = (d) => { window.sent.push(d); return Promise.resolve(); }; });
  await page.evaluate(() => document.getElementById('shareBtn').click()); expect(await page.evaluate(() => window.sent)).toEqual([{ title: 'LectureLift', text: 'Free gym and running plans that fit around your job.', url: 'https://lecturelift.co.uk/gym/?src=gym-share' }]);
  expect(await page.locator('#refWa').getAttribute('href')).toMatch(/around%20work%20with.*%2Fgym%2F%3Fsrc%3Dgym-share%26ref%3D[A-Z0-9]{6}$/); expect(await page.locator('#waFoot').getAttribute('href')).toMatch(/around%20work\..*%2Fgym%2F%3Fsrc%3Dgym-wa$/);
  for (const i of await page.locator('.shot-en,.shot-cy').evaluateAll((l) => l.map((x) => x.getAttribute('src')))) { expect(i).toContain('app-shots-work-'); expect(fs.existsSync(path.join(__dirname, '../..', i))).toBe(true); }
});

test('a link they share opens the same first screen, and its preview is about a job', async ({ page, request }) => {
  const html = await (await request.get('/gym/')).text(), tag = (k) => html.match(new RegExp(`property="og:${k}" content="([^"]+)"`))[1];
  expect(tag('title')).toBe('LectureLift: gym plans that fit around your job'); expect(tag('url')).toBe('https://lecturelift.co.uk/gym/'); expect(html).not.toMatch(/lectures/);
  const picture = await request.get(new URL(tag('image')).pathname); expect(picture.headers()['content-type']).toBe('image/jpeg'); expect((await picture.body()).length).toBeLessThan(300000);       // WhatsApp leaves out big pictures
  await page.goto('/gym/?src=gym-share&ref=ABCDEF'); await expect(page.locator('h1 .h-ad')).toHaveText('Busy all day? Still train.'); await expect(page.locator('#qsGo')).toBeVisible();
  expect(await page.evaluate(() => [sessionStorage.getItem('ll-src-v1'), localStorage.getItem('ll-ref-from-v1')])).toEqual(['gym-share', 'ABCDEF']);
  await page.goto('/'); expect(await forWork(page)).toBe(true);        // the front page again, with nothing in the address
});

// An account copy says whether its hours are lectures or work, so a second phone, or the home-screen app, says the right one too.
const SAM = { email: 'sam@example.com', password: 'long-enough' };
const signUp = async (page) => { await page.goto('/#signup'); await page.fill('#cpSuName', 'Sam'); await page.fill('#cpSuEmail', SAM.email); await page.fill('#cpSuPass', SAM.password); await page.check('#cpSuTerms'); await page.click('#cpSuGo'); };
const logIn = async (page, to) => { await page.goto((to || '/') + '#login'); await page.fill('#cpLiEmail', SAM.email); await page.fill('#cpLiPass', SAM.password); await page.click('#cpLiGo'); await expect(page).toHaveURL(/#app$/); };
const planOf = (page) => page.evaluate(() => LL.packPlan());
test('an account remembers that the hours are work, and that a student has lectures', async ({ page, context, browser, baseURL }) => {
  const errors = watchErrors(page), state = {}; await mockAccounts(context, state);
  await page.goto('/gym/'); await days(page, [0, 1]); await page.click('#qsGo'); const mine = await planOf(page);
  await signUp(page); await expect(page).toHaveURL(/#app$/); await expect.poll(() => (state.userData['uid-1'] || { data: { main: {} } }).data.main.job).toBe(1);
  // another phone, which has only seen the page for students
  const other = async () => { const c = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, serviceWorkers: 'block' }); await mockAccounts(c, state); return c.newPage(); };
  const laptop = await other(); let loads = 0; laptop.on('load', () => { loads++; });
  await logIn(laptop); await now(laptop, true); expect(await planOf(laptop)).toBe(mine); await expect(laptop.locator('#appDayList')).not.toContainText('Lecture');
  await laptop.waitForTimeout(700); expect(loads).toBe(2); await laptop.reload(); await laptop.waitForTimeout(700); expect(loads).toBe(3); expect(await forWork(laptop)).toBe(true);          // it loads again once, and only once
  // they start uni: one phone switches back, the other follows, and nobody is asked which plan to keep
  await page.goto('/?src=ig-gym-uni'); expect(await forWork(page)).toBe(false); await expect.poll(() => state.userData['uid-1'].data.main.job).toBeUndefined(); expect(await planOf(page)).toBe(mine);
  await laptop.reload(); await now(laptop, false); await expect(laptop.locator('#cpSync')).toBeHidden(); expect(await planOf(laptop)).toBe(mine); await laptop.context().close();
  // and someone with lectures in their account who scans the gym poster before logging in
  const scan = await other(); await scan.goto('/gym/'); expect(await forWork(scan)).toBe(true); await logIn(scan); await now(scan, false); expect(await planOf(scan)).toBe(mine);
  await scan.context().close(); expect(errors).toEqual([]);
});

test('the link that confirms a new account can open in another browser', async ({ page, context, browser, baseURL }) => {
  const state = { confirm: true }; await mockAccounts(context, state);
  await page.goto('/gym/'); await days(page, [0, 1], 'am'); await page.click('#qsGo'); const mine = await planOf(page); await signUp(page); await expect(page.locator('#cpSuMsg')).toContainText('Almost there');
  const c = await browser.newContext({ baseURL, serviceWorkers: 'block' }); await mockAccounts(c, state); const mail = await c.newPage();
  await mail.goto(emailLink(state)); await mail.click('#cpLoYes'); await expect(mail).toHaveURL(/#app$/); await now(mail, true); expect(await planOf(mail)).toBe(mine);
  await expect.poll(() => state.userData['uid-1'].data.main.job).toBe(1); await c.close();
});

test('a backup code carries it too', async ({ page, browser, baseURL }) => {
  await page.goto('/gym/'); await days(page, [0]); await page.click('#qsGo'); await page.evaluate(() => document.getElementById('bkMake').click()); const code = await page.locator('#bkBox').inputValue(), mine = await planOf(page);
  const c = await browser.newContext({ baseURL, serviceWorkers: 'block' }), p = await c.newPage(); await p.goto('/#planner'); await p.evaluate((v) => { document.getElementById('bkIn').value = v; document.getElementById('bkRestore').click(); }, code);
  await now(p, true); expect(await planOf(p)).toBe(mine); await c.close();
});

// The emailed week: the page, the real function and the real database script, in the pretend world from week-mail.js.
test('the emailed week says work, and opens as work on another device', async ({ page, browser, colorScheme, baseURL }) => {
  test.skip(colorScheme === 'dark', 'the words are the same, so once is enough'); test.setTimeout(60000);
  const w = await world();
  const device = async (p) => {
    await p.context().route((u) => u.hostname !== 'localhost', async (route) => {
      const req = route.request(); if (!req.url().endsWith('/functions/v1/week-mail')) return route.fulfill({ status: 200, body: '' });
      const r = await w.run(new Request(FN, { method: req.method(), headers: { origin: SITE }, body: req.postData() })); return route.fulfill({ status: r.status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: await r.text() });
    });
    await p.clock.install({ time: new Date(w.now) }); return p;
  };
  const linkIn = (words) => w.mails[w.mails.length - 1].html.match(new RegExp(`href="${SITE}([^"]+)"[^>]*>${words}<`))[1].replace(/&amp;/g, '&');
  try {
    await device(page); await page.goto('/gym/'); await days(page, [0, 1, 2, 3, 4]); await page.click('#qsGo');
    await page.fill('#mcIn', 'sam@example.com'); await page.click('#mcGo'); await expect(page.locator('#mcH')).toHaveText('Sent. Check your inbox.');
    const m = w.mails[0]; expect(m.text).toContain('with your sessions fitted around your work.'); expect(m.html).toContain('&nbsp;Work'); expect(m.text + m.html.replace(/LectureLift/g, '')).not.toMatch(/\blectures?\b/i);
    const laptop = await device(await (await browser.newContext({ baseURL, serviceWorkers: 'block' })).newPage());
    await laptop.goto(linkIn('Yes, email me on Sundays')); await expect(laptop.locator('#readySum')).toHaveText('3 gym sessions and 2 runs, fitted around your 40 hours of work.'); expect(new URL(laptop.url()).search).toBe('?src=week');
    await laptop.click('#mnGo'); await expect(laptop.locator('#mnH')).toHaveText('Sunday emails are on'); await laptop.context().close();
    w.now = Date.parse('2026-12-27T17:00:00Z'); expect(await w.sunday()).toMatchObject({ sent: 1, failed: 0 });
    const s = w.mails[w.mails.length - 1]; expect(s.subject).toMatch(/^Your week ahead/); expect(s.html).toContain('&nbsp;Work'); expect(linkIn('Open my week')).toContain('&for=work'); expect(linkIn('Switch to an easier one')).toContain('&for=work');
    // in Welsh, and for a student nothing changes
    const plan = pack({ lectures: { 0: span(9, 17) } }), items = [[0, 12, 0, 'Upper body', 45]];
    await w.ask({ do: 'send', to: 'mari@example.com', plan, lang: 'cy', work: 1, items }); const cy = w.mails[w.mails.length - 1]; expect(cy.text).toContain('o gwmpas eich gwaith.'); expect(cy.html).toContain('&nbsp;Gwaith'); expect(cy.text).toContain('&lang=cy&for=work');
    await w.ask({ do: 'send', to: 'joe@example.com', plan, lang: 'en', work: 0, items }); const uni = w.mails[w.mails.length - 1]; expect(uni.text).toContain('fitted around your lectures.'); expect(uni.html).toContain('&nbsp;Lecture'); expect(uni.text + uni.html).not.toContain('for=work');
  } finally { await w.close(); }
});
