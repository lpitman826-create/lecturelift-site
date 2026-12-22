// v141: Import my timetable. A proper button, a calendar file (or Google's .zip of them), and a link that is checked again each day.
// The link part runs the real function (supabase/functions/timetable) against a pretend uni. Nothing here touches a real one.
const { test, expect } = require('@playwright/test');
const { deflateRawSync } = require('zlib');
const { mockAccounts, samsWeek, signOut, watchErrors, noSidewaysScroll } = require('./helpers');

const realFetch = globalThis.fetch, realNow = Date.now, SITE = 'https://lecturelift.co.uk', KEY = 'lecturelift-timetable-v1';
const LINK = 'https://timetable.uni.ac.uk/ical/abc.ics', WED = '2026-12-02T11:20:00', NOW = Date.parse(WED + 'Z');

// ---------- calendars ----------
const event = (day, from, to, more = []) => ['BEGIN:VEVENT', `UID:${day}-${from}@timetable.uni.ac.uk`, `DTSTART;TZID=Europe/London:${day}T${from}00`, `DTEND;TZID=Europe/London:${day}T${to}00`, 'SUMMARY:Marketing with Dr Rees', 'LOCATION:Room O2.15', ...more, 'END:VEVENT'];
const weekly = (day, from, to, more = []) => event(day, from, to, ['RRULE:FREQ=WEEKLY;COUNT=20', ...more]);
const calendar = (...events) => ['BEGIN:VCALENDAR', 'VERSION:2.0', ...events.flat(), 'END:VCALENDAR', ''].join('\r\n');
// The same week every week from 28 September: Mon 9-11 and 14-15, Tue 10-12, Fri 10-11.
const TERM = [weekly('20260928', '0900', '1100'), weekly('20260928', '1400', '1500'), weekly('20260929', '1000', '1200'), weekly('20261002', '1000', '1100')];
const WEEK = { Mon: '9:00–11:00, 14:00–15:00', Tue: '10:00–12:00', Fri: '10:00–11:00' };

// ---------- the function ----------
let handler;
// uni(url) says what a site answers with. Returns what the function said, and the addresses it opened.
async function call(link, uni, { now = NOW, origin = SITE, names = {}, from = '', body, method = 'POST' } = {}) {
  const opened = [];
  globalThis.Deno = { serve: (f) => { handler = f; }, resolveDns: async (host, type) => (type === 'A' ? names[host] || ['93.184.216.34'] : []) };
  require('../../supabase/functions/timetable/index.ts');
  globalThis.fetch = async (url, init) => { opened.push(String(url)); const a = await uni(String(url), init); return a instanceof Response ? a : new Response(a); };
  Date.now = () => now;
  try {
    const res = await handler(new Request('https://db.test/functions/v1/timetable', { method, headers: { origin, 'x-forwarded-for': from }, body: method === 'POST' ? body ?? JSON.stringify({ link }) : undefined }));
    const text = await res.text();
    return { status: res.status, headers: res.headers, opened, text, ...(text ? JSON.parse(text) : {}) };
  } finally { globalThis.fetch = realFetch; Date.now = realNow; }
}

