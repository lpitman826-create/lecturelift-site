// v89: signing in and saving to the account must never lose or overwrite weights. Supabase is faked (mockAccounts).
// Found on 8 Dec 2026: the database was missing permissions so nothing ever reached the account, and a sign-in on a
// device with its own weights replaced them with the account's copy without asking.
const { test, expect } = require('@playwright/test');
const { watchErrors, mockAccounts, pageHidden } = require('./helpers');

const MON = new Date('2026-12-07T10:00:00');
const LOG = 'lecturelift-log-v1';
const ME = { id: 'uid-1', email: 'l@example.com', password: 'password123', name: 'Lewis' };
const THIS_DEVICE = { 'Dumbbell bench press': { w: '40', d: '2026-12-07', b: 40, bd: '2026-12-07' }, 'Lat pulldown': { w: '50', d: '2026-12-07', b: 50, bd: '2026-12-07' } };
const ACCOUNT = { 'Dumbbell bench press': { w: '35', d: '2026-12-01', b: 35, bd: '2026-12-01' }, 'Goblet squat': { w: '60', d: '2026-12-01', b: 60, bd: '2026-12-01' } };
const stored = (page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || 'null'), LOG);

async function start(page, context, state, lang) {
  await mockAccounts(context, state);
  state.users[ME.email] = Object.assign({}, ME);          // no profile yet: this is a visit by someone who is not signed in
  await page.addInitScript((l) => { try { localStorage.setItem('ll-welcome-v1', '1'); if (l) localStorage.setItem('ll-lang-v1', l); } catch (e) {} }, lang || null);
  await page.clock.setFixedTime(MON);
  await page.goto('/#home');
}
// the account already holds a copy that another phone saved earlier
async function accountHasCopy(page, state, log, at) {
  const backup = await page.evaluate((l) => { const b = window.LL.exportData(); b.log = l; return b; }, log);
  state.userData[ME.id] = { data: backup, updated_at: at || '2026-12-01T10:00:00.000Z' };
}
async function logIn(page) {
  await page.goto('/#login');
  await page.fill('#cpLiEmail', ME.email); await page.fill('#cpLiPass', ME.password); await page.click('#cpLiGo');
}
// this phone has a plan and weights of its own (so the site has to ask which plan to keep)
async function ownPlanAndWeights(page) {
  await page.evaluate((mine) => { window.LL.blank(); window.LL.mergeLog(mine); }, THIS_DEVICE);
}
const cloudLog = (state) => state.userData[ME.id].data.log;

