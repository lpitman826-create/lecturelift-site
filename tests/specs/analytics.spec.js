// v78: Cloudflare Web Analytics loads only on lecturelift.co.uk, never in tests, and the Privacy page explains it.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');
const { nothingLeaves } = require('./helpers');

test('@quick analytics loader is limited to the live domain', async () => {
  const html = fs.readFileSync(path.join(__dirname, '..', '..', 'index.html'), 'utf8');
  expect(html).toMatch(/var CF_TOKEN='[0-9a-f]*';/);
  expect(html).toContain("lecturelift\\.co\\.uk$/.test(location.hostname)");
  expect(html).not.toMatch(/<script[^>]+src="https:\/\/static\.cloudflareinsights\.com/);
});

test('@quick no analytics request or cookie outside the live site', async ({ page, context }) => {
  const hits = [];
  page.on('request', r => { if (r.url().includes('cloudflareinsights')) hits.push(r.url()); });
  await page.goto('/#privacy');
  await expect(page.locator('#privStats')).toContainText('Cloudflare Web Analytics');
  await page.waitForTimeout(300);
  expect(hits).toEqual([]);
  expect(await context.cookies()).toEqual([]);
});

test('@quick on lecturelift.co.uk the beacon loads with the token, when one is set', async ({ page }) => {
  const html = fs.readFileSync(path.join(__dirname, '..', '..', 'index.html'), 'utf8');
  const token = (html.match(/var CF_TOKEN='([0-9a-f]*)';/) || [])[1];
  const served = html.replace(/var CF_TOKEN='[0-9a-f]*';/, "var CF_TOKEN='" + (token || 'abc123') + "';");
  const sent = await nothingLeaves(page);
  await page.route('https://lecturelift.co.uk/**', r => r.request().resourceType() === 'document'
    ? r.fulfill({ contentType: 'text/html', body: served }) : r.abort());
  let beacon = null;
  await page.route('https://static.cloudflareinsights.com/**', r => { beacon = r.request().url(); r.fulfill({ contentType: 'text/javascript', body: '' }); });
  await page.goto('https://lecturelift.co.uk/');
  await expect.poll(() => beacon).toContain('beacon.min.js');
  const attr = await page.locator('script[data-cf-beacon]').getAttribute('data-cf-beacon');
  expect(JSON.parse(attr).token).toBe(token || 'abc123');
  await page.waitForTimeout(300);
  expect(sent).toEqual([]);                                    // v144: a browser driven by a program isn't a visitor
});
