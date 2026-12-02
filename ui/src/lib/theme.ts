export type ThemePreference = 'system' | 'light' | 'dark'
export type Theme = 'light' | 'dark'

const KEY = 'meetingnotes.theme'

export function resolveTheme(preference: ThemePreference, systemDark: boolean): Theme {
  if (preference === 'system') return systemDark ? 'dark' : 'light'
  return preference
}

export function readThemePreference(storage: Pick<Storage, 'getItem'> | undefined): ThemePreference {
  try {
    const value = storage?.getItem(KEY)
    return value === 'light' || value === 'dark' ? value : 'system'
  } catch {
    return 'system'
  }
}

export function writeThemePreference(storage: Pick<Storage, 'setItem' | 'removeItem'> | undefined, value: ThemePreference) {
  try {
    if (value === 'system') storage?.removeItem(KEY)
    else storage?.setItem(KEY, value)
  } catch {
    // Storage can be unavailable; the choice then lasts for this session only.
  }
}

export function nextThemePreference(current: ThemePreference): ThemePreference {
  return current === 'system' ? 'light' : current === 'light' ? 'dark' : 'system'
}