test.describe('the function', () => {
  test.skip(({ colorScheme }) => colorScheme === 'dark', 'no pages here, so once is enough');

  test('sends back only the times', async () => {
    const secret = ['DESCRIPTION:Call me on 07700', ' 900123', 'ATTENDEE;CN=Sam Jones:mailto:sam@uni.ac.uk', 'BEGIN:VALARM', 'TRIGGER:-PT15M', 'DURATION:PT5M', 'DESCRIPTION:Sam', 'END:VALARM'];
    const r = await call(LINK, () => '\uFEFF' + calendar(
      weekly('20260928', '0900', '1100', ['EXDATE;TZID=Europe/London:20261005T090000,20261012T090000', ...secret]),
      event('20261207', '1300', '1400', ['STATUS:CANCELLED', 'RECURRENCE-ID:20261207T090000']),
      ['BEGIN:VEVENT', 'UID:day-off', 'DTSTART;VALUE=DATE:20261214', 'SUMMARY:Term ends', 'END:VEVENT'],
      event('20240205', '0900', '1000')));
    expect(r.status).toBe(200);
    expect(r.calendar.split('\n')).toEqual(['BEGIN:VCALENDAR',
      'BEGIN:VEVENT', 'UID:1', 'DTSTART:20260928T090000', 'DTEND:20260928T110000', 'RRULE:FREQ=WEEKLY;COUNT=20', 'EXDATE:20261005T090000,20261012T090000', 'END:VEVENT',
      'BEGIN:VEVENT', 'UID:2', 'DTSTART:20261207T130000', 'DTEND:20261207T140000', 'STATUS:CANCELLED', 'RECURRENCE-ID:20261207T090000', 'END:VEVENT', 'END:VCALENDAR']);
    expect(Object.keys(JSON.parse(r.text))).toEqual(['calendar']);
  });

  test('opens public https links only, and checks every redirect as well', async () => {
    const ok = () => calendar(...TERM);
    for (const [link, opens] of [['webcal://timetable.uni.ac.uk/a.ics', 'https://timetable.uni.ac.uk/a.ics'], ['http://timetable.uni.ac.uk/a.ics#x', 'https://timetable.uni.ac.uk/a.ics']]) {
      const r = await call(link, ok); expect(r.status).toBe(200); expect(r.opened).toEqual([opens]);
    }
    for (const link of ['https://127.0.0.1/a', 'https://2130706433/a', 'https://[::1]/a', 'https://localhost/a', 'https://printer.local/a', 'https://db.internal/a', 'https://uni.ac.uk:8443/a', 'https://me:pw@uni.ac.uk/a', 'https://iyztarsybpxyaqwicyni.supabase.co/rest/v1/x', 'file:///etc/passwd', 'ftp://uni.ac.uk/a', 'hello', '']) {
      const r = await call(link, ok); expect([link, r.status, r.error, r.opened]).toEqual([link, 422, 'link', []]);
    }
    // a public name that points at a private address
    for (const ip of ['10.1.2.3', '127.0.0.1', '169.254.169.254', '172.20.0.1', '192.168.1.1', '100.64.0.1', '0.0.0.0', '::1', 'fd00::1', 'fe80::1', '::ffff:10.0.0.1']) {
      const r = await call('https://sneaky.uni.ac.uk/a', ok, { names: { 'sneaky.uni.ac.uk': [ip] } }); expect([ip, r.error, r.opened]).toEqual([ip, 'link', []]);
    }
    const to = (location) => new Response(null, { status: 302, headers: { location } });
    const moved = await call(LINK, (u) => (u === LINK ? to('/new/abc.ics') : ok())); expect(moved.opened).toEqual([LINK, 'https://timetable.uni.ac.uk/new/abc.ics']); expect(moved.status).toBe(200);
    const inside = await call(LINK, (u) => (u === LINK ? to('http://169.254.169.254/latest/meta-data') : ok())); expect(inside.error).toBe('link'); expect(inside.opened).toEqual([LINK]);
    const loop = await call(LINK, () => to(LINK)); expect(loop.error).toBe('failed'); expect(loop.opened).toHaveLength(5);
  });

  test('says why a link did not work', async () => {
    for (const status of [401, 403, 404, 410]) expect((await call(LINK, () => new Response('no', { status }))).error).toBe('denied');
    expect((await call(LINK, () => new Response('oops', { status: 500 }))).error).toBe('failed');
    expect((await call(LINK, () => { throw new TypeError('no such host'); })).error).toBe('failed');
    expect((await call(LINK, () => '<!doctype html><title>Log in</title>')).error).toBe('page');
    // a login page of any size stops after the first piece, and a huge calendar at 5 MB
    let sent = 0;
    const endless = (first) => () => { sent = 0; return new Response(new ReadableStream({ pull(c) { c.enqueue(Buffer.from(sent++ ? 'X'.repeat(1 << 18) : first.padEnd(1 << 18))); } })); };
    expect((await call(LINK, endless('<html>'))).error).toBe('page'); expect(sent).toBeLessThan(4);
    expect((await call(LINK, endless('BEGIN:VCALENDAR\n'))).error).toBe('big'); expect(sent).toBeLessThan(26);
    // one that never answers
    const wait = globalThis.setTimeout; globalThis.setTimeout = (f, ms, ...a) => wait(f, ms === 8000 ? 30 : ms, ...a);
    let stopped = false;
    const r = await call(LINK, (u, init) => new Promise((_, no) => init.signal.addEventListener('abort', () => { stopped = true; no(new Error('stopped')); })));
    globalThis.setTimeout = wait;
    expect(r.error).toBe('slow'); expect(stopped).toBe(true);
  });

  test('answers our own site only, not too often, and writes nothing down', async () => {
    const said = []; const log = {}; for (const k of ['log', 'info', 'warn', 'error']) { log[k] = console[k]; console[k] = (...a) => said.push(a.join(' ')); }
    const ok = () => calendar(...TERM), out = {};
    out.other = await call(LINK, ok, { origin: 'https://example.org' });
    out.options = await call(LINK, ok, { method: 'OPTIONS' });
    out.get = await call(LINK, ok, { method: 'GET' });
    out.odd = await call(LINK, ok, { body: 'link=x' });
    out.long = await call(LINK, ok, { body: JSON.stringify({ link: LINK + 'x'.repeat(6000) }) });
    for (let i = 0; i < 120; i++) out.last = await call(LINK, ok, { from: '9.9.9.9' });
    out.more = await call(LINK, ok, { from: '9.9.9.9, 1.1.1.1' });
    out.friend = await call(LINK, ok, { from: '8.8.8.8' });
    out.later = await call(LINK, ok, { from: '9.9.9.9', now: NOW + 11 * 60000 });
    Object.assign(console, log);
    expect([out.other.status, out.other.opened]).toEqual([403, []]);
    expect([out.options.status, out.options.headers.get('access-control-allow-origin')]).toEqual([204, SITE]);
    expect(out.get.status).toBe(403);
    expect([out.odd.error, out.long.error]).toEqual(['link', 'link']);
    expect([out.last.status, out.more.status, out.more.error, out.friend.status, out.later.status]).toEqual([200, 429, 'busy', 200, 200]);
    expect(said).toEqual([]);
  });
});

