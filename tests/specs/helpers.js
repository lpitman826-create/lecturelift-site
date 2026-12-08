// Shared helpers: collect page errors, set up a free profile on the device, and a fake Supabase for account tests.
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

// A fake Supabase for account tests (nothing here ever touches the real one).
// state.grants = false copies the live database before the v88 fix: signed-in people may not read or write user_data.
// state.refresh = function(body) (may be async) returning {status, json} to control how token renewal answers.
// state.userData[userId] = {data, updated_at} is the account copy; state.pushes and state.refreshes count what the page did.
async function mockAccounts(context, state) {
  state.users = state.users || {}; state.userData = state.userData || {}; state.calls = state.calls || [];
  if (state.grants === undefined) state.grants = true;
  state.pushes = 0; state.refreshes = 0;
  await context.route(/supabase\.co\//, async (route) => {
    const req = route.request(), u = req.url(), m = req.method();
    let body = null; try { body = req.postData() ? JSON.parse(req.postData()) : null; } catch (e) {}
    const json = (b, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });
    state.calls.push(m + ' ' + u.replace(/^https:\/\/[^/]+/, ''));
    const session = (usr) => ({ access_token: 'at-' + usr.id, refresh_token: 'rt-' + usr.id, expires_in: 3600, user: { id: usr.id, email: usr.email, user_metadata: { display_name: usr.name } } });
    if (u.includes('/auth/v1/signup')) {
      if (state.users[body.email]) return json({ msg: 'User already registered' }, 400);
      const usr = state.users[body.email] = { id: 'uid-' + (Object.keys(state.users).length + 1), email: body.email, password: body.password, name: (body.data || {}).display_name || '' };
      return json(session(usr));
    }
    if (u.includes('/auth/v1/token?grant_type=password')) {
      const usr = state.users[body.email];
      if (!usr || usr.password !== body.password) return json({ error_description: 'Invalid login credentials', error_code: 'invalid_credentials' }, 400);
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
    if (u.includes('/auth/v1/user')) { const usr = Object.values(state.users)[0]; return json({ id: usr.id, email: usr.email, user_metadata: { display_name: usr.name } }); }
    if (u.includes('/rest/v1/user_data')) {
      if (!state.grants) return json({ code: '42501', message: 'permission denied for table user_data' }, 403);
      if (m === 'GET') { const uid = /user_id=eq\.([^&]+)/.exec(u)[1]; const row = state.userData[uid]; return json(row ? [{ data: row.data, updated_at: row.updated_at }] : []); }
      if (m === 'POST') { state.userData[body.user_id] = { data: body.data, updated_at: body.updated_at }; state.pushes++; return route.fulfill({ status: 201, body: '' }); }
    }
    if (u.includes('/rest/v1/entitlements')) return json([]);
    if (u.includes('/rpc/')) return json(null);
    return json([]);
  });
}

// Pretend the phone was locked or the app was switched away from: the page is hidden, and it saves what it is holding.
async function pageHidden(page) {
  await page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
}

module.exports = { watchErrors, withProfile, noSidewaysScroll, mockAccounts, pageHidden };
