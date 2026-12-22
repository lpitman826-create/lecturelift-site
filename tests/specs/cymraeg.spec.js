// Cymraeg: the footer switch puts the whole site into Welsh, is remembered, and switches back cleanly.
const { test, expect } = require('@playwright/test');
const { watchErrors, withProfile, noSidewaysScroll } = require('./helpers');

// Written for the free-preview days: these tests need Plus unlocked, so they pin preview mode (live mode is covered by the launch spec).
test.beforeEach(async ({ page }, info) => {
  if (info.title.startsWith('every page reads in Welsh')) return;
  await page.addInitScript(() => { window.LL_CONFIG = { accounts: { mode: 'supabase', url: 'https://iyztarsybpxyaqwicyni.supabase.co', anonKey: 'sb_publishable_pJUM7YkcC2IKWuxA0CxEBA_AGtXN2fN' }, plus: { mode: 'preview', links: {} } }; });
});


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
  await expect(page.locator('#appHello')).toContainText(/(Bore da|Prynhawn da|Noswaith dda), Lewis/);
  await expect(page.locator('#tabBar')).toHaveText(/Heddiw\s*Wythnos\s*Symudiadau\s*Carfan\s*Mwy/);
  await page.goto('/#more');
  await expect(page.locator('#appRefH')).toHaveText('Gwahodd ffrind, cael mis am ddim');
  await page.goto('/#home');
  await expect(page.locator('#grid')).toContainText('Darlith');
  // a sentence built from numbers and days
  await expect(page.locator('#summary')).toContainText(/^(Yr wythnos hon|Dydd \S+): \d+ sesiwn gampfa/);
});

test('every page reads in Welsh, with nothing left in English', async ({ page }) => {
  test.setTimeout(60000);
  const errors = watchErrors(page);
  await inWelsh(page);
  const views = ['home', 'app', 'more', 'settings', 'progress', 'exercises', 'plus', 'mate', 'tips', 'start', 'pricing', 'checkout', 'cancel', 'club', 'captain',
    'whatsnew', 'faq', 'install', 'about', 'contact', 'safety', 'privacy', 'terms', 'login', 'signup', 'plus-success', 'gift-success'];
  for (const v of views) {
    await page.goto('/#' + v);
    await page.waitForTimeout(150);
    await noSidewaysScroll(page);
  }
  const misses = await page.evaluate(() => window.__misses);
  expect(misses).toEqual([]);
  expect(errors).toEqual([]);
});

// v140: the pages that change with the plan someone has, the plan they pick, and which plans are on sale
for (const subs of ['on', 'off']) {
  test(`every page reads in Welsh, whatever plan someone has, with plans that renew ${subs} sale`, async ({ page }) => {
    test.setTimeout(60000);
    const errors = watchErrors(page);
    let ent = [], misses = [];
    await inWelsh(page);
    await page.addInitScript((v) => {
      let c; Object.defineProperty(window, 'LL_CONFIG', { configurable: true, get: () => c, set: (x) => { x.plus.subs = v; c = x; } });
      localStorage.setItem('ll-auth-v1', JSON.stringify({ access_token: 't', refresh_token: 'r', user_id: 'u1', email: 'a@b.co', name: 'Sam', expires_at: Date.now() + 3e6 }));
      localStorage.setItem('lecturelift-profile-v1', JSON.stringify({ name: 'Sam' }));
    }, subs);
    await page.route(/\.supabase\.co\//, (r) => r.fulfill({ json: r.request().url().includes('/entitlements') ? ent : r.request().url().includes('my_club_plus') ? false : [] }));
    for (const [plan, status] of [['none', 'none'], ['monthly', 'active'], ['yearly', 'active'], ['term', 'active'], ['club', 'active'], ['monthly', 'past_due']]) {
      ent = plan === 'none' ? [] : [{ status, plan, current_period_end: '2030-01-11T12:00:00Z', bonus_until: null }];
      await page.goto('/#home'); await page.reload();
      for (const v of ['app', 'settings', 'cancel', 'plus', 'pricing', 'faq', 'terms', 'checkout']) { await page.evaluate((h) => { location.hash = '#' + h; }, v); await page.waitForTimeout(120); }
      for (const id of ['coMonthly', 'coYearly', 'coTerm', 'clubBuy']) { await page.evaluate((i) => document.getElementById(i).click(), id); await page.waitForTimeout(40); }
      misses = misses.concat(await page.evaluate(() => window.__misses));
    }
    expect(misses).toEqual([]);
    expect(errors).toEqual([]);
  });
}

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

test('calendar links and saved week names', async ({ page }) => {
  await inWelsh(page);
  await page.goto('/#plus');
  // the "next session" Google Calendar link is made before the Welsh loads, so the switch must put it in Welsh too
  const href = await page.locator('#nextRemLink').getAttribute('href');
  const q = new URL(href).searchParams;
  expect(q.get('text')).toMatch(/^LectureLift: .+, \d+ munud$/);
  expect(q.get('details')).not.toMatch(/\b(Focus|Try|Pick|minutes?)\b/);
  // a week someone saves keeps the name they typed
  await page.evaluate(() => {
    document.getElementById('wkName').value = 'Exam week';
    document.getElementById('wkSave').click();
  });
  await expect(page.locator('#wkList .wk-name').first()).toHaveText('Exam week');
  await expect(page.locator('#wkStatus')).toHaveText('Wedi cadw “Exam week”.');
  expect(await page.evaluate(() => window.__misses)).toEqual([]);
});

test('club mode in Welsh: positions, sessions and a coach title kept as typed', async ({ page }) => {
  await inWelsh(page);
  await page.goto('/#club');
  await page.evaluate(() => document.getElementById('clTry').click());
  await page.evaluate(() => document.querySelectorAll('details.adsec,details.adopt').forEach(d => d.open = true));
  await page.fill('#sqClub', 'Cardiff Met RFC');
  await page.fill('#sqNames', 'Sam\nJordan');
  await page.evaluate(() => document.getElementById('sqSave').click());
  await page.evaluate(() => document.querySelectorAll('details.adsec,details.adopt').forEach(d => d.open = true));
  // Sam plays in the forwards, Jordan in the backs
  await page.locator('#cfPos select').nth(0).selectOption('Forwards');
  await page.locator('#cfPos select').nth(1).selectOption('Backs');
  await page.evaluate(() => document.getElementById('adAll').click());
  await expect(page.locator('#adPosPreview')).toHaveText('Blaenwyr: campfa, cryfder sgrym: gwddf, cefn a choesau. Olwyr: rhedeg, cyflymder ac ystwythder, gwibiau ailadrodd.');
  await expect(page.locator('#fwScope option').nth(1)).toHaveText('Blaenwyr (1)');
  await page.evaluate(() => document.getElementById('adPos').click());
  await page.fill('#chTitle', 'December challenge');
  await page.evaluate(() => document.getElementById('adPreview').click());
  await expect(page.locator('#mbPos')).toHaveText('Grŵp safle: Blaenwyr (rygbi)');
  await expect(page.locator('#mbList')).toContainText('Bore Llun: Campfa - Cryfder sgrym: gwddf, cefn a choesau');
  await expect(page.locator('#mbBoardTitle')).toHaveText('December challenge');
  expect(await page.evaluate(() => window.__misses)).toEqual([]);
});
