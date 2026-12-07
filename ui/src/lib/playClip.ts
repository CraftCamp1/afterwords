let context: AudioContext | null = null
let playing: AudioBufferSourceNode | null = null

/** Plays a WAV file given as base64, in place of any clip still playing. Decoded here, so no media address is needed. */
export async function playWav(base64: string): Promise<void> {
  context ??= new AudioContext()
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))
  const buffer = await context.decodeAudioData(bytes.buffer)
  playing?.stop()
  const source = context.createBufferSource()
  source.buffer = buffer
  source.connect(context.destination)
  source.start()
  playing = source
}
