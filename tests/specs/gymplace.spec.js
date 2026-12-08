// v83: place a gym session yourself like a lecture, and change a move in a session to a similar one.
const { test, expect } = require('@playwright/test');
const { watchErrors, noSidewaysScroll } = require('./helpers');

test('a gym session can be put in a chosen slot and taken out again', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/#home');
  await page.evaluate(() => window.LL.blank());
  await page.click('.chip[data-mode="week"]');
  await page.click('.chip[data-mark="4"]');
  const cell = page.locator('#grid button.c[data-d="5"][data-s="4"]');   // Saturday 10:00
  await cell.click();
  await expect(cell).toHaveClass(/\bg\b/);
  await expect(cell).toContainText('Gym');
  const wk = await page.evaluate(() => window.LL.week().filter((x) => x.d === 5 && !x.run).length);
  expect(wk).toBe(1);
  // it is not a lecture, and is not shared as a busy time
  expect(await page.evaluate(() => window.LL.summary().lectures)).toBe(0);
  expect(await page.evaluate(() => window.LL.lectures().grid[5][4])).toBe(0);
  // it survives a reload
  await page.reload();
  await page.click('.chip[data-mode="week"]');
  await expect(page.locator('#grid button.c[data-d="5"][data-s="4"]')).toHaveClass(/\bg\b/);
  await page.click('.chip[data-mark="4"]');
  await page.locator('#grid button.c[data-d="5"][data-s="4"]').click();
  await expect(page.locator('#grid button.c[data-d="5"][data-s="4"]')).not.toHaveClass(/\bg\b/);
  await noSidewaysScroll(page);
  expect(errors).toEqual([]);
});

test('a move in a session can be changed to a similar one and back', async ({ page }) => {
  const errors = watchErrors(page);
  await page.clock.setFixedTime(new Date('2026-12-07T10:00:00')); // a Monday: the plan only shows today, and Monday has a gym session
  await page.goto('/#home');
  const li = page.locator('#plan > li:not(.run)').first();
  await li.locator('details.det summary').click();
  const ex = li.locator('li.ex').filter({ has: page.locator('.swapbtn') }).first();
  const before = (await ex.locator('.extxt').textContent()).split(':')[0].trim();
  await ex.locator('.swapbtn').click();
  const opts = ex.locator('.swapopt');
  if (await opts.count() === 0) { test.skip(true, 'first move has no similar moves in the library'); }
  const to = (await opts.first().textContent()).trim();
  await opts.first().click();
  const li2 = page.locator('#plan > li:not(.run)').first().locator('li.ex').filter({ hasText: to }).first();
  await expect(li2.locator('.extxt')).toContainText(to);
  expect((await page.evaluate(() => JSON.parse(localStorage.getItem('lecturelift-swaps-v1'))))[before]).toBe(to);
  // kept after a reload
  await page.reload();
  await page.locator('#plan > li:not(.run)').first().locator('details.det summary').click();
  await expect(page.locator('#plan > li:not(.run)').first()).toContainText(to);
  // and back to the original
  await page.locator('#plan > li:not(.run)').first().locator('li.ex').filter({ hasText: to }).first().locator('.swapbtn').click();
  await page.locator('.swapopt', { hasText: 'Back to the original move' }).click();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('lecturelift-swaps-v1')))).toEqual({});
  expect(errors).toEqual([]);
});
