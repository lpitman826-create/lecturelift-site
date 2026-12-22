// v140: what you have done is kept. Quiz days, ticks, finished weeks, streaks, two phones on one account, and the body weight log.
const { test, expect } = require('@playwright/test');
const { watchErrors, withProfile, mockAccounts, noSidewaysScroll } = require('./helpers');

const MON = '2026-12-07T10:00:00';
const at = (page, iso) => page.clock.setFixedTime(new Date(iso));
const week = (page) => page.evaluate(() => window.LL.week().map((x) => x.key + (x.done ? '*' : '')));
const stats = (page) => page.evaluate(() => window.LL.stats());
async function ownWeek(page) {   // lectures Mon to Fri 9:00 to 11:00, gym Mon Wed Fri, runs Tue Thu, preferred time midday
  await page.evaluate(() => {
    window.LL.setup({ goal: 'muscle', gym: [0, 2, 4], run: [1, 3] });
    const d = window.LL.exportData(); d.main.lect = d.main.lect.map((r, i) => r.map((v, h) => (i < 5 && (h === 3 || h === 4) ? 1 : 0))); d.main.when = 'mid'; window.LL.importData(d);
  });
}

test('the starter quiz keeps every training day on the next visit', async ({ page }) => {
  const errors = watchErrors(page);
  await at(page, MON);
  for (const n of ['2', '3', '4', '5']) {
    await page.goto('/#start');
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    for (const [q, v] of [['goal', 'muscle'], ['days', n], ['kit', 'gym']]) await page.click(`#quizForm [data-q="${q}"][data-v="${v}"]`);
    await page.click('#quizGo');
    await expect(page.locator('#quizResult')).toBeVisible();
    const before = await week(page);
    expect(before, n + ' days a week').toHaveLength(+n);
    await page.reload();
    expect(await week(page), n + ' days after a reload').toEqual(before);
  }
  expect(errors).toEqual([]);
});

test('days saved by the old quiz as true and false are read, not dropped', async ({ page }) => {
  await at(page, MON);
  await page.goto('/#home');
  await ownWeek(page);
  await page.evaluate(() => { const k = Object.keys(localStorage).find((x) => { try { return !!JSON.parse(localStorage.getItem(x)).lect; } catch (e) { return false; } }); const o = JSON.parse(localStorage.getItem(k)); o.train = [false, true, false, true, false, false, true]; o.runDays = [false, false, false, false, false, false, false]; localStorage.setItem(k, JSON.stringify(o)); });
  await page.reload();
  expect((await week(page)).map((k) => k[0])).toEqual(['1', '3', '6']);
});

test('ticks stay when the preferred time, the training days or the timetable change', async ({ page }) => {
  const errors = watchErrors(page);
  await at(page, '2026-12-09T10:00:00');
  await page.goto('/#home');
  await ownWeek(page);
  const first = (await week(page)).filter((k) => /^[01]:/.test(k));
  await page.evaluate((ks) => ks.forEach((k) => window.LL.toggle(k)), first);
  expect((await stats(page)).done).toBe(2);
  await page.evaluate(() => { const s = document.getElementById('when'); s.value = 'eve'; s.dispatchEvent(new Event('change', { bubbles: true })); });
  expect((await stats(page)).done).toBe(2);
  let w = await week(page);
  expect(w).toEqual(expect.arrayContaining(first.map((k) => k + '*')));      // done ones stay at the hour they were done
  expect(w.length).toBe(5);
  expect(w.filter((k) => !k.endsWith('*')).every((k) => +k.split(':')[1] >= 10)).toBe(true);   // the rest move to the evening
  // Monday is no longer a gym day: Monday's session was still done
  await page.evaluate(() => document.querySelector('.chip[data-day="0"]').click());
  expect((await stats(page)).done).toBe(2);
  // a lecture goes on top of the hour that was done: the tick moves to another free hour that day
  const [d, s] = first[0].split(':');
  await page.evaluate(([d, s]) => { const o = window.LL.exportData(); o.main.lect[+d][+s] = 1; window.LL.importData(o); }, [d, s]);
  w = await week(page);
  expect(w).not.toContain(first[0] + '*');
  expect(w.filter((k) => k.startsWith(d + ':') && k.endsWith('*')).length).toBe(1);
  expect((await stats(page)).done).toBe(2);
  await page.reload();
  expect(await week(page)).toEqual(w);
  // unticking still works
  await page.evaluate((k) => window.LL.toggle(k), w.find((k) => k.endsWith('*')).replace('*', ''));
  expect((await stats(page)).done).toBe(1);
  expect(errors).toEqual([]);
});

