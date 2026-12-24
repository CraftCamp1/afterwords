import { expect, test, type App } from '../../rig/app.ts'

/** Asks for a new summary while the service has a fault, and checks that the old one is still there. */
async function failingSummary(app: App) {
  await app.go('/meetings/1')
  await app.api('POST', '/meetings/1/summaries', {})
  await app.idle()
  const { summary } = await app.api<{ summary: { body_markdown: string } }>('GET', '/meetings/1')
  expect(summary.body_markdown).toContain('The Bergen shop opens in January.')
  // Words for a person, not the name of an error in the code.
  await expect(app.page.getByRole('main')).not.toContainText(/[a-z](Error|Exception)\b|AnswerCutOff|Traceback/)
}

test('an answer that is cut off is an error, and the old summary stays', async ({ app }) => {
  app.summaries.cutOff = true
  await failingSummary(app)
  await expect(app.page.getByRole('main').getByText(/cut off/i).first()).toBeVisible()
})

test('a refused key is an error that names the key, and the old summary stays', async ({ app }) => {
  app.summaries.failWith = 401
  await failingSummary(app)
  await expect(app.page.getByRole('main').getByText(/key/i).first()).toBeVisible()
})

test('a service that is down can be asked again', async ({ app }) => {
  app.summaries.failWith = 500
  await failingSummary(app)
  app.summaries.failWith = null
  await app.page.getByRole('main').getByRole('button', { name: /Try again|Retry/ }).first().click()
  await expect(app.page.getByRole('main').getByText('The team went through the bakery opening.')).toBeVisible({ timeout: 30_000 })
})