// ---------- the page ----------
const box = (page) => page.locator('#impBox');
const file = (page, content, name = 'timetable.ics') => page.setInputFiles('#impFile', { name, mimeType: 'application/octet-stream', buffer: Buffer.from(content) });
const added = (page) => page.locator('#impDays li').evaluateAll((l) => Object.fromEntries(l.map((x) => [x.children[0].textContent, x.children[1].textContent])));
// The hours marked as lectures in the plan itself, in the same words.
const lectures = (page) => page.evaluate(() => Object.fromEntries(window.LL.exportData().main.lect.map((r, d) => {
  const t = []; for (let i = 0, j; i < r.length; i = j + 1) { j = i; if (r[i] !== 1) continue; while (r[j + 1] === 1) j++; t.push(`${6 + i}:00–${7 + j}:00`); }
  return [window.LL.days[d], t.join(', ')];
}).filter((x) => x[1])));
const tap = (page, day, hour) => page.locator(`#grid [aria-label^="${day} ${hour}:00: "]`).click();

async function guest(page, context, when = WED) {
  const errors = watchErrors(page);
  await mockAccounts(context, {});
  await page.clock.install({ time: new Date(when) });
  await page.addInitScript(() => localStorage.setItem('ll-start-v1', '1'));
  return errors;
}
// The real function, run here, with a stand-in for the uni behind it. uni.says(url) is what the uni answers.
async function withLink(page, context, uni) {
  uni.posts = [];
  await context.route('**/functions/v1/timetable', async (route) => {
    const req = route.request(); uni.posts.push({ body: req.postData(), headers: req.headers() });
    if (uni.offline) return route.abort();
    const r = await call('', (u) => uni.says(u), { body: req.postData(), now: await page.evaluate(() => Date.now()) });
    return route.fulfill({ status: r.status, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body: r.text });
  });
  return uni;
}
async function link(page, address = LINK) { await page.click('#impOpen'); await page.fill('#ttUrl', address); await page.click('#ttGo'); }
const stored = (page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k)), KEY);
// Opens the page again. Anything it asks the function has reached us by the time this ends.
async function reopen(page) { await page.reload(); await page.clock.runFor(3500); await page.evaluate(() => fetch('/robots.txt').then((r) => r.text())); }
// Opens the page again on another day, and waits for the daily check to finish.
async function onDay(page, day) {
  await page.clock.setSystemTime(new Date(day + 'T08:30:00')); await reopen(page);
  await expect.poll(async () => { const t = await stored(page); return t.ok === day || t.bad === day; }).toBe(true);
}

