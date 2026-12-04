import { useEffect, useRef, useState } from 'react'
import { cx } from '../../lib/cx'
import styles from './SettingsNav.module.css'
import { SETTINGS_GROUPS, SETTINGS_SCROLL_ID, SETTINGS_SECTION_IDS as IDS, showSettingsSection } from './settingsSections'

// A section counts as the one being read once its top is this close to the top of the page.
const READING_LINE = 96

interface Props {
  /** In the side menu, or beside the sections while the side menu is folded away. */
  place: 'side' | 'page'
  /** Sections the page leaves out. */
  absent: readonly string[]
  /** Shows the section instead of the menu: in the overlay, while the page is still inert. */
  onJump?: (id: string) => void
}

/** The settings' own menu: jumps to a section, and marks the one being read. */
export function SettingsNav({ place, absent, onJump }: Props) {
  const [current, setCurrent] = useState(IDS[0])
  const jumpedTo = useRef<string | null>(null)

  useEffect(() => {
    const page = document.getElementById(SETTINGS_SCROLL_ID)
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
    // Mounted beside a page that is already scrolled: after the side menu is folded or shown.
    if (page.scrollTop > 0) onScroll()
    page.addEventListener('scroll', onScroll, { passive: true })
    return () => page.removeEventListener('scroll', onScroll)
  }, [])

  const open = (id: string) => {
    jumpedTo.current = id
    if (onJump) onJump(id)
    else showSettingsSection(id)
    setCurrent(id)
  }

  return (
    <nav className={cx(styles.nav, styles[place])} aria-label="Settings sections">
      {SETTINGS_GROUPS.map((group, index) => (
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
