// Draws the app and tray icons from src-tauri/icons-src: app.svg, app-medium.svg up to 48 px and
// app-small.svg at 16 px (where the larger drawings blur), recording.svg for the tray while recording, and
// the installer's pictures.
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

const browser = await chromium.launch({ channel: process.env.PW_CHANNEL ?? 'msedge' })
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

// One size of an .ico as a bitmap: a header with twice the height, the pixels bottom up as BGRA, then a
// mask of one bit per pixel that stays empty, because the pixels carry their own transparency.
async function iconBitmap(size) {
  const base64 = (await png(size)).toString('base64')
  const rgba = await page.evaluate(async ([data, n]) => {
    const img = new globalThis.Image()
    img.src = 'data:image/png;base64,' + data
    await img.decode()
    const canvas = Object.assign(globalThis.document.createElement('canvas'), { width: n, height: n })
    const ctx = canvas.getContext('2d')
    ctx.drawImage(img, 0, 0)
    return Array.from(ctx.getImageData(0, 0, n, n).data)
  }, [base64, size])
  const pixels = size * size * 4
  const mask = Math.ceil(size / 32) * 4 * size
  const out = Buffer.alloc(40 + pixels + mask)
  out.writeUInt32LE(40, 0)
  out.writeInt32LE(size, 4)
  out.writeInt32LE(size * 2, 8)
  out.writeUInt16LE(1, 12)
  out.writeUInt16LE(32, 14)
  out.writeUInt32LE(pixels + mask, 20)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4
      const at = 40 + ((size - 1 - y) * size + x) * 4
      out[at] = rgba[i + 2]
      out[at + 1] = rgba[i + 1]
      out[at + 2] = rgba[i]
      out[at + 3] = rgba[i + 3]
    }
  }
  return out
}

// An .ico is a small table followed by the images. Only the largest is PNG: Chrome reads a downloaded
// installer's icon in a locked-down process, where the smaller sizes as PNG seem not to load, and it then
// shows Windows' general icon. The sizes between are for screens set to 125, 150 and 200 %.
const sizes = [16, 20, 24, 32, 40, 48, 64, 96, 256]
const images = []
for (const size of sizes) images.push(size === 256 ? await png(size) : await iconBitmap(size))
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

// The installer's banner and side picture: NSIS wants 24-bit BMP, rows bottom up, each padded to 4 bytes.
async function bmp(name, width, height) {
  const svg = (await readFile(`${src}${name}.svg`, 'utf8')).replace('<svg ', `<svg width="${width}" height="${height}" `)
  await page.setViewportSize({ width, height })
  await page.setContent(`<body style="margin:0">${svg}</body>`)
  const rgba = await page.evaluate(async ([markup, w, h]) => {
    const img = new globalThis.Image()
    img.src = 'data:image/svg+xml;base64,' + btoa(markup)
    await img.decode()
    const canvas = Object.assign(globalThis.document.createElement('canvas'), { width: w, height: h })
    const ctx = canvas.getContext('2d')
    ctx.drawImage(img, 0, 0, w, h)
    return Array.from(ctx.getImageData(0, 0, w, h).data)
  }, [svg, width, height])
  const row = Math.ceil((width * 3) / 4) * 4
  const out = Buffer.alloc(54 + row * height)
  out.write('BM', 0)
  out.writeUInt32LE(out.length, 2)
  out.writeUInt32LE(54, 10)
  out.writeUInt32LE(40, 14)
  out.writeInt32LE(width, 18)
  out.writeInt32LE(height, 22)
  out.writeUInt16LE(1, 26)
  out.writeUInt16LE(24, 28)
  out.writeUInt32LE(row * height, 34)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4
      const at = 54 + (height - 1 - y) * row + x * 3
      out[at] = rgba[i + 2]
      out[at + 1] = rgba[i + 1]
      out[at + 2] = rgba[i]
    }
  }
  await writeFile(`${dir}${name}.bmp`, out)
}
// Twice NSIS's size: MUI fits them to the control, and shrinking stays sharp where enlarging blurs.
await bmp('installer-side', 328, 628)
await bmp('installer-header', 300, 114)
await browser.close()
