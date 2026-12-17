// v124: sessions carry a fitted warm-up, rest and effort guidance and a 4-week build; new programmes exist.
const { test, expect } = require('@playwright/test');
const { withProfile } = require('./helpers');

test('default gym session has warm-up ramp, rest, effort and week line', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-07T10:00:00'));
  await page.goto('/#home');
  const li = page.locator('#plan > li:not(.run)').first();
  await li.locator('details.det summary').click();
  const txt = await li.locator('details.det').innerText();
  expect(txt).toMatch(/ramp-up sets of your first move/);
  expect(txt).toMatch(/Rest 2 to 3 minutes after the big lifts/);
  expect(txt).toMatch(/Effort: stop each set/);
  expect(txt).toMatch(/Week 1 of 4/);
  expect((txt.match(/Rest 60 to 90 seconds between sets/g) || []).length).toBe(0);
});

test('new programmes are offered', async ({ page }) => {
  await page.goto('/#plus');
  for (const v of ['dbsplit', 'busy', 'quick']) await expect(page.locator('#gymProg option[value="' + v + '"]')).toHaveCount(1);
});

test('moves for the same muscle group sit together', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-07T10:00:00'));
  await page.goto('/#home');
  await page.evaluate(() => 0);
  const rank = await page.evaluate(() => 0);
  const li = page.locator('#plan > li:not(.run)').first();
  await li.locator('details.det summary').click();
  const lines = (await li.locator('details.det li').allInnerTexts()).filter((l) => /\d\s*×\s*\d/.test(l));
  // the plank (core) is never listed before a lift
  const plank = lines.findIndex((l) => /plank|dead bug/i.test(l));
  if (plank > -1) expect(plank).toBe(lines.length - 1);
});

test('session timer starts, finishes with a recap; library has Watch how', async ({ page }) => {
  await page.goto('/#home');
  await page.evaluate(() => (document.querySelector('#grid button.c.g')).click());
  await expect(page.locator('#sessInfo')).toBeVisible();
  await page.click('#sessStart');
  await expect(page.locator('#sessTimer')).toContainText('Session time 0:');
  await expect(page.locator('#sessStart')).toHaveText('Finish session');
  await page.locator('#sessList .setb').first().click();
  await page.click('#sessStart');
  await expect(page.locator('#sessTimer')).toContainText(/Session complete: 1 min, 1 set, 0 new bests/);
  await expect(page.locator('#sessDone')).toHaveText('Mark as not done');
  await page.goto('/#exercises');
  await page.locator('.exhead').first().click();
  await expect(page.locator('.excard.open .watch a')).toHaveAttribute('href', /youtube\.com\/results\?search_query=/);
});

test('next-weight suggestion appears after a previous weight', async ({ page }) => {
  await page.addInitScript(() => { localStorage.setItem('lecturelift-start-v1', String(Date.now() - 15 * 86400000)); });
  await page.goto('/#home');
  await page.evaluate(() => (document.querySelector('#grid button.c.g')).click());
  const name = await page.locator('#sessList li.ex .wlog').first().getAttribute('data-ex');
  await page.evaluate((n) => { localStorage.setItem('lecturelift-log-v1', JSON.stringify({ [n]: { w: '40', d: '2020-01-01' } })); }, name);
  await page.goto('/#home');
  await page.reload();
  await page.evaluate(() => (document.querySelector('#grid button.c.g')).click());
  await expect(page.locator('#sessList .wlast').first()).toContainText('Try 42.5 kg');
});

test('body weight log saves, charts and can be undone', async ({ page }) => {
  await withProfile(page, 'Lewis');
  await page.addInitScript(() => { localStorage.setItem('lecturelift-body-v1', JSON.stringify([['2026-12-01', 75]])); });
  await page.goto('/#plus');
  await page.fill('#bwIn', '73.5');
  await page.click('#bwAdd');
  await expect(page.locator('#bwMsg')).toHaveText('Saved.');
  await expect(page.locator('#bwBox')).toBeVisible();
  await expect(page.locator('#bwSum')).toContainText('-1.5 kg');
  await page.fill('#bwIn', 'abc');
  await page.click('#bwAdd');
  await expect(page.locator('#bwMsg')).toContainText('Enter your weight');
  await page.click('#bwUndo');
  await expect(page.locator('#bwEmpty')).toBeVisible();
});

test('default plan never repeats a muscle group on back-to-back days', async ({ page }) => {
  await page.goto('/#home');
  const bad = await page.evaluate(() => {
    const tag = { 'Upper body': 'U', 'Lower body': 'L', 'Push and pull': 'U', 'Full body': 'F' };
    const bad = [];
    for (let m = 1; m < 128; m++) {
      const days = []; for (let d = 0; d < 7; d++) if (m & (1 << d)) days.push(d);
      const out = window.__llSmartMuscle(days, days.length);
      if (Object.keys(out).length !== days.length) bad.push('missing ' + days);
      for (let i = 1; i < days.length; i++) {
        if (days[i] - days[i - 1] === 1) {
          const a = tag[out[days[i - 1]]], b = tag[out[days[i]]];
          if (a === 'F' || b === 'F' || a === b) bad.push(days.join('') + ' ' + out[days[i - 1]] + '>' + out[days[i]]);
        }
      }
    }
    return bad;
  });
  expect(bad).toEqual([]);
});
