// Release hygiene: the service worker cache name must change with each update.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

test('@quick service worker has a versioned cache name', async () => {
  const sw = fs.readFileSync(path.join(__dirname, '..', '..', 'sw.js'), 'utf8');
  expect(sw).toMatch(/var CACHE = 'lecturelift-v\d+';/);
});
