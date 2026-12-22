// Shared squads: a player joins with a code and shares only busy times; a coach creates a squad and loads it.
// The database is mocked, so these tests never touch Supabase.
const { test, expect } = require('@playwright/test');
const { watchErrors, withProfile, noSidewaysScroll } = require('./helpers');

async function setup(page, state) {
  await withProfile(page, 'Sam');
  await page.addInitScript(() => {
    localStorage.setItem('ll-auth-v1', JSON.stringify({ access_token: 'x', refresh_token: 'y', user_id: 'u-1', email: 's@example.com', name: 'Sam', expires_at: Date.now() + 3600000 }));
  });
  await page.route(/supabase\.co\//, async (route) => {
    const u = route.request().url(), m = route.request().method();
    const json = (b) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });
    if (u.includes('/rpc/squad_by_code')) return json([{ name: 'Met Rugby' }]);
    if (u.includes('/rpc/join_squad')) { state.joined = JSON.parse(route.request().postData()); return json([{ squad_id: 's1', name: 'Met Rugby' }]); }
    if (u.includes('/rpc/create_squad')) { state.created = JSON.parse(route.request().postData()); return json([{ id: 's1', name: 'Met Rugby', join_code: 'ABCD2345' }]); }
    if (u.includes('/rest/v1/squads') && m === 'GET') return json(state.created ? [{ id: 's1', name: 'Met Rugby', join_code: 'ABCD2345', squad_members: [{ count: 2 }] }] : []);
    if (u.includes('squad_members?select=display_name,busy')) return json([{ display_name: 'Sam', busy: ['0 1', '2 3'] }, { display_name: 'Sam', busy: ['9 9', '1 0'] }, { display_name: 'Priya', busy: [] }]);
    if (u.includes('/rest/v1/squad_members') && m === 'GET') return json(state.joined ? [{ squad_id: 's1', display_name: 'Sam', squads: { name: 'Met Rugby', join_code: 'ABCD2345' } }] : []);
    if (u.includes('/rest/v1/squad_members') && m === 'DELETE') { state.left = true; return route.fulfill({ status: 204, body: '' }); }
    return json([]);
  });
}

