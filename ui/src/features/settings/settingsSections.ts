import { ENGINES_SECTION_ID } from '../../app/openSettings'

// The sections in the order of the page, under the names of their headings.
export const SETTINGS_GROUPS: { title: string; items: { id: string; label: string }[] }[] = [
  {
    title: 'Summaries',
    items: [
      { id: ENGINES_SECTION_ID, label: 'Engines' },
      { id: 'templates', label: 'Templates' },
    ],
  },
  {
    title: 'Sound and speech',
    items: [
      { id: 'recording', label: 'Recording' },
      { id: 'transcription', label: 'Transcription' },
      { id: 'speakers', label: 'Speaker labels' },
      { id: 'words', label: 'Word list' },
    ],
  },
  {
    title: 'Organising',
    items: [
      { id: 'spaces', label: 'Spaces' },
      { id: 'tags', label: 'Tags' },
      { id: 'code', label: 'Code' },
    ],
  },
  {
    title: 'Storage',
    items: [
      { id: 'retention', label: 'Audio retention' },
      { id: 'old-meetings', label: 'Old meetings' },
      { id: 'backup', label: 'Backup' },
    ],
  },
  { title: 'Sharing', items: [{ id: 'export', label: 'Export' }] },
  { title: 'App', items: [{ id: 'appearance', label: 'Appearance' }] },
]

export const SETTINGS_SECTION_IDS = SETTINGS_GROUPS.flatMap((group) => group.items.map((item) => item.id))
/** The element that scrolls the sections. */
export const SETTINGS_SCROLL_ID = 'settings-scroll'

/** Scrolls a section to the top and puts focus on its heading. */
export function showSettingsSection(id: string) {
  document.getElementById(id)?.scrollIntoView({ block: 'start' })
  document.getElementById(`${id}-title`)?.focus({ preventScroll: true })
}
