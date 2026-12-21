// Offline (v139): club info seen before shows with no signal, "I'm in" is kept and sent when the signal returns.
// The database is mocked; state.down makes every database call fail like a dead signal.
const { test, expect } = require('@playwright/test');
const { watchErrors, withProfile } = require('./helpers');

function future(n) { const d = new Date(); d.setDate(d.getDate() + n); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }

test('club info shows offline and an RSVP made offline is sent when back online', async ({ page }) => {
  const errors = watchErrors(page), state = { down: false, mine: null, rsvps: [] };
  await withProfile(page, 'Sam');
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('ll-auth-v1', JSON.stringify({ access_token: 'x', refresh_token: 'y', user_id: 'u-1', email: 's@example.com', name: 'Sam', expires_at: Date.now() + 3600000 })); }
  });
  await page.route(/supabase\.co\//, async (route) => {
    if (state.down) return route.abort('internetdisconnected');
    const u = route.request().url(), m = route.request().method();
    const json = (b) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });
    if (u.includes('/rpc/rsvp_session')) { const b = JSON.parse(route.request().postData()); state.rsvps.push(b); state.mine = b.p_status || null; return json(null); }
    if (u.includes('/rpc/my_squad_sessions')) return json([{ session_id: 'sess-1', squad_id: 's1', squad_name: 'Met Rugby', day: future(2), start_time: '18:00', title: 'Pitch training', is_coach: false, my_status: state.mine, in_count: 3, out_count: 1, member_count: 6, kind: 'training', venue: 'Pitch 3' }]);
    if (u.includes('/rest/v1/squad_members') && m === 'GET') return json([{ squad_id: 's1', display_name: 'Sam', squads: { name: 'Met Rugby', join_code: 'ABCD2345' } }]);
    return json([]);
  });
  await page.goto('/#club');
  await expect(page.locator('body')).toContainText('Pitch training');
  state.down = true;
  await page.reload();
  await expect(page.locator('body')).toContainText('Pitch training');
  await expect(page.locator('#ocBar')).toContainText(/saved|offline/i);
  // answer offline
  await page.locator('button:has-text("I’m in")').first().click();
  await expect.poll(() => page.evaluate(() => (JSON.parse(localStorage.getItem('ll-offline-queue-v1') || '[]')).length)).toBe(1);
  expect(state.rsvps.length).toBe(0);
  // signal returns
  state.down = false;
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect.poll(() => state.rsvps.length).toBe(1);
  expect(state.rsvps[0]).toMatchObject({ p_session: 'sess-1', p_status: 'in' });
  await expect.poll(() => page.evaluate(() => (JSON.parse(localStorage.getItem('ll-offline-queue-v1') || '[]')).length)).toBe(0);
  expect(errors.filter((e) => !/Failed to load resource|ERR_/.test(e))).toEqual([]);
});
