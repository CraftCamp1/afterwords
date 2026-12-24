import { test } from '../../rig/app.ts'
for (const way of ['as it is', 'to the front', 'as it is again', 'waited', 'slow'])
  test(`drag ${way}`, async ({ app }) => {
    const { page } = app
    await page.getByText('Latest meeting').waitFor()
    const edge = page.getByRole('separator', { name: 'Resize meeting list' })
    await page.evaluate(() => {
      const seen: string[] = []
      ;(window as unknown as { seen: string[] }).seen = seen
      for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'lostpointercapture', 'gotpointercapture', 'mouseleave', 'blur', 'focus', 'resize'])
        window.addEventListener(type, (e) => {
          const p = e as PointerEvent
          seen.push(`${Math.round(performance.now())} ${type} ${p.pointerId ?? ''} ${p.pointerType ?? ''} x${Math.round(p.clientX ?? -1)} y${Math.round(p.clientY ?? -1)} b${p.buttons ?? ''} ${(p.target as Element | null)?.getAttribute?.('aria-label') ?? (p.target as Element | null)?.nodeName ?? ''} trusted ${String(e.isTrusted)}`)
        }, true)
    })
    if (way === 'to the front') await page.bringToFront()
    if (way === 'waited') await page.waitForTimeout(3000)
    const state = () => page.evaluate(() => `focus ${String(document.hasFocus())} inner ${innerWidth}x${innerHeight} outer ${outerWidth} dpr ${devicePixelRatio} visible ${document.visibilityState}`)
    console.log(way, await state(), await edge.evaluate((e) => ['aria-valuenow', 'aria-valuemin', 'aria-valuemax'].map((a) => e.getAttribute(a)).join(' ')))
    const box = (await edge.boundingBox())!
    console.log(JSON.stringify(box))
    await page.mouse.move(box.x + box.width / 2, box.y + 300)
    if (way === 'slow') await page.waitForTimeout(500)
    await page.mouse.down()
    if (way === 'slow') await page.waitForTimeout(500)
    await page.mouse.move(box.x + 84, box.y + 300, { steps: 6 })
    if (way === 'slow') await page.waitForTimeout(500)
    await page.mouse.up()
    await page.waitForTimeout(500)
    console.log('now', await edge.getAttribute('aria-valuenow'), await state())
    console.log((await page.evaluate(() => (window as unknown as { seen: string[] }).seen)).join('\n'))
  })
