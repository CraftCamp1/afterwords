import { useEffect, useState } from 'react'
import type { Job } from '../../api/types'
import { nextPace, timeLeftText, type Pace } from '../../lib/timeLeft'

/** The time left of the transcription of the meeting on the page, seen from when the page showed it. */
export function useTimeLeft(job: Job | undefined): string | null {
  const [seen, setSeen] = useState<{ pace: Pace | null; now: number }>({ pace: null, now: 0 })
  useEffect(() => {
    // Every state answer is a new job object, about once a second.
    const look = window.setTimeout(() => {
      const now = Date.now()
      setSeen((last) => ({ pace: nextPace(last.pace, job, now), now }))
    })
    return () => window.clearTimeout(look)
  }, [job])
  return job ? timeLeftText(seen.pace, seen.now) : null
}
