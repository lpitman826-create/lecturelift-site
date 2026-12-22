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
    if (u.includes('/rpc/add_squad_sessions')) { state.added = JSON.parse(route.request().postData()); state.sessions.push(true); return json('sess-1'); }
    if (u.includes('/rpc/rsvp_session')) { state.rsvp = JSON.parse(route.request().postData()); state.mine = state.rsvp.p_status || null; return json(null); }
    if (u.includes('/rpc/my_squad_sessions')) {
      return json(state.sessions.length || !asCoach ? [{ session_id: 'sess-1', squad_id: 's1', squad_name: 'Met Rugby', day: future(2), start_time: '18:00', title: 'Pitch training',
        is_coach: !!asCoach, my_status: state.mine || null, in_count: state.mine === 'in' ? 4 : 3, out_count: 1, member_count: 6, kind: 'match', venue: 'Pitch 3' }] : []);
    }
    if (u.includes('/rpc/set_squad_message')) { state.message = JSON.parse(route.request().postData()); return json(null); }
    if (u.includes('/rpc/squad_history')) return json([{ display_name: 'Tom', said_in: 8, said_out: 1, no_reply: 1, total: 10 }]);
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
  await expect.poll(() => state.added).toMatchObject({ p_squad: 's1', p_title: 'Pitch training', p_time: '18:00', p_weeks: 1, p_kind: 'training' });
  await expect(row).toContainText('Pitch training');
  await expect(row).toContainText('No reply yet: Priya');
  await row.locator('button:has-text("Copy weekly summary")').click();
  const txt = row.locator('textarea');
  await expect(txt).toHaveValue(/LectureLift week ahead: Met Rugby/);
  await expect(txt).toHaveValue(/3 in, 1 can’t make it, 2 no reply/);
  await expect(txt).toHaveValue(/Please reply: Priya/);
  await expect(txt).toHaveValue(/Best slot for another session: /);
  await expect(row).toContainText('Available: Tom');
  await row.locator('button:has-text("Nudge those who haven")').click();
  await expect(txt).toHaveValue(/Reminder: Pitch training on .* at Pitch 3\. .*Priya/);
  await row.locator('button:has-text("Replies this season")').click();
  await expect(row).toContainText('Tom: in for 8 of 10 sessions');
  await row.locator('button:has-text("Delete session")').click();
  await row.locator('button:has-text("Tap again to confirm")').click();
  await expect.poll(() => state.deleted).toBe(true);
  await noSidewaysScroll(page);
  expect(errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([]);
});

test('repeat weekly sends the number of weeks and the match type', async ({ page }) => {
  const state = { sessions: [] };
  await setup(page, state, true);
  await page.goto('/#club');
  const row = page.locator('#ssList details.sess-ed');
  await row.locator('summary').click();
  await row.locator('input[type=text][id^=sst]').fill('Cardiff Uni');
  await row.locator('select[id^=ssk]').selectOption('match');
  await row.locator('select[id^=ssr]').selectOption('8');
  await row.locator('input[id^=ssv]').fill('Cathays Park');
  await row.locator('input[type=date]').fill(future(2));
  await row.locator('button:has-text("Add session")').click();
  await expect.poll(() => state.added).toMatchObject({ p_weeks: 8, p_kind: 'match', p_venue: 'Cathays Park', p_title: 'Cardiff Uni' });
});

test('a session today is in the day on the Today page, with one-tap replies', async ({ page }) => {
  const state = { sessions: [] };
  await setup(page, state, false);
  await page.route(/supabase\.co\/rest\/v1\/rpc\/my_squad_sessions/, (route) => {
    const d = new Date(), iso = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([{ session_id: 'sess-1', squad_id: 's1', squad_name: 'Met Rugby', day: iso, start_time: '18:00', title: 'Pitch training', is_coach: false, my_status: null, in_count: 1, out_count: 0, member_count: 6, kind: 'training', venue: null }]) });
  });
  await page.goto('/#app');
  const row = page.locator('#appDayList .tl-i.squad');
  await expect(row.locator('.tl-t')).toHaveText('18:00');
  await expect(row).toContainText('Pitch training');
  await expect(row).toContainText('Met Rugby');
  await row.locator('button:has-text("I\u2019m in")').click();
  await expect.poll(() => state.rsvp).toEqual({ p_session: 'sess-1', p_status: 'in' });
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

