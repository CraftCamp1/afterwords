import { useEffect, useState } from 'react'

export const FLASH_MS = 1500

/** A short "Saved" after each save; a new save starts the time again. */
export function useSavedFlash() {
  const [count, setCount] = useState(0)
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    if (!visible) return
    const timer = window.setTimeout(() => setVisible(false), FLASH_MS)
    return () => window.clearTimeout(timer)
  }, [visible, count])
  return {
    visible,
    show: () => {
      setVisible(true)
      setCount((c) => c + 1)
    },
  }
}
