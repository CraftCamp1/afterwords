import { useEffect, useState } from 'react'

/** Now, renewed just after midnight so "Today" and "Yesterday" move on with the clock. */
export function useToday(): Date {
  const [today, setToday] = useState(() => new Date())
  useEffect(() => {
    const midnight = new Date(today)
    midnight.setHours(24, 0, 0, 0)
    const timer = window.setTimeout(() => setToday(new Date()), midnight.getTime() - Date.now() + 1000)
    return () => window.clearTimeout(timer)
  }, [today])
  return today
}