test('one clear button at the top of the week, on the quick start and on Today', async ({ page, context }) => {
  const errors = await guest(page, context);
  await page.goto('/#home');
  const btn = page.getByRole('button', { name: 'Import my timetable' });
  await expect(btn).toBeVisible(); await expect(box(page)).toBeHidden();
  expect((await btn.boundingBox()).height).toBeGreaterThanOrEqual(44);
  expect((await btn.boundingBox()).y).toBeLessThan((await page.locator('#grid').boundingBox()).y);
  await btn.click();
  await expect(btn).toHaveAttribute('aria-expanded', 'true'); await expect(page.getByText('Choose a calendar file', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Paste your timetable link')).toBeVisible();   // a link first, or a file (v142)
  await page.click('#impHelp summary'); await expect(page.locator('#impHelp')).toContainText('Outlook in a browser: open Settings');
  await btn.click(); await expect(box(page)).toBeHidden();
  // a new visitor can go straight to it from the quick start
  await page.evaluate(() => { document.getElementById('startBar').hidden = false; });
  await page.getByRole('button', { name: 'Import it instead' }).click(); await page.clock.runFor(400);
  await expect(box(page)).toBeVisible(); await expect(btn).toBeFocused(); await expect(btn).toBeInViewport();
  await file(page, calendar(...TERM));
  await expect(page.locator('#impTxt')).toBeInViewport(); await expect(page.locator('#startBar')).toBeHidden();
  expect(errors).toEqual([]);
});

test('with timetable.link switched off, only files are offered and nothing mentions a link', async ({ page, context }) => {
  await guest(page, context);
  await page.addInitScript(() => { let c; Object.defineProperty(window, 'LL_CONFIG', { configurable: true, get: () => c, set: (x) => { x.timetable.link = false; c = x; } }); });
  await page.goto('/#home'); await page.click('#impOpen'); await page.click('#impHelp summary');
  await expect(page.getByText('Choose a calendar file', { exact: true })).toBeVisible(); await expect(page.locator('#ttForm')).toBeHidden();
  for (const view of ['home', 'privacy', 'faq']) { await page.evaluate((v) => { location.hash = '#' + v; }, view); await expect(page.locator('#view-' + view)).toBeVisible(); await expect(page.locator('.tt-only').filter({ visible: true })).toHaveCount(0); }
});

test('a calendar file fills in this week’s lectures, and can be undone', async ({ page, context }) => {
  const errors = await guest(page, context);
  await page.goto('/#home'); await page.evaluate(() => window.LL.blank());
  await page.click('[data-mode="week"]'); await page.click('[data-mark="3"]'); await tap(page, 'Wed', 14); await page.click('[data-mark="2"]'); await tap(page, 'Fri', 10);   // a match, and something else on at the time of a lecture
  await page.click('#impOpen');
  await file(page, calendar(...TERM,
    weekly('20261001', '1300', '1400', ['EXDATE;TZID=Europe/London:20261203T130000']),                         // called off this week
    weekly('20261001', '1600', '1700'), event('20261203', '1700', '1800', ['RECURRENCE-ID;TZID=Europe/London:20261203T160000']).map((l) => l.replace('UID:20261203-1700', 'UID:20261001-1600')),   // moved an hour later, this week only
    event('20261202', '0900', '1000', ['STATUS:CANCELLED']),
    ['BEGIN:VEVENT', 'UID:nine', 'DTSTART:20261203T090000Z', 'DURATION:PT1H', 'BEGIN:VALARM', 'TRIGGER:-PT15M', 'DURATION:PT9H', 'END:VALARM', 'END:VEVENT'],
    ['BEGIN:VEVENT', 'UID:hand-in', 'DTSTART;VALUE=DATE:20261202', 'SUMMARY:Essay due', 'END:VEVENT']));
  await expect(page.locator('#impTxt')).toHaveText('6 lectures added, from the week of 30 Nov.');
  expect(await added(page)).toEqual({ ...WEEK, Thu: '9:00–10:00, 17:00–18:00' });
  expect(await lectures(page)).toEqual({ Mon: WEEK.Mon, Tue: WEEK.Tue, Thu: '9:00–10:00, 17:00–18:00' });   // what was already there on Friday stays
  expect(await page.evaluate(() => { const l = window.LL.exportData().main.lect; return [l[2][8], l[4][4]]; })).toEqual([3, 2]);
  await expect(page.locator('#toastMsg')).toHaveText('Lectures added.');
  await page.click('#toastBtn'); await expect(page.locator('#impMsg')).toHaveText('Import undone.');
  expect(await lectures(page)).toEqual({});
  // the plan is there on the next visit
  await file(page, calendar(...TERM)); await page.getByRole('button', { name: 'See my week' }).click();
  await expect(box(page)).toBeHidden(); await expect(page.locator('.viewbar')).toBeInViewport();
  await page.reload(); expect(await lectures(page)).toEqual({ Mon: WEEK.Mon, Tue: WEEK.Tue });
  expect(errors).toEqual([]);
});

test('files that can’t be used say why', async ({ page, context }) => {
  await guest(page, context); await page.goto('/#home'); const before = await lectures(page);
  await page.click('#impOpen');
  for (const [content, name, says] of [['Dear Sam', 'letter.txt', /does not look like a calendar file/], [calendar(), 'empty.ics', /could not find any timed events/],
    [calendar(event('20190204', '0900', '1000')), 'old.ics', /could not find any timed events/], ['PK\x03\x04 not really', 'broken.zip', /Open it first, then choose the \.ics file/], ['x'.repeat(5 * 1024 * 1024 + 1), 'big.ics', /too big/]]) {
    await file(page, content, name); await expect(page.locator('#impMsg')).toHaveText(says); await expect(page.locator('#impMsg')).toBeInViewport();
  }
  expect(await lectures(page)).toEqual(before);
});

// A .zip the way Google Calendar makes one.
function zip(files) {
  const parts = [], list = []; let at = 0;
  for (const [name, text, stored] of files) {
    const n = Buffer.from(name), raw = Buffer.from(text), data = stored ? raw : deflateRawSync(raw), local = Buffer.alloc(30), entry = Buffer.alloc(46);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(stored ? 0 : 8, 8); local.writeUInt32LE(data.length, 18); local.writeUInt32LE(raw.length, 22); local.writeUInt16LE(n.length, 26);
    entry.writeUInt32LE(0x02014b50, 0); entry.writeUInt16LE(stored ? 0 : 8, 10); entry.writeUInt32LE(data.length, 20); entry.writeUInt32LE(raw.length, 24); entry.writeUInt16LE(n.length, 28); entry.writeUInt32LE(at, 42);
    parts.push(local, n, data); list.push(entry, n); at += 30 + n.length + data.length;
  }
  const dir = Buffer.concat(list), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, dir, end]);
}
test('Google’s .zip works, and asks which calendar when there are two', async ({ page, context }) => {
  const errors = await guest(page, context); await page.goto('/#home'); await page.click('#impOpen');
  const uni = calendar(...TERM), shifts = calendar(weekly('20261003', '1200', '1800'));
  await file(page, zip([['readme.txt', 'hi'], ['sam@example.com.ics', uni], ['Birthdays_x1@group.calendar.google.com.ics', calendar()]]), 'export.zip');   // only one of them has anything in it
  await expect(page.locator('#impTxt')).toHaveText('4 lectures added, from the week of 30 Nov.');
  await page.click('#impOpen'); await page.click('#impOpen');
  await file(page, zip([['Shifts_ab12@group.calendar.google.com.ics', shifts], ['sam@example.com.ics', uni.replace('VERSION:2.0', 'VERSION:2.0\r\nX-WR-CALNAME:Uni\\, year 2'), true]]), 'export.zip');
  await expect(page.locator('#impWhich')).toContainText('Which calendar has your lectures?'); await expect(page.locator('#impCals button')).toHaveText(['Shifts', 'Uni, year 2']);
  await page.getByRole('button', { name: 'Uni, year 2' }).click();
  expect(await added(page)).toEqual(WEEK);
  expect(errors).toEqual([]);
});

