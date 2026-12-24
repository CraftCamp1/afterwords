import { expect, test } from '../../rig/app.ts'

test('search finds a line of a transcript and opens it there', async ({ app }) => {
  const { page } = app
  const search = page.getByPlaceholder('Search all meetings')
  await search.fill('Voss')
  const results = page.getByRole('region', { name: 'Search' })
  await expect(results.getByText('Bakery opening plan').first()).toBeVisible()
  await search.fill('no such word anywhere')
  await expect(results.getByText(/^No|Nothing/).first()).toBeVisible()
})

test('a tag filters the meetings, and the filter can be taken away', async ({ app }) => {
  const tag = app.page.getByRole('button', { name: /^Design \d/ })
  await tag.click()
  await expect(tag).toHaveAttribute('aria-pressed', 'true')
  await expect(app.page.locator('#sidebar').getByText('Bakery opening plan')).toBeHidden()
  await tag.click()
  await expect(app.page.locator('#sidebar').getByText('Bakery opening plan')).toBeVisible()
})

test('the width is dragged, and Enter on the edge sets it back', async ({ app }) => {
  const { page } = app
  await expect(page.getByText('Latest meeting')).toBeVisible()
  const edge = page.getByRole('separator', { name: 'Resize meeting list' })
  const before = Number(await edge.getAttribute('aria-valuenow'))
  const box = (await edge.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + 300)
  await page.mouse.down()
  await page.mouse.move(box.x + 84, box.y + 300, { steps: 6 })
  await page.mouse.up()
  await expect.poll(async () => Number(await edge.getAttribute('aria-valuenow'))).toBeGreaterThan(before + 60)
  await edge.press('Enter')
  await expect(edge).toHaveAttribute('aria-valuenow', String(before))
})

test('the reminder to back up can be put away', async ({ app }) => {
  const reminder = app.page.getByText('Back up your meetings')
  await expect(reminder).toBeVisible()
  await reminder.locator('xpath=following::button[1]').click()
  await expect(reminder).toBeHidden()
})

test('long lists scroll by themselves, and the window never does', async ({ app }) => {
  const { page } = app
  for (let i = 0; i < 25; i++) await app.api('POST', '/meetings', { title: `Meeting number ${i}` })
  for (const place of ['/', '/action-items', '/settings', '/meetings/1']) {
    await app.go(place)
    await page.mouse.move(150, 420)
    for (let i = 0; i < 20; i++) await page.mouse.wheel(0, 400)
    await page.mouse.move(800, 420)
    for (let i = 0; i < 20; i++) await page.mouse.wheel(0, 400)
    const scrolled = await page.evaluate(() => {
      const top = document.documentElement
      return [top.scrollTop, document.body.scrollTop, document.getElementById('root')!.scrollTop, top.scrollHeight - innerHeight]
    })
    expect(scrolled, place).toEqual([0, 0, 0, 0])
  }
})
