import { MIDDLE_MIN, PANE_WIDTHS_KEY, paneLayout, readPaneWidths, writePaneWidths } from './paneWidths'

const stored = (value: string | null) => ({ getItem: (key: string) => (key === PANE_WIDTHS_KEY ? value : null) })

describe('readPaneWidths', () => {
  it('reads widths within the limits', () => {
    expect(readPaneWidths(stored('{"sidebar":420,"drawer":500}'))).toEqual({ sidebar: 420, drawer: 500 })
  })

  it('falls back to the default for each value that is missing, out of range or not a number', () => {
    expect(readPaneWidths(stored(null))).toEqual({ sidebar: 300, drawer: 360 })
    expect(readPaneWidths(stored('{"sidebar":100,"drawer":500}'))).toEqual({ sidebar: 300, drawer: 500 })
    expect(readPaneWidths(stored('{"sidebar":400,"drawer":9000}'))).toEqual({ sidebar: 400, drawer: 360 })
    expect(readPaneWidths(stored('{"sidebar":"400","drawer":null}'))).toEqual({ sidebar: 300, drawer: 360 })
    expect(readPaneWidths(stored('[1,2]'))).toEqual({ sidebar: 300, drawer: 360 })
    expect(readPaneWidths(stored('not json'))).toEqual({ sidebar: 300, drawer: 360 })
  })

  it('survives storage that throws', () => {
    const blocked = {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('blocked')
      },
    }
    expect(readPaneWidths(blocked)).toEqual({ sidebar: 300, drawer: 360 })
    expect(() => writePaneWidths(blocked, { sidebar: 300, drawer: 360 })).not.toThrow()
    expect(readPaneWidths(undefined)).toEqual({ sidebar: 300, drawer: 360 })
  })
})

describe('paneLayout', () => {
  const widest = { sidebar: 480, drawer: 640 }

  it('keeps the stored widths when the window has room', () => {
    const layout = paneLayout(widest, 1700, true)
    expect(layout.sidebar).toEqual({ value: 480, min: 240, max: 480 })
    expect(layout.drawer).toEqual({ value: 640, min: 300, max: 640 })
  })

  it('keeps the defaults from 1160 px, and narrows the drawer below that', () => {
    expect(paneLayout({ sidebar: 300, drawer: 360 }, 1160, true)).toMatchObject({ sidebar: { value: 300 }, drawer: { value: 360 } })
    expect(paneLayout({ sidebar: 300, drawer: 360 }, 1100, true)).toMatchObject({ sidebar: { value: 300 }, drawer: { value: 300 } })
  })

  it('narrows the drawer first, then the sidebar, so the meeting keeps its minimum', () => {
    const at1440 = paneLayout(widest, 1440, true)
    expect(at1440.sidebar.value).toBe(480)
    expect(at1440.drawer.value).toBe(1440 - MIDDLE_MIN - 20 - 480)
    const at1100 = paneLayout(widest, 1100, true)
    expect(at1100).toMatchObject({ sidebar: { value: 1100 - MIDDLE_MIN - 20 - 300 }, drawer: { value: 300 } })
  })

  it('gives the sidebar the drawer’s room when the drawer is closed', () => {
    expect(paneLayout(widest, 1000, false).sidebar).toEqual({ value: 480, min: 240, max: 480 })
    expect(paneLayout(widest, 820, false).sidebar.value).toBe(820 - MIDDLE_MIN)
  })

  it('lets neither pane grow into the other', () => {
    const layout = paneLayout({ sidebar: 300, drawer: 360 }, 1280, true)
    expect(layout.sidebar.max).toBe(1280 - MIDDLE_MIN - 20 - 360)
    expect(layout.drawer.max).toBe(1280 - MIDDLE_MIN - 20 - 300)
  })
})