test('a pasted link fills in the lectures, and the times are all that comes back', async ({ page, context }) => {
  const errors = await guest(page, context), uni = await withLink(page, context, { says: () => calendar(...TERM) }), answers = [];
  page.on('response', async (r) => { if (r.url().includes('functions/v1/timetable')) answers.push(await r.text()); });
  await page.goto('/#home'); await link(page, 'not a link'); await expect(page.locator('#impMsg')).toHaveText(/doesn’t look like a timetable link/); expect(uni.posts).toEqual([]);
  await page.fill('#ttUrl', '  webcal://timetable.uni.ac.uk/ical/abc.ics '); await page.click('#ttGo');
  await expect(page.locator('#impTxt')).toHaveText('4 lectures added, from the week of 30 Nov.'); expect(await lectures(page)).toEqual(WEEK);
  expect(uni.posts.map((p) => p.body)).toEqual([JSON.stringify({ link: LINK })]); expect(uni.posts[0].headers.authorization).toBeUndefined();
  expect(answers.join()).not.toMatch(/Marketing|Rees|O2\.15|uni\.ac\.uk/);
  await page.click('#impDone'); await expect(page.locator('#impOpen')).toHaveText('Timetable linked');
  await page.click('#impOpen'); await expect(page.locator('#ttWhen')).toHaveText('Your timetable is linked. Checked today.'); await expect(page.locator('#impPickFile')).toBeHidden();
  // the same day: nothing is asked again unless you tap
  await reopen(page); expect(uni.posts).toHaveLength(1);
  await page.click('#impOpen'); await page.click('#ttNow'); await expect(page.locator('#impMsg')).toHaveText('Nothing has changed.'); expect(uni.posts).toHaveLength(2);
  // a backup code never holds the link
  expect(JSON.stringify(await page.evaluate(() => window.LL.exportData()))).not.toContain('timetable.uni');
  await page.click('#ttOff'); await expect(page.locator('#impMsg')).toHaveText('Link removed. Your lectures stay as they are.');
  expect(await lectures(page)).toEqual(WEEK); expect(await stored(page)).toBeNull();
  // Outlook shows a web page link beside the calendar one
  await page.fill('#ttUrl', 'https://outlook.office365.com/owa/calendar/a1/b2/calendar.html'); await page.click('#ttGo'); await expect(page.locator('#impOut')).toBeVisible();
  expect(uni.posts.pop().body).toContain('/a1/b2/calendar.ics');
  expect(errors).toEqual([]);
});

