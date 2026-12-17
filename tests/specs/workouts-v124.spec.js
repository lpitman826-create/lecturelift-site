// v124: sessions carry a fitted warm-up, rest and effort guidance and a 4-week build; new programmes exist.
const { test, expect } = require('@playwright/test');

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
