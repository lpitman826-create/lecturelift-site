// v147: the rugby gym page, and the planner it opens. A week with a match is dealt out from the match, not from Monday.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');
const { watchErrors, noSidewaysScroll, mockAccounts } = require('./helpers');
const { pack } = require('./week-mail');
const URL_ = '/rugby-gym-programme/', read = (f) => fs.readFileSync(path.join(__dirname, '../../', f), 'utf8');
const LEGS = 'Lower body strength and power', UPPER = 'Upper body strength', DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const tap = (page, group, v) => page.click(`[data-pick="${group}"] [data-v="${v}"]`);
const href = (page) => page.locator('[data-go]').first().getAttribute('href');

test('reads well on a phone, and says the same without JavaScript', async ({ page, browser }, info) => {
  const errors = watchErrors(page);
  await page.goto(URL_);
  await expect(page.locator('h1')).toHaveText('A rugby gym programme built around match day');
  await expect(page.locator('#out')).toHaveText('Friday 12:00, heavy legsFive days to go, so your legs have time to recover.Monday 12:00, upper bodyTwo days to go. The team trains that evening, so lift earlier in the day.');
  await noSidewaysScroll(page);
  // everything to tap is big enough for a thumb
  expect(await page.evaluate(() => [...document.querySelectorAll('.btn, header a, footer a, summary, .pick button')].filter((e) => e.getBoundingClientRect().height < 43.5).map((e) => e.textContent))).toEqual([]);
  const seen = await page.evaluate(() => document.querySelector('main').innerHTML);
  const { colorScheme, baseURL } = info.project.use, plain = await (await browser.newContext({ javaScriptEnabled: false, colorScheme, baseURL })).newPage();
  await plain.goto(URL_);
  expect(await plain.locator('main').innerHTML()).toBe(seen);
  await plain.context().close();
  expect(errors).toEqual([]);
});

test('@quick the sets on the page are the sets in the planner', async ({ page }) => {
  await page.goto(URL_);
  const onPage = await page.evaluate(() => [...document.querySelectorAll('.sets')].map((t) => [...t.querySelectorAll('tr')].map((r) => {
    const [th, td] = r.children, extra = td.querySelector('span');
    return th.firstChild.textContent + ': ' + td.firstChild.textContent.replace(/ m$/, ' metres') + (extra ? ' ' + extra.textContent : '');
  })));
  await page.goto(await href(page));
  const inPlanner = await page.evaluate(() => LL.week().map((x) => [x.name, x.detail.filter((l) => /\d\s*×\s*\d/.test(l)).map((l) => l.replace(/ \(.*\)$/, ''))]));
  expect(inPlanner.map((x) => x[0])).toEqual([UPPER, LEGS]);           // Monday and Friday, for a Wednesday match
  expect(onPage).toEqual([inPlanner[1][1], inPlanner[0][1]]);
});

