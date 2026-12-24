import { mkdirSync } from 'node:fs'
import { basename, resolve } from 'node:path'
import { expect, test as base } from '../../rig/app.ts'
import type { InstalledApp } from '../../rig/installed-app.ts'
import { offerUpdate, trustsReleases, VERSION } from '../../rig/update-offer.ts'
import { updateFromInside } from './from-inside.ts'

/** The installer of this version. The last release is what is installed. */
const SETUP = resolve(process.env.E2E_UPDATE ?? '')

const test = base.extend<{ offer: Awaited<ReturnType<typeof offerUpdate>> }>({
  offer: async ({}, use, testInfo) => {
    const folder = testInfo.outputPath('offer')
    mkdirSync(folder, { recursive: true })
    const offer = await offerUpdate(SETUP, folder)
    await use(offer)
    offer.stop()
  },
  // The installer opens the new app without what the test told the old one, so the meetings are where they are
  // for everyone.
  env: async ({ offer }, use) => use({ ...offer.env, MEETINGNOTES_DATA_DIR: undefined }),
  start: 'new',
})

test('the last release updates itself to this version, and the meeting is kept', async ({ app, offer }) => {
  test.setTimeout(10 * 60_000)
  expect(trustsReleases()).toBe(false)
  await updateFromInside(app as InstalledApp, VERSION, /_([\d.]+)_/.exec(basename(SETUP))![1]!)
  expect(offer.asked).toHaveLength(2)
  expect(trustsReleases(), 'the new program').toBe(true)
})
