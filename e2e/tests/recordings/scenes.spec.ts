import { expect, recordScene, test } from './record.ts'

/** How much of what was said may be missing, or be written where nobody said it. The app does about 3 % each. */
const WORDS = 0.12
/** How many of the lines have to carry the name of the one who said them. The app gets 9 of 10 or more. */
const PEOPLE = 0.8

for (const name of ['call', 'quiet-microphone', 'one-room', 'norwegian'])
  test(name, async ({ app, sound }) => {
    const { mic, system, people, live } = await recordScene(app, sound, name)
    for (const [track, { lost, added }] of Object.entries({ mic, system })) {
      expect.soft(lost, `lost on ${track}`).toBeLessThan(WORDS)
      expect.soft(added, `added on ${track}`).toBeLessThan(WORDS)
    }
    expect.soft(people.right, 'lines with the right name').toBeGreaterThan(PEOPLE)
    expect.soft(live.shown, 'something was written while recording').toBeGreaterThan(0)
  })

for (const name of ['mostly-listening', 'loudspeakers', 'both-at-once'])
  test(name, async ({ app, sound }) => {
    const { mic, system } = await recordScene(app, sound, name)
    for (const [track, { lost }] of Object.entries({ mic, system })) expect.soft(lost, `lost on ${track}`).toBeLessThan(WORDS)
    expect.soft(system.added, 'added on system').toBeLessThan(WORDS)
    // A fault of the app: what the others say is also written as "me" (#155). The change that repairs it moves
    // these scenes up to the others.
    expect.soft(mic.added, '#155 looks repaired for this scene: move it up to the others').toBeGreaterThan(WORDS)
  })
