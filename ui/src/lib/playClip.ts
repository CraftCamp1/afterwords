let context: AudioContext | null = null
let playing: { source: AudioBufferSourceNode; done: () => void } | null = null

/**
 * Plays a WAV file given as base64, in place of any clip still playing. Decoded here, so no media
 * address is needed. Settles when the clip ends or is stopped.
 */
export async function playWav(base64: string): Promise<void> {
  context ??= new AudioContext()
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))
  const buffer = await context.decodeAudioData(bytes.buffer)
  stopClip()
  const source = context.createBufferSource()
  source.buffer = buffer
  source.connect(context.destination)
  await new Promise<void>((resolve) => {
    const clip = { source, done: resolve }
    source.onended = () => {
      if (playing === clip) playing = null
      resolve()
    }
    playing = clip
    source.start()
  })
}

export function stopClip() {
  const clip = playing
  playing = null
  clip?.source.stop()
  clip?.done()
}
