// v140: /club/ and /captain/ are real pages. Until v139 they sent everyone (and Google) straight to the app, so Google only listed the home page.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');
const { watchErrors, noSidewaysScroll } = require('./helpers');
const read = (f) => fs.readFileSync(path.join(__dirname, '../../', f), 'utf8');

for (const [url, h1, view] of [['/club/', 'Who’s free on Tuesday?', '#club'], ['/captain/', 'Find the training time most of your squad can make', '#captain']]) {
  test(url + ' stays open, reads well on a phone and leads into club mode', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto(url);
    await page.waitForTimeout(400);
    expect(new URL(page.url()).pathname + new URL(page.url()).hash).toBe(url);
    await expect(page.locator('h1')).toHaveText(h1);
    await noSidewaysScroll(page);
    // everything to tap is big enough for a thumb
    const small = await page.evaluate(() => [...document.querySelectorAll('.btn, header a, footer a, summary, .free button')].filter((e) => e.getBoundingClientRect().height < 43.5).map((e) => e.textContent));
    expect(small).toEqual([]);
    expect(errors).toEqual([]);
    await page.click('text=Open club mode');
    await expect(page).toHaveURL(/\/#club$/);
    await expect(page.locator('#view-club')).toBeVisible();
  });

  test(url + ' opens the Welsh version in the app for someone who reads the site in Welsh', async ({ page }) => {
    await page.goto(url);
    await page.click('#cy');
    await expect(page).toHaveURL(new RegExp('/' + view + '$'));
    await expect(page.locator('html')).toHaveAttribute('lang', 'cy');
    await page.goto(url);                                   // and from then on straight away
    await expect(page).toHaveURL(new RegExp('/' + view + '$'));
  });
}

test('the example grid on /club/ says who can’t make each time, and the numbers add up', async ({ page }) => {
  await page.goto('/club/');
  await expect(page.locator('#freeSay')).toContainText('Tuesday evening, 15 of 16 free');
  await page.click('button[data-t="Thursday morning"]');
  await expect(page.locator('#freeSay')).toContainText('Thursday morning, 5 of 16 free');
  await expect(page.locator('#freeSay')).toContainText('Can’t make it: Tom, Ellie');
  await expect(page.locator('button[data-t="Thursday morning"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#free [aria-pressed="true"]')).toHaveCount(1);
  const wrong = await page.evaluate(() => [...document.querySelectorAll('#free button')].filter((b) => +b.textContent + b.dataset.out.split(', ').length !== 16 || !b.getAttribute('aria-label').includes(b.textContent + ' of 16')).length);
  expect(wrong).toBe(0);
  const best = await page.evaluate(() => Math.max(...[...document.querySelectorAll('#free button')].map((b) => +b.textContent)));
  expect(best).toBe(15);
});

test('an invite link to /club/ and someone signed in still go straight to the app', async ({ page }) => {
  await page.route(/supabase\.co/, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
  await page.goto('/club/?join=ABCD2345');
  await expect(page).toHaveURL(/\/#club$/);
  await page.goto('/club/');
  await page.waitForTimeout(300);
  expect(new URL(page.url()).pathname).toBe('/club/');
  await page.evaluate(() => localStorage.setItem('ll-auth-v1', JSON.stringify({ access_token: 'x', refresh_token: 'y', user_id: 'u-1', email: 's@example.com', name: 'Sam', expires_at: Date.now() + 3600000 })));
  await page.goto('/club/');
  await expect(page).toHaveURL(/\/#club$/);
});

test('visits to the pages are counted once, with no ids, and the source follows into the app', async ({ page }) => {
  const calls = [];
  await page.addInitScript(() => { window.LL_TRACK_TEST = true; });
  await page.route('**/rest/v1/rpc/track_event', (r) => { calls.push(JSON.parse(r.request().postData())); r.fulfill({ status: 204, body: '' }); });
  await page.goto('/captain/');
  await page.keyboard.press('Shift');   // v145: a visit counts once someone does something
  await page.waitForTimeout(200); await page.reload(); await page.keyboard.press('Shift'); await page.waitForTimeout(200);
  expect(calls).toEqual([{ p_event: 'visit', p_src: 'captain-page' }]);
  await page.click('text=Open club mode');
  await page.waitForURL(/#club$/);
  await page.keyboard.press('Shift');
  await expect.poll(() => calls.slice(1)).toEqual([{ p_event: 'visit', p_src: 'captain' }]);
  // a tagged link keeps its own tag
  await page.evaluate(() => sessionStorage.clear());
  await page.goto('/club/?src=wa');
  await page.keyboard.press('Shift');
  await expect.poll(() => calls.length).toBe(3);
  expect(await page.evaluate(() => sessionStorage.getItem('ll-src-v1'))).toBe('wa');
});

test('/captain/ can be sent to someone', async ({ page, context, browserName }) => {
  await page.addInitScript(() => { Object.defineProperty(navigator, 'share', { value: undefined, configurable: true }); Object.defineProperty(navigator, 'clipboard', { value: { writeText: (t) => { window.__copied = t; return Promise.resolve(); } }, configurable: true }); });
  await page.goto('/captain/');
  await page.click('#send');
  await expect(page.locator('#sendSay')).toHaveText('Link copied. Paste it into a message.');
  expect(await page.evaluate(() => window.__copied)).toBe('https://lecturelift.co.uk/captain/');
});

test('Google can list both pages: nothing sends it away, and they are in the sitemap', async () => {
  for (const f of ['club', 'captain']) {
    const html = read(f + '/index.html');
    expect(html).not.toMatch(/noindex/);
    expect(html).toContain('<link rel="canonical" href="https://lecturelift.co.uk/' + f + '/">');
    expect(read('sitemap.xml')).toContain('<loc>https://lecturelift.co.uk/' + f + '/</loc>');
    // the only redirects are for invites, signed-in people and Welsh readers (none of which apply to a search engine)
    for (const line of html.split('\n').filter((l) => l.includes('location.replace'))) expect(line).toMatch(/if\(.*localStorage\.getItem/);
  }
});

test('the squad page shows nothing to join when the code is wrong', async ({ page }) => {
  await page.route(/squad_hub/, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: 'null' }));
  await page.goto('/club/hub/?c=NOPE1234');
  await expect(page.locator('#hMeta')).toContainText('No squad has that code');
  await expect(page.locator('#hJoin')).toBeHidden();
  await noSidewaysScroll(page);
});
