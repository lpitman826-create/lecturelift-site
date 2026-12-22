// v141: the Clubs page opens on the squad (name, next session, replies) for people who have one, and on what club mode is for everyone else.
const { test, expect } = require('@playwright/test');
const { watchErrors, noSidewaysScroll, mockAccounts, emailLink, samsWeek } = require('./helpers');

const top = (l) => l.evaluate((e) => e.getBoundingClientRect().top + scrollY);
const more = (n) => Array.from({ length: n }, (_, i) => ({ session_id: 'm' + i, squad_id: 's1', squad_name: 'Met Rugby', day: '2026-12-' + String(10 + i).padStart(2, '0'), start_time: '18:00', title: 'Training ' + (i + 1), kind: 'training', venue: 'Pitch 3', in_count: 0, out_count: 0, member_count: 16, my_status: '' }));

test('a player opens on their squad: its name, the next session and the reply buttons, with no introduction', async ({ page, context }) => {
  const errors = watchErrors(page), state = await samsWeek(page, context);
  // training that finished this morning is over, so it isn't "next"
  state.rows.unshift(Object.assign({}, state.rows[0], { session_id: 'x0', start_time: '07:00', title: 'Early gym' }));
  await page.goto('/#club');
  await expect(page.getByRole('heading', { name: 'Met Rugby' })).toBeVisible();
  await expect(page.locator('#view-club .about-top')).toBeHidden();
  await expect(page.locator('#clubOut')).toBeHidden();
  await expect(page.locator('.plusbar')).toBeHidden();
  await expect(page.locator('#jnList')).toContainText('Wednesday: Bring boots');
  const next = page.locator('#jnSessList > li');
  await expect(next).toHaveCount(1);
  await expect(next.locator('.tl-t')).toHaveText('Today 2 Dec 18:00');
  await expect(next).not.toContainText('Early gym');
  await expect(next).toContainText('9 going so far');
  await next.getByRole('button', { name: 'I’m in' }).click();
  await expect.poll(() => state.replies).toEqual([{ p_session: 'x1', p_status: 'in' }]);
  await expect(next.getByRole('button', { name: 'I’m in' })).toHaveAttribute('aria-pressed', 'true');
  await expect(next.getByRole('button', { name: 'I’m in' })).toBeFocused();      // the list was drawn again, and the keyboard stays where it was
  await expect(page.locator('#jnLaterList')).toContainText('Swansea (A)');
  // the reply buttons fit on the first screen, and leaving is at the end
  expect(await top(next.getByRole('button', { name: 'I’m in' }))).toBeLessThan(600);
  expect(await top(page.getByRole('button', { name: 'Leave squad' }))).toBeGreaterThan(await top(page.locator('#jnJoin')));
  await noSidewaysScroll(page);
  expect(errors).toEqual([]);
});

test('a long list of sessions shows the next four, then all of them', async ({ page, context }) => {
  const state = await samsWeek(page, context);
  state.rows.push(...more(4));
  await page.goto('/#club');
  await expect(page.locator('#jnLaterList > li')).toHaveCount(3);
  await page.getByRole('button', { name: 'Show all 6 sessions' }).click();
  await expect(page.locator('#jnLaterList > li')).toHaveCount(5);
  await expect(page.locator('#jnMore')).toBeHidden();
});

test('the page is drawn from what the phone saw last time, so the introduction never flashes up', async ({ page, context }) => {
  await samsWeek(page, context);
  // the first visit on a phone says that it is checking
  let let1; const wait1 = new Promise((r) => { let1 = r; });
  const slow = async (r) => { await wait1; await r.fallback(); };
  await context.route(/supabase\.co\/rest\/v1\/(squad|rpc)/, slow);
  await page.goto('/#club');
  await expect(page.locator('#clWait')).toHaveText('Checking for your squads…');
  await expect(page.locator('#view-club .about-top')).toBeHidden();
  let1();
  await expect(page.getByRole('heading', { name: 'Met Rugby' })).toBeVisible();
  await expect(page.locator('#clWait')).toBeHidden();
  await expect(page.locator('#jnSessList')).toContainText('Training');
  // the next time, with no answer from the server at all, the squad is there straight away
  await context.unroute(/supabase\.co\/rest\/v1\/(squad|rpc)/, slow);
  await context.route(/supabase\.co\/rest\/v1\/(squad|rpc)/, () => {});
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Met Rugby' })).toBeVisible();
  await expect(page.locator('#jnSessList')).toContainText('Training');
  await expect(page.locator('#clWait')).toBeHidden();
  await expect(page.locator('#view-club .about-top')).toBeHidden();
});

test('a coach sees each squad once: one bar a player, one main button, and deleting is kept apart', async ({ page, context }) => {
  const errors = watchErrors(page), state = await samsWeek(page, context, { coach: true });
  let gone = false; const rest = state.rest;
  state.rest = (u, m) => {
    if (m === 'DELETE' && u.includes('/rest/v1/squads')) { gone = true; return null; }
    return gone && u.includes('/rest/v1/squads') ? [] : rest(u, m);
  };
  await page.goto('/#club');
  await expect(page.getByRole('heading', { name: 'Met Rugby' })).toHaveCount(1);
  const sq = page.locator('#ssList .sq');
  await expect(sq.locator('.sq-n')).toHaveText('16 players');
  await expect(sq.locator('.sq-rep .wkbars i')).toHaveCount(16);
  await expect(sq.locator('.sq-rep .wkbars i.in')).toHaveCount(9);
  await expect(sq.locator('.sq-rep .wkbars i.out')).toHaveCount(2);
  await expect(page.locator('#view-club .btn:not(.alt):visible')).toHaveText(['Add a session']);
  // Delete squad only shows after opening its own section, and asks twice
  const del = sq.getByRole('button', { name: 'Delete squad' });
  await expect(del).toBeHidden();
  await sq.getByText('Delete this squad').click();
  await del.click();
  expect(gone).toBe(false);
  await sq.getByRole('button', { name: 'Tap again to confirm' }).click();
  await expect(page.locator('#ssMsg')).toHaveText('Squad deleted.');
  await expect(sq).toHaveCount(0);
  await expect(page.locator('#ssName')).toBeVisible();        // back to making one
  await noSidewaysScroll(page);
  expect(errors).toEqual([]);
});

