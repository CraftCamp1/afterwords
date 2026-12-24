import { describe, expect, it } from 'vitest'

const sheets = import.meta.glob<string>('/src/**/*.module.css', { query: '?raw', import: 'default', eager: true })
const sources = import.meta.glob<string>(['/src/**/*.{ts,tsx}', '!/src/**/*.test.*'], { query: '?raw', import: 'default', eager: true })

/** Every `styles.name` in the app's own code, with the stylesheet it should be in. */
const used = Object.entries(sources).flatMap(([file, source]) =>
  [...source.matchAll(/import (\w+) from '([^']+\.module\.css)'/g)].flatMap(([, styles = '', path = '']) => {
    const sheet = new URL(path, `file://${file}`).pathname
    const names = new Set([...source.matchAll(new RegExp(`(?<![\\w.'/])${styles}\\.(\\w+)`, 'g'))].map(([, name = '']) => name))
    return [...names].map((name) => ({ file, sheet, name }))
  }),
)

// A class that is not in the stylesheet is no error anywhere: the element only loses its look.
describe('class names', () => {
  it('are found', () => {
    expect(used.length).toBeGreaterThan(500)
  })

  it('are in the stylesheet they are taken from', () => {
    const missing = used.filter(({ sheet, name }) => !new RegExp(`\\.${name}(?![\\w-])`).test(sheets[sheet] ?? ''))
    expect(missing).toEqual([])
  })
})
