// v150: the one question after the plan, "Email me every Sunday" or "Just this once", and what the links in those emails do. The page, the real function and the
// real database script run together, in the pretend world from week-mail.js. The function on its own is in v150-mail.spec.js.
const { test, expect } = require('@playwright/test');
const { world, pack, SITE, FN } = require('./week-mail');
const { watchErrors, noSidewaysScroll, noDates } = require('./helpers');

const PLAN = pack({ lectures: { 0: [9, 10, 11], 2: [9, 10, 11], 3: [9, 10, 11] } });
const ITEMS = [[0, 6, 0, 'Upper body', 45], [1, 4, 1, 'Easy run', 30], [2, 6, 0, 'Lower body', 45], [3, 6, 1, 'Intervals', 30], [4, 5, 0, 'Full body', 45]];
const SUNDAYS = ['2026-12-27T17:00:10Z', '2027-01-03T17:00:10Z', '2027-01-10T17:00:10Z'].map((t) => Date.parse(t));
let w;
test.beforeAll(async () => { w = await world(); });
test.beforeEach(async () => { await w.reset(); });                    // a Wednesday, 23 December
test.afterAll(async () => { await w.close(); });

const says = (page, id, words) => expect(page.locator(id)).toHaveText(words);
async function device(page) {
  await page.context().route((u) => u.hostname !== 'localhost', async (route) => {
    const req = route.request(); if (!req.url().endsWith('/functions/v1/week-mail')) return route.fulfill({ status: 200, body: '' });
    const r = await w.run(new Request(FN, { method: req.method(), headers: { origin: SITE }, body: req.postData() }));
    return route.fulfill({ status: r.status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: await r.text() });
  });
  await noDates(page); await page.clock.install({ time: new Date(w.now) }); return page;
}
const later = async (page, t) => { w.now = typeof t === 'string' ? Date.parse(t) : t; if (page) await page.clock.setSystemTime(new Date(w.now)); };
const linkIn = (words, mail = w.mails[w.mails.length - 1]) => mail.html.match(new RegExp(`href="${SITE}([^"]+)"[^>]*>${words}<`))[1].replace(/&amp;/g, '&');
async function plan(page) {
  await page.goto('/plan/?src=ad'); for (const d of [0, 2, 3]) await page.click(`#startBar [data-qsday="${d}"]`);
  await page.click('#startBar [data-qswhen="am"]'); await page.click('#qsGo'); await expect(page.locator('#mailCard')).toBeVisible();
}
const sunday = async (i, page) => { await later(page, SUNDAYS[i]); return w.sunday(); };
const asked = (to = 'sam@example.com') => w.ask({ do: 'send', to, plan: PLAN, lang: 'en', items: ITEMS, sunday: true });

test('@quick one tap says every Sunday, and nobody who has answered is asked again', async ({ page }) => {
  const errors = watchErrors(page); await page.setViewportSize({ width: 390, height: 664 }); await device(page); await plan(page);
  await says(page, '#mcH', 'Get your week every Sunday'); await expect(page.locator('#mcGo')).toBeInViewport({ ratio: 1 }); await expect(page.locator('#mcTips')).not.toBeChecked();
  for (const id of ['#mcIn', '#mcGo', '#mcOne']) expect((await page.locator(id).boundingBox()).height).toBeGreaterThanOrEqual(44);
  // the keyboard's own Return key can't answer for them
  await page.fill('#mcIn', 'sam@example.com'); await page.press('#mcIn', 'Enter'); await says(page, '#mcMsg', 'Every Sunday, or just this once?'); await expect(page.locator('#mcGo')).toBeFocused(); expect(w.mails).toHaveLength(0);
  await page.click('#mcGo'); await says(page, '#mcH', 'You’re set for Sundays'); await expect(page.locator('#mcH')).toBeFocused(); await says(page, '#mcTo', 'sam@example.com');
  await says(page, '#mcTxt', 'This week is in your inbox now, and the next one comes on Sunday 27 December. If it isn’t there in a few minutes, look in your junk folder.'); await noSidewaysScroll(page);
  expect(w.mails).toHaveLength(1); expect((await w.rows())[0]).toMatchObject({ plan: PLAN, sundays: 0, seen_on: null }); expect((await w.rows())[0].sunday_on).not.toBeNull();
  // the next day: today's session, and no box
  await later(page, '2026-12-24T09:00:00Z'); await page.goto('/?src=ad'); await says(page, '#readyH', 'Intervals today'); await expect(page.locator('#mailCard')).toBeHidden(); await expect(page.locator('#toast')).toBeHidden();
  expect(await sunday(0)).toEqual({ sent: 1, failed: 0 }); expect(w.mails[1].subject).toMatch(/^Your week ahead/);
  expect(errors).toEqual([]);
});