test('next day the changes come in, what you changed yourself stays, and you can undo it', async ({ page, context }) => {
  const errors = await guest(page, context), uni = await withLink(page, context, { says: () => calendar(...TERM) });
  await page.goto('/#home'); await link(page); await page.click('#impDone');
  await tap(page, 'Fri', 10); await tap(page, 'Wed', 9);                                              // never goes to Friday's, and adds one of their own
  expect(await lectures(page)).toEqual({ Mon: WEEK.Mon, Tue: WEEK.Tue, Wed: '9:00–10:00' });
  await onDay(page, '2026-12-03'); expect(uni.posts).toHaveLength(2);
  expect(await lectures(page)).toEqual({ Mon: WEEK.Mon, Tue: WEEK.Tue, Wed: '9:00–10:00' }); await expect(page.locator('#toast')).toBeHidden();   // nothing changed, so nothing is said
  uni.says = () => calendar(TERM[0], TERM[2], TERM[3], weekly('20260928', '1500', '1700'));                 // Monday's 14:00 is now 15:00 to 17:00
  await onDay(page, '2026-12-07');
  expect(await lectures(page)).toEqual({ Mon: '9:00–11:00, 15:00–17:00', Tue: WEEK.Tue, Wed: '9:00–10:00' });
  await expect(page.locator('#toastMsg')).toHaveText('Your timetable has changed, so your lectures have too.');
  await page.click('#toastBtn'); expect(await lectures(page)).toEqual({ Mon: WEEK.Mon, Tue: WEEK.Tue, Wed: '9:00–10:00' });
  await onDay(page, '2026-12-08'); expect((await lectures(page)).Mon).toBe(WEEK.Mon);                     // undone stays undone
  // a page left open past midnight checks too
  const asked = uni.posts.length; uni.says = () => calendar(TERM[0], TERM[2], TERM[3]);
  await page.clock.runFor(1000); await page.clock.setSystemTime(new Date('2026-12-09T08:00:00')); await page.clock.runFor(65000); await page.clock.runFor(3500);
  await expect.poll(() => uni.posts.length).toBe(asked + 1);
  expect(errors).toEqual([]);
});

