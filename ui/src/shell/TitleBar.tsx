import { getCurrentWindow } from '@tauri-apps/api/window'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { Icon } from '../components/Icon'
import { LogoMark } from '../components/LogoMark'
import { publishBarSlot, readBarToggle, subscribeBarToggle, TITLEBAR_SIDEBAR_ID } from '../features/sidebar/sidebarToggle'
import { APP_NAME } from '../lib/appName'
import styles from './TitleBar.module.css'

/** The desktop window's own top bar: the window has no Windows title bar, so this one moves and closes it. */
export function TitleBar() {
  const [maximized, setMaximized] = useState(false)
  const menu = useSyncExternalStore(subscribeBarToggle, readBarToggle)

  useEffect(() => {
    const win = getCurrentWindow()
    let active = true
    const read = () =>
      void win.isMaximized().then(
        (value) => {
          if (active) setMaximized(value)
        },
        () => undefined,
      )
    read()
    const stop = win.onResized(read)
    return () => {
      active = false
      void stop.then((unlisten) => unlisten())
    }
  }, [])

  const act = (action: 'minimize' | 'toggleMaximize' | 'close') => () => {
    getCurrentWindow()[action]().catch(() => undefined)
  }

  return (
    <header className={styles.bar} data-tauri-drag-region>
      <LogoMark className={styles.mark} />
      <span className={styles.name}>{APP_NAME}</span>
      {menu && (
        <button
          id={TITLEBAR_SIDEBAR_ID}
          type="button"
          className={styles.menu}
          aria-label={menu.shown ? 'Hide the side menu' : 'Show the side menu'}
          title={menu.shown ? 'Hide the side menu' : 'Show the side menu'}
          aria-expanded={menu.shown}
          onClick={menu.toggle}
        >
          <Icon name="sidebar" size={17} />
        </button>
      )}
      <div ref={publishBarSlot} className={styles.slot} />
      <div className={styles.controls}>
        <button type="button" className={styles.control} aria-label="Minimize" onClick={act('minimize')}>
          <svg viewBox="0 0 12 12" aria-hidden="true">
            <path d="M2 6h8" />
          </svg>
        </button>
        <button type="button" className={styles.control} aria-label={maximized ? 'Restore' : 'Maximize'} onClick={act('toggleMaximize')}>
          <svg viewBox="0 0 12 12" aria-hidden="true">
            {maximized ? <path d="M4 4V2.5h5.5V8H8M2.5 4H8v5.5H2.5z" /> : <rect x="2.5" y="2.5" width="7" height="7" rx="1" />}
          </svg>
        </button>
        <button type="button" className={`${styles.control} ${styles.close}`} aria-label="Close" onClick={act('close')}>
          <svg viewBox="0 0 12 12" aria-hidden="true">
            <path d="m2.5 2.5 7 7m0-7-7 7" />
          </svg>
        </button>
      </div>
    </header>
  )
}
