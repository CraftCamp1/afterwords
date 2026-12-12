// The pictures in README.md and GUIDE.md, from the mock mode's invented sample data:
// node scripts/docs-images.mjs [name-filter]
// Writes ../docs/images/<name>.png at 1280x800, twice the pixels, light theme. Needs Playwright
// resolvable through NODE_PATH (it is not a dependency of the app). Uses the installed Microsoft Edge
// by default; set PW_CHANNEL=chromium for Playwright's own browser, or chrome for Google Chrome.
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

const require = createRequire(import.meta.url)
const { chromium } = require('playwright')

const root = fileURLToPath(new URL('..', import.meta.url))
const outDir = fileURLToPath(new URL('../../docs/images/', import.meta.url))
const port = Number(process.env.SCREENSHOT_PORT ?? 5180)
const filter = process.argv[2] ?? ''

const SHOTS = [
  { name: 'front-page', path: '/#/' },
  { name: 'meeting', path: '/#/meetings/1' },
  {
    name: 'share-menu',
    path: '/#/meetings/1',
    act: async (page) => {
      await page.getByRole('button', { name: 'More actions' }).click()
      await page.getByRole('menu').waitFor()
    },
  },
  { name: 'recording', path: '/?scenario=recording#/meetings/9' },
  { name: 'combined-summary', path: '/#/meetings/10?tab=combined' },
  { name: 'action-items', path: '/#/action-items' },
  {
    name: 'decision-log',
    path: '/#/meetings/1',
    act: async (page) => {
      await page.getByRole('tab', { name: 'Decisions' }).click()
      await page.getByRole('button', { name: 'Series: none' }).click()
      await page.getByRole('menuitem', { name: 'New series…' }).click()
      await page.getByRole('textbox', { name: 'Name of the series' }).fill('Release planning')
      await page.keyboard.press('Enter')
      await page.getByRole('button', { name: 'Add to the log' }).first().waitFor()
      for (let i = 0; i < 2; i++) await page.getByRole('button', { name: 'Add to the log' }).first().click()
      await page.getByRole('link', { name: 'Decision log', exact: true }).click()
    },
  },
  // Last, because it pastes two of the pictures above into the notes, as a person pastes screenshots.
  {
    name: 'notes-pictures',
    path: '/#/meetings/1',
    act: async (page) => {
      // With the transcript closed there is room for the notes beside the summary.
      await page.getByRole('button', { name: 'Transcript', exact: true }).click()
      await page.getByRole('button', { name: 'Your notes beside' }).click()
      const notes = page.getByRole('textbox', { name: 'Your notes' })
      const files = await Promise.all(
        ['action-items', 'decision-log'].map(async (name) => (await readFile(`${outDir}${name}.png`)).toString('base64')),
      )
      await notes.evaluate((el, pictures) => {
        const data = new globalThis.DataTransfer()
        pictures.forEach((base64, i) => {
          const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))
          data.items.add(new File([bytes], `picture-${i + 1}.png`, { type: 'image/png' }))
        })
        el.dispatchEvent(new globalThis.ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
      }, files)
      await page.getByRole('button', { name: 'Delete picture 2' }).waitFor()
    },
  },
]

const server = await createServer({
  root,
  mode: 'mock',
  logLevel: 'warn',
  server: { port, strictPort: true, host: '127.0.0.1' },
})
await server.listen()

const browser = await chromium.launch({ channel: process.env.PW_CHANNEL ?? 'msedge' })
try {
  for (const shot of SHOTS) {
    if (filter && !shot.name.includes(filter)) continue
    const context = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      deviceScaleFactor: 2,
      colorScheme: 'light',
      locale: 'en-GB',
      timezoneId: 'Europe/Oslo',
    })
    const page = await context.newPage()
    page.on('pageerror', (error) => console.error(`page error: ${error.message}`))
    await page.goto(`http://127.0.0.1:${port}${shot.path}`)
    await page.waitForSelector('main')
    // The recorder's level stream stays open, so a recording page never goes network-idle.
    if (shot.path.includes('scenario=recording')) await page.getByRole('button', { name: 'Pause recording' }).waitFor()
    else await page.waitForLoadState('networkidle')
    await page.waitForTimeout(400)
    if (shot.act) await shot.act(page)
    await page.waitForTimeout(700)
    const file = `${outDir}${shot.name}.png`
    await page.screenshot({ path: file })
    console.log(file)
    await context.close()
  }
} finally {
  await browser.close()
  await server.close()
}
