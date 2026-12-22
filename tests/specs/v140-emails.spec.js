// v140: the emails that plans which renew must send (UK rules for plans bought from 1 January 2027).
// Runs the real payment function (supabase/functions/stripe-webhook) against a pretend Stripe, database and email service,
// with a clock that can be moved. Nothing here touches the real ones.
const { test, expect } = require('@playwright/test');
const { createHmac, randomUUID } = require('crypto');
const { readFileSync } = require('fs');

const DAY = 86400, realNow = Date.now, realFetch = globalThis.fetch, realError = console.error;
const at = (s) => Date.parse(s + (s.length === 10 ? 'T14:30:00Z' : 'Z')) / 1000;
const ENV = { SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'service', STRIPE_SECRET_KEY: 'sk_live_pretend', STRIPE_WEBHOOK_SECRET: 'whsec_pretend', RESEND_API_KEY: 're_pretend' };
const ADDRESS = readFileSync(require('path').join(__dirname, '../../index.html'), 'utf8').match(/business: \{ address: '([^']+)' \}/)[1];   // what the site shows
let handler, w, notices;

test.skip(({ colorScheme }) => colorScheme === 'dark', 'no pages here, so once is enough');
test.beforeAll(() => {
  globalThis.Deno = { env: { get: (k) => ENV[k] }, serve: (f) => { handler = f; } };
  require('../../supabase/functions/stripe-webhook/index.ts');
  notices = require('../../supabase/functions/stripe-webhook/notices.ts');
});
test.beforeEach(() => { w = world('2027-01-05'); globalThis.fetch = w.fetch; Date.now = () => w.now * 1000; console.error = () => {}; });   // the function writes failures to its log, and some tests make it fail on purpose
test.afterEach(() => { globalThis.fetch = realFetch; Date.now = realNow; console.error = realError; });

