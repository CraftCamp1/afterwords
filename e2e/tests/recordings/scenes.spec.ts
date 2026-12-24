import { expect, recordScene, test } from './record.ts'

/** How much of what was said may be missing, or be written where nobody said it. The app does about 3 % each. */
const WORDS = 0.12
/** How many of the lines have to carry the name of the one who said them. The app gets 8 to 10 of 10. */
const PEOPLE = 0.7
/** Text while recording: the least share of all words, and the most that 9 of 10 of them may be behind. */
const LIVE_SHOWN = 0.2
const LIVE_BEHIND_S = 60

for (const name of ['call', 'quiet-microphone', 'one-room', 'norwegian'])
  test(name, async ({ app, sound }) => {
    const { mic, system, people, live } = await recordScene(app, sound, name)
    for (const [track, { lost, added, missing, twice }] of Object.entries({ mic, system })) {
      expect.soft(lost, `lost on ${track}`).toBeLessThan(WORDS)
      expect.soft(added, `added on ${track}`).toBeLessThan(WORDS)
      expect.soft(missing, `lines missing on ${track}`).toEqual([])
      expect.soft(twice, `lines written twice on ${track}`).toEqual([])
    }
    expect.soft(people.right, 'lines with the right name').toBeGreaterThan(PEOPLE)
    // Half a minute of speech in Norwegian is over before the first text comes.
    if (name === 'norwegian') return
    expect.soft(live.shown, 'share of the words that stood there before the end').toBeGreaterThan(LIVE_SHOWN)
    expect.soft(live.most, 'seconds until nine of ten of them stood there').toBeLessThan(LIVE_BEHIND_S)
  })

for (const name of ['mostly-listening', 'loudspeakers', 'both-at-once'])
  test(name, async ({ app, sound }) => {
    const { mic, system } = await recordScene(app, sound, name)
    for (const [track, { lost, missing }] of Object.entries({ mic, system })) {
      expect.soft(lost, `lost on ${track}`).toBeLessThan(WORDS)
      expect.soft(missing, `lines missing on ${track}`).toEqual([])
    }
    expect.soft(system.added, 'added on system').toBeLessThan(WORDS)
    expect.soft(system.twice, 'lines written twice on system').toEqual([])
    // A fault of the app: what the others say is also written as "me" (#155). The change that repairs it moves
    // these scenes up to the others.
    expect.soft(mic.added, '#155 looks repaired for this scene: move it up to the others').toBeGreaterThan(WORDS)
  })
