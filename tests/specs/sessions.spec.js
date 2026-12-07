// v78: every gym session in the default plan lists exact moves, sets, reps and rest.
const { test, expect } = require('@playwright/test');

test('default gym sessions list moves with sets and reps', async ({ page }) => {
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
