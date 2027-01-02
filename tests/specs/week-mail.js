// A pretend world for the week-mail function (v144): the real function, the real database script in a small Postgres that runs
// inside Node, and a pretend Resend that keeps every email it is given. Nothing here touches the real ones.
const { PGlite } = require('@electric-sql/pglite');
const { readFileSync } = require('fs');
const { join } = require('path');

const SITE = 'https://lecturelift.co.uk', FN = 'https://db.test/functions/v1/week-mail';
const ENV = { SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'service', RESEND_API_KEY: 're_pretend' };
const real = { fetch: globalThis.fetch, now: Date.now, error: console.error };

// What Supabase already has before the script runs.
const BEFORE = `
  create schema auth; create table auth.users (id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb, email_confirmed_at timestamptz);
  create role anon; create role authenticated; create role service_role bypassrls;
  create table public.event_counts (day date not null default current_date, event text not null, src text not null default '', n integer not null default 0, primary key (day, event, src));
  create table public.launch_settings (key text primary key, value text not null);
  create table public.job_tickets (id uuid primary key default gen_random_uuid(), made_at timestamptz not null default now());
  create schema cron; create table cron.jobs (name text primary key, at text, run text);
  create function cron.schedule(text, text, text) returns bigint language sql as $$ insert into cron.jobs values ($1, $2, $3) on conflict (name) do update set at = $2, run = $3; select 1::bigint $$;
  create schema net; create table net.sent (id serial, url text, headers jsonb);
  create function net.http_post(url text, body jsonb default '{}', params jsonb default '{}', headers jsonb default '{}', timeout_milliseconds integer default 1000) returns bigint language sql as $$ insert into net.sent (url, headers) values (url, headers) returning id::bigint $$;`;

