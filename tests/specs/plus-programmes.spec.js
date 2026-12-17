const { test, expect } = require('@playwright/test');
const { withProfile, watchErrors } = require('./helpers');
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => { window.LL_CONFIG = { accounts: { mode: 'supabase', url: 'https://iyztarsybpxyaqwicyni.supabase.co', anonKey: 'x' }, plus: { mode: 'preview', links: {} } }; });
});
for (const lang of ['en', 'cy']) {
  test('every gym and run programme renders ' + lang, async ({ page }) => {
    const errors = []; page.on('pageerror', (e) => errors.push(e.message + ' :: ' + (e.stack||'').split('\n').slice(0,5).join(' <- ')));
    await withProfile(page, 'Lewis');
    await page.addInitScript((l) => { localStorage.setItem('ll-lang-v1', l); window.__m = []; window.__cyMiss = (k, s, v) => window.__m.push(v + '|' + k + '|' + s); }, lang);
    await page.goto('/#plus');
    test.setTimeout(240000);
    const report = [];
    await page.goto('/#home');
    for (const sel of ['#gymProg', '#runProg']) {
      await page.evaluate(() => { location.hash = '#plus'; });
      const vals = await page.locator(sel + ' option').evaluateAll((o) => o.map((x) => x.value).filter((v) => v !== 'none'));
      for (const v of vals) {
        for (const len of ['30', '60']) {
          const n = await page.evaluate(([sel, v, len]) => {
            const g = document.querySelector(sel); g.value = v; g.dispatchEvent(new Event('change', { bubbles: true }));
            const L = document.getElementById('len'); L.value = len; L.dispatchEvent(new Event('change', { bubbles: true }));
            const c = document.querySelector('#grid button.c.' + (sel === '#runProg' ? 'r' : 'g'));
            if (!c) return -1; c.click();
            return document.querySelectorAll('#sessList li').length;
          }, [sel, v, len]);
          report.push(sel + ' ' + v + ' ' + len + ': ' + n);
          if (n !== -1) expect(n, sel + v).toBeGreaterThan(2);
        }
      }
    }
    expect(await page.evaluate(() => window.__m)).toEqual([]);
    expect(errors).toEqual([]);
  });
}

test('Plus library: full 165 moves, sport filter, saved weeks, calendar', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await withProfile(page, 'Lewis');
  await page.goto('/#exercises');
  await expect(page.locator('#exCount')).toContainText('165');
  await page.selectOption('#exSport', 'Rugby');
  await expect(page.locator('#exGrid .excard').first()).toBeVisible();
  const rugbyCount = await page.locator('#exGrid .excard').count();
  expect(rugbyCount).toBeGreaterThan(3);
  expect(rugbyCount).toBeLessThan(165);
  await page.goto('/#plus');
  await page.fill('#wkName', 'Exam week');
  await page.click('#wkSave');
  await expect(page.locator('#wkList')).toContainText('Exam week');
  await page.click('#icsBtn');
  await expect(page.locator('#icsStatus, #gcList').first()).not.toBeEmpty();
  expect(errors).toEqual([]);
});
