import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from '../../rig/app.ts'

const files = (folder: string) => readdirSync(folder, { recursive: true, encoding: 'utf8' })

test('a meeting is exported as Markdown and as Word, with the names of the people', async ({ app }) => {
  const exports = join(app.folder, 'exports')
  await app.api('POST', '/meetings/1/export/file', {})
  const markdown = files(exports).find((name) => name.endsWith('.md'))!
  const text = readFileSync(join(exports, markdown), 'utf8')
  expect(text).toContain('Bakery opening plan')
  expect(text).toContain('Kari Nordmann')
  await app.api('POST', '/meetings/1/export/word', {})
  expect(files(exports).some((name) => name.endsWith('.docx'))).toBe(true)
})
