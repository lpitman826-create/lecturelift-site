// Shared helpers: collect page errors, set up a free profile on the device, and a fake Supabase for account tests.
const crypto = require('crypto');
const { expect } = require('@playwright/test');

function watchErrors(page) {
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  return errors;
}

async function withProfile(page, name = 'Test') {
  await page.addInitScript((n) => {
    try { localStorage.setItem('lecturelift-profile-v1', JSON.stringify({ name: n })); } catch (e) {}
  }, name);
}

async function noSidewaysScroll(page) {
  const wide = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(wide, 'page scrolls sideways').toBe(false);
}

// For tests that open the live address: only pages served by the test, and nothing leaves this computer, so the real visit counts and
// databases never hear from a test (v144). Call it before the test's own routes. Returns what the page tried to send to the database.
// The site's service worker stays off too: it does its own fetching, past any route a test sets, and would bring in pages from the real site.
async function nothingLeaves(page) {
  const sent = [];
  await page.addInitScript(() => { delete Navigator.prototype.serviceWorker; });
  await page.route((u) => u.hostname !== 'localhost', (r) => { if (/supabase\.co$/.test(new URL(r.request().url()).hostname)) sent.push(r.request().url()); return r.fulfill({ status: 200, body: '' }); });
  return sent;
}

// A fake Supabase for account tests (nothing here ever touches the real one).
// state.grants = false copies the live database before the v88 fix: signed-in people may not read or write user_data.
// state.refresh = function(body) (may be async) returning {status, json} to control how token renewal answers.
// state.confirm = true copies the live site: signing up only sends an email, and emailLink(state) gives the address in it.
// state.rpc(name, body) and state.rest(url, method) can answer database calls (undefined = the usual empty answer).
// state.userData[userId] = {data, updated_at} is the account copy; state.pushes and state.refreshes count what the page did.
async function mockAccounts(context, state) {
  state.users = state.users || {}; state.userData = state.userData || {}; state.calls = state.calls || [];
  if (state.grants === undefined) state.grants = true;
  state.pushes = 0; state.refreshes = 0;
  await context.route(/buy\.stripe\.com\//, (route) => route.fulfill({ status: 200, contentType: 'text/html', body: 'Stripe' }));
  await context.route(/supabase\.co\//, async (route) => {
    const req = route.request(), u = req.url(), m = req.method();
    let body = null; try { body = req.postData() ? JSON.parse(req.postData()) : null; } catch (e) {}
    const json = (b, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });
    state.calls.push(m + ' ' + u.replace(/^https:\/\/[^/]+/, ''));
    const person = (usr) => ({ id: usr.id, email: usr.email, user_metadata: Object.assign({ display_name: usr.name }, usr.meta || {}) });
    const session = (usr) => ({ access_token: 'at-' + usr.id, refresh_token: 'rt-' + usr.id, expires_in: 3600, user: person(usr) });
    if (u.includes('/auth/v1/signup')) {
      if (state.users[body.email]) return json({ msg: 'User already registered' }, 400);
      const usr = state.users[body.email] = { id: 'uid-' + (Object.keys(state.users).length + 1), email: body.email, password: body.password, name: (body.data || {}).display_name || '', meta: body.data || {} };
      if (state.confirm) return json({ id: usr.id, email: usr.email, confirmation_sent_at: new Date().toISOString() });   // like the live site: no sign-in until the email link is opened
      return json(session(usr));
    }
    if (u.includes('/auth/v1/resend')) { (state.resent = state.resent || []).push(body); return json({}); }
    if (u.includes('/auth/v1/token?grant_type=password')) {
      const usr = state.users[body.email];
      if (!usr || usr.password !== body.password) return json({ error_description: 'Invalid login credentials', error_code: 'invalid_credentials' }, 400);
      return json(session(usr));
    }
    if (u.includes('/auth/v1/token?grant_type=id_token')) {      // Google's note: like Supabase, only take it if it was made for the question this page asked (nonce)
      const c = JSON.parse(Buffer.from(body.id_token.split('.')[1], 'base64url').toString());
      if (body.provider !== 'google' || c.nonce !== crypto.createHash('sha256').update(body.nonce).digest('hex')) return json({ msg: 'Nonces mismatch', error_code: 'validation_failed' }, 400);
      const usr = state.users[c.email] = state.users[c.email] || { id: 'uid-' + (Object.keys(state.users).length + 1), email: c.email, name: '', meta: { full_name: c.name, avatar_url: c.picture } };
      return json(session(usr));
    }
    if (u.includes('/auth/v1/token?grant_type=refresh_token')) {
      state.refreshes++;
      const r = state.refresh ? await state.refresh(body) : null;
      if (r && r.raw !== undefined) return route.fulfill({ status: r.status, contentType: 'text/html', body: r.raw });   // not the account server's format, e.g. a wifi login page
      if (r) return json(r.json, r.status);
      const usr = Object.values(state.users)[0];
      return json(session(usr));
    }
    if (u.includes('/auth/v1/logout')) return route.fulfill({ status: 204, body: '' });
    if (u.includes('/auth/v1/user')) {
      const usr = Object.values(state.users)[0];
      if (m === 'PUT' && body.data) { usr.meta = Object.assign({}, usr.meta, body.data); Object.keys(usr.meta).forEach((k) => { if (usr.meta[k] === null) delete usr.meta[k]; }); }
      return json(person(usr));
    }
    if (u.includes('/rest/v1/user_data')) {
      if (!state.grants) return json({ code: '42501', message: 'permission denied for table user_data' }, 403);
      if (m === 'GET') { const uid = /user_id=eq\.([^&]+)/.exec(u)[1]; const row = state.userData[uid]; return json(row ? [{ data: row.data, updated_at: row.updated_at }] : []); }
      if (m === 'POST') { state.userData[body.user_id] = { data: body.data, updated_at: body.updated_at }; state.pushes++; return route.fulfill({ status: 201, body: '' }); }
    }
    if (u.includes('/rest/v1/entitlements')) return json([]);
    if (u.includes('/rpc/')) { const r = state.rpc ? state.rpc(u.split('/rpc/')[1].split('?')[0], body) : null; return json(r === undefined ? null : r); }
    if (state.rest) { const r = state.rest(u, m); if (r !== undefined) return json(r); }
    return json([]);
  });
}

