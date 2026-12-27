// v112: HeyCatch analytics loads only on lecturelift.co.uk, never with Do Not Track / GPC, and the Privacy page explains it.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');
const { nothingLeaves } = require('./helpers');
const root = path.join(__dirname, '..', '..');
const KEY = 'hck_pk_JTs7RG_3DwIdFZ4IgTpXZjFcLg5xxzkA';

test('@quick HeyCatch snippet is on every page with a pinned stable version', async () => {
  for (const f of ['index.html', 'blog/index.html', 'captain/index.html', 'club/index.html', 'rugby-gym-programme/index.html', '404.html']) {
    const html = fs.readFileSync(path.join(root, f), 'utf8');
    expect(html, f).toContain(KEY);
    expect(html, f).toMatch(/esm\.sh\/@heycatch\/sdk@\d+\.\d+\.\d+'/);
    expect(html, f).toContain("site:'landing'");
    expect(html, f).toContain('disablePersistence:true');        // v140: nothing is stored on the visitor's device
  }
  expect(fs.readFileSync(path.join(root, 'tools/build-blog.mjs'), 'utf8')).toContain('disablePersistence:true');   // new blog pages too
});

test('@quick no HeyCatch request and no cookie outside the live site', async ({ page, context }) => {
  const hits = [];
  page.on('request', r => { if (/esm\.sh|heycatch/.test(r.url())) hits.push(r.url()); });
  await page.goto('/#privacy');
  await expect(page.locator('#privHeycatch')).toContainText('HeyCatch');
  await page.waitForTimeout(300);
  expect(hits).toEqual([]);
  expect(await context.cookies()).toEqual([]);
});

async function live(page, dnt, before) {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  if (dnt) await page.addInitScript(() => { Object.defineProperty(navigator, 'doNotTrack', { get: () => '1' }); });
  await nothingLeaves(page);
  await page.route('https://lecturelift.co.uk/**', r => r.request().resourceType() === 'document'
    ? r.fulfill({ contentType: 'text/html', body: html }) : r.abort());
  const hits = [];
  await page.route('https://esm.sh/**', r => { hits.push(r.request().url()); r.fulfill({ contentType: 'text/javascript', body: 'export const analytics={init(o){window.__hcInit=true;window.__hcOpts=o}};' }); });
  await page.route('https://static.cloudflareinsights.com/**', r => r.fulfill({ contentType: 'text/javascript', body: '' }));
  await page.goto('https://lecturelift.co.uk/');
  if (before) { await page.evaluate(before); await page.reload(); }
  await page.waitForTimeout(500);
  return hits;
}

test('@quick on lecturelift.co.uk HeyCatch loads and starts', async ({ page }) => {
  const hits = await live(page, false);
  expect(hits.length).toBe(1);
  expect(await page.evaluate(() => window.__hcInit)).toBe(true);
});

test('@quick with Do Not Track HeyCatch is never loaded', async ({ page }) => {
  const hits = await live(page, true);
  expect(hits).toEqual([]);
});

// v140: until v139 HeyCatch left a cookie that lasted a year, while the site said "we don't use cookies".
test('HeyCatch starts with its storage switched off, and what it left before is cleared away', async ({ page, context }) => {
  await live(page, false, () => {
    document.cookie = 'ph_phc_abc123DEF_posthog=x; path=/; domain=.lecturelift.co.uk; max-age=31536000';
    document.cookie = 'ph_phc_abc123DEF_posthog=y; path=/; max-age=31536000';
    localStorage.setItem('ph_phc_abc123DEF_posthog', 'x'); localStorage.setItem('heycatch_session_volume', '1'); sessionStorage.setItem('ph_phc_abc123DEF_window_id', 'x');
    localStorage.setItem('ll-theme', 'dark');
  });
  expect(await page.evaluate(() => window.__hcOpts)).toMatchObject({ disablePersistence: true, maskAllText: true });
  expect(await context.cookies()).toEqual([]);
  expect(await page.evaluate(() => [Object.keys(localStorage), Object.keys(sessionStorage)].flat().filter((k) => /^(ph_|heycatch)/.test(k)))).toEqual([]);
  expect(await page.evaluate(() => localStorage.getItem('ll-theme'))).toBe('dark');
});

test('the Privacy page says HeyCatch stores nothing', async ({ page }) => {
  await page.goto('/#privacy');
  await expect(page.locator('#privHeycatch')).toContainText('It stores nothing on your device');
  await expect(page.locator('#view-privacy')).not.toContainText('visitor ID');
});
