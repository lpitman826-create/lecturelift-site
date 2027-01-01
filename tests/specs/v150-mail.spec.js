// v150: "Email me every Sunday" straight from the box on the site. Anyone can type an address there, so the second Sunday email to somebody who has never
// opened their week from one asks "Keep these coming?", and they pause until somebody does. The real function and database scripts, in the pretend world of week-mail.js.
const { test, expect } = require('@playwright/test');
const { world, pack, SITE, FN } = require('./week-mail');

const PLAN = pack({ lectures: { 0: [9, 10, 11], 2: [9, 10, 11], 3: [9, 10, 11] } });
const ITEMS = [[0, 6, 0, 'Upper body', 45], [1, 4, 1, 'Easy run', 30], [2, 6, 0, 'Lower body', 45], [3, 6, 1, 'Intervals', 30], [4, 5, 0, 'Full body', 45]];
const OTHER = pack({ lectures: { 0: [9] }, gym: [1], run: [] }), ONE = { plan: OTHER, items: [[1, 5, 0, 'Full body', 60]] };
const week = (o = {}) => ({ do: 'send', to: 'sam@example.com', plan: PLAN, lang: 'en', items: ITEMS, ...o });
const sundays = (o = {}) => week({ sunday: true, ...o });
const day = (d) => d && d.toISOString().slice(0, 10);
const at = (d, t = '17:00:10') => Date.parse(`${d}T${t}Z`);
let w;
test.beforeAll(async () => { w = await world(); });
test.beforeEach(async () => { await w.reset('2027-01-01T13:00:00Z'); });       // a Friday
test.afterAll(async () => { await w.close(); });
test.skip(({ colorScheme }) => colorScheme === 'dark', 'no pages here, so once is enough');

const row = async () => (await w.rows())[0];
// The Sunday run on that day: what it sent, or null if the database didn't even start it.
const sunday = async (d) => { w.now = at(d); w.mails.length = 0; const r = await w.sunday(); return r && w.mails.map((m) => m.subject); };

