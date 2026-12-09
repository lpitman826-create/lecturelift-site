// v102: Copy my plan shows a visible confirmation; the blog page puts post dates in Welsh when the site is Welsh.
const { test, expect } = require('@playwright/test');

test('@quick Copy my plan shows a tick and bold status', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {});
  await page.goto('/');
  await page.click('#copyPlan');
  await expect(page.locator('#copyPlan')).toHaveClass(/chip-ok/);
  await expect(page.locator('#copyStatus')).toHaveClass(/ok/);
  await expect(page.locator('#copyStatus')).not.toHaveText('');
});

test('@quick blog dates turn Welsh in Welsh mode', async ({ page }) => {
  await page.addInitScript(() => { try { localStorage.setItem('ll-lang-v1', 'cy'); } catch (e) {} });
  await page.route('**/api/embed/**', r => r.fulfill({ contentType: 'text/javascript', body: "document.getElementById('soro-blog').innerHTML='<p id=d>Posted 9 December 2026 and March 3, 2026</p>'" }));
  await page.goto('/blog/');
  await expect(page.locator('#d')).toHaveText('Posted 9 Rhagfyr 2026 and 3 Mawrth 2026');
});
