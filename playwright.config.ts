import { defineConfig } from '@playwright/test'
const base = (process.env.BASE_PATH || '/').replace(/\/?$/, '/')
const baseURL = 'http://127.0.0.1:' + (process.env.TEST_SERVER_PORT || 4396) + base
export default defineConfig({
  testDir: './tests/e2e',
  timeout: 45000,
  workers: 2,
  retries: 0,
  reporter: 'list',
  use: {
    baseURL,
    actionTimeout: 6500,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    locale: 'ko-KR',
    timezoneId: 'Asia/Seoul',
    channel: process.platform === 'win32' ? 'chrome' : undefined,
  },
  globalSetup: './scripts/static-server.mjs',
})