test('the week on the page is the week that opens in the planner, whatever they answer', async ({ page }) => {
  test.setTimeout(60000);
  await page.goto(URL_);
  // every match day with every mix of training evenings, and a different mix of lectures each time
  const made = await page.evaluate(() => {
    const press = (g, v, on) => { const b = document.querySelector(`[data-pick="${g}"] [data-v="${v}"]`); if (!b.disabled && (b.getAttribute('aria-pressed') === 'true') !== on) b.click(); }, all = [];
    let n = 0;
    for (const m of [2, 5, 6]) for (let t = 0; t < 32; t++) {
      press('match', m, true); n += 7;
      for (let d = 0; d < 5; d++) { press('train', d, !!(t >> d & 1)); press('lec', d, !!(n >> d & 1)); }
      press('when', ['am', 'pm', 'both'][n % 3], true);
      all.push({ m, t, href: document.querySelector('[data-go]').getAttribute('href'), says: [...document.querySelectorAll('#out strong')].map((e) => e.textContent), go: [...document.querySelectorAll('#out p')].map((p) => p.lastChild.textContent),
        grid: [...document.querySelectorAll('#wk > div:not(.hrs)')].map((r) => r.firstChild.textContent + ' ' + [...r.querySelectorAll('i')].map((i) => i.className.charAt(0) || '-').join('')) });
    }
    return all;
  });
  expect(made).toHaveLength(96); expect(new Set(made.map((x) => x.href)).size).toBeGreaterThan(90);
  await page.goto('/');
  const opened = await page.evaluate((links) => links.map((h) => {
    if (!LL.unpackPlan(new URLSearchParams(h.split('?')[1]).get('week'))) return null;
    const lect = LL.lectures().grid, week = LL.week();
    return { week: week.map((x) => [x.d, x.time, x.name, x.mins]), grid: lect.map((r, d) => LL.days[d] + ' ' + r.slice(3, 14).map((v, k) => (week.some((x) => x.d === d && parseInt(x.time, 10) === k + 9) ? 'g' : '-ltm'[v])).join('')) };
  }), made.map((x) => x.href));
  const FULL = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'], WORDS = ['', 'One', 'Two', 'Three', 'Four', 'Five'];
  made.forEach((x, i) => {
    const got = opened[i], legs = got.week.find((w) => w[2] === LEGS), up = got.week.find((w) => w[2] === UPPER), why = JSON.stringify([x, got]);
    expect(got.week, why).toHaveLength(2);
    expect(x.says, why).toEqual([`${FULL[legs[0]]} ${legs[1]}, heavy legs`, `${FULL[up[0]]} ${up[1]}, upper body`]);
    expect([...x.grid].sort(), why).toEqual([...got.grid].sort());                       // the same picture, only its rows start after the match
    expect(x.grid[6].slice(0, 3), why).toBe(DAYS[x.m]);
    const wait = (d) => (x.m - d + 7) % 7;
    expect(wait(legs[0]), why).toBeGreaterThanOrEqual(3); expect(wait(up[0]), why).toBeGreaterThanOrEqual(2); expect(wait(legs[0]), why).toBeGreaterThan(wait(up[0])); expect(wait(legs[0]), why).toBeLessThanOrEqual(5);
    expect(x.go.map((g) => g.split(' ')[0]), why).toEqual([WORDS[wait(legs[0])], WORDS[wait(up[0])]]);
    [legs, up].forEach((w, k) => expect(/lift earlier in the day/.test(x.go[k]), why).toBe(!!(x.t >> w[0] & 1)));
    expect(legs[0], why).toBeLessThan(5); expect(up[0], why).toBeLessThan(5);             // the weekend stays free
  });
});

test('the answers change the page, and a new match day brings its usual training evenings until they set their own', async ({ page }) => {
  const pressed = (g) => page.locator(`[data-pick="${g}"] [aria-pressed="true"]`).allTextContents();
  await page.goto(URL_);
  await expect(page.locator('[data-pick="train"] [data-v="2"]')).toBeDisabled();
  await tap(page, 'match', 5);
  expect(await pressed('match')).toEqual(['Saturday']); expect(await pressed('train')).toEqual(['Tue', 'Thu']);
  await expect(page.locator('#out strong')).toHaveText(['Monday 12:00, heavy legs', 'Wednesday 11:00, upper body']);
  await expect(page.locator('.sets caption')).toHaveText(['Monday: lower body strength and power', 'Wednesday: upper body strength']);
  await expect(page.locator('#wk')).toHaveAttribute('aria-label', /^Your week, ending with the match\. Sunday: free\. Monday: lectures, gym at 12:00, legs\. .+ Saturday: match\.$/);
  await tap(page, 'train', 0); await tap(page, 'match', 6);
  expect(await pressed('train')).toEqual(['Mon', 'Tue', 'Thu']);                       // their own evenings stay
  await tap(page, 'match', 2); await tap(page, 'when', 'both'); await tap(page, 'lec', 2);
  expect((await page.locator('#wk > div').last().locator('i').evaluateAll((a) => a.map((i) => i.className.charAt(0) || '-').join('')))).toBe('lll--mm----');   // the afternoon of a match stays clear
});

