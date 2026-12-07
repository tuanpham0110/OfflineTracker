// Browser tests: npm run test:e2e
// Uses the installed Google Chrome by default (no browser download needed);
// set PW_CHANNEL=chromium to use Playwright's own build (after `npx playwright install chromium`).
import { defineConfig } from '@playwright/test';

const PORT = 5180;
const channel = process.env.PW_CHANNEL || 'chrome';

export default defineConfig({
    testDir: './tests/e2e',
    timeout: 60_000,
    expect: { timeout: 5_000 },
    fullyParallel: true,
    retries: 0,
    reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]],
    outputDir: 'test-results',
    use: {
        baseURL: `http://127.0.0.1:${PORT}/`,
        locale: 'vi-VN',
        timezoneId: 'Asia/Ho_Chi_Minh',
        trace: 'retain-on-failure',
        screenshot: 'only-on-failure',
    },
    projects: [
        { name: 'mobile-360', use: { channel, viewport: { width: 360, height: 800 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } },
        { name: 'mobile-390', use: { channel, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 } },
        { name: 'desktop-1366', use: { channel, viewport: { width: 1366, height: 768 } } },
    ],
    webServer: {
        command: `node tools/serve.mjs ${PORT}`,
        url: `http://127.0.0.1:${PORT}/`,
        reuseExistingServer: !process.env.CI,
    },
});