test('sign in with weights here and in the account, keep this device\'s plan: every weight is kept, newest wins, and the account gets the lot', async ({ page, context }) => {
  const errors = watchErrors(page), state = {};
  await start(page, context, state);
  await accountHasCopy(page, state, ACCOUNT);
  await ownPlanAndWeights(page);
  await logIn(page);
  await expect(page.locator('#cpSync')).toBeVisible();
  await page.click('#cpUseHere');
  await expect(page).toHaveURL(/#app$/);
  const mine = await stored(page);
  expect(Object.keys(mine).sort()).toEqual(['Dumbbell bench press', 'Goblet squat', 'Lat pulldown']);
  expect(mine['Dumbbell bench press']).toMatchObject({ w: '40', d: '2026-12-07', b: 40, h: [['2026-12-01', '35']] });
  expect(mine['Goblet squat'].w).toBe('60');
  await expect.poll(() => Object.keys(cloudLog(state)).sort()).toEqual(['Dumbbell bench press', 'Goblet squat', 'Lat pulldown']);
  expect(cloudLog(state)['Dumbbell bench press'].w).toBe('40');
  expect(errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([]);
});

test('sign in with weights here and in the account, take the account\'s plan: the weights logged on this device are not thrown away', async ({ page, context }) => {
  const state = {};
  await start(page, context, state);
  await accountHasCopy(page, state, ACCOUNT);
  await ownPlanAndWeights(page);
  await logIn(page);
  await page.click('#cpUseCloud');
  await expect(page).toHaveURL(/#app$/);
  const mine = await stored(page);
  expect(Object.keys(mine).sort()).toEqual(['Dumbbell bench press', 'Goblet squat', 'Lat pulldown']);
  expect(mine['Dumbbell bench press']).toMatchObject({ w: '40', b: 40 });
  await expect.poll(() => Object.keys(cloudLog(state)).sort()).toEqual(['Dumbbell bench press', 'Goblet squat', 'Lat pulldown']);
});

test('a new phone gets the account\'s weights back, with last session and best on the exercise', async ({ page, context }) => {
  const state = {};
  await start(page, context, state);
  await accountHasCopy(page, state, ACCOUNT);
  await logIn(page);
  await expect(page).toHaveURL(/#app$/);
  await page.locator('#appDayList details.det summary').first().click();
  const bench = page.locator('#appDayList li.ex').first();
  await expect(bench.locator('input.wlog')).toHaveValue('35');
  await expect(bench.locator('.wlast')).toHaveText('Last: 35 kg · 1 Dec · Best: 35 kg');
});

test('weights typed here are saved to the account, and still there after signing out and in on a new visit', async ({ page, context }) => {
  const state = {};
  await start(page, context, state);
  await accountHasCopy(page, state, ACCOUNT);
  await logIn(page);
  await expect(page).toHaveURL(/#app$/);
  await page.locator('#appDayList details.det summary').first().click();
  const bench = page.locator('#appDayList li.ex').first();
  await bench.locator('input.wlog').fill('42.5');
  await pageHidden(page);                                       // phone locked straight after typing
  await expect.poll(() => cloudLog(state)['Dumbbell bench press'].w).toBe('42.5');
  expect(cloudLog(state)['Dumbbell bench press'].h).toEqual([['2026-12-01', '35']]);
  await page.click('#appOut');                                  // sign out

  // a brand-new visit (new tab, nothing saved on the device): sign in again
  const again = await context.newPage();
  await again.clock.setFixedTime(MON);
  await again.goto('/#login');
  await expect.poll(() => stored(again)).toBeNull();            // nothing left from before: the site starts fresh when you are signed out
  await again.fill('#cpLiEmail', ME.email); await again.fill('#cpLiPass', ME.password); await again.click('#cpLiGo');
  await expect(again).toHaveURL(/#app$/);
  const back = await stored(again);
  expect(back['Dumbbell bench press']).toMatchObject({ w: '42.5', h: [['2026-12-01', '35']] });
  expect(back['Goblet squat'].w).toBe('60');
});

test('weights logged on another phone while this one was open are merged into the next save, not overwritten', async ({ page, context }) => {
  const state = {};
  await start(page, context, state);
  await accountHasCopy(page, state, ACCOUNT);
  await logIn(page);
  await expect(page).toHaveURL(/#app$/);
  // the other phone saves a new squat weight and a new exercise to the account
  const other = JSON.parse(JSON.stringify(state.userData[ME.id].data));
  other.log['Goblet squat'] = { w: '65', d: '2026-12-06', b: 65, bd: '2026-12-06', h: [['2026-12-01', '60']] };
  other.log['Seated row'] = { w: '45', d: '2026-12-06', b: 45, bd: '2026-12-06' };
  state.userData[ME.id] = { data: other, updated_at: '2026-12-06T20:00:00.000Z' };
  // meanwhile this phone logs a bench weight
  await page.locator('#appDayList details.det summary').first().click();
  await page.locator('#appDayList li.ex').first().locator('input.wlog').fill('42.5');
  await pageHidden(page);
  await expect.poll(() => cloudLog(state)['Dumbbell bench press'].w).toBe('42.5');
  expect(cloudLog(state)['Goblet squat']).toMatchObject({ w: '65', b: 65 });
  expect(cloudLog(state)['Seated row'].w).toBe('45');
  const mine = await stored(page);
  expect(mine['Goblet squat'].w).toBe('65');                    // and this phone has the other phone's weights now too
});

test('if the account cannot be written to, the weight stays on the device, the page says so, and it saves once the account works', async ({ page, context }) => {
  const errors = watchErrors(page), state = { grants: false };
  await start(page, context, state);
  await logIn(page);                                            // the account cannot be read: nothing is overwritten and nothing breaks
  await expect(page).toHaveURL(/#app$/);
  await page.locator('#appDayList details.det summary').first().click();
  const bench = page.locator('#appDayList li.ex').first();
  await bench.locator('input.wlog').fill('40');
  await pageHidden(page);
  await expect(page.locator('#acctSync')).toHaveText('We couldn’t save just now. Your plan is kept on this device and we will try again.');
  expect((await stored(page))['Dumbbell bench press'].w).toBe('40');       // never lost on the device
  expect(state.pushes).toBe(0);
  state.grants = true;                                          // the account is fixed
  await pageHidden(page);
  await expect(page.locator('#acctSync')).toHaveText('Saved to your account.');
  expect(cloudLog(state)['Dumbbell bench press'].w).toBe('40');
  expect(errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([]);
});

test('in Welsh the save messages are Welsh', async ({ page, context }) => {
  const state = { grants: false };
  await start(page, context, state, 'cy');
  await logIn(page);
  await expect(page).toHaveURL(/#app$/);
  await pageHidden(page);
  await page.locator('#appDayList details.det summary').first().click();
  await page.locator('#appDayList li.ex').first().locator('input.wlog').fill('40');
  await pageHidden(page);
  await expect(page.locator('#acctSync')).toContainText('Doedd dim modd cadw ar hyn o bryd');
  state.grants = true;
  await pageHidden(page);
  await expect(page.locator('#acctSync')).toHaveText('Wedi’i gadw yn eich cyfrif.');
});

test('weights saved on another phone show on this one as soon as the app opens, without a second reload', async ({ page, context }) => {
  const state = {};
  await start(page, context, state);
  await accountHasCopy(page, state, ACCOUNT);
  await logIn(page);
  await expect(page).toHaveURL(/#app$/);
  // the other phone saves a newer bench weight, then this phone is opened again
  const other = JSON.parse(JSON.stringify(state.userData[ME.id].data));
  other.log['Dumbbell bench press'] = { w: '45', d: '2026-12-06', b: 45, bd: '2026-12-06', h: [['2026-12-01', '35']] };
  state.userData[ME.id] = { data: other, updated_at: '2026-12-06T20:00:00.000Z' };
  await page.reload();
  await page.locator('#appDayList details.det summary').first().click();
  const bench = page.locator('#appDayList li.ex').first();
  await expect(bench.locator('input.wlog')).toHaveValue('45');
  await expect(bench.locator('.wlast')).toHaveText('Last: 45 kg · 6 Dec · Best: 45 kg');
});

test('weights that arrive while a session is open are filled in without closing it or touching the box being typed in', async ({ page, context }) => {
  const state = {};
  await start(page, context, state);
  await accountHasCopy(page, state, ACCOUNT);
  await logIn(page);
  await expect(page).toHaveURL(/#app$/);
  await page.locator('#appDayList details.det summary').first().click();
  const rows = page.locator('#appDayList li.ex');
  await expect(rows.first().locator('input.wlog')).toHaveValue('35');
  await rows.nth(1).locator('input.wlog').fill('12');                    // typing in the second box...
  await page.evaluate(() => { window.LL.mergeLog({ 'Dumbbell bench press': { w: '47.5', d: '2026-12-06', b: 47.5, bd: '2026-12-06' } }); });   // ...when the account copy arrives
  await expect(rows.first().locator('input.wlog')).toHaveValue('47.5');
  await expect(page.locator('#appDayList details.det[open]')).toHaveCount(1);       // the session stayed open
  await expect(rows.nth(1).locator('input.wlog')).toHaveValue('12');                 // and what was being typed is still there
});

test('moves you swapped come with your account, so the weights logged for them still show on a new phone', async ({ page, context }) => {
  const state = {};
  await start(page, context, state);
  await accountHasCopy(page, state, { 'Push-ups': { w: '20', d: '2026-12-01', b: 20, bd: '2026-12-01' } });
  state.userData[ME.id].data.swaps = { 'Dumbbell bench press': 'Push-ups' };
  await logIn(page);
  await expect(page).toHaveURL(/#app$/);
  await page.locator('#appDayList details.det summary').first().click();
  const first = page.locator('#appDayList li.ex').first();
  await expect(first.locator('.extxt')).toHaveText(/^Push-ups: 3/);
  await expect(first.locator('input.wlog')).toHaveValue('20');
  // and a swap made here is saved to the account
  await first.locator('.swapbtn').click();
  await first.getByRole('button', { name: 'Back to the original move' }).click();
  await expect(page.locator('#appDayList li.ex').first().locator('.extxt')).toHaveText(/^Dumbbell bench press: 3/);
  await pageHidden(page);
  await expect.poll(() => Object.keys(state.userData[ME.id].data.swaps || { x: 1 }).length).toBe(0);
});

test('signing out right after a change saves it to the account first, then signs out', async ({ page, context }) => {
  const errors = watchErrors(page), state = {};
  await start(page, context, state);
  await accountHasCopy(page, state, ACCOUNT);
  await logIn(page);
  await expect(page).toHaveURL(/#app$/);
  await page.locator('#appDayList details.det summary').first().click();
  await page.locator('#appDayList li.ex').first().locator('input.wlog').fill('42.5');
  await page.click('#appOut');                                    // straight away, before the usual few seconds are up
  await expect(page).toHaveURL(/#home$/);
  expect(cloudLog(state)['Dumbbell bench press'].w).toBe('42.5');
  await expect.poll(() => page.evaluate(() => localStorage.getItem('ll-auth-v1')).catch(() => 'reloading')).toBeNull();
  expect(errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([]);
});

for (const [lang, say, anyway] of [[null, 'isn’t saved to your account yet', 'Sign out anyway'], ['cy', 'Dydy eich cynllun ddim wedi’i gadw yn eich cyfrif eto', 'Allgofnodi beth bynnag']]) {
  test('signing out while the account cannot be saved to keeps you signed in and says so; "' + anyway + '" then signs out' + (lang ? ' (Welsh)' : ''), async ({ page, context }) => {
    const errors = watchErrors(page), state = { grants: false };
    await start(page, context, state, lang);
    await logIn(page);
    await expect(page).toHaveURL(/#app$/);
    await page.locator('#appDayList details.det summary').first().click();
    await page.locator('#appDayList li.ex').first().locator('input.wlog').fill('40');
    await page.click('#appOut');
    await expect(page.locator('#llToastTxt')).toContainText(say);
    await expect(page.locator('#llToastBtn')).toHaveText(anyway);
    await expect(page).toHaveURL(/#app$/);                        // still in My space and still signed in: nothing was thrown away
    expect(await page.evaluate(() => !!localStorage.getItem('ll-auth-v1'))).toBe(true);
    expect((await stored(page))['Dumbbell bench press'].w).toBe('40');
    await page.click('#llToastBtn');                              // the person chose to go ahead
    await expect(page).toHaveURL(/#home$/);
    await expect.poll(() => page.evaluate(() => localStorage.getItem('ll-auth-v1')).catch(() => 'reloading')).toBeNull();
    expect(errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([]);
  });
}
