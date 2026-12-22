// v141: Today is the first page for people who are signed in, with tabs along the bottom on a phone. More, Settings and Progress hold the rest.
const { test, expect } = require('@playwright/test');
const { watchErrors, noSidewaysScroll, samsWeek: signedIn } = require('./helpers');

const day = (page) => page.locator('#appDayList > li').evaluateAll((l) => l.map((e) => [e.querySelector('.tl-t').textContent, (e.querySelector('.tl-n') || e.querySelector('.tl-k')).textContent].join(' ')));

test('Today shows the whole day: lectures, the session, free time and training with the squad', async ({ page, context }) => {
  const errors = watchErrors(page);
  await signedIn(page, context);
  await page.goto('/');
  await expect(page).toHaveURL(/#app$/);                                   // the first page once you are signed in
  await expect(page.locator('#appDate')).toHaveText('Wednesday 2 December');
  await expect(page.locator('#appLine')).toHaveText('Gym at 12:00, then training at 18:00.');
  await expect.poll(() => day(page)).toEqual(['9:00 Lectures until 12:00', '12:00 Lower body', '12:45 Free until 18:00', '18:00 Training']);
  await expect(page.locator('#appNote')).toContainText('Bring boots');
  // the session is in reach without scrolling
  await expect(page.locator('#appDayList [data-start]')).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollHeight / innerHeight)).toBeLessThan(2.6);
  // another day
  await page.click('.daybtn:nth-child(6)');
  await expect(page.locator('#appDayHead')).toHaveText('Saturday');
  await expect(page.locator('#appLine')).toHaveText('Match at 14:00.');
  await page.click('.daybtn:nth-child(7)');
  await expect(page.locator('#appLine')).toHaveText('Rest day.');
  await expect(page.locator('#appDayList')).toContainText('Nothing planned');
  await noSidewaysScroll(page);
  expect(errors).toEqual([]);
});

test('starting and finishing a session times it, ticks it off and keeps your place', async ({ page, context }) => {
  const errors = watchErrors(page);
  await signedIn(page, context, { squad: false });
  await page.goto('/#app');
  const go = page.locator('#appDayList [data-start]');
  await expect(go).toHaveText('Start session');
  await go.click();
  await expect(go).toHaveText('Finish session');
  await expect(page.locator('#appDayList details.det')).toHaveAttribute('open', '');      // the moves open by themselves
  await page.clock.runFor(42 * 60 * 1000);
  await expect(page.locator('#appClock')).toHaveText('Session time 42:00');
  await go.click();
  await expect(page.locator('#appDayList .tl-clock')).toHaveText('Session complete: 42 min');
  await expect(page.locator('#appDayList .tl-c input')).toBeChecked();
  await expect(page.locator('#appDayList .tl-c input')).toBeFocused();
  await expect(page.locator('#appBars i.done')).toHaveCount(1);
  await expect(page.locator('#appWkT')).toHaveText('1 of 5 done this week');
  await expect(page.locator('#appCelebrate')).toContainText('First session');
  // and the planner agrees
  expect(await page.evaluate(() => window.LL.stats().done)).toBe(1);
  // unticking puts it back
  await page.click('#appDayList .tl-c input');
  await expect(go).toHaveText('Start session');
  expect(errors).toEqual([]);
});

test('a finished day says so', async ({ page, context }) => {
  await signedIn(page, context, { squad: false });
  await page.goto('/#app');
  await page.click('.daybtn[data-day="0"]'); await page.click('#appDayList .tl-c input');
  await expect(page.locator('#appLine')).toHaveText('All done. Nice work.');                 // Monday, looked at on Wednesday
  await page.click('.daybtn[data-day="2"]'); await page.click('#appDayList .tl-c input');
  await expect(page.locator('#appLine')).toHaveText(/^Done for today\. Nice work\. Next up: Thursday /);
});

test('a session can be moved to another gap that day and put back', async ({ page, context }) => {
  await signedIn(page, context, { squad: false });
  await page.goto('/#app');
  await page.click('#appDayList [data-move]');
  await expect(page.locator('#appMoveMsg')).toHaveText('Moved to the next free gap that day.');
  await expect.poll(async () => (await day(page)).filter((t) => t.includes('Lower body'))).not.toEqual(['12:00 Lower body']);
  await page.click('#appMoveReset');
  await expect.poll(async () => (await day(page)).filter((t) => t.includes('Lower body'))).toEqual(['12:00 Lower body']);
  await expect(page.locator('#appMoveReset')).toBeHidden();
});

test('replying to training from Today, and being asked about the next one', async ({ page, context }) => {
  const state = await signedIn(page, context);
  await page.goto('/#app');
  const ask = page.locator('#appAsk');
  await expect(ask).toContainText('Are you coming?');
  await expect(ask).toContainText('Swansea (A)');                           // Saturday's match, still waiting for an answer
  await expect(ask).toContainText('Sat 5 Dec, 14:00');
  await page.locator('#appDayList .tl-i.squad').getByRole('button', { name: 'I’m in' }).click();
  await expect.poll(() => state.replies[0]).toEqual({ p_session: 'x1', p_status: 'in' });
  await expect(page.locator('#appDayList .tl-i.squad').getByRole('button', { name: 'I’m in' })).toHaveAttribute('aria-pressed', 'true');
  await ask.getByRole('button', { name: 'Can’t make it' }).click();
  await expect.poll(() => state.replies[1]).toEqual({ p_session: 'x2', p_status: 'out' });
  await expect(ask).toBeHidden();
});

