import { describe, expect, it } from 'vitest'
import { pastedPictures, toBase64 } from './pictures'

const file = (name: string, type: string) => new File(['abc'], name, { type })

describe('pictures', () => {
  it('keeps only the picture types the service takes', () => {
    const files = [file('a.png', 'image/png'), file('b.svg', 'image/svg+xml'), file('c.txt', 'text/plain'), file('d.jpg', 'image/jpeg')]
    expect(pastedPictures({ types: ['Files'], files: files as unknown as FileList }).map((f) => f.name)).toEqual(['a.png', 'd.jpg'])
  })

  it('leaves a paste that also holds text to the text field', () => {
    const files = [file('a.png', 'image/png')]
    expect(pastedPictures({ types: ['Files'], files: files as unknown as FileList })).toHaveLength(1)
    expect(pastedPictures({ types: ['text/plain', 'Files'], files: files as unknown as FileList })).toEqual([])
  })

  it('reads a file as base64 without the data URL prefix', async () => {
    expect(await toBase64(file('a.png', 'image/png'))).toBe('YWJj')
  })
})
