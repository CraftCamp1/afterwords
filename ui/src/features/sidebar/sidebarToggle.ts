import { createContext } from 'react'

/** The narrow-window sidebar: whether it is shown as an overlay, and how to show it. */
export const SidebarToggleContext = createContext<{ open: boolean; show: () => void }>({
  open: false,
  show: () => undefined,
})

export const SIDEBAR_ID = 'sidebar'
