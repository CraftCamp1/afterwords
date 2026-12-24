import { defineConfig } from '@playwright/test'

const ci = Boolean(process.env.CI)

export default defineConfig({
  outputDir: 'out/results',
  globalSetup: './rig/setup.ts',
  forbidOnly: ci,
  // A test that only passes the second time is a fault in the app or in the test, so it is not hidden.
  retries: 0,
  reporter: [['list'], ['html', { outputFolder: 'out/report', open: 'never' }]],
  projects: [
    {
      name: 'click-through',
      testDir: 'tests/click-through',
      fullyParallel: true,
      timeout: 60_000,
      expect: { timeout: 10_000 },
    },
  ],
})
