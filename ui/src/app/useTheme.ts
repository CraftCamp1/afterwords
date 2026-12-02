import { useEffect, useState } from 'react'
import { readThemePreference, resolveTheme, writeThemePreference, type ThemePreference } from '../lib/theme'

const query = () => window.matchMedia('(prefers-color-scheme: dark)')

function storage(): Storage | undefined {
  try {
    return window.localStorage
  } catch {
    return undefined
  }
}

export function useTheme() {
  const [preference, setPreference] = useState<ThemePreference>(() => readThemePreference(storage()))
  const [systemDark, setSystemDark] = useState(() => query().matches)

  useEffect(() => {
    const media = query()
    const onChange = () => setSystemDark(media.matches)
    media.addEventListener('change', onChange)
    return () => media.removeEventListener('change', onChange)
  }, [])

  useEffect(() => {
    const root = document.documentElement
    if (preference === 'system') root.removeAttribute('data-theme')
    else root.setAttribute('data-theme', preference)
  }, [preference])

  const choose = (value: ThemePreference) => {
    writeThemePreference(storage(), value)
    setPreference(value)
  }

  return { preference, theme: resolveTheme(preference, systemDark), choose }
}