function world(start) {
  const w = { now: at(start), mails: [], db: { entitlements: {}, stripe_events: {}, gift_claims: {}, plan_emails: { ready: { id: 'ready', kind: 'ready' } }, job_tickets: {}, launch_settings: {} }, subs: {}, invoices: {}, events: [], links: [], linkEdits: [], resend: 'up', n: 0 };
  const KEY = { entitlements: 'user_id', stripe_events: 'id', gift_claims: 'session_id', plan_emails: 'id', job_tickets: 'id', launch_settings: 'key' };
  const say = (b, status = 200) => new Response(status === 204 ? null : JSON.stringify(b), { status });
  const seen = {};   // what Resend remembers for a day
  w.fetch = async (url, init = {}) => {
    const u = new URL(url), m = init.method || 'GET', q = u.searchParams, body = init.body;
    if (u.host === 'db.test') {
      const name = u.pathname.split('/').pop(), t = w.db[name], pre = (init.headers || {}).Prefer || '';
      const hits = Object.values(t).filter((r) => [...q].every(([k, v]) => {
        if (['select', 'on_conflict'].includes(k)) return true;
        if (v === 'is.null') return r[k] == null;
        if (v.startsWith('eq.')) return String(r[k]) === v.slice(3);
        if (v.startsWith('gte.')) return r[k] >= v.slice(4);
        if (v.startsWith('in.(')) return v.slice(4, -1).split(',').map((x) => JSON.parse(x)).includes(r[k]);
        throw new Error('database question not understood: ' + url);
      }));
      if (m === 'GET') return say(hits);
      if (m === 'PATCH') { hits.forEach((r) => Object.assign(r, JSON.parse(body))); return say(null, 204); }
      if (m === 'DELETE') { hits.forEach((r) => delete t[r[KEY[name]]]); return say(hits); }
      const row = JSON.parse(body), id = row[KEY[name]];
      if (t[id]) { if (pre.includes('ignore')) return say(null, 201); if (!pre.includes('merge')) return say({}, 409); }
      t[id] = Object.assign(t[id] || {}, row, name === 'plan_emails' ? { sent_at: w.now } : {}); return say(null, 201);
    }
    if (u.host === 'api.resend.com') {
      if (w.resend === 'down') return say({ message: 'down' }, 500);
      if (w.resend === 'busy') { w.resend = 'up'; return say({ message: 'slow down' }, 429); }
      const id = init.headers['Idempotency-Key'], x = JSON.parse(body);
      if (seen[id] && w.now - seen[id] < DAY) return say({ message: 'already used' }, 409);
      seen[id] = w.now; w.mails.push({ ...x, id, on: notices.ukDay(w.now), to: x.to[0] }); return say({ id: 'mail-' + (++w.n) });
    }
    if (u.host !== 'api.stripe.com') throw new Error('unexpected address ' + url);
    const p = u.pathname.replace('/v1/', ''), copy = (x) => JSON.parse(JSON.stringify(x));
    if (p === 'subscriptions') return say({ data: Object.values(w.subs).filter((s) => s.status !== 'canceled').map((s) => ({ ...copy(s), customer: { id: s.customer, email: w.email } })), has_more: false });
    if (p.startsWith('subscriptions/')) return say(copy(w.subs[p.split('/')[1]]));
    if (p === 'invoices/create_preview') return w.preview === 'down' ? say({}, 500) : say({ total: w.preview ?? price(w.subs[new URLSearchParams(body).get('subscription')]) });
    if (p.startsWith('invoices/')) return say(w.invoices[p.split('/')[1]]);
    if (p.startsWith('customers/')) return say({ email: w.email });
    if (p === 'events') return say({ data: w.events.filter((e) => q.getAll('types[]').includes(e.type) && e.created >= Number(q.get('created[gte]'))), has_more: false });
    if (p === 'payment_links') return say({ data: copy(w.links), has_more: false });
    if (p.startsWith('payment_links/')) { const l = w.links.find((x) => x.id === p.split('/')[1]), msg = new URLSearchParams(body).get('custom_text[submit][message]'); l.custom_text = { submit: { message: msg } }; w.linkEdits.push(l.id); return say(l); }
    if (p === 'checkout/sessions') return say({ data: [] });
    if (p === 'billing_portal/configurations') return say({ data: [{ active: true, features: { subscription_cancel: { enabled: !w.noCancel } } }] });
    throw new Error('unexpected Stripe question ' + url);
  };
  w.email = 'sam@example.com';
  return w;
}
const price = (sub) => sub.items.data[0].price.unit_amount;
// Send one Stripe event to the function, signed the way Stripe signs it.
async function post(type, object, over = {}) {
  const ev = { id: over.id || 'evt_' + (++w.n), type, created: w.now, livemode: over.livemode ?? true, data: { object: JSON.parse(JSON.stringify(object)) } };
  w.events.push(ev);
  const body = JSON.stringify(ev), sig = createHmac('sha256', over.secret || ENV.STRIPE_WEBHOOK_SECRET).update(`${Math.floor(w.now)}.${body}`).digest('hex');
  return handler(new Request('https://db.test/functions/v1/Stripe-webhook', { method: 'POST', body, headers: { 'stripe-signature': `t=${Math.floor(w.now)},v1=${sig}` } }));
}
const monthsOn = (sec, k, dom) => { const d = new Date(sec * 1000), y = d.getUTCFullYear(), m = d.getUTCMonth() + k; return Date.UTC(y, m, Math.min(dom, new Date(Date.UTC(y, m + 1, 0)).getUTCDate()), d.getUTCHours(), d.getUTCMinutes()) / 1000; };
function charge(sub, pence) { const id = 'in_' + (++w.n); w.invoices[id] = { id, total: pence, amount_paid: pence }; sub.latest_invoice = id; }
// Someone pays on Stripe's page. plan: monthly, yearly or club; freeDays: a free start.
async function buy(plan, { freeDays = 0, uid = 'user-1' } = {}) {
  const pence = plan === 'club' ? 3000 : plan === 'yearly' ? 1999 : 299, every = plan === 'yearly' ? 'year' : 'month', start = w.now, pay = start + freeDays * DAY;
  const sub = w.subs['sub_' + (++w.n)] = { id: 'sub_' + w.n, customer: 'cus_1', status: freeDays ? 'trialing' : 'active', created: start, start_date: start, billing_cycle_anchor: pay, trial_end: freeDays ? pay : null, canceled_at: null, cancel_at: null, cancel_at_period_end: false, ended_at: null,
    items: { data: [{ quantity: 1, current_period_start: start, current_period_end: freeDays ? pay : monthsOn(start, every === 'year' ? 12 : 1, new Date(start * 1000).getUTCDate()), price: { unit_amount: pence, recurring: { interval: every, interval_count: 1 }, metadata: {} } }] } };
  charge(sub, freeDays ? 0 : pence);
  const session = { id: 'cs_' + w.n, mode: 'subscription', created: start, subscription: sub.id, customer: 'cus_1', client_reference_id: uid, amount_total: freeDays ? 0 : pence, customer_details: { email: w.email } };
  const res = await post('checkout.session.completed', session);
  return { sub, session, res };
}
const update = (sub) => post('customer.subscription.updated', sub);
async function cancel(sub, how = {}) {
  sub.canceled_at = w.now;
  if (how.now) { sub.status = 'canceled'; sub.ended_at = w.now; if (how.reason) sub.cancellation_details = { reason: how.reason }; return post('customer.subscription.deleted', sub); }
  sub.cancel_at_period_end = true; return update(sub);
}
// The daily run, started the way the database starts it.
async function daily() {
  const id = randomUUID(); w.db.job_tickets[id] = { id, made_at: new Date(w.now * 1000).toISOString() };
  return handler(new Request('https://db.test/functions/v1/Stripe-webhook', { method: 'POST', body: '{}', headers: { 'x-ll-ticket': id } }));
}
// Let days go by: Stripe takes payments and ends plans when they are due, and the daily run happens at 9am.
async function until(day) {
  for (let t = Math.floor(w.now / DAY) * DAY + DAY + 9 * 3600; notices.ukDay(t) <= day; t += DAY) {
    for (const sub of Object.values(w.subs)) {
      const it = sub.items.data[0]; if (sub.status === 'canceled' || it.current_period_end > t) continue;
      w.now = it.current_period_end;
      if (sub.cancel_at_period_end) { sub.status = 'canceled'; sub.ended_at = w.now; await post('customer.subscription.deleted', sub); continue; }
      const step = it.price.recurring.interval === 'year' ? 12 : 1;
      it.current_period_start = w.now; it.current_period_end = monthsOn(w.now, step, new Date(sub.billing_cycle_anchor * 1000).getUTCDate());
      sub.status = 'active'; charge(sub, price(sub)); await update(sub);
    }
    w.now = t; expect((await daily()).status).toBe(200);
  }
}
const list = () => w.mails.map((m) => [m.on, m.id.split(':')[0]]);

