import { createContext } from 'react'

/** Opens Settings, scrolled to a section by its id, from anywhere in the app. */
export const OpenSettingsContext = createContext<(section?: string) => void>(() => undefined)

export const ENGINES_SECTION_ID = 'engines'
