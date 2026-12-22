import dataUrl from '../../src-tauri/icons/icon.ico?inline'

const bytes = Uint8Array.from(atob(dataUrl.slice(dataUrl.indexOf(',') + 1)), (c) => c.charCodeAt(0))
const ico = new DataView(bytes.buffer)
const entries = Array.from({ length: ico.getUint16(4, true) }, (_, i) => {
  const at = 6 + 16 * i
  return { size: ico.getUint8(at) || 256, length: ico.getUint32(at + 8, true), offset: ico.getUint32(at + 12, true) }
})

describe('the Windows icon', () => {
  it('has bitmaps for every size but the largest, which Chrome needs to show the downloaded installer', () => {
    expect(entries.map((e) => e.size)).toEqual([16, 20, 24, 32, 40, 48, 64, 96, 256])
    for (const { size, length, offset } of entries) {
      expect(offset + length).toBeLessThanOrEqual(bytes.length)
      if (size === 256) expect(String.fromCharCode(...bytes.slice(offset + 1, offset + 4))).toBe('PNG')
      else expect([0, 4, 8].map((at) => ico.getInt32(offset + at, true))).toEqual([40, size, size * 2])
    }
  })
})