test('asked on a Sunday, the next one is a week later', async ({ page }) => {
  await w.reset('2026-12-27T12:00:00Z'); await device(page); await plan(page); await page.fill('#mcIn', 'sam@example.com'); await page.click('#mcGo');
  await expect(page.locator('#mcTxt')).toContainText('the next one comes on Sunday 3 January.'); expect(await sunday(0)).toBeNull(); expect(await sunday(1)).toEqual({ sent: 1, failed: 0 });
});

test('just this once: one email, no question when they open it here, and its own link still turns Sundays on', async ({ page }) => {
  await device(page); await plan(page); await page.fill('#mcIn', 'sam@example.com'); await page.click('#mcOne'); await says(page, '#mcH', 'Sent. Check your inbox.');
  expect((await w.rows())[0].sunday_on).toBeNull(); expect(await sunday(0, page)).toBeNull();
  await page.goto(linkIn('Open my week')); await says(page, '#readyH', 'Rest day'); await page.waitForTimeout(300); await expect(page.locator('#mailNote')).toBeHidden(); await expect(page.locator('#mailCard')).toBeHidden();
  await page.goto(linkIn('Yes, email me on Sundays')); await says(page, '#mnH', 'Want the week ahead every Sunday?'); await page.click('#mnGo'); await says(page, '#mnH', 'Sunday emails are on');
  expect(await sunday(1)).toEqual({ sent: 1, failed: 0 });
});

test('not answered yet: the box is there when they come back, under today’s session', async ({ page }) => {
  await device(page); await plan(page); await later(page, '2026-12-24T09:00:00Z'); await page.goto('/?src=ad'); await expect(page.locator('#mailCard')).toBeVisible();
  const y = async (id) => (await page.locator(id).boundingBox()).y; expect(await y('#mailCard')).toBeGreaterThan(await y('#readyWeek')); expect(await y('#readyWeek')).toBeGreaterThan(await y('#backBox'));
  await page.fill('#mcIn', 'sam@example.com'); await page.click('#mcGo'); await says(page, '#mcH', 'You’re set for Sundays'); await page.goto('/?src=ad&again'); await expect(page.locator('#backBox')).toBeVisible(); await expect(page.locator('#mailCard')).toBeHidden();
});

test('“Keep these coming?”: one tap in the email, and it opens on their next session', async ({ page }) => {
  const errors = watchErrors(page); await asked(); await sunday(0); await sunday(1); expect(w.mails[2].subject).toMatch(/^Keep these coming\?/);
  await device(page); await page.goto(linkIn('Yes, keep them coming')); await says(page, '#mnH', 'Sunday emails are on'); await says(page, '#mnTxt', 'The next one comes on Sunday evening. Every email has a link to stop them.');
  await expect(page.locator('#mnGo')).toBeHidden(); await says(page, '#readyH', 'Rest day'); await expect(page.locator('#readyH')).toBeInViewport({ ratio: 1 }); await expect(page.locator('#mailCard')).toBeHidden();
  const gap = await page.evaluate(() => document.getElementById('mailNote').getBoundingClientRect().top - document.querySelector('header nav').getBoundingClientRect().bottom); expect(gap).toBeGreaterThan(8);       // clear of the menu
  expect(new URL(page.url()).search).toBe('?src=sunday'); expect(await sunday(2)).toEqual({ sent: 1, failed: 0 }); expect(w.mails[3].subject).toMatch(/^Your week ahead/);
  expect(errors).toEqual([]);
});

