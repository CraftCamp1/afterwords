// Screenshots of the mock mode for review: node scripts/screenshots.mjs [name-filter]
// Needs Playwright resolvable through NODE_PATH (it is not a dependency of the app). Uses the
// installed Microsoft Edge by default; set PW_CHANNEL=chromium for Playwright's own browser.
import { mkdir } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

const require = createRequire(import.meta.url)
const { chromium } = require('playwright')

const root = fileURLToPath(new URL('..', import.meta.url))
const outDir = fileURLToPath(new URL('../screenshots/', import.meta.url))
const port = 5179
const filter = process.argv[2] ?? ''

const WIDE = { width: 1440, height: 900 }
const THEMES = ['light', 'dark']

const closeDrawer = (page) => page.getByRole('button', { name: 'Transcript', exact: true }).click()

const SHOTS = [
  { name: 'meeting-drawer-open', path: '/#/meetings/1' },
  { name: 'meeting-drawer-closed', path: '/#/meetings/1', act: closeDrawer },
  { name: 'recording', path: '/?scenario=recording#/meetings/9' },
  { name: 'processing', path: '/#/meetings/2' },
  { name: 'summary-failed', path: '/#/meetings/3' },
  { name: 'queued', path: '/#/meetings/7' },
  { name: 'empty-first-run', path: '/?scenario=empty#/' },
  { name: 'no-microphone', path: '/?scenario=nomic#/' },
  { name: 'search-results', path: '/#/meetings/1?q=migration' },
  { name: 'search-none', path: '/#/?q=zebra' },
  { name: 'settings', path: '/#/settings' },
  {
    name: 'menu-open',
    path: '/#/meetings/1',
    act: (page) => page.getByRole('button', { name: /^Summary engine:/ }).click(),
  },
  {
    name: 'delete-confirm',
    path: '/#/meetings/5',
    act: async (page) => {
      await page.getByRole('button', { name: 'More actions' }).click()
      await page.getByRole('menuitem', { name: 'Delete…' }).click()
    },
  },
  {
    name: 'delete-undo-toast',
    path: '/#/meetings/5',
    act: async (page) => {
      await page.getByRole('button', { name: 'More actions' }).click()
      await page.getByRole('menuitem', { name: 'Delete…' }).click()
      await page.getByRole('dialog', { name: 'Delete this meeting?' }).getByRole('button', { name: 'Delete' }).click()
    },
  },
  { name: 'narrow-1000', path: '/#/meetings/1', size: { width: 1000, height: 760 } },
  { name: 'narrow-760', path: '/#/meetings/1', size: { width: 760, height: 760 } },
  { name: 'narrow-720', path: '/#/meetings/1', size: { width: 720, height: 700 }, act: closeDrawer },
  { name: 'narrow-720-recording', path: '/?scenario=recording#/meetings/9', size: { width: 720, height: 700 } },
  { name: 'narrow-720-settings', path: '/#/settings', size: { width: 720, height: 700 } },
  {
    name: 'narrow-760-sidebar',
    path: '/#/meetings/1',
    size: { width: 760, height: 760 },
    act: (page) => page.getByRole('button', { name: 'Show meetings' }).click(),
  },
]

const server = await createServer({
  root,
  mode: 'mock',
  logLevel: 'warn',
  server: { port, strictPort: true, host: '127.0.0.1' },
})
await server.listen()
await mkdir(outDir, { recursive: true })

const browser = await chromium.launch({ channel: process.env.PW_CHANNEL ?? 'msedge' })
try {
  for (const theme of THEMES) {
    for (const shot of SHOTS) {
      if (filter && !shot.name.includes(filter)) continue
      // A new context each time, so the stored drawer state and pending deletes start fresh.
      const context = await browser.newContext({ viewport: shot.size ?? WIDE, colorScheme: theme })
      const page = await context.newPage()
      page.on('pageerror', (error) => console.error(`page error: ${error.message}`))
      await page.goto(`http://127.0.0.1:${port}${shot.path}`)
      await page.waitForSelector('main')
      await page.waitForLoadState('networkidle')
      await page.waitForTimeout(400)
      if (shot.act) await shot.act(page)
      await page.waitForTimeout(700)
      const file = `${outDir}${shot.name}-${theme}.png`
      await page.screenshot({ path: file })
      console.log(file)
      await context.close()
    }
  }
} finally {
  await browser.close()
  await server.close()
}
