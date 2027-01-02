// v151: "When do your lectures start again?" The week goes to them straight away, and once more on the Sunday before that day. Nothing in between and nothing after,
// unless they ask. The real function and database scripts, in the pretend world of week-mail.js.
const { test, expect } = require('@playwright/test');
const { world, pack, SITE, FN } = require('./week-mail');

const PLAN = pack({ lectures: { 0: [9, 10, 11], 2: [9, 10, 11], 3: [9, 10, 11] } });
const ITEMS = [[0, 6, 0, 'Upper body', 45], [1, 4, 1, 'Easy run', 30], [2, 6, 0, 'Lower body', 45], [3, 6, 1, 'Intervals', 30], [4, 5, 0, 'Full body', 45]];
const OTHER = pack({ lectures: { 0: [9] }, gym: [1], run: [] }), ONE = { plan: OTHER, items: [[1, 5, 0, 'Full body', 60]] };
const week = (o = {}) => ({ do: 'send', to: 'sam@example.com', plan: PLAN, lang: 'en', items: ITEMS, ...o });
const later = (o = {}) => week({ later: '2027-01-25', ...o });
const sundays = (o = {}) => week({ sunday: true, ...o });
const day = (d) => d && d.toISOString().slice(0, 10);
const at = (d, t = '17:00:10') => Date.parse(`${d}T${t}Z`);
const FIRST = 'Your first week back: 3 gym sessions and 2 runs', AHEAD = 'Your week ahead: 3 gym sessions and 2 runs';
let w;
test.beforeAll(async () => { w = await world(); });
test.beforeEach(async () => { await w.reset('2027-01-02T14:00:00Z'); });       // a Saturday
test.afterAll(async () => { await w.close(); });
test.skip(({ colorScheme }) => colorScheme === 'dark', 'no pages here, so once is enough');

const row = async () => (await w.rows())[0];
const sunday = async (d, t) => { w.now = at(d, t); w.mails.length = 0; const r = await w.sunday(); return r && w.mails.map((m) => m.subject); };
const left = async (d) => { w.now = at(d, '03:30:00'); await w.rows('select public.tidy_week_mail()'); return (await w.rows()).length; };

