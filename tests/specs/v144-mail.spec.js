// v144: "Email my week". Someone with no account sends themselves the plan they just made, and can ask for the week ahead on Sundays.
// Runs the real function (supabase/functions/week-mail) and the real database script (tools/supabase-v144.sql) in a pretend world: see week-mail.js.
// The page's side of it is in v144-inbox.spec.js.
const { test, expect } = require('@playwright/test');
const { readFileSync } = require('fs');
const { join } = require('path');
const { world, pack, SITE, FN } = require('./week-mail');

// Lectures Mon, Wed and Thu mornings, and where the planner puts the sessions.
const PLAN = pack({ lectures: { 0: [9, 10, 11], 2: [9, 10, 11], 3: [9, 10, 11] } });
const ITEMS = [[0, 6, 0, 'Upper body', 45], [1, 4, 1, 'Easy run', 30], [2, 6, 0, 'Lower body', 45], [3, 6, 1, 'Intervals', 30], [4, 5, 0, 'Full body', 45]];
const week = (o = {}) => ({ do: 'send', to: 'sam@example.com', plan: PLAN, lang: 'en', items: ITEMS, ...o });
const html = readFileSync(join(__dirname, '../../index.html'), 'utf8');
const day = (d) => d && d.toISOString().slice(0, 10);
let w;
test.beforeAll(async () => { w = await world(); });
test.beforeEach(async () => { await w.reset(); });
test.afterAll(async () => { await w.close(); });

test.skip(({ colorScheme }) => colorScheme === 'dark', 'no pages here, so once is enough');

