import { useEffect, useRef, useState, type RefObject } from 'react'
import { ENGINES_SECTION_ID } from '../../app/openSettings'
import { cx } from '../../lib/cx'
import styles from './SettingsPage.module.css'

// The sections in the order of the page, under the names of their headings.
const GROUPS: { title: string; items: { id: string; label: string }[] }[] = [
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

const IDS = GROUPS.flatMap((group) => group.items.map((item) => item.id))
// A section counts as the one being read once its top is this close to the top of the page.
const READING_LINE = 96

interface Props {
  /** The element that scrolls the sections. */
  scroller: RefObject<HTMLElement | null>
  /** Sections the page leaves out. */
  absent: readonly string[]
}

/** The settings' own menu: jumps to a section, and marks the one being read. */
export function SettingsNav({ scroller, absent }: Props) {
  const [current, setCurrent] = useState(IDS[0])
  const jumpedTo = useRef<string | null>(null)

  useEffect(() => {
    const page = scroller.current
    if (!page) return
    const onScroll = () => {
      const top = page.getBoundingClientRect().top
      let reading = IDS[0]
      for (const id of IDS) {
        const section = document.getElementById(id)
        if (section && section.getBoundingClientRect().top - top <= READING_LINE) reading = id
      }
      // The last sections are too short to reach the line; at the bottom, keep the one just opened from the menu.
      if (page.scrollTop > 0 && page.scrollHeight - page.scrollTop - page.clientHeight < 2) {
        reading = jumpedTo.current ?? IDS.at(-1)
      } else {
        jumpedTo.current = null
      }
      setCurrent(reading)
    }
    page.addEventListener('scroll', onScroll, { passive: true })
    return () => page.removeEventListener('scroll', onScroll)
  }, [scroller])

  const open = (id: string) => {
    jumpedTo.current = id
    document.getElementById(id)?.scrollIntoView({ block: 'start' })
    document.getElementById(`${id}-title`)?.focus({ preventScroll: true })
    setCurrent(id)
  }

  return (
    <nav className={styles.nav} aria-label="Settings sections">
      {GROUPS.map((group, index) => (
        <div key={group.title} className={styles.navGroup} role="group" aria-labelledby={`settings-menu-${index}`}>
          <p id={`settings-menu-${index}`} className={styles.navTitle}>
            {group.title}
          </p>
          {group.items
            .filter((item) => !absent.includes(item.id))
            .map((item) => (
              <button
                key={item.id}
                type="button"
                className={cx(styles.navItem, current === item.id && styles.navItemOn, 'press')}
                aria-current={current === item.id ? 'location' : undefined}
                onClick={() => open(item.id)}
              >
                {item.label}
              </button>
            ))}
        </div>
      ))}
    </nav>
  )
}