test('nobody taps: nothing more is sent. The link still works later on, until the address is deleted', async ({ page }) => {
  await asked(); await sunday(0); await sunday(1); expect(await sunday(2)).toBeNull();
  const link = linkIn('Yes, keep them coming', w.mails[2]); await later(null, '2027-01-14T09:00:00Z'); await device(page); await page.goto(link); await says(page, '#mnH', 'Sunday emails are on');
  await later(page, '2027-01-17T17:00:10Z'); expect(await w.sunday()).toEqual({ sent: 1, failed: 0 });
  // stopped since: the link has run out, so it says so, and the box to ask again is right there
  await page.goto(linkIn('Stop these emails')); await page.click('#mnGo'); await says(page, '#mnH', 'Done. No more emails.');
  await page.goto('/?src=ad'); await expect(page.locator('#backBox')).toBeVisible(); await expect(page.locator('#mailCard')).toBeHidden();                 // and coming back doesn't ask somebody who stopped them
  await page.goto(link); await says(page, '#mnMsg', 'That link has run out. Email yourself your week again to get a new one.'); await expect(page.locator('#mnGo')).toBeHidden();
  const box = await page.locator('#mailCard').boundingBox(), note = await page.locator('#mailNote').boundingBox(); expect(box.y - note.y - note.height).toBeLessThan(30);
  await page.fill('#mcIn', 'sam@example.com'); await page.click('#mcGo'); await says(page, '#mcH', 'You’re set for Sundays'); expect((await w.rows())[0].sunday_on).not.toBeNull();
});

test('no signal when they tap “keep them coming”: it says so and they can try again', async ({ page }) => {
  await asked(); await sunday(0); await sunday(1); await device(page); await page.route('**/week-mail', (r) => r.abort('failed'));
  await page.goto(linkIn('Yes, keep them coming')); await says(page, '#mnH', 'Keep the Sunday emails coming?'); await says(page, '#mnMsg', 'That didn’t send. Try again in a minute.'); await says(page, '#mnGo', 'Yes, keep them coming');
  await page.unroute('**/week-mail'); await page.click('#mnGo'); await says(page, '#mnH', 'Sunday emails are on');
});

test('all of it reads in Welsh', async ({ page }) => {
  await device(page); const missed = []; await page.exposeFunction('__miss', (m) => { missed.push(m); });
  await page.addInitScript(() => { localStorage.setItem('ll-lang-v1', 'cy'); window.__cyMiss = (kind, key, view) => window.__miss(`${view} | ${kind} | ${key}`); });
  await plan(page); await says(page, '#mcH', 'Mynnwch eich wythnos bob dydd Sul'); await says(page, '#mcGo', 'E-bostiwch fi bob dydd Sul'); await says(page, '#mcOne', 'Dim ond y tro hwn');
  await page.fill('#mcIn', 'ela@example.com'); await page.press('#mcIn', 'Enter'); await says(page, '#mcMsg', 'Bob dydd Sul, neu’r tro hwn yn unig?'); await page.click('#mcGo'); await says(page, '#mcH', 'Mae popeth yn barod ar gyfer dydd Sul');
  await says(page, '#mcTxt', 'Mae’r wythnos hon yn eich mewnflwch nawr, a daw’r un nesaf ddydd Sul 27 Rhagfyr. Os nad yw yno ymhen ychydig funudau, edrychwch yn eich ffolder sothach.');
  await sunday(0); await sunday(1, page); await page.goto(linkIn('Ydw, daliwch i’w hanfon')); await says(page, '#mnH', 'Mae e-byst dydd Sul ymlaen'); await says(page, '#mnTxt', 'Bydd yr un nesaf yn dod nos Sul. Mae dolen ym mhob e-bost i’w stopio.');
  await page.route('**/week-mail', (r) => r.abort('failed')); await page.goto(linkIn('Ydw, daliwch i’w hanfon')); await says(page, '#mnH', 'Eisiau dal i gael e-byst dydd Sul?'); await says(page, '#mnGo', 'Ydw, daliwch i’w hanfon');
  expect(missed).toEqual([]);
});
