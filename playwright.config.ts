import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './tests',
  testMatch: '*.spec.ts',
  timeout: 55_000,
  workers: 1,
  use: {
    baseURL: process.env.CHESSTLE_URL || 'http://127.0.0.1:4173',
    channel: 'msedge',
    viewport: { width: 1440, height: 1000 },
    trace: 'retain-on-failure',
  },
  outputDir: '.cache/playwright',
})
