import type { App } from '../../rig/app.ts'
import { judgeTrack, type Said } from '../../rig/judge.ts'
import { expect, finished, mix, startRecording, stopRecording, test, written } from './record.ts'

const wait = (seconds: number) => new Promise((resolve) => setTimeout(resolve, seconds * 1000))

/** The part of the lines that was wholly said between two moments of the scene. */
const between = (said: Said[], from: number, to: number) => said.filter((line) => line.start >= from && line.end <= to)

/** Of what was said in these lines, the share that is missing from the transcript, on both tracks. */
async function lost(app: App, id: number, said: Said[]) {
  const lines = await written(app, id)
  console.log(lines.map((line) => `  ${line.start.toFixed(0).padStart(4)} s ${line.track.padEnd(6)} ${line.text}`).join('\n'))
  const [mic, system] = [judgeTrack('mic', said, lines), judgeTrack('system', said, lines)]
  return { mic: mic.lost, system: system.lost }
}

test('what is said during a pause is not written, and the rest is', async ({ app, sound }) => {
  const { said, ...scene } = mix(app, 'call')
  const id = await startRecording(app)
  const playing = await sound.play(scene.mic, scene.system)
  await wait(said[3]!.end)
  await app.page.getByRole('button', { name: 'Pause recording' }).click()
  await wait(said[7]!.end - said[3]!.end)
  await app.page.getByRole('button', { name: 'Resume recording' }).click()
  await wait(said[10]!.end - said[7]!.end)
  await stopRecording(app)
  playing.stop()
  await finished(app, id)
  const heard = await lost(app, id, [...said.slice(0, 4), ...said.slice(8, 11)])
  expect(heard.mic).toBeLessThan(0.15)
  expect(heard.system).toBeLessThan(0.15)
  const paused = await lost(app, id, said.slice(4, 7))
  expect(paused.mic).toBeGreaterThan(0.7)
  expect(paused.system).toBeGreaterThan(0.7)
})

test('a second recording can start right after the first, and both are written', async ({ app, sound }) => {
  const { said, ...scene } = mix(app, 'call')
  const ids: number[] = []
  for (let turn = 0; turn < 2; turn++) {
    ids.push(await startRecording(app))
    const playing = await sound.play(scene.mic, scene.system)
    await wait(said[3]!.end + 0.5)
    await stopRecording(app)
    playing.stop()
  }
  expect(ids[0]).not.toBe(ids[1])
  for (const id of ids) {
    await finished(app, id)
    const heard = await lost(app, id, said.slice(0, 4))
    expect(heard.mic).toBeLessThan(0.15)
    expect(heard.system).toBeLessThan(0.15)
  }
})

test('a recording of two seconds ends well', async ({ app }) => {
  const id = await startRecording(app)
  await wait(2)
  await stopRecording(app)
  await finished(app, id)
})

test('when the headset is unplugged, the recording goes on with the other microphone', async ({ app, sound }) => {
  test.skip(process.platform === 'win32', 'the machines on GitHub have only one microphone')
  const { said, ...scene } = mix(app, 'call')
  const id = await startRecording(app)
  const playing = await sound.play(scene.mic, scene.system)
  await wait(said[5]!.end)
  sound.unplug()
  await wait(said[13]!.end - said[5]!.end + 0.5)
  await stopRecording(app)
  await playing.over
  await finished(app, id)
  expect((await lost(app, id, said.slice(0, 6))).mic).toBeLessThan(0.15)
  // The change itself may cost a line.
  expect((await lost(app, id, between(said, said[7]!.start, said[13]!.end + 1))).mic).toBeLessThan(0.25)
  expect((await lost(app, id, said)).system).toBeLessThan(0.15)
})

test('when the PC loses its power, the recording so far is still there', async ({ app, sound }) => {
  const { said, ...scene } = mix(app, 'call')
  const id = await startRecording(app)
  const playing = await sound.play(scene.mic, scene.system)
  await wait(said[7]!.end + 1)
  await app.crash()
  playing.stop()
  await finished(app, id)
  // The last seconds may not have reached the disk.
  const heard = await lost(app, id, said.slice(0, 6))
  expect(heard.mic).toBeLessThan(0.15)
  expect(heard.system).toBeLessThan(0.15)
})
