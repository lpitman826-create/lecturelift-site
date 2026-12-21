// Club sessions (v133): a coach adds a session and sees attendance, a player says "I'm in", the weekly summary, and the public club page.
// The database is mocked, so these tests never touch Supabase.
const { test, expect } = require('@playwright/test');
const { watchErrors, withProfile, noSidewaysScroll } = require('./helpers');

function future(n) { const d = new Date(); d.setDate(d.getDate() + n); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }

async function setup(page, state, asCoach) {
  await withProfile(page, 'Sam');
  await page.addInitScript(() => {
    localStorage.setItem('ll-auth-v1', JSON.stringify({ access_token: 'x', refresh_token: 'y', user_id: 'u-1', email: 's@example.com', name: 'Sam', expires_at: Date.now() + 3600000 }));
  });
  await page.route(/supabase\.co\//, async (route) => {
    const u = route.request().url(), m = route.request().method();
    const json = (b) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });
    if (u.includes('/rpc/add_squad_session')) { state.added = JSON.parse(route.request().postData()); state.sessions.push(true); return json('sess-1'); }
    if (u.includes('/rpc/rsvp_session')) { state.rsvp = JSON.parse(route.request().postData()); state.mine = state.rsvp.p_status || null; return json(null); }
    if (u.includes('/rpc/my_squad_sessions')) {
      return json(state.sessions.length || !asCoach ? [{ session_id: 'sess-1', squad_id: 's1', squad_name: 'Met Rugby', day: future(2), start_time: '18:00', title: 'Pitch training',
        is_coach: !!asCoach, my_status: state.mine || null, in_count: state.mine === 'in' ? 4 : 3, out_count: 1, member_count: 6 }] : []);
    }
    if (u.includes('/rpc/squad_attendance')) return json([{ session_id: 'sess-1', display_name: 'Priya', status: 'none' }, { session_id: 'sess-1', display_name: 'Tom', status: 'in' }]);
    if (u.includes('/rest/v1/squad_sessions') && m === 'DELETE') { state.deleted = true; state.sessions.length = 0; return route.fulfill({ status: 204, body: '' }); }
    if (u.includes('/rpc/squad_by_code')) return json([{ name: 'Met Rugby' }]);
    if (u.includes('squad_members?select=display_name,busy')) return json([{ display_name: 'Priya', busy: ['0 0'] }, { display_name: 'Tom', busy: ['0 0', '1 3'] }]);
    if (u.includes('/rest/v1/squads') && m === 'GET') return json(asCoach ? [{ id: 's1', name: 'Met Rugby', join_code: 'ABCD2345', squad_members: [{ count: 6 }] }] : []);
    if (u.includes('/rest/v1/squad_members') && m === 'GET') return json(asCoach ? [] : [{ squad_id: 's1', display_name: 'Sam', squads: { name: 'Met Rugby', join_code: 'ABCD2345' } }]);
    return json([]);
  });
}

test('a coach adds a session, sees who has not replied and copies a weekly summary', async ({ page, context }) => {
  const errors = watchErrors(page), state = { sessions: [] };
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await setup(page, state, true);
  await page.goto('/#club');
  const row = page.locator('#ssList details.sess-ed');
  await row.locator('summary').click();
  await row.locator('input[type=text][id^=sst]').fill('Pitch training');
  await row.locator('input[type=date]').fill(future(2));
  await row.locator('button:has-text("Add session")').click();
  await expect.poll(() => state.added).toMatchObject({ p_squad: 's1', p_title: 'Pitch training', p_time: '18:00' });
  await expect(row).toContainText('Pitch training');
  await expect(row).toContainText('No reply yet: Priya');
  await row.locator('button:has-text("Copy weekly summary")').click();
  const txt = row.locator('textarea');
  await expect(txt).toHaveValue(/LectureLift week ahead: Met Rugby/);
  await expect(txt).toHaveValue(/3 in, 1 can’t make it, 2 no reply/);
  await expect(txt).toHaveValue(/Please reply: Priya/);
  await expect(txt).toHaveValue(/Best slot for another session: /);
  await row.locator('button:has-text("Delete session")').click();
  await row.locator('button:has-text("Tap again to confirm")').click();
  await expect.poll(() => state.deleted).toBe(true);
  await noSidewaysScroll(page);
  expect(errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([]);
});

test('a player taps I\u2019m in and the choice is saved; tapping again clears it', async ({ page }) => {
  const errors = watchErrors(page), state = { sessions: [] };
  await setup(page, state, false);
  await page.goto('/#club');
  const box = page.locator('#jnSessList');
  await expect(box).toContainText('Pitch training');
  await box.locator('button:has-text("I\u2019m in")').click();
  await expect.poll(() => state.rsvp).toEqual({ p_session: 'sess-1', p_status: 'in' });
  await expect(box.locator('button:has-text("I\u2019m in")')).toHaveAttribute('aria-pressed', 'true');
  await box.locator('button:has-text("I\u2019m in")').click();
  await expect.poll(() => state.rsvp).toEqual({ p_session: 'sess-1', p_status: '' });
  await noSidewaysScroll(page);
  expect(errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([]);
});

test('the public club page shows the squad, its next sessions and a join button', async ({ page }) => {
  const errors = watchErrors(page);
  await page.route(/supabase\.co\/rest\/v1\/rpc\/squad_hub/, (route) => route.fulfill({ status: 200, contentType: 'application/json',
    body: JSON.stringify({ name: 'Met Rugby', players: 12, sessions: [{ day: future(3), time: '18:00', title: 'Pitch training' }] }) }));
  await page.goto('/club/hub/?c=abcd2345');
  await expect(page.locator('h1')).toHaveText('Met Rugby');
  await expect(page.locator('#hMeta')).toContainText('12 players');
  await expect(page.locator('#hList')).toContainText('Pitch training');
  await expect(page.locator('#hJoin')).toHaveAttribute('href', '/?join=ABCD2345');
  await noSidewaysScroll(page);
  expect(errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([]);
});

test('the club page without a code explains what is missing', async ({ page }) => {
  await page.goto('/club/hub/');
  await expect(page.locator('#hMeta')).toContainText('missing its squad code');
});
