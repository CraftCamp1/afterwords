import { useCallback, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'

export type Pane = 'sidebar' | 'drawer'
export type PaneWidths = Record<Pane, number>

export const PANE_WIDTHS_KEY = 'meetingnotes.paneWidths'

export const PANE_LIMITS: Record<Pane, { min: number; max: number; initial: number }> = {
  sidebar: { min: 240, max: 480, initial: 300 },
  drawer: { min: 300, max: 640, initial: 360 },
}

/** The meeting column keeps at least this much; below it the top bar's menus run into its toggles. */
export const MIDDLE_MIN = 480
// The drawer's margin on both sides.
const DRAWER_GUTTER = 20

const DEFAULTS: PaneWidths = { sidebar: PANE_LIMITS.sidebar.initial, drawer: PANE_LIMITS.drawer.initial }
const PANES: Pane[] = ['sidebar', 'drawer']

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), Math.max(min, max))

export function readPaneWidths(storage: Pick<Storage, 'getItem'> | undefined): PaneWidths {
  let parsed: unknown
  try {
    parsed = JSON.parse(storage?.getItem(PANE_WIDTHS_KEY) ?? 'null')
  } catch {
    return DEFAULTS
  }
  if (typeof parsed !== 'object' || parsed === null) return DEFAULTS
  const widths = { ...DEFAULTS }
  for (const pane of PANES) {
    const value: unknown = (parsed as Record<string, unknown>)[pane]
    const { min, max } = PANE_LIMITS[pane]
    if (typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max) widths[pane] = Math.round(value)
  }
  return widths
}

export function writePaneWidths(storage: Pick<Storage, 'setItem'> | undefined, widths: PaneWidths) {
  try {
    storage?.setItem(PANE_WIDTHS_KEY, JSON.stringify(widths))
  } catch {
    // Storage can be unavailable; the widths then last for this session only.
  }
}

export interface PaneBounds {
  value: number
  min: number
  max: number
}

/**
 * The widths that fit the window, and how far each pane can go from there. The stored widths are kept;
 * when they do not fit, the drawer gives way first, then the sidebar. Neither pane pushes the other.
 */
export function paneLayout(stored: PaneWidths, viewport: number, drawerBeside: boolean): Record<Pane, PaneBounds> {
  const { sidebar: s, drawer: d } = PANE_LIMITS
  const room = viewport - MIDDLE_MIN - (drawerBeside ? DRAWER_GUTTER : 0)
  const sidebar = clamp(stored.sidebar, s.min, Math.min(s.max, room - (drawerBeside ? d.min : 0)))
  const drawer = clamp(stored.drawer, d.min, Math.min(d.max, room - sidebar))
  return {
    sidebar: { value: sidebar, min: s.min, max: clamp(room - (drawerBeside ? drawer : 0), s.min, s.max) },
    drawer: { value: drawer, min: d.min, max: clamp(room - sidebar, d.min, d.max) },
  }
}

function storage(): Storage | undefined {
  try {
    return window.localStorage
  } catch {
    return undefined
  }
}

const subscribeResize = (onChange: () => void) => {
  window.addEventListener('resize', onChange)
  return () => window.removeEventListener('resize', onChange)
}

const VARS: Record<Pane, string> = { sidebar: '--sidebar-width', drawer: '--drawer-width' }

/**
 * The side panes' widths, set as the width tokens on the app's root element. Outside the side-by-side
 * layout the tokens are left alone, so the narrow layout is unchanged.
 */
export function usePaneWidths(sidebarBeside: boolean, drawerBeside: boolean) {
  const rootRef = useRef<HTMLDivElement>(null)
  const [stored, setStored] = useState(() => readPaneWidths(storage()))
  // A string, so a window resize re-renders only when a width or a limit actually changes.
  const key = useSyncExternalStore(subscribeResize, () => JSON.stringify(paneLayout(stored, window.innerWidth, drawerBeside)))
  const layout = JSON.parse(key) as Record<Pane, PaneBounds>
  const sidebar = sidebarBeside ? layout.sidebar.value : null
  const drawer = drawerBeside ? layout.drawer.value : null

  useLayoutEffect(() => {
    const style = rootRef.current?.style
    if (!style) return
    for (const [pane, width] of [['sidebar', sidebar], ['drawer', drawer]] as const) {
      if (width == null) style.removeProperty(VARS[pane])
      else style.setProperty(VARS[pane], `${width}px`)
    }
  }, [sidebar, drawer])

  // While dragging: the token only, so nothing re-renders until the pointer is let go.
  const preview = useCallback((pane: Pane, width: number) => {
    rootRef.current?.style.setProperty(VARS[pane], `${width}px`)
  }, [])

  const commit = useCallback((pane: Pane, width: number) => {
    setStored((current) => {
      if (current[pane] === width) return current
      const next = { ...current, [pane]: width }
      writePaneWidths(storage(), next)
      return next
    })
  }, [])

  return { rootRef, layout, preview, commit }
}
