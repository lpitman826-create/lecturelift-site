// v140: signing in, signing out and saving when things are not tidy: no signal, a shared computer, two devices, a sign-in that has run out.
const { test, expect } = require('@playwright/test');
const { watchErrors, mockAccounts, pageHidden, signOut } = require('./helpers');

const EMAIL = 'sam@example.com', PW = 'long-enough';
const user = (id = 'uid-1', email = EMAIL) => ({ id, email, password: PW, name: 'Sam' });
const MON = '2026-12-07T09:00:00';
async function logIn(page, email = EMAIL) {
  await page.goto('/#login');
  await page.fill('#cpLiEmail', email); await page.fill('#cpLiPass', PW); await page.click('#cpLiGo');
}
// a plan of the person's own: lectures Mon 9am and Wed 2pm, gym Mon and Thu, run Sat
const ownPlan = (page, spot = [2, 8]) => page.evaluate((s) => {
  window.LL.setup({ goal: 'fitter', gym: [0, 3], run: [5] });
  const o = window.LL.exportData(); o.main.lect = o.main.lect.map((r) => r.map(() => 0)); o.main.lect[0][3] = 1; o.main.lect[s[0]][s[1]] = 1; window.LL.importData(o);
}, spot);
const main = (page) => page.evaluate(() => window.LL.exportData().main);
const auth = (page) => page.evaluate(() => localStorage.getItem('ll-auth-v1'));
// a copy of the plan that an earlier phone saved to the account
async function accountCopy(page, state, at = '2026-12-06T10:00:00.000Z', uid = 'uid-1') {
  state.userData[uid] = { data: await page.evaluate(() => window.LL.exportData()), updated_at: at };
}

test('signing in with no signal never puts the example week over the plan in the account', async ({ page, context }) => {
  const state = { users: { [EMAIL]: user() } };
  let down = false;
  await mockAccounts(context, state);
  await context.route(/\/rest\/v1\/user_data/, (r) => (down ? r.abort() : r.fallback()));
  await page.clock.install({ time: new Date(MON) });
  await page.goto('/#home');
  await ownPlan(page); await accountCopy(page, state);
  await page.evaluate(() => localStorage.clear()); await page.reload();          // a different phone, showing the example week
  expect(await page.evaluate(() => window.LL.isSample())).toBe(true);
  down = true;
  await logIn(page);
  await expect(page).toHaveURL(/#app$/);
  await pageHidden(page);                                                        // it tries to save, and can't
  expect(state.pushes).toBe(0);
  down = false;
  await page.evaluate(() => Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true }));
  await page.locator('#appDate').click(); await page.clock.fastForward(5000);   // the signal is back, and something is tapped
  await expect.poll(async () => (await main(page)).lect[2][8]).toBe(1);
  expect(state.userData['uid-1'].data.main.lect[2][8]).toBe(1);
  expect(await page.evaluate(() => window.LL.isSample())).toBe(false);
});

