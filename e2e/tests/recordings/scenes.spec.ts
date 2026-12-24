import type { Track } from '../../rig/judge.ts'
import { expect, recordScene, test } from './record.ts'

/** How much of what was said may be missing, or be written where nobody said it. The app does up to 4 % each. */
const WORDS = 0.12
/** How many of the lines have to carry the name of the one who said them. The app gets nearly all. */
const PEOPLE = 0.85
/** The most seconds that a line may stand before or after its time. */
const TIME_S = 4
/** Text while recording: the least share of what was said on a track, and the most that 9 of 10 words may be behind. */
const LIVE_SHOWN = 0.3
const LIVE_BEHIND_S = 60

const BOTH: Track[] = ['mic', 'system']
interface Expected {
  /** The tracks that have text while the meeting still goes on, unless the computer is too slow for it. */
  live: Track[]
  /** The microphone hears the others too, and the app writes them there as "me": a fault (#155). */
  echo?: true
}
const SCENES: Record<string, Expected> = {
  call: { live: BOTH },
  // The app waits two minutes before it decides how much louder a quiet microphone has to be.
  'quiet-microphone': { live: ['system'] },
  'one-room': { live: BOTH },
  // Half a minute of speech is over before the first text comes.
  norwegian: { live: [] },
  'mostly-listening': { live: ['system'], echo: true },
  loudspeakers: { live: BOTH, echo: true },
  'both-at-once': { live: BOTH, echo: true },
}

for (const [name, { live: tracks, echo }] of Object.entries(SCENES))
  test(name, async ({ app, sound }) => {
    const { people, live, liveState, slow, wrongBy, ...heard } = await recordScene(app, sound, name)
    for (const track of BOTH) {
      const { lost, added, missing, twice } = heard[track]
      expect.soft(lost, `lost on ${track}`).toBeLessThan(WORDS)
      expect.soft(missing, `lines missing on ${track}`).toEqual([])
      if (echo && track === 'mic') {
        expect.soft(added, '#155 looks repaired for this scene: take its "echo" away').toBeGreaterThan(WORDS)
        continue
      }
      expect.soft(added, `added on ${track}`).toBeLessThan(WORDS)
      expect.soft(twice, `lines written twice on ${track}`).toEqual([])
    }
    expect.soft(people.right, 'lines with the right name').toBeGreaterThan(PEOPLE)
    expect.soft(people.own.me, 'the name of the person at the microphone').toBe('me')
    expect.soft(wrongBy, 'seconds that a line stands wrong').toBeLessThan(TIME_S)
    // The app only gives up on live text in meetings this short when something breaks.
    expect.soft(['starting', 'on'], 'live text').toContain(liveState)
    if (slow) return
    for (const track of tracks) expect.soft(live[track], `live text on ${track}`).toBeGreaterThan(LIVE_SHOWN)
    if (tracks.length) expect.soft(live.most, 'seconds until nine of ten of the live words stood there').toBeLessThan(LIVE_BEHIND_S)
  })
