import { defineConfig } from '@playwright/test'

const ci = Boolean(process.env.CI)

export default defineConfig({
  outputDir: 'out/results',
  globalSetup: './rig/setup.ts',
  forbidOnly: ci,
  // A test that only passes the second time is a fault in the app or in the test, so it is not hidden.
  retries: 0,
  reporter: [['list'], ['html', { outputFolder: 'out/report', open: 'never' }]],
  expect: { timeout: 10_000 },
  projects: [
    { name: 'invented meetings', testDir: 'tests/setup', testMatch: 'meetings.setup.ts' },
    { name: 'models', testDir: 'tests/setup', testMatch: 'models.setup.ts' },
    {
      name: 'click-through',
      testDir: 'tests/click-through',
      dependencies: ['invented meetings'],
      fullyParallel: true,
      timeout: 60_000,
    },
    {
      // Real time and the real speech model, so one at a time.
      name: 'recordings',
      testDir: 'tests/recordings',
      dependencies: ['models'],
      workers: 1,
      timeout: 8 * 60_000,
    },
  ],
})