test('the role choice shows only the coach tools or only the player tools, and is remembered', async ({ page }) => {
  const errors = watchErrors(page), state = { sessions: [] };
  await setup(page, state, false);
  // not in a squad and nothing chosen yet: both sides show
  let member = false;
  await page.route(/supabase\.co\/rest\/v1\/squad_members\?select=squad_id/, (r) => (member ? r.fallback() : r.fulfill({ status: 200, contentType: 'application/json', body: '[]' })));
  await page.goto('/#club');
  await expect(page.locator('#ssCoach')).toBeVisible();
  await expect(page.locator('#ssPlayer')).toBeVisible();
  // v140: someone who is already in a squad gets the player side without choosing
  member = true;
  await page.reload();
  await expect(page.locator('#rolePlayer')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#ssCoach')).toBeHidden();
  await expect(page.locator('#ssPlayer')).toBeVisible();
  // a choice is remembered
  await page.click('#roleCoach');
  await expect(page.locator('#ssPlayer')).toBeHidden();
  await page.reload();
  await expect(page.locator('#jnList')).toContainText('Met Rugby');
  await expect(page.locator('#ssPlayer')).toBeHidden();
  await expect(page.locator('#ssCoach')).toBeVisible();
  await page.click('#rolePlayer');
  await expect(page.locator('#ssCoach')).toBeHidden();
  await expect(page.locator('#ssPlayer')).toBeVisible();
  expect(errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([]);
});

test('a coach sees the next session and headcount at the top, with add, invite and nudge', async ({ page, context }) => {
  const errors = watchErrors(page), state = { sessions: [true] };
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await setup(page, state, true);
  await page.goto('/#club');
  const home = page.locator('#clCoachHome');
  await expect(home).toBeVisible();
  await expect(home).toContainText('Met Rugby');
  await expect(home).toContainText('Next:');
  await expect(home).toContainText('Pitch training');
  await expect(home).toContainText('2 no reply');
  await expect(page.locator('#view-club')).toHaveAttribute('data-role', 'coach');
  await home.locator('button:has-text("Copy invite link")').click();
  await expect(home.locator('#chMsg')).toContainText('Invite link copied');
  await home.locator('button:has-text("Nudge")').click();
  await expect(home.locator('#chMsg')).toContainText('Nudge copied');
  await home.locator('button:has-text("Add a session")').click();
  await expect(page.locator('#ssList details.sess-ed')).toHaveAttribute('open', '');
  expect(errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([]);
});

test('the last session details are remembered and "same again next week" adds the next one', async ({ page }) => {
  const state = { sessions: [true] };
  await setup(page, state, true);
  await page.addInitScript(() => localStorage.setItem('ll-sess-last-v1', JSON.stringify({ title: 'Pitch training', time: '19:30', venue: 'Pitch 3', kind: 'training' })));
  await page.goto('/#club');
  const row = page.locator('#ssList details.sess-ed');
  await row.locator('summary').click();
  await expect(row.locator('input[type=time]')).toHaveValue('19:30');
  await expect(row.locator('input[id^=sst]')).toHaveValue('Pitch training');
  await expect(row.locator('input[id^=ssv]')).toHaveValue('Pitch 3');
  await row.locator('button:has-text("Same again next week")').click();
  await expect.poll(() => state.added).toMatchObject({ p_squad: 's1', p_time: '18:00', p_title: 'Pitch training', p_weeks: 1 });
});

test('a signed-out player with an invite sees the squad name and sign-up buttons', async ({ page }) => {
  await withProfile(page, 'Sam');
  await page.route(/supabase\.co\/rest\/v1\/rpc\/squad_by_code/, (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([{ name: 'Met Rugby' }]) }));
  await page.goto('/?join=abcd2345');
  await expect(page.locator('#ssJoinName')).toHaveText('Met Rugby');
  await expect(page.locator('#view-club')).toHaveAttribute('data-role', 'player');
  await page.click('#ssJoinSignup');
  expect(await page.evaluate(() => window.LLWhy.get())).toBe('squad:ABCD2345');
});

test('the coach view runs off the server squad: no typing, busy times come in, a free time becomes a session, the message reaches players', async ({ page }) => {
  const errors = watchErrors(page), state = { sessions: [true] };
  await setup(page, state, true);
  await page.goto('/#club');
  await page.click('#clTry');
  const ad = page.locator('#clubAdmin');
  await expect(ad).toBeVisible();
  await expect(ad).toHaveAttribute('data-linked', '1');
  await expect(page.locator('#adLinkedNote')).toContainText('Met Rugby');
  await expect(page.locator('#adLinkedNote')).toContainText('2 players joined');
  // the typing and local-only steps are gone
  await expect(page.locator('#sqNames')).toBeHidden();
  await expect(page.locator('#adSec3')).toBeHidden();
  await expect(page.locator('#adSec5')).toBeHidden();
  await expect(page.locator('#bzManual')).toBeHidden();
  // free times come from the players' own busy times; pick a time and add a session there
  await page.locator('#adSec2 summary').click();
  await expect(page.locator('#fwGrid button').first()).toBeVisible();
  await page.locator('#fwGrid button[data-d="2"][data-b="1"]').click();
  await expect(page.locator('#adSlotAdd')).toBeVisible();
  await page.click('#adSlotAdd');
  const ed = page.locator('#ssList details.sess-ed');
  await expect(ed).toHaveAttribute('open', '');
  await expect(ed.locator('input[type=time]')).toHaveValue('12:30');
  const dayOfWeek = await ed.locator('input[type=date]').evaluate((i) => new Date(i.value + 'T12:00:00').getDay());
  expect(dayOfWeek).toBe(3); // Wednesday
  // message goes to the server
  await page.locator('#adSec7 summary').click();
  await page.fill('#msgText', 'Pitch moved to 6pm');
  await page.click('#msgPost');
  await expect.poll(() => state.message).toEqual({ p_squad: 's1', p_msg: 'Pitch moved to 6pm' });
  expect(errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([]);
});

test('a player sees the coach message under their squad', async ({ page }) => {
  const state = { sessions: [] };
  await setup(page, state, false);
  await page.route(/supabase\.co\/rest\/v1\/squad_members\?select=squad_id,display_name,busy/, (route) => route.fulfill({ status: 200, contentType: 'application/json',
    body: JSON.stringify([{ squad_id: 's1', display_name: 'Sam', busy: [], squads: { name: 'Met Rugby', join_code: 'ABCD2345', message: 'Pitch moved to 6pm' } }]) }));
  await page.goto('/#club');
  await expect(page.locator('#jnList')).toContainText('Message from your coach: Pitch moved to 6pm');
});
