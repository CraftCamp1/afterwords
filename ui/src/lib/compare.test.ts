import { cloudText, editedSinceStarted, isOwnName, reasonText } from './compare'

describe('reasonText', () => {
  it('says "the meeting" where the service names it by id', () => {
    expect(reasonText('meeting 11 needs at least two notes with text to compare')).toBe(
      'The meeting needs at least two notes with text to compare.',
    )
    expect(reasonText('meeting 4: the notes are too long for this engine.')).toBe('The notes are too long for this engine.')
    expect(reasonText('Not possible now.')).toBe('Not possible now.')
  })
})

describe('cloudText', () => {
  it('lists only the parts that are sent', () => {
    expect(cloudText({ own_note: true, other_notes: 2, has_transcript: true, destination: 'Anthropic (Claude)' })).toBe(
      'Your notes, the added notes and the transcript are sent to Anthropic (Claude) to write the comparison.',
    )
    expect(cloudText({ own_note: false, other_notes: 2, has_transcript: false, destination: 'llm.example.test' })).toBe(
      'The added notes are sent to llm.example.test to write the comparison.',
    )
  })
})

describe('editedSinceStarted', () => {
  it('knows the one failure a retry cannot fix', () => {
    expect(editedSinceStarted(' The combined notes were edited after this run was started. Start a new comparison.')).toBe(true)
    expect(editedSinceStarted('Ollama is not running at http://127.0.0.1:11434.')).toBe(false)
  })
})

describe('isOwnName', () => {
  it('catches the names the service keeps for the owner, in any case', () => {
    expect(['Me', 'you', ' MYSELF '].map(isOwnName)).toEqual([true, true, true])
    expect(isOwnName('Colleague A')).toBe(false)
    expect(isOwnName('Medic')).toBe(false)
  })
})
