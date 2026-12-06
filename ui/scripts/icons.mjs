// Draws the app and tray icons from src-tauri/icons-src: app.svg, app-medium.svg up to 48 px and
// app-small.svg at 16 px (where the larger drawings blur), and recording.svg for the tray while recording.
// node scripts/icons.mjs. Needs Playwright on NODE_PATH, like the screenshots script.
import { readFile, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const { chromium } = require('playwright')

const dir = fileURLToPath(new URL('../src-tauri/icons/', import.meta.url))
const src = fileURLToPath(new URL('../src-tauri/icons-src/', import.meta.url))
const full = await readFile(`${src}app.svg`, 'utf8')
const medium = await readFile(`${src}app-medium.svg`, 'utf8')
const small = await readFile(`${src}app-small.svg`, 'utf8')
const recording = await readFile(`${src}recording.svg`, 'utf8')
const drawingFor = (size) => (size <= 16 ? small : size <= 48 ? medium : full)

const browser = await chromium.launch({ channel: 'msedge' })
const page = await browser.newPage()

async function png(size, drawing = drawingFor(size)) {
  await page.setViewportSize({ width: size, height: size })
  const svg = drawing.replace('<svg ', `<svg width="${size}" height="${size}" `)
  await page.setContent(`<body style="margin:0;background:transparent">${svg}</body>`)
  return page.screenshot({ omitBackground: true })
}

const files = { '32x32.png': 32, '64x64.png': 64, '128x128.png': 128, '128x128@2x.png': 256, 'icon.png': 512, 'tray.png': 32 }
for (const [name, size] of Object.entries(files)) await writeFile(dir + name, await png(size))
await writeFile(`${dir}tray-recording.png`, await png(32, recording))

// An .ico is a small table followed by the images; PNG data is allowed for every size.
const sizes = [16, 24, 32, 48, 64, 256]
const images = []
for (const size of sizes) images.push(await png(size))
const header = Buffer.alloc(6 + 16 * sizes.length)
header.writeUInt16LE(1, 2)
header.writeUInt16LE(sizes.length, 4)
let offset = header.length
sizes.forEach((size, i) => {
  const at = 6 + 16 * i
  header.writeUInt8(size % 256, at)
  header.writeUInt8(size % 256, at + 1)
  header.writeUInt16LE(1, at + 4)
  header.writeUInt16LE(32, at + 6)
  header.writeUInt32LE(images[i].length, at + 8)
  header.writeUInt32LE(offset, at + 12)
  offset += images[i].length
})
await writeFile(`${dir}icon.ico`, Buffer.concat([header, ...images]))
await browser.close()
