// v94: every exercise card shows a one-line form cue, in English and Welsh.
const { test, expect } = require('@playwright/test');
const { watchErrors, withProfile } = require('./helpers');

for (const lang of [null, 'cy']) {
  test(`every exercise has a one-line cue (${lang || 'en'})`, async ({ page }) => {
    const errors = watchErrors(page);
    await withProfile(page);
    await page.addInitScript((l) => { try { localStorage.setItem('ll-welcome-v1', '1'); if (l) localStorage.setItem('ll-lang-v1', l); } catch (e) {} }, lang);
    await page.goto('/#exercises');
    const names = await page.evaluate(() => window.LLX.names().length);
    expect(names).toBe(165);
    // open every section so all cards are on the page
    for (const b of await page.locator('.exmore').all()) { await b.click(); }
    const unlocked = await page.locator('.excard:not(.locked)').count();
    expect(unlocked).toBeGreaterThan(0);
    expect(await page.locator('.excard:not(.locked) .kc').count()).toBe(unlocked);
    const texts = await page.locator('.excard .kc').allTextContents();
    for (const t of texts) { expect(t.length).toBeGreaterThan(8); expect(t.length).toBeLessThan(90); }
    expect(errors).toEqual([]);
  });
}