// Pretend the phone was locked or the app was switched away from: the page is hidden, and it saves what it is holding.
async function pageHidden(page) {
  await page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
}

// The address in the "confirm your email" message, as Supabase sends people back to the site.
function emailLink(state) {
  const usr = Object.values(state.users)[0];
  return `/#access_token=at-${usr.id}&expires_in=3600&refresh_token=rt-${usr.id}&token_type=bearer&type=signup`;
}

// Sign out is on the Settings page (v141).
async function signOut(page) {
  await page.evaluate(() => { location.hash = '#settings'; });
  await page.click('#appOut');
}

// the site's own settings, with the plans that renew on sale, off sale or on sale until a day
const onSale = (page, v) => page.addInitScript((subs) => { let c; Object.defineProperty(window, 'LL_CONFIG', { configurable: true, get: () => c, set: (x) => { x.plus.subs = subs; c = x; } }); }, v);

// v151: after a plan the box asks when lectures start again, while a Monday in weekMail.starts is still to come. Without one it asks about every Sunday, as it does for most of the year.
// These tests are about that box, so they don't depend on the day they run.
const noDates = (page) => page.addInitScript(() => { let c; Object.defineProperty(window, 'LL_CONFIG', { configurable: true, get: () => c, set: (x) => { if (x.weekMail) x.weekMail.starts = []; c = x; } }); });

// What they see once "Create account" has gone through (v151)
const checkEmail = async (page, to = 'sam@example.com') => { await expect(page.locator('#cpSent')).toBeVisible(); await expect(page.locator('#cpSent strong:visible')).toHaveText(to); await expect(page.locator('#cpSignup')).toBeHidden(); };

// "Continue with Google", switched on for a test, with a stand-in for Google's own page: it notes what we asked for and sends the person straight back.
// person: what Google says about them, or null for someone who taps Cancel. Returns the list of questions asked.
async function withGoogle(page, context, person = {}) {
  const asked = [], b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  await page.addInitScript(() => { let c; Object.defineProperty(window, 'LL_CONFIG', { configurable: true, get: () => c, set: (x) => { x.accounts.google = 'test-1.apps.googleusercontent.com'; c = x; } }); });
  await context.route(/accounts\.google\.com\//, (route) => {
    const q = Object.fromEntries(new URL(route.request().url()).searchParams); asked.push(q);
    const note = b64({ alg: 'RS256' }) + '.' + b64(Object.assign({ iss: 'https://accounts.google.com', aud: q.client_id, nonce: q.nonce, email: 'sian@example.com', name: 'Siân Rees', given_name: 'Siân', picture: 'https://example.com/p.jpg' }, person)) + '.sig';
    route.fulfill({ status: 302, headers: { location: q.redirect_uri + '#' + (person ? 'id_token=' + note : 'error=access_denied') + '&state=' + q.state } });
  });
  return asked;
}