test('someone who coaches one squad and plays in another can swap at the top of the page', async ({ page, context }) => {
  const state = await samsWeek(page, context), rest = state.rest, rpc = state.rpc;
  state.rest = (u, m) => (m === 'GET' && u.includes('/rest/v1/squads') ? [{ id: 's9', name: 'Hockey Seconds', join_code: 'HHHH2345', squad_members: [{ count: 0 }] }] : rest(u, m));
  state.rpc = (n, b) => (n === 'my_squad_sessions' ? rpc(n, b).concat([Object.assign({}, more(1)[0], { session_id: 'h1', squad_id: 's9', squad_name: 'Hockey Seconds', title: 'Stick work', is_coach: true, member_count: 0 })]) : rpc(n, b));
  await page.goto('/#club');
  await expect(page.locator('#clSwitch .rolebar')).toBeVisible();
  await expect(page.locator('#ssList')).toContainText('Hockey Seconds');
  await expect(page.locator('#ssList')).toContainText('No players yet. Paste your invite link into the group chat.');
  await expect(page.locator('#view-club .btn:not(.alt):visible')).toHaveText(['Copy invite link']);      // with nobody in the squad, inviting comes first
  await page.click('#rolePlayer');
  await expect(page.locator('#jnSessList')).toContainText('Training');
  await expect(page.locator('#jnSess')).not.toContainText('Stick work');
  await expect(page.locator('#ssCoach')).toBeHidden();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Met Rugby' })).toBeVisible();      // the choice is remembered
});

test('with no squad, the page says what club mode is, then how to start', async ({ page, context }) => {
  await samsWeek(page, context, { squad: false });
  await page.goto('/#club');
  await expect(page.locator('#view-club .about-h1')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Make or join a squad' })).toBeVisible();
  await expect(page.locator('#jnLook')).toBeVisible();
  await expect(page.locator('#ssCreate')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Type your players in yourself' })).toBeVisible();
  await expect(page.locator('.sq-end')).toBeHidden();
  await noSidewaysScroll(page);
});

test('a guest who starts from the Clubs page comes back to it after making an account', async ({ page, context }) => {
  const state = { confirm: true, rpc: () => [], rest: () => undefined };
  await mockAccounts(context, state);
  await page.goto('/#club');
  await expect(page.getByRole('heading', { name: 'Try it without an account' })).toBeVisible();
  await page.click('#ssOutUp');
  await expect(page.locator('#cpWhy')).toContainText('straight back to your squad page');
  await page.fill('#cpSuName', 'Sam'); await page.fill('#cpSuEmail', 'sam@example.com'); await page.fill('#cpSuPass', 'long-enough'); await page.check('#cpSuTerms');
  await page.click('#cpSuGo');
  await expect(page.locator('#cpSuMsg')).toContainText('Almost there');
  await page.goto(emailLink(state));
  const go = page.locator('#cpLoYes'); if (await go.isVisible().catch(() => false)) await go.click();
  await expect(page).toHaveURL(/#club$/);
  await expect(page.locator('#ssCreate')).toBeVisible();
});

test('on a laptop the squad is on the left and its sessions on the right', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, baseURL: 'http://localhost:8790', serviceWorkers: 'block' }), page = await context.newPage();
  await samsWeek(page, context, { coach: true });
  await page.goto('/#club');
  const name = page.getByRole('heading', { name: 'Met Rugby' }), next = page.getByRole('heading', { name: 'Next session' });
  await expect(next).toBeVisible();
  const a = await name.boundingBox(), b = await next.boundingBox();
  expect(b.x).toBeGreaterThan(a.x + 300);
  expect(Math.abs(b.y - a.y)).toBeLessThan(40);
  await context.close();
});

for (const coach of [false, true]) {
  test(`in Welsh, everything a ${coach ? 'coach' : 'player'} can open on the page is translated`, async ({ page, context }) => {
    await page.addInitScript(() => { window.__misses = []; window.__cyMiss = (kind, key, view) => window.__misses.push(view + ' | ' + kind + ' | ' + key); });
    const state = await samsWeek(page, context, { coach, lang: 'cy' }), rpc = state.rpc;
    state.rpc = (n, b) => (n === 'squad_attendance' ? [{ session_id: 'x1', display_name: 'Tom', status: 'in' }, { session_id: 'x1', display_name: 'Priya', status: 'none' }] : rpc(n, b));
    state.rows.push(...more(4));
    await page.goto('/#club');
    await expect(page.getByRole('heading', { name: 'Y sesiwn nesaf' })).toBeVisible();
    if (coach) { await page.getByRole('button', { name: 'Ychwanegu sesiwn' }).click(); await page.locator('.sess-add .btn').first().click(); }
    else await expect(page.locator('#jnMore')).toHaveText('Dangos y cyfan (6)');
    for (const s of await page.locator('#view-club summary:visible').all()) await s.click();
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => window.__misses)).toEqual([]);
    await noSidewaysScroll(page);
  });
}