test.describe('the function', () => {
  const keyOf = async (to = 'sam@example.com') => (await w.rows(`select key from public.week_mail where email = '${to}'`))[0].key;
  // Sam, with Sunday emails on.
  const subscribe = async (to = 'sam@example.com', o = {}) => { await w.ask(week({ to })); const key = await keyOf(to); expect((await w.ask(week({ do: 'sunday', key, ...o }))).ok).toBe(true); w.mails.length = 0; return key; };

  test('sends the week, a calendar file and a link that carries the plan', async () => {
    const r = await w.ask(week({ to: ' Sam@Example.com ' }));
    expect([r.status, r.ok]).toEqual([200, true]);
    expect(w.mails).toHaveLength(1);
    const m = w.mails[0], key = await keyOf();
    expect([m.from, m.to, m.reply_to, m.subject]).toEqual(['LectureLift <hello@lecturelift.co.uk>', 'sam@example.com', 'hello@lecturelift.co.uk', 'Your week: 3 gym sessions and 2 runs']);
    expect(m.text).toContain('- Wed 23 December, 12:00: Lower body, 45 min\n- Thu 24 December, 12:00: Intervals, 30 min\n- Fri 25 December, 11:00: Full body, 45 min\n- Mon 28 December, 12:00: Upper body, 45 min\n- Tue 29 December, 10:00: Easy run, 30 min');
    expect(m.text).toContain(`${SITE}/?src=week&week=${PLAN}&mail=${key}&on=2026-12-23\n`);
    expect(m.html).toContain(`href="${SITE}/?src=week&amp;week=${PLAN}&amp;mail=${key}&amp;ask=sunday&amp;on=2026-12-23"`);
    expect(m.html).toContain('First up: today 12:00, Lower body');
    expect((m.html.match(/bgcolor="#3d5ce0"/g) || []).length).toBe(3);
    expect((m.html.match(/bgcolor="#f08a3c"/g) || []).length).toBe(2);
    expect((m.html.match(/bgcolor="#c1c5cf"/g) || []).length).toBe(9);
    // the key only goes to the inbox, never back to the page that asked
    expect(JSON.stringify(r)).not.toContain(key);
    expect(m.bcc).toBeUndefined(); expect(m.cc).toBeUndefined();
    // until they ask for Sundays, all we keep is the address
    const [row] = await w.rows();
    expect([row.email, day(row.sent_on), row.sent_n, row.plan, row.items, row.sunday_on]).toEqual(['sam@example.com', '2026-12-23', 1, null, null, null]);
    expect(w.log).toEqual([]);

    const file = m.attachments[0], ics = Buffer.from(file.content, 'base64').toString();
    expect(file.filename).toBe('my-week.ics');
    expect(ics.split('\r\n').slice(0, 13)).toEqual(['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//LectureLift//Week//EN', 'CALSCALE:GREGORIAN', 'BEGIN:VEVENT', 'UID:ll-2026-12-23-6-g@lecturelift.co.uk', 'DTSTAMP:20261223T102000Z', 'DTSTART:20261223T120000', 'DTEND:20261223T124500', 'SUMMARY:LectureLift: Lower body', 'DESCRIPTION:Planned with LectureLift. https://lecturelift.co.uk', 'END:VEVENT', 'BEGIN:VEVENT']);
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(5);
    expect(ics).not.toContain('VALARM');
  });

  test('a session that has started today goes to next week, in winter and in summer time', async () => {
    const first = async (at) => { await w.reset(at); await w.ask(week()); return w.mails[0].text.match(/DAYS\n\n- (.+?):/)[1] + ' ' + w.mails[0].html.match(/First up: ([^,]+),/)[1]; };
    expect(await first('2026-12-23T11:59:00Z')).toBe('Wed 23 December, 12 today 12:00');
    expect(await first('2026-12-23T12:00:00Z')).toBe('Thu 24 December, 12 tomorrow 12:00');
    expect(await first('2027-06-02T10:59:00Z')).toBe('Wed 2 June, 12 today 12:00');       // 11:59 in the UK
    expect(await first('2027-06-02T11:00:00Z')).toBe('Thu 3 June, 12 tomorrow 12:00');
    expect(await first('2027-06-04T23:30:00Z')).toBe('Mon 7 June, 12 Mon 12:00');         // already Saturday in the UK
  });

  test('takes a proper address and a proper week, and never words from the page', async () => {
    for (const to of ['', 'sam', 'sam@', '@example.com', 'sam@example', 'a b@example.com', 'sam@example.com,joe@example.com', 'sam@example.com\nbcc: joe@example.com', '<sam@example.com>', 'sam@-example.com', 'x'.repeat(65) + '@example.com', 7, null, ['sam@example.com']]) {
      const r = await w.ask(week({ to })); expect([to, r.status, r.error]).toEqual([to, 422, 'email']);
    }
    for (const bad of [{ plan: '' }, { plan: PLAN + 'x' }, { plan: PLAN.replace('muscle', 'x"><b>') }, { plan: PLAN.replace('1.', '2.') }, { items: [] }, { items: null }, { items: [[7, 6, 0, 'Upper body', 45]] }, { items: [[0, 16, 0, 'Upper body', 45]] }, { items: [[0, 6, 0, 'Upper body', 9000]] }, { items: [[0, 6, 2, 'Upper body', 45]] }, { items: Array(29).fill(ITEMS[0]) }]) {
      const r = await w.ask(week(bad)); expect([JSON.stringify(bad).slice(0, 60), r.status, r.error]).toEqual([JSON.stringify(bad).slice(0, 60), 422, 'plan']);
    }
    for (const [body, o] of [[week(), { origin: 'https://evil.test' }], [week(), { origin: '' }], [null, { method: 'GET' }]]) expect((await w.ask(body, o)).status).toBe(403);
    for (const body of ['hello', '[]', '{}', '{"do":"drop"}', JSON.stringify(week({ to: 'x'.repeat(6000) }))]) expect((await w.ask(body)).error).toBe('failed');
    expect(w.mails).toEqual([]); expect(await w.rows()).toEqual([]);
    // a name that isn't ours becomes a plain one
    await w.ask(week({ items: [[0, 6, 0, 'Buy now at evil.test', 45], [1, 4, 1, 'constructor', 30], [2, 6, 0, { a: 1 }, 45]] }));
    expect(w.mails[0].text).toContain('12:00: Gym session, 45 min'); expect(w.mails[0].text).toContain('10:00: Run, 30 min');
    expect(w.mails[0].html + w.mails[0].text).not.toMatch(/evil|constructor|object/);
    const pre = await w.ask(null, { method: 'OPTIONS' });
    expect([pre.status, pre.headers.get('access-control-allow-origin')]).toEqual([204, SITE]);
  });

  test('knows the name of every session the planner can make without Plus, in both languages', async () => {
    const lists = html.slice(html.indexOf('var runSets={'), html.indexOf("var grid=document.getElementById('grid')")) + html.slice(html.indexOf('var sportSets={'), html.indexOf("var KEY='lecturelift-week-v3'"));
    const names = [...lists.matchAll(/'([A-Z][^']+)'/g)].map((m) => m[1]);
    expect(new Set(names).size).toBeGreaterThan(25);
    const known = Object.keys(w.fn.NAMES), cy = readFileSync(join(__dirname, '../../cy.js'), 'utf8');
    for (const n of [...names, 'Mobility and recovery', 'Easy recovery run']) expect(known, n).toContain(n);
    for (const n of known.filter((x) => x !== 'Run' && x !== 'Gym session')) expect(cy, n).toContain(JSON.stringify(n) + ':' + JSON.stringify(w.fn.NAMES[n]));   // the same Welsh as on the site
  });

  test('3 emails a day to one person and 70 in all, however fast they are asked for', async () => {
    const said = await Promise.all(['sam@example.com', 'sam@example.com', 'sam+a@example.com', 'SAM@example.com', 'sam+b@example.com'].map((to) => w.ask(week({ to }))));
    expect(said.map((r) => r.error || 'ok').sort()).toEqual(['often', 'often', 'ok', 'ok', 'ok']);
    expect(w.mails).toHaveLength(3);
    expect(await w.rows('select n from public.week_mail_days')).toEqual([{ n: 3 }]);
    w.now += 864e5; expect((await w.ask(week())).ok).toBe(true);                       // the next day is fine again
    await w.rows('update public.week_mail_days set n = 69'); w.mails.length = 0;
    const last = await Promise.all(['a', 'b', 'c'].map((x) => w.ask(week({ to: x + '@example.com' }))));
    expect(last.map((r) => r.error || 'ok').sort()).toEqual(['busy', 'busy', 'ok']);
    expect(last.map((r) => r.status).sort()).toEqual([200, 429, 429]);
    expect(await w.rows('select n from public.week_mail_days order by day desc limit 1')).toEqual([{ n: 70 }]);
    expect((await w.rows()).length).toBe(2);                                          // Sam and one more: nobody who wasn't emailed
  });

  test('one internet address can send 20 in ten minutes', async () => {
    for (let i = 0; i < 20; i++) expect((await w.ask(week({ to: `p${i}@example.com` }), { from: '203.0.113.9, 10.0.0.1' })).ok).toBe(true);
    expect((await w.ask(week({ to: 'p20@example.com' }), { from: '203.0.113.9' })).error).toBe('busy');
    expect((await w.ask(week({ to: 'p21@example.com' }), { from: '203.0.113.10' })).ok).toBe(true);
    w.now += 11 * 6e4; expect((await w.ask(week({ to: 'p22@example.com' }), { from: '203.0.113.9' })).ok).toBe(true);
  });

  test('says so when the email does not go, and keeps nothing', async () => {
    for (const [how, code] of [['down', 'failed'], ['full', 'busy'], ['refuses', 'email']]) {
      w.resend = how; expect((await w.ask(week())).error).toBe(code);
      expect(await w.rows()).toEqual([]); expect(await w.rows('select n from public.week_mail_days')).toEqual([{ n: 0 }]);
    }
    expect(w.log.join()).not.toContain('@');                                          // the log never has an address in it
    w.resend = 'slow'; expect((await w.ask(week())).ok).toBe(true);                     // too fast for Resend: it waits a second and tries again
    expect(w.mails).toHaveLength(1);
    w.resend = 'down'; expect((await w.ask(week())).error).toBe('failed');              // someone we have emailed before stays, with their count put back
    expect((await w.rows()).map((r) => r.sent_n)).toEqual([1]);
  });

  test('Sunday emails: only after a yes, once each Sunday, with the week as it is now', async () => {
    await w.ask(week()); const key = await keyOf();
    expect(await w.ask({ do: 'look', key })).toMatchObject({ ok: true, sunday: false });
    w.now = Date.parse('2026-12-27T17:00:10Z');
    expect(await w.sunday()).toBeNull();                                              // nobody said yes, so nothing even starts
    w.now = Date.parse('2026-12-24T09:00:00Z');
    expect(await w.ask(week({ do: 'sunday', key }))).toMatchObject({ ok: true, sunday: true });
    expect(await w.ask({ do: 'look', key })).toMatchObject({ ok: true, sunday: true, plan: PLAN });
    const other = pack({ lectures: { 0: [9] }, gym: [1], run: [2] });
    expect((await w.ask(week({ do: 'sunday', key, plan: other, items: [[1, 5, 0, 'Full body', 60], [2, 4, 1, 'Easy run', 20]] }))).ok).toBe(true);
    expect((await w.ask(week({ do: 'sunday', key, items: [] }))).error).toBe('plan');
    w.mails.length = 0; w.now = Date.parse('2026-12-26T17:00:10Z');
    expect(await w.sunday()).toEqual({ sent: 0, failed: 0 });                           // started by hand on a Saturday: nothing goes
    w.now = Date.parse('2026-12-27T17:00:10Z');
    expect(await w.sunday()).toEqual({ sent: 1, failed: 0 });
    const m = w.mails[0];
    expect(m.subject).toBe('Your week ahead: 1 gym session and 1 run');
    expect(m.text).toContain('Monday 28 December to Sunday 3 January.');
    expect(m.text).toContain('- Tue 29 December, 11:00: Full body, 60 min\n- Wed 30 December, 10:00: Easy run, 20 min');
    expect(m.text).toContain(`${SITE}/?src=sunday&week=${other}&mail=${key}&on=2026-12-23\n`);
    expect(m.text).not.toContain('easier');                                           // nothing left to take away from two sessions
    expect(m.attachments).toBeUndefined();
    expect(m.headers).toEqual({ 'List-Unsubscribe': `<${FN}?k=${key}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' });
    w.now += 36e5; expect(await w.sunday()).toBeNull();                                 // the 6pm run finds nobody left
    expect(w.mails).toHaveLength(1);
    w.now = Date.parse('2027-01-03T17:00:10Z'); expect(await w.sunday()).toEqual({ sent: 1, failed: 0 });
    expect((await w.rows('select value from public.launch_settings'))[0].value).toBe('2027-01-03T17:00:10.000Z sent 1 failed 0');
  });

  test('an easier week keeps the first and last gym days and one run', async () => {
    const key = await subscribe(); w.now = Date.parse('2026-12-27T17:00:10Z'); await w.sunday();
    const less = PLAN.replace('1010100.0101000', '1000100.0100000');
    expect(w.mails[0].text).toContain(`Switch to an easier one: ${SITE}/?src=sunday&week=${less}&mail=${key}&ask=easy&on=2026-12-23 with 2 gym sessions and 1 run.`);
    const { easier } = w.fn, of = (items, plan = PLAN) => easier({ plan, cy: false, items: items.map(([d, s, r]) => ({ d, s, run: !!r, name: 'Run', mins: 30 })) });
    expect(of([[0, 6, 0], [4, 6, 0]])).toBeNull();
    expect(of([[0, 6, 0], [4, 6, 0], [1, 6, 1], [4, 9, 1]])).toMatchObject({ gym: 2, run: 1 });
    expect(of(ITEMS, PLAN.replace('1.0', '1.4'))).toBeNull();                           // they put a gym session in by hand, so it stays theirs to change
  });

  test('a Sunday that fails is tried again an hour later, and Lewis hears if that fails too', async () => {
    await subscribe(); await subscribe('joe@example.com');
    w.now = Date.parse('2026-12-27T17:00:10Z'); w.resend = 'down';
    expect(await w.sunday()).toEqual({ sent: 0, failed: 2 }); expect(w.mails).toEqual([]);
    w.now += 36e5; w.resend = 'up'; expect(await w.sunday()).toEqual({ sent: 2, failed: 0 }); expect(w.mails).toHaveLength(2);
    // the day is nearly used up: those who fit go, and the rest are counted
    w.now = Date.parse('2027-01-03T18:00:10Z'); w.mails.length = 0; await w.rows("insert into public.week_mail_days values ('2027-01-03', 69)");
    expect(await w.sunday()).toEqual({ sent: 1, failed: 1 });
    expect(w.mails.map((m) => m.to).pop()).toBe('hello@lecturelift.co.uk');
    expect(w.mails[1].subject).toBe('LectureLift: 1 Sunday email didn’t go out');
    expect(w.mails[1].text).not.toMatch(/sam|joe/);
  });

  test('only the database can start the Sunday run', async () => {
    await subscribe(); w.now = Date.parse('2026-12-27T17:00:10Z');
    const start = (ticket) => w.run(new Request(FN, { method: 'POST', headers: { 'x-ll-ticket': ticket }, body: '{}' })).then((r) => r.status);
    expect(await start('hello')).toBe(400); expect(await start('00000000-0000-4000-8000-000000000000')).toBe(400);
    const [{ id }] = await w.rows('insert into public.job_tickets default values returning id');
    expect(await start(id)).toBe(200); expect(await start(id)).toBe(400);               // each ticket works once
    const [{ id: old }] = await w.rows("insert into public.job_tickets (made_at) values (now() - interval '16 minutes') returning id");
    expect(await start(old)).toBe(400);
    expect(w.mails).toHaveLength(1);
  });

  test('stopping deletes the address: from the site, or from the button in a mail app', async () => {
    const key = await subscribe();
    const open = await w.run(new Request(`${FN}?k=${key}`));                          // a person, or a mail scanner, that opens the link only gets the question
    expect([open.status, open.headers.get('location')]).toEqual([302, `${SITE}/?src=sunday&mail=${key}&ask=stop`]); expect(await w.rows()).toHaveLength(1);
    const tap = await w.run(new Request(`${FN}?k=${key}`, { method: 'POST', body: 'List-Unsubscribe=One-Click', headers: { 'content-type': 'application/x-www-form-urlencoded' } }));
    expect([tap.status, await tap.text()]).toEqual([200, '']); expect(await w.rows()).toEqual([]);
    for (const b of [{ do: 'look', key }, week({ do: 'sunday', key }), { do: 'look', key: 'hello' }]) expect((await w.ask(b)).error).toBe('gone');
    expect((await w.ask({ do: 'stop', key })).ok).toBe(true);                          // already gone is fine
    const again = await subscribe(); expect(again).not.toBe(key);
    expect((await w.ask({ do: 'stop', key: again })).ok).toBe(true); expect(await w.rows()).toEqual([]);
  });

  test('typing someone else’s address changes nothing about their Sunday emails', async () => {
    const key = await subscribe();
    await w.ask(week({ plan: pack({ gym: [6], run: [] }), items: [[6, 0, 0, 'Full body', 30]] }));
    expect(w.mails[0].text).toContain('Your Sunday email carries on as before.'); expect(w.mails[0].text).not.toContain('Want the week ahead');
    expect(w.mails[0].text).toContain(`${SITE}/?src=week&mail=${key}&ask=stop`);
    expect((await w.rows())[0]).toMatchObject({ key, plan: PLAN });
  });

  test('addresses go when we say: 30 days, or 8 weeks without a look at their week', async () => {
    const tidy = async (at) => { w.now = Date.parse(at); await w.rows('select public.tidy_week_mail()'); return (await w.rows()).map((r) => r.email); };
    await w.ask(week({ to: 'once@example.com' })); const key = await subscribe();
    expect(await tidy('2027-01-22T03:30:00Z')).toEqual(['once@example.com', 'sam@example.com']);
    expect(await tidy('2027-01-23T03:30:00Z')).toEqual(['sam@example.com']);
    const last = 'this is the last Sunday email';
    const sunday = async (at) => { await tidy(at.replace('T17', 'T03')); w.now = Date.parse(at); w.mails.length = 0; await w.sunday(); return w.mails.map((m) => m.text.includes(last)); };
    expect(await sunday('2027-01-31T17:00:10Z')).toEqual([false]);
    expect(await sunday('2027-02-07T17:00:10Z')).toEqual([false]);                     // 46 days
    expect(await sunday('2027-02-14T17:00:10Z')).toEqual([true]);                      // 53 days: the next one would be past 8 weeks
    w.now = Date.parse('2027-02-15T09:00:00Z'); await w.ask({ do: 'look', key });       // they opened it, so it carries on
    expect(await sunday('2027-02-21T17:00:10Z')).toEqual([false]);
    expect(await sunday('2027-04-11T17:00:10Z')).toEqual([true]);
    expect(await sunday('2027-04-18T17:00:10Z')).toEqual([]); expect(await w.rows()).toEqual([]);
  });

  test('the database keeps it to itself, and runs its jobs on time', async () => {
    await subscribe();
    for (const role of ['anon', 'authenticated', 'service_role']) {
      for (const q of ['select * from public.week_mail', 'delete from public.week_mail', 'select * from public.week_mail_days', 'select public.run_sunday_emails()', 'select public.tidy_week_mail()', ...(role === 'service_role' ? [] : [`select public.week_mail_do('{"do":"due"}')`])]) {
        await w.rows(`set role ${role}`);
        const said = await w.rows(q).then(() => 'let in', (e) => e.message); await w.rows('reset role');
        expect([role, q, said]).toEqual([role, q, expect.stringMatching(/^permission denied/)]);
      }
    }
    expect(await w.rows("select name, at from cron.jobs where name like '%sunday%' or name like '%week-mail' order by name")).toEqual([{ name: 'lecturelift-sunday-emails', at: '0 17,18 * * 0' }, { name: 'lecturelift-tidy-week-mail', at: '30 3 * * *' }]);
    const events = html.match(/var EV=\[([^\]]+)\]/)[1].split(',').map((x) => x.replace(/'/g, ''));   // every step the page can count is one the database takes
    await w.rows('set role anon'); for (const e of [...events, 'made_up']) await w.rows(`select public.track_event('${e}', 'ig')`); await w.rows('reset role');
    expect((await w.rows('select event from public.event_counts order by event')).map((r) => r.event)).toEqual([...events].sort());
  });

  test('reads in Welsh for people who use the site in Welsh', async () => {
    await w.ask(week({ lang: 'cy' })); const m = w.mails[0], key = await keyOf();
    expect(m.subject).toBe('Eich wythnos: 3 sesiwn gampfa a 2 rediad');
    expect(m.html).toContain('<html lang="cy">'); expect(m.html).toContain('Yn gyntaf: heddiw 12:00, Rhan isaf y corff');
    expect(m.text).toContain('- Mer 23 Rhagfyr, 12:00: Rhan isaf y corff, 45 munud'); expect(m.text).toContain(`&mail=${key}&on=2026-12-23&lang=cy\n`);
    expect(m.attachments[0].filename).toBe('fy-wythnos.ics');
    expect(Buffer.from(m.attachments[0].content, 'base64').toString()).toContain('SUMMARY:LectureLift: Cylched'.slice(0, 21));
    await w.ask(week({ do: 'sunday', key, lang: 'cy' })); w.now = Date.parse('2026-12-27T17:00:10Z'); await w.sunday();
    expect(w.mails[1].subject).toBe('Eich wythnos i ddod: 3 sesiwn gampfa a 2 rediad');
    expect(w.mails[1].text).toContain('gyda 2 sesiwn gampfa ac 1 rhediad.');
    for (const x of w.mails) expect(x.text.replace(/https:\S+/g, '')).not.toMatch(/\b(your|week|open|with|gym|run|and|privacy|stop|delete)\b/i);
  });
});
