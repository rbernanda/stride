import { defineConfig } from '@playwright/test'
export default defineConfig({
  testDir: 'e2e',
  timeout: 60000,
  workers: 1,
  use: {
    baseURL: 'http://127.0.0.1:4391',
    launchOptions: { executablePath: process.env.CHROMIUM_PATH },
  },
  webServer: {
    command: 'node dist/server/index.js',
    env: { STRIDE_TEST: '1', PORT: '4391' },
    url: 'http://127.0.0.1:4391',
  },
})