test('a coach sees who is coming instead of being asked', async ({ page, context }) => {
  await signedIn(page, context, { coach: true });
  await page.goto('/#app');
  const row = page.locator('#appDayList .tl-i.squad');
  await expect(row).toContainText('9 in');
  await expect(row).toContainText('2 can’t make it');
  await expect(row).toContainText('5 no reply');
  await expect(row.getByRole('link', { name: 'Open my squad' })).toHaveAttribute('href', '#club');
  await expect(row.locator('[data-rsvp]')).toHaveCount(0);
  await expect(page.locator('#appAsk')).toBeHidden();
});

test('five tabs along the bottom on a phone, each a comfortable tap, with the page you are on marked', async ({ page, context }) => {
  const errors = watchErrors(page);
  await signedIn(page, context);
  await page.goto('/#app');
  const bar = page.locator('#tabBar'), tabs = bar.locator('a');
  await expect(tabs).toHaveText(['Today', 'Week', 'Moves', 'Squad', 'More']);
  await expect(page.locator('header nav')).toBeHidden();
  for (const [i, id] of [[1, 'home'], [2, 'exercises'], [3, 'club'], [4, 'more'], [0, 'app']]) {
    const box = await tabs.nth(i).boundingBox();
    expect(box.height).toBeGreaterThanOrEqual(44); expect(box.width).toBeGreaterThanOrEqual(44);
    await tabs.nth(i).click();
    await expect(page.locator('#view-' + id)).toBeVisible();
    await expect(tabs.nth(i)).toHaveAttribute('aria-current', 'page');
    await expect(bar.locator('[aria-current]')).toHaveCount(1);
    await noSidewaysScroll(page);
  }
  // Settings and Progress are under More
  await page.goto('/#settings');
  await expect(tabs.nth(4)).toHaveAttribute('aria-current', 'true');
  // the last thing on a page can be scrolled clear of the tabs
  await page.evaluate(() => scrollTo(0, 1e6));
  const end = await page.locator('footer').evaluate((f) => f.getBoundingClientRect().bottom), top = (await bar.boundingBox()).y;
  expect(end).toBeLessThanOrEqual(top + 1);
  expect(errors).toEqual([]);
});

