import { OTHER_MODEL, SPEECH_MODELS, speechModelId } from './speechModels'

it('names an offered model only at its own version', () => {
  const [best, faster] = SPEECH_MODELS
  expect(speechModelId(best.model, best.revision)).toBe('best')
  expect(speechModelId(` ${faster.model} `, faster.revision)).toBe('faster')
  expect(speechModelId(faster.model, best.revision)).toBe(OTHER_MODEL)
  expect(speechModelId('C:\\models\\whisper', '')).toBe(OTHER_MODEL)
})
