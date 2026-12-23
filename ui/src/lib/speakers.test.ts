import { describe, expect, it } from 'vitest'
import { isRemovable, speakersInOrder } from './speakers'

const speaker = (label: string, display_name: string | null = null) => ({ label, display_name, is_me: label === 'me', added: false, on_mic: label === 'me' })

describe('the speakers of a meeting', () => {
  it('puts the user first and sorts numbers as numbers', () => {
    const sorted = speakersInOrder([speaker('Speaker 10'), speaker('others'), speaker('Speaker 2'), speaker('me', 'Kim')])
    expect(sorted.map((s) => s.label)).toEqual(['me', 'others', 'Speaker 2', 'Speaker 10'])
  })

  it('lets anyone be removed but the user and others', () => {
    expect(['me', 'others', 'Speaker 1', 'Added 1'].filter((label) => isRemovable(speaker(label)))).toEqual(['Speaker 1', 'Added 1'])
  })
})