const WED = '2026-12-02T11:20:00';                      // a Wednesday in term time, just before a gym session
// lectures: Mon 9-11, Tue 10-12, Wed 9-12, Thu 9-10 and 11-13, Fri 10-12. Gym Mon Wed Fri, runs Tue Thu.
const LECT = Array.from({ length: 7 }, () => Array(16).fill(0));
[[0, 9, 11], [1, 10, 12], [2, 9, 12], [3, 9, 10], [3, 11, 13], [4, 10, 12]].forEach(([d, a, b]) => { for (let h = a; h < b; h++) LECT[d][h - 6] = 1; });
const WEEK = { lect: LECT, goal: 'muscle', train: [1, 0, 1, 0, 1, 0, 0], runDays: [0, 1, 0, 1, 0, 0, 0], when: 'mid', len: 45, runLen: 30, sport: 'general', smart: true, gymProg: 'none', runProg: 'none', done: {} };
const training = { session_id: 'x1', squad_id: 's1', squad_name: 'Met Rugby', day: '2026-12-02', start_time: '18:00', title: 'Training', kind: 'training', venue: 'Pitch 3', in_count: 9, out_count: 2, member_count: 16, my_status: '', is_coach: false };
const match = { session_id: 'x2', squad_id: 's1', squad_name: 'Met Rugby', day: '2026-12-05', start_time: '14:00', title: 'Swansea (A)', kind: 'match', venue: 'Fairwood', in_count: 14, out_count: 1, member_count: 16, my_status: '', is_coach: false };

// Sam, signed in on that Wednesday. opt: squad false (no squad), coach true, week false (nothing planned yet), lang 'cy', paid (their Plus row), sale 'on' or 'off' (the plans that renew).
async function samsWeek(page, context, opt = {}) {
  const state = { users: { 'sam@example.com': { id: 'uid-1', email: 'sam@example.com', password: 'long-enough', name: 'Sam' } }, replies: [], rows: opt.squad === false ? [] : [Object.assign({}, training), Object.assign({}, match)] };
  state.rpc = (name, body) => {
    if (name === 'my_squad_sessions') return state.rows.map((r) => Object.assign({}, r, { is_coach: !!opt.coach }));
    if (name === 'rsvp_session') { state.replies.push(body); state.rows.find((r) => r.session_id === body.p_session).my_status = body.p_status; return null; }
    if (name === 'my_club_plus') return false;
    return name === 'get_partner' || name === 'squad_attendance' ? [] : null;
  };
  state.rest = (u, m) => {
    if (m !== 'GET' || opt.squad === false) return undefined;
    if (u.includes('/rest/v1/squad_members')) return opt.coach ? [] : [{ squad_id: 's1', display_name: 'Sam', squads: { name: 'Met Rugby', join_code: 'ABCD2345' } }];
    if (u.includes('/rest/v1/squads')) return opt.coach ? [{ id: 's1', name: 'Met Rugby', join_code: 'ABCD2345', squad_members: [{ count: 16 }] }] : [];
    if (u.includes('/rest/v1/squad_notes')) return [{ squad_id: 's1', day: 2, note: 'Bring boots', squads: { name: 'Met Rugby' } }];
    return undefined;
  };
  await mockAccounts(context, state);
  if (opt.paid) await context.route(/rest\/v1\/entitlements/, (r) => r.fulfill({ json: [opt.paid] }));
  if (opt.sale) await onSale(page, opt.sale);
  await page.clock.install({ time: new Date(WED) });
  await page.addInitScript(([week, lang, own]) => {
    if (sessionStorage.getItem('seeded')) return; sessionStorage.setItem('seeded', '1');
    localStorage.setItem('lecturelift-profile-v1', JSON.stringify({ name: 'Sam' }));
    localStorage.setItem('ll-auth-v1', JSON.stringify({ access_token: 'x', refresh_token: 'y', user_id: 'uid-1', email: 'sam@example.com', name: 'Sam', expires_at: Date.now() + 86400000 }));
    if (own) { localStorage.setItem('lecturelift-week-v3', JSON.stringify(week)); localStorage.setItem('lecturelift-wkstart-v1', '2026-11-30'); }
    if (lang) localStorage.setItem('ll-lang-v1', lang);
  }, [WEEK, opt.lang || '', opt.week !== false]);
  return state;
}

module.exports = { nothingLeaves, watchErrors, withProfile, noSidewaysScroll, mockAccounts, pageHidden, emailLink, signOut, onSale, samsWeek, withGoogle, noDates, checkEmail };