test('taking out your own gym slot takes its tick out too', async ({ page }) => {
  await at(page, MON);
  await page.goto('/#home');
  await page.evaluate(() => window.LL.blank());
  await page.click('.chip[data-mode="week"]');
  await page.click('.chip[data-mark="4"]');
  const cell = page.locator('#grid button.c[data-d="5"][data-s="4"]');
  await cell.click();
  await page.evaluate(() => window.LL.toggle('5:4:g'));
  await expect(cell).toContainText('✓');
  await cell.click();
  await expect(cell).not.toHaveClass(/\bg\b/);
  expect((await stats(page)).done).toBe(0);
});

test('Undo after clearing the week brings the ticks back as well', async ({ page }) => {
  await at(page, MON);
  await page.goto('/#home');
  await ownWeek(page);
  const k = (await week(page))[0];
  await page.evaluate((x) => window.LL.toggle(x), k);
  const before = await week(page);
  await page.evaluate(() => document.getElementById('clr').click());
  expect((await stats(page)).done).toBe(1);        // done is done, whatever the timetable says
  await page.click('#toastBtn');
  expect(await week(page)).toEqual(before);
});

test('a free plan keeps its totals, milestones and streak when Monday comes', async ({ page }) => {
  const errors = watchErrors(page);
  await withProfile(page);
  await at(page, '2026-11-30T18:00:00');
  await page.goto('/#app');
  await ownWeek(page);
  expect(await page.evaluate(() => window.LLPlus.live() && !window.LLPlus.isPlus())).toBe(true);   // the free plan, with payments on
  for (const monday of ['2026-11-30', '2026-12-07', '2026-12-14', '2026-12-21']) {
    await at(page, monday + 'T18:00:00');
    await page.reload();
    expect((await stats(page)).done, 'a fresh week on ' + monday).toBe(0);
    await page.evaluate(() => window.LL.week().slice(0, 4).forEach((x) => window.LL.toggle(x.key)));
  }
  await page.reload();
  const st = await stats(page);
  expect(st).toMatchObject({ planned: 5, done: 4, sessions: 16, streak: 3, bestStreak: 3 });
  await page.goto('/#progress');
  await expect(page.locator('#pgStats')).toContainText('16');
  await expect(page.locator('#appBadges .badge.on')).toContainText(['First session', '3-week streak', '10 sessions']);
  // two weeks off: the streak ends, the milestone it earned does not
  await at(page, '2027-01-18T18:00:00');
  await page.reload();
  expect(await stats(page)).toMatchObject({ sessions: 16, streak: 0, bestStreak: 4 });
  await expect(page.locator('#appBadges .badge.on')).toContainText(['3-week streak']);
  expect(errors).toEqual([]);
});

test('a week finished early and the sessions done after it count as one week', async ({ page }) => {
  await at(page, '2026-12-09T18:00:00');
  await page.goto('/#home');
  await ownWeek(page);
  await page.evaluate(() => window.LL.week().slice(0, 3).forEach((x) => window.LL.toggle(x.key)));
  await page.evaluate(() => document.getElementById('newweek').click());
  expect(await stats(page)).toMatchObject({ done: 0, sessions: 3 });
  await at(page, '2026-12-11T18:00:00');
  await page.evaluate(() => window.LL.week().slice(3).forEach((x) => window.LL.toggle(x.key)));
  await at(page, '2026-12-14T09:00:00');
  await page.reload();
  const h = await page.evaluate(() => window.LL.exportData().plus.history);
  expect(h).toHaveLength(1);
  expect(h[0]).toMatchObject({ on: '2026-12-13', planned: 5, done: 5 });
});

test('a page left open overnight moves on to the new day, and on Monday to the new week', async ({ page }) => {
  const errors = watchErrors(page);
  await withProfile(page);
  await at(page, '2026-12-13T21:00:00');    // Sunday evening
  await page.goto('/#app');
  await ownWeek(page);
  await page.evaluate(() => { window.LL.week().slice(0, 4).forEach((x) => window.LL.toggle(x.key)); window.LLApp(); });
  await expect(page.locator('#appDayHead')).toHaveText('Today, Sunday');
  await at(page, '2026-12-14T07:30:00');
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.locator('#appDayHead')).toHaveText('Today, Monday');
  expect(await stats(page)).toMatchObject({ done: 0, sessions: 4 });
  await page.reload();
  expect(await stats(page)).toMatchObject({ done: 0, sessions: 4 });
  // someone typing a weight is left alone until they finish
  await page.evaluate(() => { location.hash = '#progress'; });
  await page.locator('#bwIn').focus();
  await at(page, '2026-12-15T07:30:00');
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.locator('#bwIn')).toBeFocused();
  expect(errors).toEqual([]);
});