async function world(start = '2026-12-23T10:20:00Z') {
  const pg = await PGlite.create(), sql = readFileSync(join(__dirname, '../../tools/supabase-v144.sql'), 'utf8');
  await pg.exec(BEFORE);
  await pg.exec(sql); await pg.exec(sql);   // it says it is safe to run twice
  const more = readFileSync(join(__dirname, '../../tools/supabase-v149.sql'), 'utf8');   // the tips list and phone reminders
  await pg.exec(more); await pg.exec(more);
  for (const v of ['v150', 'v151']) {       // v150: Sundays straight from the box on the site, and the pause. v151: the Sunday before lectures start again
    const next = readFileSync(join(__dirname, `../../tools/supabase-${v}.sql`), 'utf8');
    await pg.exec(next); await pg.exec(next);
  }
  let handler;
  globalThis.Deno = { env: { get: (k) => ENV[k] }, serve: (f) => { handler = f; } };
  const file = require.resolve('../../supabase/functions/week-mail/index.ts'); delete require.cache[file];
  const fn = require(file);
  const w = { fn, mails: [], log: [], resend: 'up', now: Date.parse(start), push: 201, pushed: [] };
  // the reminders function, in the same pretend world
  let pushHandler;
  globalThis.Deno.serve = (f) => { pushHandler = f; };
  const other = require.resolve('../../supabase/functions/push/index.ts'); delete require.cache[other];
  w.pushFn = require(other);
  // An empty table and a clean inbox for the next test, at a time of its own.
  w.reset = async (at = start) => { w.now = Date.parse(at); w.mails.length = w.log.length = w.pushed.length = 0; w.resend = 'up'; w.push = 201; await pg.exec('truncate public.tips_list, public.push_subs, auth.users, public.week_mail, public.week_mail_days, public.job_tickets, public.launch_settings, net.sent'); };
  const say = (b, status = 200) => new Response(JSON.stringify(b), { status });
  const seen = {};
  const pretend = async (url, init = {}) => {
    const u = new URL(url);
    if (u.href === 'https://db.test/rest/v1/rpc/week_mail_do') {
      if (init.headers.Authorization !== 'Bearer service') return say({}, 401);
      const { rows } = await pg.query('set role service_role').then(() => pg.query('select public.week_mail_do($1::jsonb) as r', [JSON.stringify(JSON.parse(init.body).a)])).finally(() => pg.query('reset role'));
      return say(rows[0].r);
    }
    const other = /^https:\/\/db\.test\/rest\/v1\/rpc\/(tips_do|push_do)$/.exec(u.href);
    if (other) {
      if (init.headers.Authorization !== 'Bearer service') return say({}, 401);
      const { rows } = await pg.query('set role service_role').then(() => pg.query(`select public.${other[1]}($1::jsonb) as r`, [JSON.stringify(JSON.parse(init.body).a)])).finally(() => pg.query('reset role'));
      return say(rows[0].r);
    }
    if (w.push && /^https:\/\/(fcm\.googleapis\.com|web\.push\.apple\.com)\//.test(u.href)) { w.pushed.push({ url: u.href, ...init }); return new Response(null, { status: w.push }); }
    if (u.href === 'https://api.resend.com/emails') {
      const id = init.headers['Idempotency-Key'], x = JSON.parse(init.body);
      if (w.resend === 'slow') { w.resend = 'up'; return say({ name: 'rate_limit_exceeded' }, 429); }
      if (w.resend === 'full') return say({ name: 'daily_quota_exceeded' }, 429);
      if (w.resend === 'refuses') return say({ name: 'validation_error' }, 422);
      if (w.resend === 'down') return say({ name: 'application_error' }, 500);
      if (!seen[id]) { seen[id] = 1; w.mails.push({ ...x, id, to: x.to[0] }); }
      return say({ id: 'mail' });
    }
    throw new Error('unexpected address ' + url);
  };
  // Everything happens inside here: the pretend internet, a clock that can be moved (the database follows it too), and the function's log.
  let busy = 0;   // several requests can be on the go at once: the real ones come back after the last
  const inside = async (job) => {
    if (!busy++) { globalThis.fetch = pretend; Date.now = () => w.now; console.error = (...a) => w.log.push(a.join(' ')); }
    try { return await job(); } finally { if (!--busy) { globalThis.fetch = real.fetch; Date.now = real.now; console.error = real.error; } }
  };
  w.run = (request) => inside(() => handler(request));
  w.pushRun = (request) => inside(() => pushHandler(request));
  // What the database does on the hour. Returns the function's answer, or null if no phone is waiting.
  w.hour = async () => {
    const [{ id }] = await w.rows('select public.run_push() as id'); if (id == null) return null;
    const [post] = await w.rows('select * from net.sent order by id desc limit 1');
    const r = await w.pushRun(new Request(post.url.replace(/^https:\/\/[^/]+/, 'https://db.test'), { method: 'POST', headers: post.headers, body: '{}' }));
    return r.ok ? r.json() : r.text();
  };
  w.sql = (q) => inside(async () => (await pg.query(q)).rows);
  w.ask = async (body, { origin = SITE, from = '', method = 'POST' } = {}) => {
    const r = await w.run(new Request(FN, { method, headers: { ...(origin ? { origin } : {}), 'x-forwarded-for': from }, body: method === 'POST' ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined }));
    const text = await r.text();
    return { status: r.status, headers: r.headers, ...(text ? JSON.parse(text) : {}) };
  };
  w.rows = (q = 'select * from public.week_mail order by email') => inside(async () => (await pg.query(q)).rows);
  // What the database does at 5pm and 6pm on a Sunday. Returns the function's answer, or null if there was nobody to email.
  w.sunday = async () => {
    const [{ id }] = await w.rows('select public.run_sunday_emails() as id'); if (id == null) return null;
    const [post] = await w.rows('select * from net.sent order by id desc limit 1');
    const r = await w.run(new Request(post.url.replace(/^https:\/\/[^/]+/, 'https://db.test'), { method: 'POST', headers: post.headers, body: '{}' }));
    return r.ok ? r.json() : r.text();
  };
  w.close = () => pg.close();
  return w;
}

// Turns "Mon 9 10 11, Wed 9" into the planner's one-line week. gym and run are day numbers, Monday = 0.
function pack({ lectures = {}, gym = [0, 2, 4], run = [1, 3], goal = 'muscle', when = 'fit', len = 45, runLen = 30, sport = 'general' } = {}) {
  const grid = [0, 1, 2, 3, 4, 5, 6].map((d) => [...Array(16)].map((_, s) => (lectures[d] || []).includes(s + 6) ? 1 : 0).join('')).join('');
  const bits = (on) => [0, 1, 2, 3, 4, 5, 6].map((d) => +on.includes(d)).join('');
  return ['1', grid, goal, bits(gym), bits(run), when, len, runLen, sport, 1].join('.');
}

module.exports = { world, pack, SITE, FN };