test('Today shows the change as well', async ({ page, context }) => {
  await samsWeek(page, context, { squad: false }); const uni = await withLink(page, context, { says: () => calendar(...TERM) });
  await page.goto('/#home'); await link(page); await expect(page.locator('#impOut')).toBeVisible();
  uni.says = () => calendar(...TERM, weekly('20261001', '0900', '1000'));
  await page.evaluate(() => { location.hash = '#app'; }); await onDay(page, '2026-12-03');
  await expect(page.locator('#appDayList')).toContainText('Lecture until 10:00');
  // signing out takes the link off this device
  await signOut(page); await expect.poll(() => stored(page).catch(() => 'the page is reloading')).toBeNull();
});

test('holidays, and a timetable that isn’t out yet', async ({ page, context }) => {
  const terms = calendar(event('20261207', '0900', '1100'), event('20261208', '1000', '1200'), event('20270118', '1300', '1500'), event('20270119', '0900', '1000'), event('20270125', '0900', '1000'), event('20270126', '0900', '1000'));
  await guest(page, context, '2026-12-22T19:00:00'); const uni = await withLink(page, context, { says: () => calendar() });
  await page.goto('/#home'); await page.evaluate(() => window.LL.blank()); await link(page);
  await expect(page.locator('#impMsg')).toHaveText('There are no lectures in it yet. They’ll go in here when your uni adds them.'); expect(await lectures(page)).toEqual({});
  uni.says = () => terms;
  await onDay(page, '2026-12-23'); expect(await lectures(page)).toEqual({ Mon: '13:00–15:00', Tue: '9:00–10:00' });       // the first week back
  for (const day of ['2026-12-28', '2027-01-04', '2027-01-11', '2027-01-18']) { await onDay(page, day); expect(await lectures(page)).toEqual({ Mon: '13:00–15:00', Tue: '9:00–10:00' }); }
  await onDay(page, '2027-01-25'); expect(await lectures(page)).toEqual({ Mon: '9:00–10:00', Tue: '9:00–10:00' });
  await onDay(page, '2027-02-01'); expect(await lectures(page)).toEqual({ Mon: '9:00–10:00', Tue: '9:00–10:00' });                    // nothing on that week, so the plan is left alone
  expect(uni.posts).toHaveLength(8);
});