test('signing up for monthly Plus switches it on and sends the plan in writing, once', async () => {
  const { sub, session, res } = await buy('monthly');
  expect(res.status).toBe(200);
  expect(w.db.entitlements['user-1']).toMatchObject({ status: 'active', plan: 'monthly', stripe_subscription_id: sub.id });
  expect(w.mails).toHaveLength(1);
  const m = w.mails[0];
  expect(m).toMatchObject({ to: 'sam@example.com', from: 'LectureLift <hello@lecturelift.co.uk>', reply_to: 'hello@lecturelift.co.uk', bcc: ['hello@lecturelift.co.uk'], subject: 'Your Plus plan in writing' });
  for (const s of ['LectureLift Plus, £2.99 a month.', 'You paid £2.99 on 5 January 2027. Your next payment is £2.99 on 5 February 2027, and then £2.99 every month.', 'until you cancel. There is no minimum time, so the least you can pay is £2.99.', 'https://lecturelift.co.uk/cancel', 'until the end of 19 January 2027', 'The first reminder is for your payment on 5 July 2027', 'Lewis James Pitman, trading as LectureLift, ' + ADDRESS + '.', 'Consumer Rights Act 2015']) expect(m.text).toContain(s);
  expect(m.html).toContain('<a href="https://lecturelift.co.uk/cancel"');
  for (const x of [m.text, m.html, m.subject]) expect(x).not.toMatch(/undefined|null|NaN|Invalid/);
  await post('checkout.session.completed', session, { id: 'evt_again' });   // Stripe can send the same thing twice
  await post('checkout.session.completed', session, { id: 'evt_again' });
  await until('2027-01-10');
  expect(w.mails).toHaveLength(1);
});
test('a payment message that is not from Stripe is refused, and test payments do nothing', async () => {
  const session = { id: 'cs_fake', mode: 'payment', payment_status: 'paid', created: w.now, client_reference_id: 'user-1', customer_details: { email: 'x@example.com' } };
  expect((await post('checkout.session.completed', session, { secret: 'whsec_wrong' })).status).toBe(400);
  expect((await post('checkout.session.completed', session, { livemode: false })).status).toBe(200);
  expect(w.db.entitlements).toEqual({}); expect(w.mails).toEqual([]);
});
test('monthly Plus: a reminder 10 days before about every sixth payment, and nothing in between', async () => {
  await buy('monthly');
  await until('2028-03-01');
  expect(list()).toEqual([['2027-01-05', 'welcome'], ['2027-06-25', 'remind'], ['2027-12-26', 'remind']]);
  const m = w.mails[1];
  expect(m.subject).toBe('Your monthly Plus renews on 5 July 2027 for £2.99');
  for (const s of ['you will be charged £2.99 on 5 July 2027 unless you cancel first', 'The price hasn’t changed.', 'The payment after that: 5 August 2027', 'Cancel by the end of 4 July 2027', 'Cancel my plan: https://lecturelift.co.uk/cancel']) expect(m.text).toContain(s);
});
test('yearly Plus: two reminders before each payment, then a new 14 days to change your mind', async () => {
  await buy('yearly');
  expect(w.mails[0].text).toContain('LectureLift Plus, £19.99 a year, which is about £1.67 a month.');
  expect(w.mails[0].text).toContain('The first time is from 5 January 2028 to the end of 19 January 2028');
  await until('2029-02-01');
  expect(list()).toEqual([['2027-01-05', 'welcome'], ['2027-12-06', 'early'], ['2027-12-26', 'remind'], ['2028-01-05', 'renewed'], ['2028-12-06', 'early'], ['2028-12-26', 'remind'], ['2029-01-05', 'renewed']]);
  expect(w.mails[3].subject).toBe('Your Plus plan has renewed: you have 14 days to change your mind');
  for (const s of ['Your 14 days start on 5 January 2028 and finish at the end of 19 January 2028.', 'we pay back the full £19.99 within 14 days', 'You don’t have to give a reason']) expect(w.mails[3].text).toContain(s);
  expect(w.mails[3].text).not.toContain('Cancel my plan');   // this notice has to be about the refund and nothing else
});
test('a free start: a reminder before the first payment, and 14 days to change your mind after it', async () => {
  await buy('monthly', { freeDays: 14 });
  for (const s of ['It is free until 19 January 2027. Unless you cancel before then, you pay £2.99 on 19 January 2027', 'You get 14 days again from your first payment, until the end of 2 February 2027.']) expect(w.mails[0].text).toContain(s);
  await until('2027-03-01');
  expect(list()).toEqual([['2027-01-05', 'welcome'], ['2027-01-09', 'remind'], ['2027-01-19', 'renewed']]);
  expect(w.mails[1].text).toContain('This is your first payment on this plan.');
});
test('cancelling is confirmed straight away, once each time, and never followed by a reminder', async () => {
  const { sub } = await buy('monthly');
  await until('2027-06-20');
  await cancel(sub);
  expect(list().slice(1)).toEqual([['2027-06-20', 'ended']]);
  expect(w.mails[1].subject).toBe('You’ve cancelled your monthly Plus plan');
  for (const s of ['It ends on 5 July 2027, and you won’t be charged again.', 'You keep Plus until then.', 'switch it back on before 5 July 2027']) expect(w.mails[1].text).toContain(s);
  expect(w.mails[1].text).not.toContain('money back');
  // changes their mind, then cancels after all
  Object.assign(sub, { canceled_at: null, cancel_at_period_end: false }); w.now += 3600; await update(sub);
  expect(w.mails).toHaveLength(2);
  w.now += 3600; await cancel(sub);
  expect(w.mails).toHaveLength(3);
  await until('2027-08-01');   // the plan stops by itself on 5 July
  expect(w.db.entitlements['user-1'].status).toBe('canceled');
  expect(w.mails).toHaveLength(3);
});
test('cancelling inside the 14 days: told about the refund, and told again when the plan is stopped', async () => {
  const { sub } = await buy('yearly');
  await until('2027-01-08'); await cancel(sub);
  expect(w.mails[1].text).toContain('You are still inside your 14 days to change your mind, which finish at the end of 19 January 2027. If you would rather stop now and have your £19.99 back, reply to this email');
  w.now += DAY; await cancel(sub, { now: true });   // Lewis stops it in Stripe and refunds the payment
  expect(list().slice(1)).toEqual([['2027-01-08', 'ended'], ['2027-01-09', 'ended']]);
  expect(w.mails[2].text).toContain('was cancelled and ended on 9 January 2027. You won’t be charged again.');
  expect(w.mails[2].text).toContain('all of your money back within 14 days');
  await until('2027-01-20'); expect(w.mails).toHaveLength(3);
});
test('a plan that stops because the card stopped working says so, and doesn’t say "you cancelled"', async () => {
  const { sub } = await buy('monthly');
  await until('2027-02-20'); await cancel(sub, { now: true, reason: 'payment_failed' });
  expect(w.mails[1].subject).toBe('Your monthly Plus plan has ended');
  expect(w.mails[1].text).toContain('We couldn’t take your last payment');
});
test('if the email service is down, Plus still works, Lewis is told, and the email goes out the next day', async () => {
  w.resend = 'down';
  const { res } = await buy('monthly');
  expect(res.status).toBe(200); expect(w.db.entitlements['user-1'].status).toBe('active'); expect(w.mails).toEqual([]);
  w.now += DAY; expect((await daily()).status).toBe(500);
  w.resend = 'busy'; w.now += DAY; expect((await daily()).status).toBe(200);   // "too many at once" is tried again a second later
  expect(list()).toEqual([['2027-01-07', 'welcome']]);
  // no email address at Stripe: nobody to write to, so Lewis gets a note instead
  w.email = null; await buy('yearly', { uid: 'user-2' }); w.now += DAY; expect((await daily()).status).toBe(500);
  expect(w.mails.at(-1)).toMatchObject({ to: 'hello@lecturelift.co.uk', subject: 'LectureLift: 1 plan email didn’t go out' });
  expect(w.mails.at(-1).text).toContain('no email address in Stripe'); expect(w.mails.at(-1).bcc).toBeUndefined();
});
test('only the database can start the daily run, and each ticket works once', async () => {
  const go = (id) => handler(new Request('https://db.test/f', { method: 'POST', headers: { 'x-ll-ticket': id } })), id = randomUUID();
  for (const bad of ['1', randomUUID(), 'x'.repeat(36)]) expect((await go(bad)).status).toBe(400);
  w.db.job_tickets[id] = { id, made_at: new Date((w.now - 1000) * 1000).toISOString() };
  expect((await go(id)).status).toBe(400);   // too old
  w.db.job_tickets[id] = { id, made_at: new Date(w.now * 1000).toISOString() };
  expect((await go(id)).status).toBe(200); expect((await go(id)).status).toBe(400);
  expect(w.db.launch_settings.plan_emails_last_run.value).toContain('plans 0 sent 0 failed 0');
});
test('the very first daily run sends Lewis one email, so a missing or wrong key shows up straight away', async () => {
  w.db.plan_emails = {}; w.resend = 'down';
  expect((await daily()).status).toBe(500);
  expect(w.db.launch_settings.plan_emails_last_run.value).toContain('sent 0 failed 2');   // the first email, and the note that it failed
  w.resend = 'up'; w.now += 600; expect((await daily()).status).toBe(200);
  expect(w.mails).toHaveLength(1);
  expect(w.mails[0]).toMatchObject({ to: 'hello@lecturelift.co.uk', subject: 'LectureLift: plan emails are on' }); expect(w.mails[0].bcc).toBeUndefined();
  w.now += DAY; await daily(); expect(w.mails).toHaveLength(1);
});
test('plans that start at the end of a month are reminded about the right day', async () => {
  for (const [start, days] of [['2027-08-31', ['2028-02-29', '2028-08-31']], ['2027-10-31', ['2028-04-30', '2028-10-31']], ['2027-03-28', ['2027-09-28', '2028-03-28']]]) {
    w = world(start); globalThis.fetch = w.fetch;
    await buy('monthly'); await until(notices.addDays(days[1], 5));
    expect(Object.values(w.db.plan_emails).filter((r) => r.kind === 'remind').map((r) => r.about), start).toEqual(days);
  }
});
test('the reminder gives both prices when the price changes', async () => {
  const { sub } = await buy('yearly');
  await until('2027-12-01'); sub.items.data[0].price.unit_amount = 2499;
  await until('2027-12-10');
  expect(w.mails[1].subject).toBe('Your yearly Plus renews on 5 January 2028 for £24.99');
  expect(w.mails[1].text).toContain('Your last payment: £19.99. This one is £5 more.');
});
test('the term pass and the gift are confirmed in writing too', async () => {
  const base = { mode: 'payment', payment_status: 'paid', created: w.now, amount_total: 799, customer: 'cus_1', customer_details: { email: w.email } };
  await post('checkout.session.completed', { ...base, id: 'cs_term', client_reference_id: 'user-1' });
  await post('checkout.session.completed', { ...base, id: 'cs_gift', client_reference_id: 'gift' });
  await post('checkout.session.completed', { ...base, id: 'cs_lost', client_reference_id: null });
  expect(w.mails.map((m) => m.subject)).toEqual(['Your term pass in writing', 'Your gift pass: the link to send', 'Your term pass in writing']);
  expect(w.mails[0].text).toContain('It ends by itself on 30 March 2027. There is nothing to cancel');
  expect(w.mails[1].text).toContain('https://lecturelift.co.uk/?gift=' + w.db.gift_claims.cs_gift.code);
  expect(w.mails[2].text).toContain('We couldn’t match this payment to a LectureLift account');
  await until('2027-05-01'); expect(w.mails).toHaveLength(3);
});
test('someone with weeks left on a term pass keeps them when they start a plan', async () => {
  await post('checkout.session.completed', { id: 'cs_term', mode: 'payment', payment_status: 'paid', created: w.now, amount_total: 799, customer: 'cus_1', client_reference_id: 'user-1', customer_details: { email: w.email } });
  const end = w.db.entitlements['user-1'].current_period_end;
  w.now += DAY; await buy('club');
  expect(w.db.entitlements['user-1']).toMatchObject({ plan: 'club', status: 'active', bonus_until: end });
  w.now += DAY; await buy('monthly', { uid: 'user-2' });
  expect(w.db.entitlements['user-2'].bonus_until).toBeUndefined();
});
test('Lewis is told if people can no longer cancel on Stripe’s page', async () => {
  expect((await daily()).status).toBe(200);
  w.noCancel = true; w.now += DAY;
  expect((await daily()).status).toBe(500);
  expect(w.mails.at(-1)).toMatchObject({ to: 'hello@lecturelift.co.uk' });
  expect(w.mails.at(-1).text).toContain('cancelling is switched off in Stripe');
});
test('Stripe’s own page says how to cancel next to its Subscribe button', async () => {
  const link = (id, unit_amount, interval, trial) => ({ id, subscription_data: trial ? { trial_period_days: trial } : null, custom_text: { submit: null }, line_items: { data: [{ price: { unit_amount, recurring: interval ? { interval, interval_count: 1 } : null } }] } });
  w.links = [link('monthly', 299, 'month'), link('yearly', 1999, 'year', 14), link('term', 799), link('club', 3000, 'month')];
  await daily(); expect(w.linkEdits).toEqual(['monthly', 'yearly', 'club']);
  await daily(); expect(w.linkEdits).toHaveLength(3);   // left alone once they are right
  const words = Object.fromEntries(w.links.map((l) => [l.id, l.custom_text.submit?.message]));
  expect(words.monthly).toContain('You pay £2.99 today, then £2.99 every month until you cancel.');
  expect(words.yearly).toContain('You pay nothing for 14 days, then £19.99 every year until you cancel.');
  expect(words.club).toContain('£30 every month');
  for (const id of ['monthly', 'yearly', 'club']) { expect(words[id].length).toBeLessThanOrEqual(1200); expect(words[id]).toContain('lecturelift.co.uk/cancel'); }
});
