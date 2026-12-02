import type { Settings, SettingsPatch } from '../api/types'

export type SettingsKey = keyof SettingsPatch

/** Only the fields in `keys` whose draft differs from the saved value: the PATCH body. */
export function settingsDiff(saved: Settings, draft: Partial<Settings>, keys: readonly SettingsKey[]): SettingsPatch {
  const patch: Record<string, unknown> = {}
  for (const key of keys) {
    if (!(key in draft)) continue
    const value = draft[key]
    if (value === undefined) continue
    if (JSON.stringify(value) !== JSON.stringify(saved[key])) patch[key] = typeof value === 'string' ? value.trim() : value
  }
  return patch
}

/** One word per line (commas also split), trimmed, without empty lines or repeats. */
export function parseWordList(text: string): string[] {
  const seen = new Set<string>()
  const words: string[] = []
  for (const raw of text.split(/[\n,]/)) {
    const word = raw.trim()
    if (!word || seen.has(word.toLowerCase())) continue
    seen.add(word.toLowerCase())
    words.push(word)
  }
  return words
}
