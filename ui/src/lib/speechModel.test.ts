import type { SetupStatus } from '../api/types'
import { speechDownloadNote, speechModelBytes } from './speechModel'

const setup = (speech_model?: SetupStatus['speech_model']): SetupStatus =>
  ({ setup_done: true, default_engine: 'claude_api', any_ready: true, engines: [], speech_model }) as SetupStatus

describe('speechDownloadNote', () => {
  it('names the size before the first download', () => {
    expect(speechDownloadNote(setup({ present: false, download_bytes: 828_096_445, downloading: false }))).toBe(
      'To write down what is said, AfterWords needs a speech model (about 828 MB, from Hugging Face). It is downloaded once, and the audio stays on this PC.',
    )
  })

  it('leaves the size out when the service does not know it', () => {
    expect(speechDownloadNote(setup({ present: false, download_bytes: null, downloading: false }))).toBe(
      'To write down what is said, AfterWords needs a speech model (from Hugging Face). It is downloaded once, and the audio stays on this PC.',
    )
  })

  it('says nothing once the model is here, before the status came, or for an older service', () => {
    expect(speechDownloadNote(setup({ present: true, download_bytes: 0, downloading: false }))).toBeNull()
    expect(speechDownloadNote(undefined)).toBeNull()
    expect(speechDownloadNote(setup())).toBeNull()
  })
})

describe('speechModelBytes', () => {
  it('is the size only while the model is still to be downloaded', () => {
    expect(speechModelBytes(setup({ present: false, download_bytes: 5_000_000, downloading: false }))).toBe(5_000_000)
    expect(speechModelBytes(setup({ present: true, download_bytes: 0, downloading: false }))).toBeNull()
    expect(speechModelBytes(setup())).toBeNull()
  })
})
