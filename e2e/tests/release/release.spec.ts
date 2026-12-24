import { expect as expectPage, test as browserTest } from '@playwright/test'
import { test } from '../../rig/app.ts'
import type { InstalledApp } from '../../rig/installed-app.ts'
import { updateFromInside } from '../update/from-inside.ts'

/** The newest release, such as 0.4.0. The one before it is what is installed. */
const RELEASE = process.env.E2E_RELEASE ?? ''

test.describe(() => {
  // As for everyone: the real key, the real files on GitHub, and the meetings in their usual place.
  test.use({ start: 'new', env: async ({}, use) => use({ MEETINGNOTES_DATA_DIR: undefined }) })

  test('the release before it finds the new one, updates itself, and the meeting is kept', async ({ app }) => {
    test.setTimeout(10 * 60_000)
    await updateFromInside(app as InstalledApp, RELEASE, RELEASE)
  })
})

browserTest('the download page gives the new release', async ({ page }) => {
  await page.goto('https://miapb.github.io/afterwords/')
  await expectPage(page.locator('[data-release]')).toContainText(`Version ${RELEASE},`)
  for (const button of await page.locator('[data-download]').all())
    await expectPage(button).toHaveAttribute('href', new RegExp(`/v${RELEASE.replaceAll('.', '\\.')}/AfterWords_.*-setup\\.exe$`))
})
