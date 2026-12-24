import { expect, test } from '../../rig/app.ts'

test('without a network, meetings open and changes are saved', async ({ app }) => {
  const { page } = app
  await expect(page.getByText('Latest meeting')).toBeVisible()
  // What the browser sends when the last network goes away; the service on this PC still answers.
  await page.evaluate(() => window.dispatchEvent(new Event('offline')))

  await app.go('/meetings/3')
  await expect(page.getByRole('main').getByText('Pay the deposit').filter({ visible: true }).first()).toBeVisible()

  await app.go('/action-items')
  const task = page.getByRole('checkbox', { name: /Pay the deposit/ })
  // Ticked at once; the answer says that it is saved.
  const saved = page.waitForResponse((answer) => answer.request().method() === 'PATCH')
  await task.check()
  expect((await saved).ok()).toBe(true)
  await app.restart()
  await app.go('/action-items')
  await expect(page.getByText('Check the contrast')).toBeVisible()
  await expect(task).toBeHidden()
})