test('the tabs make room for the keyboard, and never catch a tap meant for a button', async ({ page, context }) => {
  await signedIn(page, context);
  await page.goto('/#settings');
  await page.locator('#nameEdit').focus();
  await expect(page.locator('#tabBar')).toBeHidden();
  // put the Save button right where the tabs will be, then tap it
  await page.evaluate(() => { const b = document.querySelector('#nameForm button').getBoundingClientRect(); scrollBy({ top: b.bottom - innerHeight + 4, behavior: 'instant' }); });
  await page.fill('#nameEdit', 'Samira');
  const box = await page.locator('#nameForm button').boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(page.locator('#nameMsg')).toBeVisible();
  await expect(page).toHaveURL(/#settings$/);
  await page.clock.runFor(1000);
  await expect(page.locator('#tabBar')).toBeVisible();
});

test('people without an account keep the menu at the top, which tucks away while they read', async ({ page }) => {
  await page.goto('/#home');
  await expect(page.locator('#tabBar')).toBeHidden();
  const nav = page.locator('header nav');
  await expect(nav).toBeInViewport();
  const scroll = (y) => page.evaluate((t) => new Promise((ok) => { scrollTo({ top: t, behavior: 'instant' }); requestAnimationFrame(() => requestAnimationFrame(ok)); }), y);      // and give the page time to see it
  for (const y of [300, 600, 900]) await scroll(y);
  await expect(page.locator('header')).toHaveClass(/tuck/);
  await scroll(700);
  await expect(page.locator('header')).not.toHaveClass(/tuck/);
});

test('every page opens at its top, at once: from a tab, and after signing out at the end of Settings', async ({ page, context }) => {
  await signedIn(page, context);
  await page.goto('/#app');
  await expect(page.locator('#appDayList .tl-i.squad')).toBeVisible();
  const y = await page.evaluate(() => new Promise((done) => {
    scrollTo({ top: 500, behavior: 'instant' }); const from = scrollY;
    addEventListener('hashchange', () => done([from, scrollY]), { once: true });
    document.querySelector('#tabBar a[href="#home"]').click();
  }));
  expect(y).toEqual([500, 0]);
  await page.evaluate(() => { location.hash = '#settings'; });
  await page.locator('#appOut').scrollIntoViewIfNeeded();
  await page.evaluate(() => { window.before = true; });
  await page.click('#appOut');
  await expect(page.locator('html')).not.toHaveClass(/signedin/);
  await expect(page.locator('header')).toContainText('Log in');
  await expect.poll(() => page.evaluate(() => [!!window.before, scrollY]).catch(() => 'the page is reloading')).toEqual([false, 0]);
});

test('a new account is asked for its lectures, and can bring in a timetable', async ({ page, context }) => {
  await signedIn(page, context, { squad: false, week: false });
  await page.goto('/#app');
  await expect(page.locator('#appLine')).toHaveText('Add your lectures and we’ll fill your week.');
  await expect(page.locator('#appSetup')).toBeVisible();
  await page.click('#appSetup [data-import]');
  await expect(page.locator('#view-home')).toBeVisible();
  await page.clock.runFor(500);
  await expect(page.locator('#impBox')).toBeVisible();
  await expect(page.locator('#impOpen')).toBeInViewport();
});

test('the Plus suggestion goes away when someone says not now', async ({ page, context }) => {
  await page.addInitScript(() => { localStorage.setItem('ll-inst-off-v1', '1'); });
  await signedIn(page, context, { squad: false });
  await page.goto('/#app');
  const shown = () => page.locator('#appNextStep > :visible');
  await expect.poll(() => shown().count()).toBeLessThanOrEqual(1);          // one suggestion at a time
  await page.evaluate(() => { document.querySelectorAll('#appNextStep > :not(.plusask)').forEach((e) => { e.hidden = true; }); });
  const ask = page.locator('.plusask');
  await expect(ask).toBeVisible();
  await ask.getByRole('button', { name: 'Not now' }).click();
  await expect(ask).toBeHidden();
  await page.reload();
  await expect(page.locator('#view-app')).toBeVisible();
  await expect(ask).toBeHidden();
});

test('Settings: light or dark, text size and language are kept, and club colours are there', async ({ page, context }) => {
  const errors = watchErrors(page);
  await signedIn(page, context);
  await page.goto('/#settings');
  const root = page.locator('html');
  await page.getByRole('button', { name: 'Dark', exact: true }).click();
  await expect(root).toHaveAttribute('data-theme', 'dark');
  await page.getByRole('button', { name: 'Large', exact: true }).click();
  await expect(root).toHaveAttribute('data-ts', 'l');
  await page.reload();
  await expect(root).toHaveAttribute('data-theme', 'dark');
  await expect(page.getByRole('button', { name: 'Dark', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Same as my device' }).click();
  await expect(root).not.toHaveAttribute('data-theme', /.*/);
  await page.locator('#lgChips [data-lg="cy"]').click();
  await expect(root).toHaveAttribute('lang', 'cy');
  await expect(page.locator('#view-settings h2')).toHaveText('Gosodiadau');
  await expect(page.locator('#appPairs .pairbtn')).toHaveCount(8);
  await expect(page.locator('#appOut')).toBeVisible();
  await noSidewaysScroll(page);
  expect(errors).toEqual([]);
});

test('Settings works without an account: looks, a backup code, and no sign-out button', async ({ page }) => {
  await page.goto('/#settings');
  await expect(page.locator('#acctLocalOnly')).toBeVisible();
  await expect(page.locator('#thChips')).toBeVisible();
  await expect(page.locator('#bkMake')).toBeVisible();
  await expect(page.locator('#appOut')).toBeHidden();
  await expect(page.locator('#nameForm')).toBeHidden();
});

test('Progress adds up what has been done and shows what is next', async ({ page, context }) => {
  await signedIn(page, context, { squad: false });
  await page.goto('/#app');
  await page.click('#appDayList .tl-c input');
  await page.goto('/#progress');
  await expect(page.locator('#pgStats')).toContainText('1 of 5');
  await expect(page.locator('#appBadges .badge.on')).toContainText(['First session']);
  await expect(page.locator('#appBadgePill')).toHaveText('1 of 9');
  await expect(page.locator('#appBadges')).toContainText('1 of 10 sessions');
});

test('Today reads in Welsh', async ({ page, context }) => {
  await page.addInitScript(() => { window.__misses = []; window.__cyMiss = (kind, key, view) => { window.__misses.push(view + ' | ' + kind + ' | ' + key); }; });
  await signedIn(page, context, { lang: 'cy' });
  await page.goto('/#app');
  await expect(page.locator('#appLine')).toHaveText('Campfa am 12:00, yna hyfforddiant am 18:00.');
  await expect.poll(() => day(page)).toEqual(['9:00 Darlithoedd tan 12:00', '12:00 Rhan isaf y corff', '12:45 Yn rhydd tan 18:00', '18:00 Training']);   // (a session's name stays as the coach typed it)
  await page.click('#appDayList [data-start]'); await page.clock.runFor(61000); await page.click('#appDayList [data-start]');
  for (let i = 1; i <= 7; i++) { await page.click(`.daybtn:nth-child(${i})`); await page.waitForTimeout(40); }
  await noSidewaysScroll(page);
  expect((await page.evaluate(() => window.__misses)).filter((m) => m.startsWith('app |'))).toEqual([]);
});
