import { createContext } from 'react'

/**
 * The side menu when it is not beside the page: an overlay in a narrow window, or folded away. `away`
 * is null while it is beside the page, where no button is needed to show it.
 */
export const SidebarToggleContext = createContext<{ open: boolean; away: 'overlay' | 'folded' | null; show: () => void }>({
  open: false,
  away: null,
  show: () => undefined,
})

export const SIDEBAR_ID = 'sidebar'
export const SIDEBAR_SHOW_ID = 'sidebar-show'
export const SIDEBAR_FOLD_ID = 'sidebar-fold'
export const SIDEBAR_FOLDED_KEY = 'meetingnotes.sidebarFolded'

/** Below this width the sidebar is an overlay behind a button. */
export const SIDEBAR_OVERLAY_QUERY = '(max-width: 819px)'
