import type { Job } from '../api/types'
import { nextPace, timeLeftText, type Pace } from './timeLeft'

const job = (progress: number, partial: Partial<Job> = {}) =>
  ({ id: 1, step: 'transcribe', state: 'running', activity: null, progress, ...partial }) as Job

const seen = (...looks: [seconds: number, job: Job | undefined][]) =>
  looks.reduce<Pace | null>((pace, [s, j]) => nextPace(pace, j, s * 1000), null)

describe('time left of a transcription', () => {
  it('is told from the pace once enough was done', () => {
    expect(timeLeftText(seen([0, job(0.02)], [10, job(0.04)]), 10_000)).toBeNull()
    // 10 % in 60 s, 80 % to go.
    const pace = seen([0, job(0.1)], [30, job(0.15)], [60, job(0.2)])
    expect(timeLeftText(pace, 60_000)).toBe('about 8 min left')
    expect(timeLeftText(pace, 60_000 + 6 * 60_000)).toBe('about 2 min left')
    expect(timeLeftText(pace, 60_000 + 60 * 60_000)).toBe('about a minute left')
  })

  it('says hours when it takes that long', () => {
    expect(timeLeftText(seen([0, job(0.05)], [600, job(0.1)]), 600_000)).toBe('about 3 h 00 min left')
  })

  it('starts over for another job, a restart, and outside transcribing', () => {
    const pace = seen([0, job(0.1)], [60, job(0.2)])
    expect(nextPace(pace, job(0.3, { id: 2 }), 70_000)?.from.at).toBe(70_000)
    expect(nextPace(pace, job(0.05), 70_000)?.from.at).toBe(70_000)
    expect(nextPace(pace, job(0.3, { step: 'label' }), 70_000)).toBeNull()
    expect(nextPace(pace, job(0.3, { activity: 'downloading_speech_model' }), 70_000)).toBeNull()
    expect(nextPace(pace, undefined, 70_000)).toBeNull()
  })
})