test('one tap: the week now, and the address and the week kept for Sundays', async () => {
  const r = await w.ask(sundays()), m = w.mails[0], { key } = await row();
  expect([r.status, r.ok, Object.keys(r).sort()]).toEqual([200, true, ['headers', 'ok', 'status']]);      // never the key, or whether we knew the address
  expect(w.mails).toHaveLength(1);
  expect(m.subject).toBe('Your week: 3 gym sessions and 2 runs');
  expect(m.text).toContain(`Open my week: ${SITE}/?src=week&week=${PLAN}&mail=${key}&on=2027-01-01\n`);
  expect(m.text).toContain('THE NEXT ONE COMES ON SUNDAY 3 JANUARY\n\nOne email every Sunday evening with the week ahead');
  expect(m.text).not.toContain('Want the week ahead'); expect(m.text).not.toContain('30 days');
  expect(m.text).toContain(`asked for their week every Sunday. Wasn’t that you? Stop these emails: ${SITE}/?src=week&mail=${key}&ask=stop and we’ll delete the address.`);
  expect(m.headers).toEqual({ 'List-Unsubscribe': `<${FN}?k=${key}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' });
  expect(m.attachments[0].filename).toBe('my-week.ics');
  const x = await row();
  expect([x.email, day(x.sunday_on), x.seen_on, x.plan, x.items.length, x.lang, x.sundays, x.paused, x.last_sunday]).toEqual(['sam@example.com', '2027-01-01', null, PLAN, 5, 'en', 0, false, null]);
  expect(w.log).toEqual([]);
});

test('never opened: a Sunday email, a second that asks, then nothing, and the address goes 30 days later', async () => {
  await w.ask(sundays()); const { key } = await row();
  expect(await sunday('2027-01-03')).toEqual(['Your week ahead: 3 gym sessions and 2 runs']);
  expect(w.mails[0].text).toContain('Wasn’t that you?'); expect(w.mails[0].text).not.toContain('last one');
  expect(w.mails[0].text).toContain(`Open my week: ${SITE}/?src=sunday&week=${PLAN}&mail=${key}&on=2027-01-01\n`);
  w.now += 36e5; expect(await w.sunday()).toBeNull();
  expect(await sunday('2027-01-10')).toEqual(['Keep these coming? Your week ahead: 3 gym sessions and 2 runs']);
  const m = w.mails[0];
  expect(m.text).toContain('so this is the last one, unless you ask for more or open your week.');
  expect(m.text).toContain(`Yes, keep them coming: ${SITE}/?src=sunday&week=${PLAN}&mail=${key}&ask=keep&on=2027-01-01\n`);
  expect(m.text).not.toContain('for a while');
  expect(await row()).toMatchObject({ sundays: 2, paused: true });
  for (const d of ['2027-01-17', '2027-01-24']) expect(await sunday(d)).toBeNull();
  const left = async (d) => { w.now = at(d, '03:30:00'); await w.rows('select public.tidy_week_mail()'); return (await w.rows()).length; };
  expect([await left('2027-02-09'), await left('2027-02-10')]).toEqual([1, 0]);
});

test('opening the week from any of them counts as a yes, before the pause or after it', async () => {
  await w.ask(sundays()); const { key } = await row();
  await sunday('2027-01-03'); await sunday('2027-01-10');
  w.now = at('2027-01-11', '09:00:00'); expect(await w.ask({ do: 'look', key })).toMatchObject({ ok: true, sunday: true, plan: PLAN });
  expect(await sunday('2027-01-17')).toEqual(['Your week ahead: 3 gym sessions and 2 runs']);
  expect(w.mails[0].text).toContain('You asked for this email every Sunday.'); expect(w.mails[0].text).not.toMatch(/last one|last Sunday email|Wasn’t that you/);
  // somebody else, who only looks weeks later
  await w.reset('2027-01-01T13:00:00Z'); await w.ask(sundays()); const late = (await row()).key;
  for (const d of ['2027-01-03', '2027-01-10', '2027-01-17', '2027-01-24']) await sunday(d);
  w.now = at('2027-01-28', '09:00:00'); await w.ask({ do: 'look', key: late });
  expect(await row()).toMatchObject({ paused: false });
  expect(await sunday('2027-01-31')).toEqual(['Your week ahead: 3 gym sessions and 2 runs']);
  // and with no more looks, the older rule: one that says it is the last, then gone after 8 weeks
  expect(await sunday('2027-03-14')).toEqual(['Your week ahead: 3 gym sessions and 2 runs']);
  expect(await sunday('2027-03-21')).toEqual(['Your week ahead: 3 gym sessions and 2 runs']); expect(w.mails[0].text).toContain('this is the last Sunday email');
});

test('asked on a Sunday: that email has the coming week in it, so the next one is a week later', async () => {
  await w.reset('2027-01-03T09:00:00Z'); await w.ask(sundays());
  expect(w.mails[0].text).toContain('THE NEXT ONE COMES ON SUNDAY 10 JANUARY');
  expect(await sunday('2027-01-03')).toBeNull();
  expect(await sunday('2027-01-10')).toEqual(['Your week ahead: 3 gym sessions and 2 runs']);
});

test('the site can’t change the week in the Sunday emails of somebody who has opened one: only the link in their inbox can', async () => {
  await w.ask(sundays()); const { key } = await row(); await w.ask({ do: 'look', key });
  w.now = at('2027-01-05', '12:00:00'); w.mails.length = 0;
  await w.ask(sundays(ONE));
  expect(w.mails[0].text).toContain(`YOUR SUNDAY EMAILS HAVE A DIFFERENT WEEK IN THEM\n\nWant this one from now on? Use this week instead: ${SITE}/?src=week&week=${OTHER}&mail=${key}&ask=sunday&on=2027-01-05\n`);
  expect(w.mails[0].text).toContain('Your Sunday email carries on as before.'); expect(w.mails[0].headers).toBeUndefined();
  let x = await row(); expect([x.key, x.plan, day(x.sunday_on), day(x.seen_on)]).toEqual([key, PLAN, '2027-01-01', '2027-01-01']);
  // the same week again, or any week just once: nothing to ask
  for (const b of [sundays(), week(ONE)]) { await w.ask(b); const { text } = w.mails[w.mails.length - 1]; expect(text).toContain('Your Sunday email carries on as before.'); expect(text).not.toMatch(/DIFFERENT WEEK|EVERY SUNDAY\?|NEXT ONE COMES/); }
  expect((await row()).plan).toBe(PLAN);
  // the link does it
  await w.ask(week({ do: 'sunday', key, ...ONE })); expect((await row()).plan).toBe(OTHER);
});

test('asking again before opening one: the newer week, and the count starts again', async () => {
  await w.ask(sundays()); await sunday('2027-01-03'); await sunday('2027-01-10');
  w.now = at('2027-01-20', '12:00:00'); w.mails.length = 0;
  await w.ask(week());                                                            // just this once, while paused: we don't say Sundays carry on
  expect(w.mails[0].text).toContain('WANT THE WEEK AHEAD EVERY SUNDAY?'); expect(await row()).toMatchObject({ paused: true });
  await w.ask(sundays(ONE)); expect(w.mails[1].text).toContain('THE NEXT ONE COMES ON SUNDAY 24 JANUARY');
  expect(await row()).toMatchObject({ plan: OTHER, sundays: 0, paused: false });
  expect(await sunday('2027-01-24')).toEqual(['Your week ahead: 1 gym session']);
  expect(await sunday('2027-01-31')).toEqual(['Keep these coming? Your week ahead: 1 gym session']);
  expect(await sunday('2027-02-07')).toBeNull();
});

test('someone who once looked at a single email has to open one again, as anyone can type their address', async () => {
  await w.ask(week()); const { key } = await row(); await w.ask({ do: 'look', key }); expect((await row()).seen_on).not.toBeNull();
  w.now = at('2027-01-05', '12:00:00'); await w.ask(sundays());
  expect(await row()).toMatchObject({ key, seen_on: null, plan: PLAN, sundays: 0 });
});

test('an email that doesn’t go leaves nothing behind, and nothing changed', async () => {
  for (const [how, code] of [['down', 'failed'], ['full', 'busy'], ['refuses', 'email']]) {
    w.resend = how; expect((await w.ask(sundays())).error).toBe(code); expect(await w.rows()).toEqual([]);
  }
  w.resend = 'up'; await w.ask(sundays()); await sunday('2027-01-03'); w.now = at('2027-01-04'); w.resend = 'down';
  expect((await w.ask(sundays(ONE))).error).toBe('failed'); expect(await row()).toMatchObject({ plan: PLAN, sundays: 1 });
  expect(w.log.join()).not.toContain('@');
});

test('one tap stops them, from the link or from the button in a mail app', async () => {
  for (const how of ['link', 'button']) {
    await w.ask(sundays()); const { key } = await row();
    if (how === 'link') await w.ask({ do: 'stop', key });
    else await w.run(new Request(`${FN}?k=${key}`, { method: 'POST', body: 'List-Unsubscribe=One-Click' }));
    expect(await w.rows()).toEqual([]);
  }
  expect(await sunday('2027-01-03')).toBeNull();
});

test('with tips ticked too, those still wait for the inbox to be opened', async () => {
  await w.ask(sundays({ tips: true })); const { key } = await row();
  expect(w.mails[0].text).toContain('You also ticked “tips and offers”.');
  expect((await w.rows('select ok_at from public.tips_list'))[0].ok_at).toBeNull();
  await w.ask({ do: 'look', key }); expect((await w.rows('select ok_at from public.tips_list'))[0].ok_at).not.toBeNull();
});

test('the database script goes first, so what is live before this release keeps working with it', async () => {
  const old = async (a) => (await w.rows(`select public.week_mail_do('${JSON.stringify({ day: '2027-01-01', ...a })}') as r`))[0].r;
  const r = await old({ do: 'send', email: 'sam@example.com' });
  expect(r).toMatchObject({ key: expect.stringMatching(/^[0-9a-f]{32}$/), fresh: true, sunday: false });
  await old({ do: 'sunday', key: r.key, plan: PLAN, items: ITEMS, lang: 'en' });
  expect(await old({ do: 'send', email: 'sam@example.com' })).toMatchObject({ key: r.key, fresh: false, sunday: true });
  for (const d of ['2027-01-03', '2027-01-10', '2027-01-17']) expect(await sunday(d)).toHaveLength(1);          // they said yes from their inbox: no pause
});

test('all of it reads in Welsh too', async () => {
  await w.ask(sundays({ lang: 'cy' })); const { key } = await row(), all = [...w.mails];
  expect(all[0].text).toContain('DAW’R UN NESAF DDYDD SUL 3 IONAWR'); expect(all[0].text).toContain(`&mail=${key}&on=2027-01-01&lang=cy\n`);
  for (const d of ['2027-01-03', '2027-01-10']) { await sunday(d); all.push(...w.mails); }
  expect(all[2].subject).toBe('Eisiau dal i gael y rhain? Eich wythnos i ddod: 3 sesiwn gampfa a 2 rediad');
  expect(all[2].text).toContain(`Ydw, daliwch i’w hanfon: ${SITE}/?src=sunday&week=${PLAN}&mail=${key}&ask=keep&on=2027-01-01&lang=cy\n`);
  w.now = at('2027-01-11', '12:00:00'); await w.ask({ do: 'look', key }); w.mails.length = 0;
  await w.ask(sundays({ lang: 'cy', ...ONE })); all.push(w.mails[0]); expect(all[3].text).toContain('Defnyddio’r wythnos hon yn ei lle:');
  for (const x of all) expect(x.text.replace(/https:\S+/g, '')).not.toMatch(/\b(your|week|open|with|gym|run|and|privacy|stop|delete|keep|next|last|sunday)\b/i);
});
