import { getCurrentWindow } from '@tauri-apps/api/window'
import { useEffect, useState } from 'react'
import { APP_NAME } from '../lib/appName'
import styles from './TitleBar.module.css'

/** The desktop window's own top bar: the window has no Windows title bar, so this one moves and closes it. */
export function TitleBar() {
  const [maximized, setMaximized] = useState(false)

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
      <svg className={styles.mark} viewBox="0 0 32 32" aria-hidden="true">
        <g className={styles.sound}>
          <rect x="5" y="13" width="2" height="6" rx="1" />
          <rect x="9" y="10" width="2" height="12" rx="1" />
          <rect x="13" y="7" width="2" height="18" rx="1" />
          <rect x="17" y="11" width="2" height="10" rx="1" />
        </g>
        <g fill="currentColor">
          <rect x="21" y="11" width="7" height="2" rx="1" />
          <rect x="21" y="15" width="7" height="2" rx="1" opacity=".75" />
          <rect x="21" y="19" width="5" height="2" rx="1" opacity=".5" />
        </g>
      </svg>
      <span className={styles.name}>{APP_NAME}</span>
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
