// v78: every gym session in the default plan lists exact moves, sets, reps and rest.
const { test, expect } = require('@playwright/test');

test('default gym sessions list moves with sets and reps', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-07T10:00:00')); // a Monday: the plan only shows today, and Monday has a gym session
  await page.goto('/#home');
  const gyms = page.locator('#plan > li:not(.run)');
  const n = await gyms.count();
  expect(n).toBeGreaterThan(0);
  for (let i = 0; i < n; i++) {
    const lines = await gyms.nth(i).locator('details.det li').allTextContents();
    const txt = lines.join('\n');
    if (/Mobility|recovery/i.test(await gyms.nth(i).locator('strong').first().textContent() + txt.slice(0, 40))) continue;
    expect(lines.filter((l) => /\d\s*×\s*\d/.test(l)).length, txt).toBeGreaterThanOrEqual(4);
    expect(txt).toMatch(/Rest /);
  }
});

// v80: tick off each set, and swap a move when the kit is taken.
test('set ticks save for today and swap shows another move', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-07T10:00:00')); // a Monday: the plan only shows today, and Monday has a gym session
  await page.goto('/#home');
  const li = page.locator('#plan > li:not(.run)').first();
  await li.locator('details.det summary').click();
  const ex = li.locator('li.ex').filter({ has: page.locator('.setb') }).first();
  const set1 = ex.locator('.setb').first();
  await expect(set1).toHaveAttribute('aria-pressed', 'false');
  await set1.click();
  await expect(set1).toHaveAttribute('aria-pressed', 'true');
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('lecturelift-sets-v1')));
  expect(Object.values(stored.t)[0][0]).toBe(true);
  await ex.locator('.swapbtn').click();
  await expect(ex.locator('.swapmsg')).toContainText(/instead|library/);
  await ex.locator('.swapbtn').click();
  await expect(ex.locator('.swapmsg')).toHaveText('');
});
