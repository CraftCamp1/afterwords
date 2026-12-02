import { useEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react'
import { Icon } from '../../components/Icon'
import { MAX_QUERY_CHARS, SEARCH_DEBOUNCE_MS } from '../../lib/search'
import controls from '../../styles/controls.module.css'
import { cx } from '../../lib/cx'
import { focusFirstResult, SEARCH_INPUT_ID } from './searchFocus'
import styles from './Sidebar.module.css'

interface Props {
  /** The query in the route. */
  query: string
  onSearch: (query: string) => void
}

function typingIn(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))
}

function cancel(timer: RefObject<number | undefined>) {
  window.clearTimeout(timer.current)
  timer.current = undefined
}

/** Sends the query a moment after typing stops; Enter sends it at once. */
export function SearchBox({ query, onSearch }: Props) {
  const inputRef = useRef<HTMLInputElement>(null)
  const timer = useRef<number | undefined>(undefined)
  const [draft, setDraft] = useState(query)
  const [sent, setSent] = useState(query)
  const [seen, setSeen] = useState(query)
  const [dropped, setDropped] = useState(false)

  // The route's query changed, and not because of what was typed here (back, forward, a link), or a
  // pending search was dropped: show the route's query.
  if (query !== seen || dropped) {
    setSeen(query)
    setDropped(false)
    if (query !== sent || dropped) {
      setSent(query)
      setDraft(query)
    }
  }

  const send = (value: string) => {
    cancel(timer)
    const next = value.trim() ? value : ''
    setSent(next)
    onSearch(next)
  }

  useEffect(() => () => cancel(timer), [])

  // Opening a hit, Back or Forward while a search waits: drop it, or it would undo that navigation.
  useEffect(() => {
    const onRoute = () => {
      if (timer.current === undefined) return
      cancel(timer)
      setDropped(true)
    }
    window.addEventListener('hashchange', onRoute)
    return () => window.removeEventListener('hashchange', onRoute)
  }, [])

  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      const own = event.target === inputRef.current
      const ctrlK = (event.key === 'k' || event.key === 'K') && (event.ctrlKey || event.metaKey) && !event.altKey
      const slash = event.key === '/' && !event.ctrlKey && !event.metaKey
      // Neither shortcut takes focus from another field, such as the notes editor.
      if (!(ctrlK || slash) || (typingIn(event.target) && !(ctrlK && own))) return
      event.preventDefault()
      inputRef.current?.focus()
      inputRef.current?.select()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault()
      send(draft)
    } else if (event.key === 'Escape' && draft) {
      event.preventDefault()
      setDraft('')
      send('')
    } else if (event.key === 'ArrowDown' && focusFirstResult()) {
      event.preventDefault()
    }
  }

  return (
    <div className={styles.search} role="search">
      <label htmlFor={SEARCH_INPUT_ID} className="visually-hidden">
        Search meetings
      </label>
      <span className={styles.searchIcon} aria-hidden="true">
        <Icon name="search" size={14} />
      </span>
      <input
        ref={inputRef}
        id={SEARCH_INPUT_ID}
        type="search"
        className={cx(controls.input, styles.searchInput)}
        placeholder="Search"
        autoComplete="off"
        spellCheck={false}
        maxLength={MAX_QUERY_CHARS}
        aria-keyshortcuts="Control+K /"
        value={draft}
        onChange={(e) => {
          const value = e.target.value
          setDraft(value)
          cancel(timer)
          timer.current = window.setTimeout(() => send(value), SEARCH_DEBOUNCE_MS)
        }}
        onKeyDown={onKeyDown}
      />
      {!draft && (
        <kbd className={styles.searchKey} aria-hidden="true">
          Ctrl K
        </kbd>
      )}
    </div>
  )
}
