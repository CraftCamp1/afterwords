import { useEffect, useRef } from 'react'

export const TYPING_SAVE_MS = 800

/** Saves after a pause in typing, at once on flush, and when the page closes with a save still waiting. */
export function useTypingSave(save: () => void) {
  const timer = useRef<number | undefined>(undefined)
  const saveRef = useRef(save)
  useEffect(() => {
    saveRef.current = save
  })
  useEffect(
    () => () => {
      if (timer.current === undefined) return
      window.clearTimeout(timer.current)
      saveRef.current()
    },
    [],
  )
  const flush = () => {
    window.clearTimeout(timer.current)
    timer.current = undefined
    saveRef.current()
  }
  return {
    cancel: () => {
      window.clearTimeout(timer.current)
      timer.current = undefined
    },
    schedule: () => {
      window.clearTimeout(timer.current)
      timer.current = window.setTimeout(flush, TYPING_SAVE_MS)
    },
    flush,
  }
}
