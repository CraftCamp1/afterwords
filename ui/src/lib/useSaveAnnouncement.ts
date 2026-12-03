import { useState } from 'react'
import type { SaveStatus } from './autosave'

/** Only a failure, and the first save after one, are read out; not every pause in typing. */
export function useSaveAnnouncement(status: SaveStatus, what = 'Notes'): string {
  const [previous, setPrevious] = useState(status)
  const [failed, setFailed] = useState(false)
  const [message, setMessage] = useState('')
  if (status !== previous) {
    setPrevious(status)
    if (status === 'failed' && !failed) {
      setFailed(true)
      setMessage(`${what} not saved. Trying again.`)
    } else if (status === 'saved' && failed) {
      setFailed(false)
      setMessage(`${what} saved.`)
    }
  }
  return message
}