test('a backup code from an earlier week adds that week to the totals, not to this week', async ({ page }) => {
  await at(page, '2026-12-02T18:00:00');
  await page.goto('/#home');
  await ownWeek(page);
  await page.evaluate(() => window.LL.week().slice(0, 3).forEach((x) => window.LL.toggle(x.key)));
  const copy = await page.evaluate(() => window.LL.exportData());
  expect(copy.main.wk).toBe('2026-11-30');
  await page.evaluate(() => { localStorage.clear(); });
  await at(page, '2026-12-15T18:00:00');
  await page.reload();
  expect(await page.evaluate((c) => window.LL.importData(c), copy)).toBe(true);
  expect(await stats(page)).toMatchObject({ done: 0, sessions: 3 });
  // a copy saved before v140 has no week in it: the day it was saved is used
  delete copy.main.wk;
  await page.evaluate((c) => window.LL.importData(c, '2026-12-03T10:00:00Z'), copy);
  expect(await stats(page)).toMatchObject({ done: 0, sessions: 3 });
});

test.describe('two devices on one account', () => {
  const EMAIL = 'two@example.com', PW = 'correct-horse';
  async function login(page) {
    await page.goto('/#login');
    await page.fill('#cpLiEmail', EMAIL); await page.fill('#cpLiPass', PW);
    await page.click('#cpLiGo');
    await expect(page).toHaveURL(/#app$/);
  }
  // Put the page away like a locked phone, then wait until the account copy is the same as this device's.
  async function saveNow(page, state) {
    await page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true }); });
    await expect.poll(async () => { const d = await page.evaluate(() => window.LL.exportData()); return JSON.stringify([d.main, d.plus.history]) === JSON.stringify([state.userData['uid-1'].data.main, state.userData['uid-1'].data.plus.history]); }).toBe(true);
  }

  test('ticks and finished weeks from both are joined, and nobody is asked to choose', async ({ browser }) => {
    const state = { users: { [EMAIL]: { id: 'uid-1', email: EMAIL, password: PW, name: 'Two' } } };
    const a = await browser.newContext(), b = await browser.newContext();
    await mockAccounts(a, state); await mockAccounts(b, state);
    const phone = await a.newPage(), laptop = await b.newPage();
    for (const p of [phone, laptop]) await p.clock.install({ time: new Date('2026-12-08T18:00:00') });
    await phone.goto('/#home'); await ownWeek(phone); await login(phone);
    await login(laptop);
    expect(await week(laptop)).toEqual(await week(phone));
    const ks = await week(phone);
    // each ticks a different session, then the phone saves first
    await phone.evaluate((k) => window.LL.toggle(k), ks[0]); await saveNow(phone, state);
    await laptop.clock.fastForward(5000);
    await laptop.evaluate((k) => window.LL.toggle(k), ks[1]); await saveNow(laptop, state);
    expect((await week(laptop)).filter((k) => k.endsWith('*'))).toEqual([ks[0] + '*', ks[1] + '*']);
    // the phone opens again: it has both, without being asked
    await phone.reload();
    await expect.poll(async () => (await week(phone)).filter((k) => k.endsWith('*')).length).toBe(2);
    await expect(phone.locator('#cpSync')).toBeHidden();
    // the laptop unticks one: it stays unticked on the phone
    await laptop.evaluate((k) => window.LL.toggle(k), ks[0]); await laptop.clock.fastForward(5000); await saveNow(laptop, state);
    await phone.reload();
    await expect.poll(async () => (await week(phone)).filter((k) => k.endsWith('*'))).toEqual([ks[1] + '*']);
    // Monday: both start the new week on their own, one with an extra tick the other never saw
    await laptop.evaluate((k) => window.LL.toggle(k), ks[2]);        // not saved yet
    for (const p of [phone, laptop]) await p.clock.setSystemTime(new Date('2026-12-14T09:00:00'));
    await phone.reload();
    await expect.poll(async () => (await stats(phone)).sessions).toBe(1);
    await phone.evaluate((k) => window.LL.toggle(k), ks[0]); await phone.clock.fastForward(1000); await saveNow(phone, state);
    await laptop.reload();
    await expect.poll(async () => (await stats(laptop)).sessions).toBe(3);      // two last week, one this week
    await expect(laptop.locator('#cpSync')).toBeHidden();
    expect(await laptop.evaluate(() => window.LL.exportData().plus.history)).toEqual([expect.objectContaining({ on: '2026-12-13', done: 2, planned: 5 })]);
    expect((await stats(laptop)).done).toBe(1);
    await a.close(); await b.close();
  });

  test('if both changed the timetable they are asked, and the ticks and weeks survive either answer', async ({ browser }) => {
    for (const pick of ['#cpUseCloud', '#cpUseHere']) {
      const state = { users: { [EMAIL]: { id: 'uid-1', email: EMAIL, password: PW, name: 'Two' } } };
      const a = await browser.newContext(), b = await browser.newContext();
      await mockAccounts(a, state); await mockAccounts(b, state);
      const phone = await a.newPage(), laptop = await b.newPage();
      for (const p of [phone, laptop]) await p.clock.install({ time: new Date('2026-12-08T18:00:00') });
      await phone.goto('/#home'); await ownWeek(phone); await login(phone); await login(laptop);
      const ks = await week(phone);
      const block = (p, d, s, k) => p.evaluate(([d, s, k]) => { const o = window.LL.exportData(); o.main.lect[d][s] = 1; o.main.done[k] = true; window.LL.importData(o); }, [d, s, k]);
      await block(phone, 5, 2, ks[0]); await saveNow(phone, state);
      await block(laptop, 6, 2, ks[1]);
      await laptop.clock.fastForward(1000);
      await laptop.goto('about:blank'); await laptop.goto('/#home');
      await expect(laptop.locator('#cpSync')).toBeVisible();
      await laptop.click(pick);
      await expect(laptop).toHaveURL(/#app$/);
      expect((await week(laptop)).filter((k) => k.endsWith('*'))).toEqual([ks[0] + '*', ks[1] + '*']);
      const grid = await laptop.evaluate(() => window.LL.exportData().main.lect);
      expect([grid[5][2], grid[6][2]]).toEqual(pick === '#cpUseCloud' ? [1, 0] : [0, 1]);
      expect(state.userData['uid-1'].data.main.done).toEqual({ [ks[0]]: true, [ks[1]]: true });
      await a.close(); await b.close();
    }
  });
});

