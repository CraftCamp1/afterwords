import type { SetupStatus } from '../api/types'

/** Said only while the speech model is not on this PC yet. An older service does not say. */
export function speechDownloadNote(setup: SetupStatus | undefined): string | null {
  const model = setup?.speech_model
  if (!model || model.present) return null
  const where = model.download_bytes
    ? `about ${Math.max(1, Math.round(model.download_bytes / 1_000_000))} MB, from Hugging Face`
    : 'from Hugging Face'
  return `To write down what is said, AfterWords needs a speech model (${where}). It is downloaded once, and the audio stays on this PC.`
}

/** The speech model's size while it is still to be downloaded, for the bytes shown during the download. */
export function speechModelBytes(setup: SetupStatus | undefined): number | null {
  const model = setup?.speech_model
  return model && !model.present ? model.download_bytes : null
}
