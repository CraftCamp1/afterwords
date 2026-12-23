import { describe, expect, it } from 'vitest'

const sheets = import.meta.glob<string>('../**/*.css', { query: '?raw', import: 'default', eager: true })

// A popover: Floating.module.css places it, and a second position here would undo that.
const PLACED_ELSEWHERE = ['../features/meeting/Participants.module.css .panel']

/** The rules that make a box scroll, with the file and selector they are in. */
const areas = Object.entries(sheets).flatMap(([file, css]) =>
  [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter(([, , rule = '']) => /overflow(-y)?:[^;]*\b(auto|scroll)\b/.test(rule))
    .map(([, selector = '', rule = '']) => ({ name: `${file} ${selector.trim()}`, rule }))
    .filter(({ name }) => !PLACED_ELSEWHERE.includes(name)),
)

// Text for screen readers (.visually-hidden) is placed absolutely. In a scrolling box without a position
// of its own it is laid out against the window instead, below its edge, and the whole window scrolls.
describe('scrolling areas', () => {
  it('are found', () => {
    expect(areas.length).toBeGreaterThan(10)
  })

  it.each(areas)('$name holds what is placed inside it', ({ rule }) => {
    expect(rule).toMatch(/position: (relative|absolute|fixed|sticky)/)
  })
})
