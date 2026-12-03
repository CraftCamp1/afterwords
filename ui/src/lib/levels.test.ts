import { barScales, isLevels, noSignalText, parseEvents } from './levels'

const reading = (mic = true, system = true) => ({ mic: { level: 0.5, signal: mic }, system: { level: 0.2, signal: system } })

describe('parseEvents', () => {
  it('reads complete data events and keeps a partial one for the next chunk', () => {
    const first = parseEvents('data: {"a":1}\n\ndata: {"a"')
    expect(first).toEqual({ events: [{ a: 1 }], rest: 'data: {"a"' })
    expect(parseEvents(`${first.rest}:2}\r\n\r\n`)).toEqual({ events: [{ a: 2 }], rest: '' })
  })

  it('skips comments and events that are not JSON', () => {
    expect(parseEvents(': ping\n\ndata: nope\n\ndata: 3\n\n').events).toEqual([3])
  })
})

describe('isLevels', () => {
  it('accepts a reading of both sources only', () => {
    expect(isLevels(reading())).toBe(true)
    expect(isLevels({ mic: { level: 0.5, signal: true } })).toBe(false)
    expect(isLevels({ mic: { level: '1', signal: true }, system: { level: 0, signal: true } })).toBe(false)
  })
})

describe('barScales', () => {
  it('rests at a small dot and reaches full height only in the middle', () => {
    expect(barScales(0).every((s) => s === 0.15)).toBe(true)
    expect(Math.max(...barScales(1))).toBe(1)
    expect(barScales(2)).toEqual(barScales(1))
    expect(barScales(Number.NaN)).toEqual(barScales(0))
  })
})

describe('noSignalText', () => {
  it('hints only for a silent microphone', () => {
    expect(noSignalText(null)).toBeNull()
    expect(noSignalText(reading())).toBeNull()
    expect(noSignalText(reading(false))).toBe('No sound from the microphone')
    expect(noSignalText(reading(true, false))).toBeNull()
    expect(noSignalText(reading(false, false))).toBe('No sound from the microphone')
  })
})