test('a copy straight away, and the week waits for the Sunday before', async () => {
  const r = await w.ask(later()), m = w.mails[0], { key } = await row();
  expect([r.status, r.ok, Object.keys(r).sort()]).toEqual([200, true, ['headers', 'ok', 'status']]);      // never the key, or whether we knew the address
  expect(w.mails).toHaveLength(1);
  expect(m.subject).toBe('Your week: 3 gym sessions and 2 runs');
  expect(m.text).toContain(`Open my week: ${SITE}/?src=week&week=${PLAN}&mail=${key}&on=2027-01-02\n`);
  expect(m.text).toContain('THE NEXT ONE COMES ON SUNDAY 24 JANUARY\n\nThat’s in time for your lectures starting again. If your timetable changes before then, open your week with the button above');
  expect(m.text).toContain(`asked for their week now and on Sunday 24 January. Wasn’t that you? Stop these emails: ${SITE}/?src=week&mail=${key}&ask=stop and we’ll delete the address.`);
  expect(m.text).not.toMatch(/every Sunday|30 days/);
  expect(m.headers).toEqual({ 'List-Unsubscribe': `<${FN}?k=${key}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' });
  expect(m.attachments[0].filename).toBe('my-week.ics');
  const x = await row();
  expect([x.email, day(x.back_on), x.sunday_on, x.seen_on, x.plan, x.items.length, x.lang, x.sundays, x.paused]).toEqual(['sam@example.com', '2027-01-24', null, null, PLAN, 5, 'en', 0, false]);
  expect(w.log).toEqual([]);
});

test('nothing on the Sundays before. On the day, one email with their first week back. Then nothing, and the address goes 30 days later', async () => {
  await w.ask(later()); const { key } = await row();
  for (const d of ['2027-01-03', '2027-01-10', '2027-01-17']) expect(await sunday(d)).toBeNull();
  expect(await sunday('2027-01-24')).toEqual([FIRST]);
  const m = w.mails[0], go = (ask, plan = PLAN) => `${SITE}/?src=term&week=${plan}&mail=${key}${ask ? `&ask=${ask}` : ''}&on=2027-01-02`;
  expect([m.to, m.headers['List-Unsubscribe']]).toEqual(['sam@example.com', `<${FN}?k=${key}>`]);
  expect(m.text).toContain('In time for your lectures starting again: Monday 25 January to Sunday 31 January.');
  expect(m.text).toContain(`Open my week: ${go()}\n`);
  expect(m.text).toContain(`NEW TIMETABLE THIS TERM?\n\nChange your lecture days: ${go('days')} and your sessions move to fit.`);
  expect(m.text).toContain('- Mon 25 January, 12:00: Upper body, 45 min');
  expect(m.text).toMatch(/Too much for a first week\? Switch to an easier one: \S+&ask=easy&on=2027-01-02 with 2 gym sessions and 1 run\./);
  expect(m.text).toContain(`WANT THE WEEK AHEAD EVERY SUNDAY?\n\nOne email on Sunday evening, so it’s easy to pick up again after a missed session. Yes, email me on Sundays: ${go('sunday')}`);
  expect(m.text).toContain(`asked for their week in time for their lectures. We won’t send another unless you ask, and we delete the address after 30 days. Delete it now: ${SITE}/?src=term&mail=${key}&ask=stop`);
  expect(m.html).toContain('first week back'); expect(m.html).toContain('Change your days and your sessions move to fit.');      // the line under the subject in an inbox
  expect(await sunday('2027-01-24', '18:00:10')).toBeNull();                       // the second try that evening finds nobody waiting
  expect(await row()).toMatchObject({ back_on: null, sunday_on: null });
  for (const d of ['2027-01-31', '2027-02-07']) expect(await sunday(d)).toBeNull();
  expect([await left('2027-02-23'), await left('2027-02-24')]).toEqual([1, 0]);
  expect(w.log).toEqual([]);
});

test('a long wait doesn’t lose the address, and a copy they have opened doesn’t end it early', async () => {
  await w.ask(later({ later: '2027-03-01' })); const { key } = await row();
  w.now = at('2027-01-03'); await w.ask({ do: 'look', key });
  expect([await left('2027-02-05'), await left('2027-02-28')]).toEqual([1, 1]);                 // five and eight weeks after asking
  expect(await sunday('2027-02-28')).toEqual([FIRST]);
  expect([await left('2027-03-30'), await left('2027-03-31')]).toEqual([1, 0]);
});

test('only a Monday whose Sunday is still to come, and not months away', async () => {
  for (const bad of ['2027-01-04', '2027-01-26', '2026-12-28', '2027-01-03', '2027-03-22', '2027-02-30', '2027-1-25', '25 January', '', 0, null, true, ['2027-01-25']]) {
    expect([bad, (await w.ask(later({ later: bad }))).error]).toEqual([bad, bad === '2027-01-04' ? undefined : 'failed']);      // on a Saturday, tomorrow is still to come
  }
  expect(w.mails).toHaveLength(1); expect(w.mails[0].text).toContain('SUNDAY 3 JANUARY');
  // on the Sunday itself it has come, in the UK's day and not UTC's
  await w.reset('2027-01-03T09:00:00Z'); expect((await w.ask(later({ later: '2027-01-04' }))).error).toBe('failed');
  await w.reset('2027-03-27T23:30:00Z'); expect((await w.ask(later({ later: '2027-03-29' }))).ok).toBe(true);
  await w.reset('2027-06-19T23:30:00Z'); expect((await w.ask(later({ later: '2027-06-21' }))).error).toBe('failed');        // already Sunday 20 June here
  expect(await w.rows()).toEqual([]);
});

test('from the link in the copy, the waiting week can change until it has gone', async () => {
  await w.ask(later()); const { key } = await row(), change = { do: 'week', key, lang: 'en', ...ONE };
  w.now = at('2027-01-04', '12:00:00');
  expect(await w.ask({ do: 'look', key })).toMatchObject({ ok: true, sunday: false, plan: PLAN, back: '2027-01-24' });
  expect(await w.ask(change)).toMatchObject({ ok: true, back: '2027-01-24' });
  expect(await row()).toMatchObject({ plan: OTHER, sunday_on: null });
  expect(await sunday('2027-01-24')).toEqual(['Your first week back: 1 gym session']);
  expect(w.mails[0].text).not.toContain('Too much for a first week');               // nothing to take away
  w.now = at('2027-01-24', '19:00:00'); expect((await w.ask(change)).error).toBe('gone');
  expect(await w.ask({ do: 'look', key })).toMatchObject({ sunday: false, back: null });
  expect((await w.ask({ ...change, key: 'f'.repeat(32) })).error).toBe('gone'); expect((await w.ask({ ...change, plan: 'x' })).error).toBe('plan');
});

test('every Sunday from that email on, if they say yes', async () => {
  await w.ask(later()); const { key } = await row(); await sunday('2027-01-24');
  w.now = at('2027-01-25', '08:00:00'); expect(await w.ask(week({ do: 'sunday', key }))).toMatchObject({ ok: true, sunday: true });
  for (const d of ['2027-01-31', '2027-02-07', '2027-02-14']) expect(await sunday(d)).toEqual([AHEAD]);
  expect(w.mails[0].text).toContain('You asked for this email every Sunday.');
  // yes while it is still waiting: Sundays start at once, and that Sunday is one of them
  await w.reset('2027-01-02T14:00:00Z'); await w.ask(later()); const two = (await row()).key;
  await w.ask(week({ do: 'sunday', key: two })); expect(await row()).toMatchObject({ back_on: null });
  for (const d of ['2027-01-03', '2027-01-24']) expect(await sunday(d)).toEqual([AHEAD]);
});

test('the newest ask wins, until somebody has opened a Sunday email', async () => {
  await w.ask(later()); await w.ask(sundays(ONE));
  expect(w.mails[1].text).toContain('THE NEXT ONE COMES ON SUNDAY 3 JANUARY'); expect(await row()).toMatchObject({ back_on: null, plan: OTHER });
  await w.ask(later()); let x = await row(); expect([day(x.back_on), x.sunday_on, x.plan]).toEqual(['2027-01-24', null, PLAN]);
  expect(await sunday('2027-01-03')).toBeNull();
  w.now = at('2027-01-04', '12:00:00'); await w.ask(later({ later: '2027-02-01', ...ONE }));                 // they picked the wrong one
  x = await row(); expect([day(x.back_on), x.plan]).toEqual(['2027-01-31', OTHER]); expect(await sunday('2027-01-24')).toBeNull();
  // gets them every Sunday, and has opened one: those carry on, whoever types the address here
  await w.reset('2027-01-02T14:00:00Z'); await w.ask(sundays()); const { key } = await row(); await w.ask({ do: 'look', key }); w.mails.length = 0;
  await w.ask(later()); expect(w.mails[0].text).toContain('Your Sunday email carries on as before.'); expect(w.mails[0].text).not.toMatch(/NEXT ONE COMES|DIFFERENT WEEK/);
  await w.ask(later(ONE)); expect(w.mails[1].text).toContain('YOUR SUNDAY EMAILS HAVE A DIFFERENT WEEK IN THEM');
  x = await row(); expect([x.back_on, day(x.sunday_on), x.plan]).toEqual([null, '2027-01-02', PLAN]);
  for (const d of ['2027-01-03', '2027-01-24']) expect(await sunday(d)).toEqual([AHEAD]);
});

test('just this once while one is waiting: it says that one still comes', async () => {
  await w.ask(later()); const { key } = await row(); await w.ask(week(ONE));
  expect(w.mails[1].text).toContain(`asked for their week. The one for Sunday 24 January is still coming. Stop all emails: ${SITE}/?src=week&mail=${key}&ask=stop`);
  expect(w.mails[1].text).not.toMatch(/EVERY SUNDAY|30 days/); expect(w.mails[1].headers).toBeUndefined();
  expect(await sunday('2027-01-24')).toEqual([FIRST]);
});

test('if it can’t go that evening it goes a week later, without calling it the first week back, and then it is over', async () => {
  await w.ask(later()); w.resend = 'down';
  expect([await sunday('2027-01-24'), await sunday('2027-01-24', '18:00:10')]).toEqual([[], []]);
  w.resend = 'up'; expect(await left('2027-01-31')).toBe(1);
  expect(await sunday('2027-01-31')).toEqual([AHEAD]); expect(w.mails[0].text).toContain('Monday 1 February to Sunday 7 February.');
  expect(await sunday('2027-02-07')).toBeNull();
  // and if it can't go then either, we stop trying and delete it
  await w.reset('2027-01-02T14:00:00Z'); await w.ask(later()); w.resend = 'down'; await sunday('2027-01-24'); await sunday('2027-01-31'); w.resend = 'up';
  expect(await sunday('2027-02-07')).toBeNull(); expect(await left('2027-02-08')).toBe(0);
  expect(w.log.join()).not.toContain('@');
});

test('when the day’s emails run out, a first week back goes before the weekly ones', async () => {
  await w.ask(sundays({ to: 'weekly@example.com' })); await w.ask(later({ to: 'back@example.com' }));
  await w.rows("insert into public.week_mail_days values ('2027-01-24', 69)");
  expect(await sunday('2027-01-24')).toEqual([FIRST]); expect(w.mails[0].to).toBe('back@example.com');
  expect((await w.rows("select value from public.launch_settings where key = 'sunday_emails_last_run'"))[0].value).toContain('sent 1 failed 1');
});

test('an email that doesn’t go leaves nothing behind, and nothing changed', async () => {
  for (const [how, code] of [['down', 'failed'], ['full', 'busy'], ['refuses', 'email']]) {
    w.resend = how; expect((await w.ask(later())).error).toBe(code); expect(await w.rows()).toEqual([]);
  }
  w.resend = 'up'; await w.ask(later()); w.resend = 'down'; expect((await w.ask(later({ later: '2027-02-01', ...ONE }))).error).toBe('failed');
  const x = await row(); expect([day(x.back_on), x.plan, x.sent_n]).toEqual(['2027-01-24', PLAN, 1]);
});

test('one tap stops it, from the link or from the button in a mail app', async () => {
  for (const how of ['link', 'button']) {
    await w.ask(later()); const { key } = await row();
    if (how === 'link') await w.ask({ do: 'stop', key });
    else await w.run(new Request(`${FN}?k=${key}`, { method: 'POST', body: 'List-Unsubscribe=One-Click' }));
    expect(await w.rows()).toEqual([]);
  }
  expect(await sunday('2027-01-24')).toBeNull();
});

test('the new counts are taken, and nothing else new is', async () => {
  for (const e of ['not_sure', 'term_on', 'day_tapped', 'made_up']) await w.sql(`select public.track_event('${e}', 'ad')`);
  expect((await w.rows('select event, src, n from public.event_counts order by event')).map((x) => [x.event, x.src, x.n])).toEqual([['day_tapped', 'ad', 1], ['not_sure', 'ad', 1], ['term_on', 'ad', 1]]);
});

test('all of it reads in Welsh too', async () => {
  await w.ask(later({ lang: 'cy', tips: true })); await w.ask(week({ lang: 'cy' })); const { key } = await row(), all = [...w.mails];
  expect(all[0].text).toContain('DAW’R UN NESAF DDYDD SUL 24 IONAWR'); expect(all[0].text).toContain('ei wythnos nawr ac ar ddydd Sul 24 Ionawr.');
  expect(all[1].text).toContain('Mae’r un ar gyfer dydd Sul 24 Ionawr yn dal i ddod.');
  w.resend = 'down'; await sunday('2027-01-24'); w.resend = 'up';
  for (const d of ['2027-01-31']) { await sunday(d); all.push(...w.mails); }
  await w.reset('2027-01-02T14:00:00Z'); await w.ask(later({ lang: 'cy' })); await sunday('2027-01-24'); all.push(w.mails[0]);
  expect(all.slice(2).map((m) => m.subject)).toEqual(['Eich wythnos i ddod: 3 sesiwn gampfa a 2 rediad', 'Eich wythnos gyntaf yn ôl: 3 sesiwn gampfa a 2 rediad']);
  expect(all[2].text).toContain(`Newidiwch eich diwrnodau darlithoedd: ${SITE}/?src=term&week=${PLAN}&mail=${key}&ask=days&on=2027-01-02&lang=cy`);
  expect(all[3].text).toContain('dydd Llun 25 Ionawr i ddydd Sul 31 Ionawr.');
  for (const x of all) expect(x.text.replace(/https:\S+/g, '')).not.toMatch(/\b(your|week|open|with|gym|run|and|privacy|stop|delete|keep|next|last|sunday|change|lectures|first|back)\b/i);
});