test('a link that stops working is mentioned, and the lectures stay', async ({ page, context }) => {
  await guest(page, context); const uni = await withLink(page, context, { says: () => calendar(...TERM) });
  await page.goto('/#home'); await link(page); await expect(page.locator('#impOut')).toBeVisible();
  uni.offline = true; await page.clock.setSystemTime(new Date('2026-12-03T08:30:00')); await reopen(page); expect(uni.posts).toHaveLength(2);
  expect((await stored(page)).ok).toBe('2026-12-02'); await expect(page.locator('#impOpen')).toHaveText('Timetable linked');              // no signal: tried again later, nothing said
  uni.offline = false; uni.says = () => new Response('gone', { status: 404 }); await onDay(page, '2026-12-04');
  await expect(page.locator('#impOpen')).toHaveText('Check your timetable link'); expect(await lectures(page)).toEqual(WEEK);
  await page.click('#impOpen'); await expect(page.locator('#ttWhen')).toHaveText('Your link didn’t open on 4 Dec. Your lectures are as you left them.'); await expect(page.locator('#ttHow')).toContainText('remove this one and paste the new one');
  const n = uni.posts.length; await reopen(page); expect(uni.posts).toHaveLength(n);                                                     // once a day is enough
  uni.says = () => calendar(...TERM); await onDay(page, '2026-12-05'); await expect(page.locator('#impOpen')).toHaveText('Timetable linked');
  // cleared by hand: Check now puts them back
  await page.click('#clr'); await page.click('#impOpen'); await page.click('#ttNow'); await expect(page.locator('#impMsg')).toHaveText('Your lectures have changed.'); expect(await lectures(page)).toEqual(WEEK);
});

test('it fits a small phone with extra large text, in Welsh too', async ({ page, context }) => {
  const errors = await guest(page, context); await withLink(page, context, { says: () => calendar(...TERM) });
  await page.setViewportSize({ width: 320, height: 640 });
  await page.addInitScript(() => { localStorage.setItem('ll-lang-v1', 'cy'); localStorage.setItem('ll-textsize-v1', 'xl'); window.__misses = []; window.__cyMiss = (kind, key, view) => window.__misses.push(view + ' | ' + kind + ' | ' + key); });
  await page.goto('/#home'); await page.click('#impOpen'); await page.click('#impHelp summary');
  await expect(page.locator('#impLab')).toHaveText('Mewnforio fy amserlen'); await noSidewaysScroll(page);
  await page.fill('#ttUrl', LINK); await page.click('#ttGo'); await expect(page.locator('#impTxt')).toHaveText('Ychwanegwyd 4 darlith, o’r wythnos sy’n dechrau 30 Tach.'); await noSidewaysScroll(page);
  await page.click('#impDone'); await page.click('#impOpen'); await expect(page.locator('#ttWhen')).toHaveText('Mae eich amserlen wedi’i chysylltu. Gwiriwyd heddiw.'); await noSidewaysScroll(page);
  expect(await box(page).evaluate((e) => [...e.querySelectorAll('*')].filter((x) => x.getClientRects().length && x.getBoundingClientRect().right > e.getBoundingClientRect().right + 1).map((x) => x.className || x.tagName))).toEqual([]);
  expect(await page.evaluate(() => window.__misses)).toEqual([]);
  expect(errors).toEqual([]);
});
