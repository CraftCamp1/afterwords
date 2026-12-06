import { describe, expect, it } from 'vitest'
import { speakerLine, speakersInOrder } from './speakers'

const speaker = (label: string, display_name: string | null = null) => ({ label, display_name, is_me: label === 'me' })

describe('the speakers line', () => {
  it('puts the user first and sorts numbers as numbers', () => {
    const sorted = speakersInOrder([speaker('Speaker 10'), speaker('others'), speaker('Speaker 2'), speaker('me', 'Kim')])
    expect(sorted.map((s) => s.label)).toEqual(['me', 'others', 'Speaker 2', 'Speaker 10'])
    expect(speakerLine(sorted)).toBe('Kim, others, Speaker 2, Speaker 10')
  })

  it('cuts a long list to its start and a count', () => {
    const many = speakersInOrder([speaker('me'), ...Array.from({ length: 25 }, (_, i) => speaker(`Speaker ${i + 1}`))])
    expect(speakerLine(many)).toBe('me, Speaker 1, Speaker 2 and 23 more')
  })
})
