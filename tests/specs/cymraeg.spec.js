// Cymraeg: the footer switch puts the whole site into Welsh, is remembered, and switches back cleanly.
const { test, expect } = require('@playwright/test');
const { watchErrors, withProfile, noSidewaysScroll } = require('./helpers');

// Turn Welsh on before the page loads and keep a list of any text the Welsh file has no entry for.
async function inWelsh(page) {
  await page.addInitScript(() => {
    localStorage.setItem('ll-lang-v1', 'cy');
    window.__misses = [];
    window.__cyMiss = (kind, key, view) => { window.__misses.push(view + ' | ' + kind + ' | ' + key); };
  });
}

test('switches the planner to Welsh and back to English', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/#home');
  await page.click('#langBtn');
  await expect(page.locator('html')).toHaveAttribute('lang', 'cy');
  await expect(page.locator('header nav')).toContainText('Ymarferion');
  await expect(page.locator('#langBtn')).toHaveText('English');
  await expect(page.locator('#view-home h1.pub')).toContainText('Cynlluniau campfa');
  await noSidewaysScroll(page);
  await page.click('#langBtn');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en-GB');
  await expect(page.locator('header nav')).toContainText('Exercises');
  await expect(page.locator('#view-home h1.pub')).toContainText('Gym plans that fit');
  await expect(page.locator('#langBtn')).toHaveText('Cymraeg');
  expect(errors).toEqual([]);
});

test('the choice is remembered and new content is translated too', async ({ page }) => {
  await withProfile(page, 'Lewis');
  await inWelsh(page);
  await page.goto('/#app');
  await expect(page.locator('html')).toHaveAttribute('lang', 'cy');
  await expect(page.locator('#appRefH')).toHaveText('Gwahodd ffrind, cael mis am ddim');
  await expect(page.locator('#appHello')).toContainText(/(Bore da|Prynhawn da|Noswaith dda), Lewis/);
  await page.goto('/#home');
  await expect(page.locator('#grid')).toContainText('Darlith');
  // a sentence built from numbers and days
  await expect(page.locator('#summary')).toContainText(/^(Yr wythnos hon|Dydd \S+): \d+ sesiwn gampfa/);
});

test('every page reads in Welsh, with nothing left in English', async ({ page }) => {
  test.setTimeout(60000);
  const errors = watchErrors(page);
  await inWelsh(page);
  const views = ['home', 'app', 'exercises', 'plus', 'mate', 'tips', 'start', 'pricing', 'checkout', 'club', 'captain',
    'whatsnew', 'faq', 'install', 'about', 'contact', 'safety', 'privacy', 'terms', 'login', 'signup', 'plus-success'];
  for (const v of views) {
    await page.goto('/#' + v);
    await page.waitForTimeout(150);
    await noSidewaysScroll(page);
  }
  const misses = await page.evaluate(() => window.__misses);
  expect(misses).toEqual([]);
  expect(errors).toEqual([]);
});

test('filters and drop-down menus still work in Welsh', async ({ page }) => {
  await inWelsh(page);
  await page.goto('/#exercises');
  const equip = page.locator('#exEquip');
  await expect(equip.locator('option').nth(2)).toHaveText('Dymbelau');
  await equip.selectOption('Dumbbells');
  await expect(equip).toHaveValue('Dumbbells');
  await expect(page.locator('#view-exercises')).toContainText(/Yn dangos \d+ o \d+ ymarfer/);
  await expect(page.locator('#view-exercises .excard h3').first()).toBeVisible();
});

test('the legal pages say the English version applies, in Welsh only', async ({ page }) => {
  await page.goto('/#privacy');
  await expect(page.locator('#view-privacy .legalcy')).toBeHidden();
  await page.click('#langBtn');
  await expect(page.locator('#view-privacy .legalcy')).toBeVisible();
  await expect(page.locator('#view-privacy .legalcy')).toContainText('y fersiwn Saesneg sy’n berthnasol');
});

test('the page-not-found page follows the Welsh choice', async ({ page }) => {
  await inWelsh(page);
  await page.goto('/404.html');
  await expect(page.locator('h1')).toHaveText('Dydy’r dudalen hon ddim yn bodoli');
  await expect(page.getByRole('link', { name: 'Agor y cynllunydd' })).toHaveAttribute('href', '/#app');
});

test('text the page makes, such as share messages, comes out in Welsh', async ({ page }) => {
  await inWelsh(page);
  await page.goto('/#home');
  const out = await page.evaluate(() => [
    LLLang.trText('Train together this week? Free for both of us, via LectureLift:\nMon 18:00 (45 min)'),
    LLLang.trText('My week, planned with LectureLift. https://lecturelift.co.uk/'),
    LLLang.t('Match: Swansea on Sat 12 Dec at 14:00. Rest day Fri 11 Dec, recovery day Sun 13 Dec.'),
    LLLang.trText('BEGIN:VCALENDAR\nSUMMARY:LectureLift: Easy run\\, 30 min'),
  ]);
  expect(out[0]).toBe('Hyfforddi gyda’n gilydd yr wythnos hon? Amseroedd rhydd i’r ddau ohonon ni, drwy LectureLift:\nLlun 18:00 (45 munud)');
  expect(out[1]).toBe('Fy wythnos, wedi’i chynllunio gyda LectureLift. https://lecturelift.co.uk/');
  expect(out[2]).toBe('Gêm: Swansea, Sad 12 Rhag am 14:00. Diwrnod gorffwys: Gwe 11 Rhag. Diwrnod adfer: Sul 13 Rhag.');
  expect(out[3]).toBe('BEGIN:VCALENDAR\nSUMMARY:LectureLift: Easy run\\, 30 min');
});