test('a new account starts with an empty week and is asked for its lectures, not given the example', async ({ page, context }) => {
  const errors = watchErrors(page), state = {};
  await mockAccounts(context, state);
  await at(page, MON);
  await page.goto('/#signup');
  await page.fill('#cpSuName', 'Sam'); await page.fill('#cpSuEmail', 'sam@example.com'); await page.fill('#cpSuPass', 'long-enough'); await page.check('#cpSuTerms');
  await page.click('#cpSuGo');
  await expect(page).toHaveURL(/#app$/);
  expect(await page.evaluate(() => window.LL.summary().lectures)).toBe(0);
  expect(state.userData['uid-1'].data.main.lect.flat().every((v) => v === 0)).toBe(true);
  await expect(page.locator('#appLine')).toHaveText('Add your lectures and we’ll fill your week.');
  await expect(page.locator('#appSetup')).toBeVisible();
  await expect(page.locator('#appSetup .btn').first()).toHaveText('Add my lectures');
  await expect(page.locator('#appWk')).toBeHidden();                  // nothing to count yet
  await noSidewaysScroll(page);
  expect(errors).toEqual([]);
});

test('body weights are in the backup code but never in the account copy, and signing out warns first', async ({ page, context }) => {
  const state = { users: { 'bw@example.com': { id: 'uid-1', email: 'bw@example.com', password: 'long-enough', name: 'Bo' } } };
  await mockAccounts(context, state);
  await at(page, MON);
  await page.goto('/#login');
  await page.fill('#cpLiEmail', 'bw@example.com'); await page.fill('#cpLiPass', 'long-enough'); await page.click('#cpLiGo');
  await expect(page).toHaveURL(/#app$/);
  await page.goto('/#progress');
  await page.fill('#bwIn', '72.5'); await page.press('#bwIn', 'Enter');
  await page.evaluate(() => document.getElementById('bkMake').click());
  const code = await page.inputValue('#bkBox');
  const read = (c) => page.evaluate((x) => JSON.parse(decodeURIComponent(escape(atob(x)))), c);
  expect((await read(code)).body).toEqual([['2026-12-07', 72.5]]);
  expect(await page.evaluate(() => 'body' in window.LL.exportData())).toBe(false);
  expect(JSON.stringify(state.userData)).not.toContain('72.5');
  await page.goto('/#settings');
  await page.click('#appOut');
  await expect(page.locator('body')).toContainText('Your body weight log is only on this device');
  expect(await page.evaluate(() => !!localStorage.getItem('ll-auth-v1'))).toBe(true);
  await page.evaluate(() => { window.beforeSignOut = true; });
  await page.getByRole('button', { name: 'Sign out anyway' }).click();
  // signed out, and the page has opened again
  await expect.poll(() => page.evaluate(() => [localStorage.getItem('ll-auth-v1'), !!window.beforeSignOut, document.readyState]).catch(() => null)).toEqual([null, false, 'complete']);
  // the code brings it back, joined to anything already here
  await page.goto('/#settings');
  await page.evaluate(() => localStorage.setItem('lecturelift-body-v1', JSON.stringify([['2026-12-01', 73]])));
  await page.evaluate((c) => { document.getElementById('bkIn').value = c; document.getElementById('bkRestore').click(); }, code);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('lecturelift-body-v1')))).toEqual([['2026-12-01', 73], ['2026-12-07', 72.5]]);
});
