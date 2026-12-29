// v149: an unticked "tips and offers" box with a way out, and a reminder on the phone an hour before each session.
// Runs the real functions (week-mail, push) and database scripts in the pretend world of week-mail.js, then the page with a pretend phone.
const { test, expect } = require('@playwright/test');
const crypto = require('crypto');
const { world, pack, SITE, FN } = require('./week-mail');
const { watchErrors, noSidewaysScroll, nothingLeaves } = require('./helpers');

const PLAN = pack({ lectures: { 0: [9, 10, 11] } });
const ITEMS = [[0, 6, 0, 'Upper body', 45], [1, 4, 1, 'Easy run', 30]];
const PUSH = 'https://db.test/functions/v1/push';

test.describe('the functions', () => {
  test.skip(({ colorScheme }) => colorScheme === 'dark', 'no pages here, so once is enough');
  let w;
  test.beforeAll(async () => { w = await world(); });
  test.beforeEach(async () => { await w.reset('2027-01-11T10:00:00Z'); });   // a Monday
  test.afterAll(async () => { await w.close(); });
  const week = (o = {}) => ({ do: 'send', to: 'sam@example.com', plan: PLAN, lang: 'en', items: ITEMS, ...o });
  const tips = () => w.sql('select email, source, ok_at is not null as ok from public.tips_list order by email');
  const key = async () => (await w.sql('select key from public.week_mail'))[0].key;

  test('nobody is on the list without ticking the box, and a tick counts only once their inbox is shown', async () => {
    await w.ask(week());
    expect(await tips()).toEqual([]);
    expect(w.mails[0].text).not.toContain('tips and offers');
    await w.ask(week({ tips: true }));
    expect(await tips()).toEqual([{ email: 'sam@example.com', source: 'week', ok: false }]);
    expect(w.mails[1].text).toContain('You also ticked “tips and offers”.');
    await w.ask({ do: 'look', key: await key() });
    expect(await tips()).toEqual([{ email: 'sam@example.com', source: 'week', ok: true }]);
    await w.ask({ do: 'stop', key: await key() });
    expect(await tips()).toEqual([]);
  });

  test('the stop button in a mail app, and the link in a tips email, take them off', async () => {
    await w.ask(week({ tips: true }));
    await w.run(new Request(`${FN}?k=${await key()}`, { method: 'POST' }));
    expect(await tips()).toEqual([]);
    await w.ask(week({ tips: true }));
    const [{ token }] = await w.sql('select token from public.tips_list');
    await w.sql('delete from public.week_mail');   // 30 days later
    await w.ask({ do: 'stop', key: token });
    expect(await tips()).toEqual([]);
  });

  test('a new account is listed only if ticked and confirmed, stays off after stopping, and goes with the account', async () => {
    await w.sql(`insert into auth.users (email, raw_user_meta_data) values ('Ana@example.com', '{"tips":"1"}'), ('bo@example.com', '{}')`);
    expect(await tips()).toEqual([]);
    await w.sql('update auth.users set email_confirmed_at = now()');
    expect(await tips()).toEqual([{ email: 'ana@example.com', source: 'account', ok: true }]);
    await w.sql('delete from public.tips_list');
    await w.sql('update auth.users set email_confirmed_at = now()');
    expect(await tips()).toEqual([]);
    await w.sql(`insert into public.tips_list (email, source) values ('bo@example.com', 'week')`);
    await w.sql(`delete from auth.users where email = 'bo@example.com'`);
    expect(await tips()).toEqual([]);
  });

  // a pretend phone: its own keys, so the message can be unlocked the way a real one would
  const phone = () => { const e = crypto.createECDH('prime256v1'); e.generateKeys(); const auth = crypto.randomBytes(16); return { e, auth, sub: { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', keys: { p256dh: e.getPublicKey('base64url'), auth: auth.toString('base64url') } } }; };
  const open = (p, body) => {
    const salt = body.subarray(0, 16), pub = body.subarray(21, 21 + body[20]), data = body.subarray(21 + body[20]);
    const h = (s, ikm, info, n) => Buffer.from(crypto.hkdfSync('sha256', ikm, s, info, n));
    const ikm = h(p.auth, p.e.computeSecret(pub), Buffer.concat([Buffer.from('WebPush: info\0'), p.e.getPublicKey(), pub]), 32);
    const d = crypto.createDecipheriv('aes-128-gcm', h(salt, ikm, 'Content-Encoding: aes128gcm\0', 16), h(salt, ikm, 'Content-Encoding: nonce\0', 12));
    d.setAuthTag(data.subarray(data.length - 16));
    const out = Buffer.concat([d.update(data.subarray(0, data.length - 16)), d.final()]);
    return JSON.parse(out.subarray(0, out.length - 1).toString());
  };
  const call = async (body, origin = SITE) => { const r = await w.pushRun(new Request(PUSH, { method: 'POST', headers: { origin }, body: JSON.stringify(body) })); return { status: r.status, ...(await r.json()) }; };
  // Monday: gym at 12:00 straight after a lecture
  const save = (p, o = {}) => call({ do: 'save', sub: p.sub, lang: 'en', items: [[0, 6, 0, 'Upper body', 45, 1]], ...o });

  test('one reminder, an hour before, that only that phone can read, signed with our key', async () => {
    const p = phone(), { key: pub } = await call({ do: 'key' });
    expect((await call({ do: 'key' })).key).toBe(pub);
    expect(await w.hour()).toBeNull();
    expect((await save(p)).ok).toBe(true);
    w.now = Date.parse('2027-01-11T11:00:05Z');
    expect(await w.hour()).toEqual({ sent: 1, failed: 0 });
    expect(await w.hour()).toEqual({ sent: 0, failed: 0 });   // never twice
    const [m] = w.pushed;
    expect(open(p, Buffer.from(m.body))).toEqual({ title: 'Gym at 12:00', body: 'Upper body, 45 min, after your lecture.', url: '/?src=push#planner' });
    const [, t, k] = /^vapid t=([^,]+), k=(.+)$/.exec(m.headers.Authorization);
    const [head, claims, sig] = t.split('.'), raw = Buffer.from(k, 'base64url');
    const key = crypto.createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: raw.subarray(1, 33).toString('base64url'), y: raw.subarray(33).toString('base64url') } });
    expect(k).toBe(pub);
    expect(crypto.verify('sha256', Buffer.from(`${head}.${claims}`), { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(sig, 'base64url'))).toBe(true);
    expect(JSON.parse(Buffer.from(claims, 'base64url')).aud).toBe('https://fcm.googleapis.com');
  });

  test('a phone that has gone is forgotten, and only real push services and our own words are used', async () => {
    const p = phone();
    for (const endpoint of ['https://evil.test/x', 'http://fcm.googleapis.com/x', 'https://fcm.googleapis.com.evil.test/x', 'https://169.254.169.254/']) {
      expect((await call({ do: 'save', sub: { ...p.sub, endpoint }, items: [] })).error).toBe('phone');
    }
    expect((await save(p, { items: [[0, 6, 0, 'Buy at evil.test', 45]] })).ok).toBe(true);
    w.push = 410; w.now = Date.parse('2027-01-11T11:00:05Z');
    await w.hour();
    expect(open(p, Buffer.from(w.pushed[0].body)).body).toBe('Gym session, 45 min.');
    expect(await w.sql('select 1 from public.push_subs')).toEqual([]);
    expect((await call({ do: 'save' }, 'https://evil.test')).status).toBe(403);
  });
});

test.describe('the page', () => {
  async function phone(page, { able = true, permission = 'granted' } = {}) {
    await nothingLeaves(page);
    await page.addInitScript(({ able, permission }) => {
      const state = window.__phone = { sub: null };
      if (!able) { delete window.PushManager; return; }
      window.PushManager = window.PushManager || function () {};
      window.Notification = { permission, requestPermission: () => Promise.resolve(permission) };
      const reg = { pushManager: { getSubscription: () => Promise.resolve(state.sub), subscribe: () => { state.sub = { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', unsubscribe: () => { state.sub = null; return Promise.resolve(true); }, toJSON: () => ({ endpoint: 'https://fcm.googleapis.com/fcm/send/abc', keys: {} }) }; return Promise.resolve(state.sub); } } };
      Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { ready: Promise.resolve(reg), getRegistration: () => Promise.resolve(reg), register: () => Promise.resolve(reg), addEventListener() {} } });
    }, { able, permission });
    const asked = [];
    await page.route(/functions\/v1\/(push|week-mail)$/, (r) => { asked.push(JSON.parse(r.request().postData())); return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, key: Buffer.alloc(65, 4).toString('base64url') }) }); });
    return asked;
  }
  const plan = async (page, remind = true) => { await page.goto('/#planner'); await page.click('[data-qsday="0"]'); if (!remind && await page.locator('#qsPush').isVisible()) await page.uncheck('#qsPush'); await page.click('#qsGo'); await expect(page.locator('#ready')).toBeVisible(); };

  test('the tips box starts empty and is only sent when ticked', async ({ page }) => {
    const errors = watchErrors(page), asked = await phone(page);
    await plan(page, false);
    await expect(page.locator('#mcTips')).not.toBeChecked();
    await page.fill('#mcIn', 'sam@example.com'); await page.click('#mcGo');
    await expect.poll(() => asked.length).toBe(1);
    expect(asked[0].tips).toBe(false);
    await page.click('#mcAgain'); await page.fill('#mcIn', 'sam@example.com'); await page.check('#mcTips'); await page.click('#mcGo');
    await expect.poll(() => asked.length).toBe(2);
    expect(asked[1].tips).toBe(true);
    await page.goto('/#signup');
    await expect(page.locator('#cpSuTips')).not.toBeChecked();
    await noSidewaysScroll(page);
    expect(errors).toEqual([]);
  });

  test('reminders come on with "Make my plan" unless the box is unticked', async ({ page }) => {
    const errors = watchErrors(page), asked = await phone(page);
    await page.goto('/#planner');
    await expect(page.locator('#qsPush')).toBeChecked();
    await noSidewaysScroll(page);
    await plan(page);
    await expect.poll(() => asked.some((a) => a.do === 'save')).toBe(true);
    await page.waitForTimeout(2500);   // the plan redraws meanwhile, and must not switch them off again
    expect(asked.some((a) => a.do === 'off')).toBe(false);
    await expect(page.locator('#toast')).toContainText('Reminders are on');
    await page.click('#pushOpen');
    await expect(page.locator('#puGo')).toHaveText('Turn off reminders');
    expect(errors).toEqual([]);
  });

  test('reminders go on with one tap, follow the plan, and come off again', async ({ page }) => {
    const errors = watchErrors(page), asked = await phone(page);
    await plan(page, false);
    await page.click('#readyPush');
    await page.click('#puGo');
    await expect(page.locator('#puGo')).toHaveText('Turn off reminders');
    const saved = asked.find((a) => a.do === 'save');
    expect(saved.items.length).toBeGreaterThan(0);
    expect(saved.items[0]).toHaveLength(6);
    await noSidewaysScroll(page);
    await page.click('#puGo');
    await expect(page.locator('#puMsg')).toHaveText('Reminders are off.');
    await expect.poll(() => asked.some((a) => a.do === 'off')).toBe(true);
    expect(errors).toEqual([]);
  });

  test('blocked notifications are said plainly', async ({ page }) => {
    await phone(page, { permission: 'denied' });
    await plan(page, false);
    await page.click('#pushOpen'); await page.click('#puGo');
    await expect(page.locator('#puMsg')).toContainText('are blocked');
  });

  test('a browser that can’t take notifications is offered nothing', async ({ page }) => {
    await phone(page, { able: false });
    await plan(page);
    await expect(page.locator('#pushOpen')).toBeHidden();
    await expect(page.locator('#readyPush')).toBeHidden();
  });
});
