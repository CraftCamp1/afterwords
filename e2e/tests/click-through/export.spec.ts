import { mkdirSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from '../../rig/app.ts'

test('a meeting is exported as Markdown and as Word, with the names of the people', async ({ app }) => {
  const { page } = app
  const exports = join(app.folder, 'chosen')
  mkdirSync(exports)
  app.picks = exports
  const files = () => readdirSync(exports, { recursive: true, encoding: 'utf8' })
  await app.go('/meetings/1')
  for (const [choice, ending] of [['Markdown file', '.md'], ['Word file', '.docx']] as const) {
    await page.getByRole('button', { name: 'More actions' }).click()
    await page.getByRole('menuitem', { name: 'Export' }).click()
    const form = page.getByRole('dialog', { name: 'Export' })
    await form.getByRole('radio', { name: choice }).check()
    await form.getByRole('button', { name: 'Export' }).click()
    await expect.poll(() => files().some((name) => name.endsWith(ending)), choice).toBe(true)
    await expect(page.getByText('Saved to').first()).toBeVisible()
    await expect(form).toBeHidden()
  }
  const text = readFileSync(join(exports, files().find((name) => name.endsWith('.md'))!), 'utf8')
  expect(text).toContain('Bakery opening plan')
  expect(text).toContain('Kari Nordmann')
})
