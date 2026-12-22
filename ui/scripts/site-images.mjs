// The pictures on the download page (../site), from the mock mode's invented sample data:
// node scripts/site-images.mjs [name-filter]
// Writes ../site/images/<name>-light.webp and <name>-dark.webp, twice the pixels. Needs Playwright the
// same way as docs-images.mjs does, and takes the same PW_CHANNEL and SCREENSHOT_PORT.
import { writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

const require = createRequire(import.meta.url)
const { chromium } = require('playwright')

const root = fileURLToPath(new URL('..', import.meta.url))
const outDir = fileURLToPath(new URL('../../site/images/', import.meta.url))
const port = Number(process.env.SCREENSHOT_PORT ?? 5181)
const filter = process.argv[2] ?? ''

const hideMenu = (page) => page.getByRole('button', { name: 'Hide the side menu' }).click()

// A tall window with a clip leaves the floating recording button out of a detail picture.
const SHOTS = [
  { name: 'meeting', path: '/#/meetings/1', width: 1180, height: 760, act: hideMenu },
  { name: 'meeting-phone', path: '/#/meetings/1', width: 740, height: 860 },
  {
    name: 'action-items',
    path: '/#/action-items',
    width: 1000,
    height: 1100,
    act: hideMenu,
    clip: () => ({ x: 0, y: 60, width: 988, height: 620 }),
  },
  {
    name: 'differences',
    path: '/#/meetings/10?tab=comparison',
    width: 1000,
    height: 1500,
    act: hideMenu,
    clip: async (page) => {
      const box = await page.getByRole('heading', { name: 'Differences' }).boundingBox()
      return { x: 24, y: box.y - 20, width: 716, height: 562 }
    },
  },
]

/** Playwright cannot write WebP, so the browser itself converts the picture. */
async function toWebp(page, png) {
  const base64 = await page.evaluate(async (data) => {
    const image = new globalThis.Image()
    image.src = `data:image/png;base64,${data}`
    await image.decode()
    const canvas = globalThis.document.createElement('canvas')
    canvas.width = image.naturalWidth
    canvas.height = image.naturalHeight
    canvas.getContext('2d').drawImage(image, 0, 0)
    return canvas.toDataURL('image/webp', 0.9).split(',')[1]
  }, png.toString('base64'))
  return Buffer.from(base64, 'base64')
}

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
    for (const colorScheme of ['light', 'dark']) {
      const context = await browser.newContext({
        viewport: { width: shot.width, height: shot.height },
        deviceScaleFactor: 2,
        colorScheme,
        locale: 'en-GB',
        timezoneId: 'Europe/Oslo',
      })
      const page = await context.newPage()
      page.on('pageerror', (error) => console.error(`page error: ${error.message}`))
      await page.goto(`http://127.0.0.1:${port}${shot.path}`)
      await page.waitForSelector('main')
      await page.waitForLoadState('networkidle')
      await page.waitForTimeout(400)
      if (shot.act) await shot.act(page)
      await page.mouse.move(0, 0)
      await page.waitForTimeout(700)
      const file = `${outDir}${shot.name}-${colorScheme}.webp`
      await writeFile(file, await toWebp(page, await page.screenshot({ clip: await shot.clip?.(page) })))
      console.log(file)
      await context.close()
    }
  }
} finally {
  await browser.close()
  await server.close()
}
