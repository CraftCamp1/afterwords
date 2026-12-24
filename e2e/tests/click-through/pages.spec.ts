import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'
import { expect, test } from '../../rig/app.ts'
import { SETTINGS_SECTION_IDS } from '../../../ui/src/features/settings/settingsSections.ts'

const PLACES = {
  'front page': '/',
  'a meeting': '/meetings/1',
  'a meeting with a long title': '/meetings/3',
  'action items': '/action-items',
  decisions: '/decisions',
  standups: '/standups',
  // A new page of the settings is checked too, without a line here.
  ...Object.fromEntries(SETTINGS_SECTION_IDS.map((id) => [`settings, ${id}`, `/settings/${id}`])),
}

/** Texts whose column has no room left, so nobody can read them. Text only for screen readers is clipped on purpose. */
function squeezed(page: Page) {
  return page.evaluate(() => {
    const clipped = (el: Element | null): boolean => el !== null && (getComputedStyle(el).clip !== 'auto' || clipped(el.parentElement))
    const ownText = (el: Element) =>
      [...el.childNodes].map((node) => (node.nodeType === Node.TEXT_NODE ? node.textContent : '')).join('').trim()
    return [...document.querySelectorAll('body *')]
      .filter((el) => ownText(el).length > 3 && el.getBoundingClientRect().width < 16)
      .filter((el) => el.checkVisibility({ visibilityProperty: true }) && !el.closest('svg, option') && !clipped(el))
      .map(ownText)
  })
}

async function check(page: Page, name: string) {
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
  const found = violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)
  expect.soft(found, name).toEqual([])
  expect.soft(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${name} is too wide`).toBeLessThanOrEqual(0)
  expect.soft(await squeezed(page), `${name} has text without room`).toEqual([])
}

for (const colorScheme of ['light', 'dark'] as const) {
  for (const width of [1440, 760]) {
    test.describe(`${colorScheme}, ${width} pixels wide`, () => {
      test.use({ colorScheme, viewport: { width, height: 900 } })

      test('every page can be read and used by everyone, and fits', async ({ app }) => {
        test.slow()
        const { page } = app
        for (const [name, place] of Object.entries(PLACES)) {
          await test.step(name, async () => {
            await app.go(place)
            await expect(page.getByRole('main').first()).toBeVisible()
            await page.waitForTimeout(400)
            await check(page, name)
          })
        }
        await test.step('search results', async () => {
          await app.go('/')
          if (width < 900) await page.getByRole('button', { name: 'Show the side menu' }).first().click()
          await page.getByPlaceholder('Search all meetings').fill('the')
          await expect(page.getByRole('list', { name: 'Search results' })).toBeVisible()
          await page.waitForTimeout(400)
          await check(page, 'search results')
        })
      })
    })
  }
}
