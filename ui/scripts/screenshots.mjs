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

const SIZES = [
  { name: '1440', width: 1440, height: 900 },
  { name: '1024', width: 1024, height: 700 },
]
const THEMES = ['light', 'dark']

const SHOTS = [
  { name: 'summary', path: '/#/meetings/1' },
  { name: 'transcript', path: '/#/meetings/1', tab: 'Transcript' },
  { name: 'notes', path: '/#/meetings/1', tab: 'My notes' },
  { name: 'recording', path: '/?scenario=recording#/meetings/9' },
  { name: 'processing', path: '/#/meetings/2' },
  { name: 'failed', path: '/#/meetings/3' },
  { name: 'redo-failed', path: '/#/meetings/8' },
  { name: 'long-title', path: '/#/meetings/4' },
  { name: 'versions', path: '/#/meetings/6' },
  { name: 'empty', path: '/?scenario=empty#/' },
  { name: 'settings', path: '/#/settings' },
  { name: 'new-recording', path: '/#/', click: 'New recording' },
  { name: 'tag-picker', path: '/#/meetings/1', click: 'Tag' },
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
  for (const size of SIZES) {
    for (const theme of THEMES) {
      const context = await browser.newContext({
        viewport: { width: size.width, height: size.height },
        colorScheme: theme,
        reducedMotion: 'reduce',
      })
      const page = await context.newPage()
      page.on('pageerror', (error) => console.error(`page error: ${error.message}`))
      for (const shot of SHOTS) {
        if (filter && !shot.name.includes(filter)) continue
        await page.goto('about:blank')
        await page.goto(`http://127.0.0.1:${port}${shot.path}`)
        await page.waitForSelector('main')
        await page.waitForLoadState('networkidle')
        if (shot.tab) await page.getByRole('tab', { name: shot.tab }).click()
        if (shot.click) await page.getByRole('button', { name: shot.click, exact: true }).first().click()
        await page.waitForTimeout(600)
        const file = `${outDir}${shot.name}-${size.name}-${theme}.png`
        await page.screenshot({ path: file })
        console.log(file)
      }
      await context.close()
    }
  }
} finally {
  await browser.close()
  await server.close()
}
