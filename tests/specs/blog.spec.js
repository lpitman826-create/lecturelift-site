// v116: the blog is built from the HeyCatch API into plain HTML (tools/build-blog.mjs). These tests use made-up articles, never the live API.
const { test, expect } = require('@playwright/test');
const path = require('path');
const { pathToFileURL } = require('url');
const { nothingLeaves } = require('./helpers');
const mod = () => import(pathToFileURL(path.join(__dirname, '../../tools/build-blog.mjs')).href);

const ART = {
  slug: 'fit-the-gym-around-lectures', title: 'Fit the gym around lectures', meta_description: 'A short guide.',
  published: '2026-12-14', updated: '2026-12-15', published_at: '2026-12-14T09:00:00Z', updated_at: '2026-12-15T09:00:00Z',
  read_time: 4, language: 'en', jsonLd: { '@context': 'https://schema.org', '@type': 'Article', headline: 'Fit </script> the gym' },
  content_html: '<h2>Key takeaways</h2><ul><li>Plan it</li></ul><p>Intro <script>alert(1)</script><a href="javascript:alert(2)" onclick="x()">bad</a></p><h2 id="start">Start small</h2><p>Text</p><h2 id="faq">FAQ</h2><h3>Q?</h3><p>A.</p>',
};

test('@quick blog post: sanitised, one H1, contents list, canonical, safe JSON-LD', async () => {
  const m = await mod();
  const clean = await m.cleanHtml(ART.content_html);
  expect(clean).not.toMatch(/<script|javascript:|onclick/i);
  expect(clean).toContain('<h2 id="start">');
  const html = m.renderPost(ART, clean);
  expect(html.match(/<h1>/g)).toHaveLength(1);
  expect(html).toContain('<link rel="canonical" href="https://lecturelift.co.uk/blog/fit-the-gym-around-lectures/">');
  expect(html).toContain('<meta property="og:type" content="article">');
  expect(html).toContain('<a href="#start">Start small</a>');
  expect(html).not.toContain('href="#faq"');
  expect(html.indexOf('Table of contents')).toBeGreaterThan(html.indexOf('Plan it'));
  expect(html.indexOf('Table of contents')).toBeLessThan(html.indexOf('Start small</h2>'));
  expect(html).not.toContain('Fit </script>');
  expect(html).toContain('\\u003c/script>');
  expect(html).toContain('"url":"https://lecturelift.co.uk/blog/fit-the-gym-around-lectures/"');
  expect(html).not.toContain('A short guide.</p>'); // meta description is never visible text
});

test('@quick blog index lists every article with date and read time; empty state works; sitemap lists posts', async () => {
  const m = await mod();
  const html = m.renderIndex([ART, { ...ART, slug: 'two', title: 'Two', published: '2026-12-01' }]);
  expect(html).toContain('<a href="/blog/fit-the-gym-around-lectures/">Fit the gym around lectures</a>');
  expect(html).toContain('14 December 2026');
  expect(html).toContain('4 min read');
  expect(m.renderIndex([])).toContain('No articles yet');
  const xml = m.updateSitemap('<urlset>\n  <url><loc>https://lecturelift.co.uk/blog/</loc></url>\n</urlset>', [ART]);
  expect(xml.match(/\/blog\/<\/loc>/g)).toHaveLength(1);
  expect(xml).toContain('/blog/fit-the-gym-around-lectures/</loc><lastmod>2026-12-15');
});

test('@quick a generated blog page renders and loads nothing from Soro', async ({ page }) => {
  const m = await mod();
  const html = m.renderPost(ART, await m.cleanHtml(ART.content_html));
  const sent = await nothingLeaves(page);
  await page.route('https://lecturelift.co.uk/**', r => r.fulfill({ contentType: 'text/html', body: html }));
  await page.goto('https://lecturelift.co.uk/blog/x/');
  await expect(page.locator('h1')).toHaveText('Fit the gym around lectures');
  await expect(page.locator('article h2').first()).toHaveText('Key takeaways');
  expect(sent).toEqual([]);                                    // v144: a browser driven by a program isn't a visitor
});
