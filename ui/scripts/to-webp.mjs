/** Playwright cannot write WebP, so the browser itself converts the picture. */
export async function toWebp(page, png) {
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
