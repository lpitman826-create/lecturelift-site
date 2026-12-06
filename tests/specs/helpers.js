// Shared helpers: collect page errors, and set up a free profile on the device.
const { expect } = require('@playwright/test');

function watchErrors(page) {
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  return errors;
}

async function withProfile(page, name = 'Test') {
  await page.addInitScript((n) => {
    try { localStorage.setItem('lecturelift-profile-v1', JSON.stringify({ name: n })); } catch (e) {}
  }, name);
}

async function noSidewaysScroll(page) {
  const wide = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(wide, 'page scrolls sideways').toBe(false);
}

module.exports = { watchErrors, withProfile, noSidewaysScroll };