test('two different plans found later: nothing is saved over either until the person chooses', async ({ page, context }) => {
  const state = { users: { [EMAIL]: user() } };
  let down = false;
  await mockAccounts(context, state);
  await context.route(/\/rest\/v1\/user_data/, (r) => (down ? r.abort() : r.fallback()));
  await page.clock.install({ time: new Date(MON) });
  await page.goto('/#home');
  await ownPlan(page); await accountCopy(page, state);
  const saved = JSON.stringify(state.userData['uid-1']);
  await ownPlan(page, [4, 5]);                                                   // this phone has another timetable
  down = true;
  await logIn(page);
  await expect(page).toHaveURL(/#app$/);
  down = false;
  await page.locator('#appDate').click(); await page.clock.fastForward(5000);
  await expect(page.locator('#llToastTxt')).toContainText('have different plans');
  await page.goto('/#settings');
  await expect(page.locator('#acctSync')).toContainText('Choose which one to keep');
  expect(JSON.stringify(state.userData['uid-1'])).toBe(saved);
  await page.click('#acctPick');                                                 // the notice has gone, so Settings has a button for it too
  await expect(page.locator('#cpSync')).toBeVisible();
  await page.click('#cpUseHere');
  await expect(page).toHaveURL(/#app$/);
  await expect.poll(() => state.userData['uid-1'].data.main.lect[4][5]).toBe(1);
  expect(state.userData['uid-1'].data.main.lect[2][8]).toBe(0);
});

test('the choice takes a whole plan, never half of each', async ({ browser }) => {
  for (const [pick, want] of [['#cpUseCloud', { goal: 'sport', when: 'am', spot: [1, 1] }], ['#cpUseHere', { goal: 'fitter', when: 'pm', spot: [6, 6] }]]) {
    const state = { users: { [EMAIL]: user() } }, ctx = await browser.newContext();
    await mockAccounts(ctx, state);
    const page = await ctx.newPage();
    await page.clock.install({ time: new Date(MON) });
    await page.goto('/#home'); await ownPlan(page); await logIn(page);
    await expect(page).toHaveURL(/#app$/);
    // another device changes the timetable and the goal; this one changes the timetable and the time of day
    const other = JSON.parse(JSON.stringify(state.userData['uid-1'].data));
    other.main.lect[1][1] = 1; other.main.goal = 'sport'; other.main.when = 'am';
    state.userData['uid-1'] = { data: other, updated_at: '2026-12-07T09:30:00.000Z' };
    await page.evaluate(() => { const o = window.LL.exportData(); o.main.lect[6][6] = 1; o.main.when = 'pm'; window.LL.importData(o); });
    await page.goto('about:blank'); await page.goto('/#home');
    await expect(page.locator('#cpSync')).toBeVisible();
    await page.click(pick);
    await expect(page).toHaveURL(/#app$/);
    const m = await main(page);
    expect([m.goal, m.when, m.lect[1][1], m.lect[6][6]]).toEqual([want.goal, want.when, want.spot[0] === 1 ? 1 : 0, want.spot[0] === 6 ? 1 : 0]);
    await ctx.close();
  }
});

test('on a shared computer, the next person starts clean as soon as someone signs out', async ({ page, context }) => {
  const state = { users: { [EMAIL]: user() } };
  await mockAccounts(context, state);
  await page.clock.setFixedTime(new Date(MON));
  await page.goto('/#home');
  await ownPlan(page); await accountCopy(page, state);
  await logIn(page);
  await expect(page).toHaveURL(/#app$/);
  await page.evaluate(() => { localStorage.setItem('ll-club-role-v1', 'coach'); localStorage.setItem('ll-offline-cache-v1:uid-1:rest:x', '{"v":["Alex"]}'); });
  await signOut(page);
  await expect.poll(() => page.evaluate(() => [localStorage.getItem('ll-auth-v1'), window.LL && window.LL.isSample()]).catch(() => null)).toEqual([null, true]);
  expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => /sync|role|offline-cache|log-v1|profile/.test(k)))).toEqual([]);
  // the next person, same tab, makes a new account: it starts empty
  await page.goto('/#signup');
  await page.fill('#cpSuName', 'Bo'); await page.fill('#cpSuEmail', 'bo@example.com'); await page.fill('#cpSuPass', PW); await page.check('#cpSuTerms'); await page.click('#cpSuGo');
  await expect(page).toHaveURL(/#app$/);
  await expect.poll(() => state.userData['uid-2'] && state.userData['uid-2'].data.main.lect.flat().reduce((a, b) => a + b, 0)).toBe(0);
  expect(state.userData['uid-1'].data.main.lect[2][8]).toBe(1);                 // and the first person's copy is untouched
});

test('signing out on the laptop does not put its older copy over what the phone just saved', async ({ page, context }) => {
  const state = { users: { [EMAIL]: user() } };
  await mockAccounts(context, state);
  await page.clock.setFixedTime(new Date(MON));
  await page.goto('/#home');
  await ownPlan(page); await logIn(page);
  await expect(page).toHaveURL(/#app$/);
  await expect.poll(() => !!state.userData['uid-1']).toBe(true);
  const newer = JSON.parse(JSON.stringify(state.userData['uid-1'].data)); newer.main.lect[1][1] = 1;
  state.userData['uid-1'] = { data: newer, updated_at: '2026-12-07T12:00:00.000Z' };
  await signOut(page);
  await expect.poll(() => auth(page).catch(() => 'x')).toBeNull();
  expect(state.userData['uid-1']).toEqual({ data: newer, updated_at: '2026-12-07T12:00:00.000Z' });
});

test('a sign-in that has run out says so, keeps the plan and joins it after logging in again', async ({ page, context }) => {
  const errors = watchErrors(page), state = { users: { [EMAIL]: user() } };
  await mockAccounts(context, state);
  await page.clock.install({ time: new Date(MON) });
  await page.goto('/#home');
  await ownPlan(page); await logIn(page);
  await expect(page).toHaveURL(/#app$/);
  await expect.poll(() => !!state.userData['uid-1']).toBe(true);
  // hours later the account server refuses to renew the sign-in; a tick was made meanwhile
  const key = await page.evaluate(() => { const k = window.LL.week()[0].key; window.LL.toggle(k); return k; });
  state.refresh = () => ({ status: 400, json: { error: 'invalid_grant', error_description: 'Invalid Refresh Token' } });
  await page.clock.setSystemTime(new Date('2026-12-07T15:00:00'));
  await pageHidden(page);
  await expect(page.locator('#llToastTxt')).toContainText('Your sign-in has run out');
  await expect.poll(() => auth(page)).toBeNull();
  expect((await main(page)).done).toEqual({ [key]: true });
  expect(await page.evaluate(() => localStorage.getItem('ll-forget-v1'))).toBeNull();
  // another device ticked something else since; both ticks are there after logging in
  const keys = await page.evaluate(() => window.LL.week().map((x) => x.key));
  const other = JSON.parse(JSON.stringify(state.userData['uid-1'].data)); other.main.done = { [keys[1]]: true };
  state.userData['uid-1'] = { data: other, updated_at: '2026-12-07T14:00:00.000Z' };
  await page.click('#llToastBtn');
  await expect(page.locator('#cpLogin')).toBeVisible();
  await page.fill('#cpLiEmail', EMAIL); await page.fill('#cpLiPass', PW); await page.click('#cpLiGo');
  await expect(page).toHaveURL(/#app$/);
  expect((await main(page)).done).toEqual({ [key]: true, [keys[1]]: true });
  expect(errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([]);
});
