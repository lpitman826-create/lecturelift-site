// v113: HeyCatch audit fixes. One H1 on the home page, structured data, real links to /club/ and /captain/, unique page titles.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');
const read = (f) => fs.readFileSync(path.join(__dirname, '../../', f), 'utf8');

test('@quick home page has exactly one H1 in its HTML', async () => {
  const html = read('index.html');
  expect((html.match(/<h1[\s>]/g) || []).length).toBe(1);
});

test('@quick every page has Organization JSON-LD that parses', async () => {
  for (const f of ['index.html', 'captain/index.html', 'club/index.html', 'rugby-gym-programme/index.html', 'blog/index.html']) {
    const m = read(f).match(/<script type="application\/ld\+json">(.*?)<\/script>/s);
    expect(m, f).toBeTruthy();
    const j = JSON.parse(m[1]);
    expect(JSON.stringify(j), f).toContain('"@type":"Organization"');
  }
});

test('@quick static pages link to each other and have 30-60 character titles', async () => {
  for (const f of ['captain/index.html', 'club/index.html', 'rugby-gym-programme/index.html', 'blog/index.html']) {
    const html = read(f);
    const title = html.match(/<title>(.*?)<\/title>/)[1];
    expect(title.length, title).toBeGreaterThanOrEqual(30);
    expect(title.length, title).toBeLessThanOrEqual(60);
    expect((html.match(/<h1[\s>]/g) || []).length, f).toBe(1);
    const desc = html.match(/name="description" content="([^"]*)"/)[1];
    expect(desc.length, f).toBeGreaterThanOrEqual(110);
    expect(desc.length, f).toBeLessThanOrEqual(160);
  }
  const home = read('index.html');
  expect(home).toContain('href="/club/"');
  expect(home).toContain('href="/captain/"');
});

test('@quick footer link to /captain/ opens the captain view without leaving the page', async ({ page }) => {
  await page.goto('/');
  await page.locator('footer a[href="/captain/"]').click();
  await expect(page.locator('#view-captain')).toBeVisible();
  await expect(page).toHaveURL(/#captain$/);
});