test('the button opens that week in the planner, ready to keep, and it counts as a plan from this page', async ({ page }) => {
  const calls = [], errors = watchErrors(page);
  await page.addInitScript(() => { window.LL_TRACK_TEST = true; });
  await page.route(/supabase\.co\//, (r) => { if (/track_event/.test(r.request().url())) calls.push(JSON.parse(r.request().postData())); return r.fulfill({ status: 204, body: '' }); });
  await page.goto(URL_);
  await tap(page, 'match', 5);
  await expect.poll(() => calls).toEqual([{ p_event: 'visit', p_src: 'rugby-page' }]);
  const plan = (await href(page)).split('week=')[1];
  await page.locator('[data-go]').first().click();
  await expect(page.locator('#readyH')).toHaveText('Here’s your week');
  await expect(page.locator('#readySum')).toHaveText('2 gym sessions, fitted around your 12 hours of lectures.');
  expect(await page.evaluate(() => LL.packPlan())).toBe(plan); expect(new URL(page.url()).search).toBe('');   // the week has left the address bar
  await expect(page.locator('#mailCard')).toBeVisible();                                                      // someone new can email it to themselves
  await expect.poll(() => calls.slice(1)).toContainEqual({ p_event: 'plan_built', p_src: 'rugby' });
  await page.reload(); expect(await page.evaluate(() => LL.packPlan())).toBe(plan);
  expect(calls.filter((c) => c.p_event === 'plan_built')).toHaveLength(1);
  expect(errors).toEqual([]);
});

test('a week already on this device is never replaced without asking, and a question about it doesn’t mention an email', async ({ page }) => {
  const mine = pack({ lectures: { 1: [14, 15] }, gym: [1], run: [] }), plan = () => page.evaluate(() => LL.packPlan());
  await page.goto('/?week=' + mine); await expect(page.locator('#readyH')).toHaveText('Here’s your week');
  await page.goto(URL_); const theirs = (await href(page)).split('week=')[1];
  await page.locator('[data-go]').first().click();
  await expect(page.locator('#mnH')).toHaveText('Which week do you want?'); await expect(page.locator('#mnGo')).toHaveText('Use the new one'); expect(await plan()).toBe(mine);
  await page.click('#mnNo'); await expect(page.locator('#mailNote')).toBeHidden(); expect(await plan()).toBe(mine);
  await page.goto('/?week=' + theirs); await page.click('#mnGo'); await expect(page.locator('#readyH')).toHaveText('Here’s your week'); expect(await plan()).toBe(theirs);
});

test('someone signed in is asked too, on their Week page', async ({ page, context }) => {
  const errors = watchErrors(page), state = { users: { 'sam@example.com': { id: 'uid-1', email: 'sam@example.com', password: 'long-enough', name: 'Sam' } } };
  await mockAccounts(context, state);
  const mine = pack({ lectures: { 1: [14, 15] }, gym: [1], run: [] });
  await page.addInitScript(() => {
    if (sessionStorage.getItem('seeded')) return; sessionStorage.setItem('seeded', '1');
    localStorage.setItem('lecturelift-profile-v1', JSON.stringify({ name: 'Sam' }));
    localStorage.setItem('ll-auth-v1', JSON.stringify({ access_token: 'x', refresh_token: 'y', user_id: 'uid-1', email: 'sam@example.com', name: 'Sam', expires_at: Date.now() + 86400000 }));
  });
  await page.goto('/#home'); await page.evaluate((p) => LL.unpackPlan(p), mine); await page.waitForTimeout(300);
  await page.goto(URL_); const theirs = (await href(page)).split('week=')[1];
  await page.locator('[data-go]').first().click();
  await expect(page.locator('#mnH')).toHaveText('Which week do you want?'); await expect(page.locator('#mnGo')).toBeInViewport();
  await page.click('#mnGo'); await expect(page.locator('#mailNote')).toBeHidden();
  expect(await page.evaluate(() => LL.packPlan())).toBe(theirs);
  await expect(page.locator('#plan')).toContainText(LEGS);
  expect(errors).toEqual([]);
});

test('the planner puts heavy legs furthest from the next match, for every sport', async ({ page }) => {
  await page.goto('/');
  const week = (gym, matches, sport = 'rugby') => page.evaluate(([g, m, s]) => {
    const l = Array.from({ length: 7 }, () => Array(16).fill(0)); m.forEach((d) => { l[d][8] = l[d][9] = 3; });
    LL.unpackPlan(['1', l.map((r) => r.join('')).join(''), 'sport', [0, 1, 2, 3, 4, 5, 6].map((d) => +g.includes(d)).join(''), '0000000', 'fit', 45, 30, s, 1].join('.'));
    return LL.week().map((x) => LL.days[x.d] + ' ' + x.name);
  }, [gym, matches, sport]);
  expect(await week([0, 4], [2])).toEqual(['Mon ' + UPPER, 'Fri ' + LEGS]);                                    // until v146 this was the wrong way round
  expect(await week([0, 2], [5])).toEqual(['Mon ' + LEGS, 'Wed ' + UPPER]);
  expect(await week([0, 4, 5], [2])).toEqual(['Mon Speed and agility', 'Fri ' + LEGS, 'Sat ' + UPPER]);
  expect(await week([0, 2, 4], [6])).toEqual(['Mon Mobility and recovery', 'Wed ' + LEGS, 'Fri ' + UPPER]);    // the day after a match no longer uses up the leg session
  expect(await week([0, 1, 2, 3, 4], [2, 5])).toEqual(['Mon ' + UPPER, 'Thu Mobility and recovery']);          // two matches: no day is far enough from the next one for heavy legs
  expect(await week([0, 1, 3, 4], [])).toEqual(['Mon ' + LEGS, 'Tue ' + UPPER, 'Thu Speed and agility', 'Fri Contact conditioning']);   // no match: from Monday, as before
  expect(await week([0, 4], [2], 'football')).toEqual(['Mon Upper body and core', 'Fri Lower body strength']);
  expect(await week([0], [2, 5], 'netball')).toEqual(['Mon Upper body and core']);
  expect(await week([0, 4], [2], 'general')).toEqual(['Mon Speed and agility', 'Fri Strength for sport']);
});

test('@quick the page can be found: links from the other pages, the sitemap and its picture', async ({ page, request }) => {
  for (const f of ['index.html', 'captain/index.html', 'club/index.html']) expect(read(f), f).toContain('href="/rugby-gym-programme/"');
  expect(read('sitemap.xml')).toContain('<loc>https://lecturelift.co.uk/rugby-gym-programme/</loc>');
  const html = read('rugby-gym-programme/index.html');
  expect(html).toContain('<link rel="canonical" href="https://lecturelift.co.uk/rugby-gym-programme/">');
  const png = fs.readFileSync(path.join(__dirname, '../../og-rugby.png')); expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);
  await page.goto('/#home'); await page.locator('footer a[href="/rugby-gym-programme/"]').click();
  await expect(page.locator('h1')).toHaveText('A rugby gym programme built around match day');
  for (const a of await page.evaluate(() => [...new Set([...document.querySelectorAll('a[href^="/"]')].map((x) => x.getAttribute('href').split(/[?#]/)[0]))])) expect((await request.get(a)).status(), a).toBe(200);
});

test('sends the page to someone, or copies the link', async ({ page }) => {
  await page.addInitScript(() => { Object.defineProperty(navigator, 'share', { configurable: true, value: (x) => { window.__shared = x; return Promise.resolve(); } }); });
  await page.goto(URL_); await page.click('#send');
  expect(await page.evaluate(() => window.__shared.url)).toBe('https://lecturelift.co.uk/rugby-gym-programme/');
  await page.evaluate(() => { Object.defineProperty(navigator, 'share', { configurable: true, value: undefined }); Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: () => Promise.reject() } }); });
  await page.click('#send'); await expect(page.locator('#sendSay')).toHaveText('Copy this link: https://lecturelift.co.uk/rugby-gym-programme/');
});