test('a join link is remembered, tidied, and a player joins sharing only busy times', async ({ page }) => {
  const errors = watchErrors(page), state = {};
  await setup(page, state);
  await page.goto('/?join=abcd2345');
  expect(page.url()).not.toContain('join=');
  expect(page.url()).toContain('#club');
  await expect(page.locator('#jnCode')).toHaveValue('ABCD2345');
  await expect(page.locator('#jnSquad')).toHaveText('Met Rugby');
  // the example plan is not real, so it must not be shared
  await page.fill('#jnName', 'Sam');
  await page.click('#jnGo');
  await expect(page.locator('#jnMsg')).toContainText('Tap the times you are busy');
  expect(state.joined).toBeUndefined();
  // v140: a week with nothing in it isn't taken to mean "free all week" until the player says so
  await page.evaluate(() => window.LL.blank());
  await page.click('#jnGo');
  await expect(page.locator('#jnMsg')).toContainText('Tap the times you are busy');
  expect(state.joined).toBeUndefined();
  await page.getByRole('button', { name: 'I’m free all week' }).click();
  await page.click('#jnGo');
  await expect(page.locator('#jnDone')).toContainText('You have joined');
  expect(state.joined).toEqual({ p_code: 'ABCD2345', p_name: 'Sam', p_busy: [] });
  await expect(page.locator('#jnList')).toContainText('Met Rugby');
  await page.click('#jnLeave button:has-text("Leave squad")');
  await page.click('#jnLeave button:has-text("Tap again to confirm")');
  await expect(page.locator('#jnMsg')).toContainText('You have left');
  expect(state.left).toBe(true);
  await noSidewaysScroll(page);
  expect(errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([]);
});

test('a coach creates a squad, copies the link and loads the players into the coach view', async ({ page }) => {
  const errors = watchErrors(page), state = {};
  await setup(page, state);
  await page.goto('/#club');
  await page.fill('#ssName', 'Met Rugby');
  await page.click('#ssCreate');
  await expect.poll(() => state.created).toEqual({ p_name: 'Met Rugby' });
  const row = page.locator('#ssList .sq');
  await expect(row).toContainText('Squad created. Send players the link.');
  await row.getByText('Invite link and code').click();
  await expect(row).toContainText('ABCD2345');
  await expect(row.getByLabel('Join link')).toHaveValue('https://lecturelift.co.uk/?join=ABCD2345');
  await row.locator('#adSum2').click();
  await expect(page.locator('#sqNames')).toHaveValue(/Priya/);
  const names = (await page.locator('#sqNames').inputValue()).split('\n');
  expect(names.sort()).toEqual(['Priya', 'Sam', 'Sam 2']);
  const bz = await page.evaluate(() => JSON.parse(localStorage.getItem('lecturelift-clubbusy-own-v1')));
  expect(bz['Sam']).toEqual(['0 1', '2 3']);
  expect(bz['Sam 2']).toEqual(['1 0']);   // an invalid block is dropped
  await expect(row.locator('#fwGrid')).toBeVisible();
  expect(errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([]);
});

test('signed out, the squad card points to log in', async ({ page }) => {
  await page.goto('/#club');
  await expect(page.locator('#ssOutUp')).toHaveAttribute('href', '#signup');
  await expect(page.locator('#ssOutIn')).toBeVisible();
  await expect(page.locator('#ssIn')).toBeHidden();
});

test('coach notes: a coach saves a note per day and a player sees today\'s note', async ({ page }) => {
  const errors = watchErrors(page), state = { saved: [] };
  await setup(page, state);
  const today = (new Date().getDay() + 6) % 7;
  await page.route(/supabase\.co\/rest\/v1\/rpc\/set_squad_note/, (route) => {
    state.saved.push(JSON.parse(route.request().postData())); return route.fulfill({ status: 200, contentType: 'application/json', body: 'null' });
  });
  await page.route(/supabase\.co\/rest\/v1\/squad_notes/, (route) => route.fulfill({ status: 200, contentType: 'application/json',
    body: JSON.stringify([{ squad_id: 's1', day: today, note: 'Bring boots, pitch 3', squads: { name: 'Met Rugby' } }]) }));
  await page.goto('/#club');
  // coach: create a squad, open its notes and save one
  await page.fill('#ssName', 'Met Rugby');
  await page.click('#ssCreate');
  const ed = page.locator('#ssList .cnotes-ed');
  await ed.locator('summary').click();
  await expect(ed.locator(`input[data-day="${today}"]`)).toHaveValue('Bring boots, pitch 3');
  await ed.locator('input[data-day="2"]').fill('Gym at 6');
  await ed.locator('button:has-text("Save notes")').click();
  await expect(ed.locator('[role=status]').last()).toContainText('Notes saved');
  expect(state.saved).toHaveLength(7);
  expect(state.saved.find((x) => x.p_day === 2)).toEqual({ p_squad: 's1', p_day: 2, p_note: 'Gym at 6' });
  // player: joins, sees the note under the squad and on the Today page
  await page.click('#rolePlayer');
  await page.fill('#jnCode', 'ABCD2345'); await page.click('#jnLook');
  await page.getByRole('button', { name: 'I’m free all week' }).click();
  await page.fill('#jnName', 'Sam'); await page.click('#jnGo');
  await expect(page.locator('#jnList .cnotes')).toContainText('Bring boots, pitch 3');
  await page.goto('/#app');
  await expect(page.locator('#appNote')).toContainText('Bring boots, pitch 3');
  await noSidewaysScroll(page);
  expect(errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([]);
});

test('a player taps their own busy times and those are what get shared', async ({ page }) => {
  const errors = watchErrors(page), state = {};
  await setup(page, state);
  await page.goto('/?join=ABCD2345');
  await expect(page.locator('#jnSquad')).toHaveText('Met Rugby');
  await expect(page.locator('#jnBusy')).toBeVisible();
  await page.fill('#jnName', 'Sam');
  await page.locator('#jnBz tbody tr').nth(0).locator('button').nth(0).click();
  await page.locator('#jnBz tbody tr').nth(2).locator('button').nth(3).click();
  await page.click('#jnGo');
  await expect(page.locator('#jnDone')).toContainText('You have joined');
  expect(state.joined).toEqual({ p_code: 'ABCD2345', p_name: 'Sam', p_busy: ['0 0', '2 3'] });
  await noSidewaysScroll(page);
  expect(errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([]);
});

test('"I\u2019m free all week" lets a player join with no busy times', async ({ page }) => {
  const state = {};
  await setup(page, state);
  await page.goto('/?join=ABCD2345');
  await page.fill('#jnName', 'Sam');
  await page.click('#jnBzFree');
  await page.click('#jnGo');
  await expect.poll(() => state.joined).toEqual({ p_code: 'ABCD2345', p_name: 'Sam', p_busy: [] });
});
