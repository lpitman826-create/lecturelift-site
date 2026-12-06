// Serves the site folder (one level up) and runs the specs on a phone-sized screen, light and dark.
const { defineConfig } = require('@playwright/test');
const PORT = 8790;
module.exports = defineConfig({
  testDir: './specs',
  timeout: 30000,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : 4,
  reporter: process.env.CI ? [['list'], ['github']] : 'list',
  use: {
    baseURL: `http://localhost:${PORT}/`,
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    launchOptions: process.env.LL_CHROME ? { executablePath: process.env.LL_CHROME, args: ['--no-sandbox'] } : {},
  },
  projects: [
    { name: 'light', use: { colorScheme: 'light' } },
    { name: 'dark', use: { colorScheme: 'dark' } },
  ],
  webServer: {
    command: `python3 -m http.server ${PORT} --directory ..`,
    url: `http://localhost:${PORT}/`,
    reuseExistingServer: !process.env.CI,
  },
});
