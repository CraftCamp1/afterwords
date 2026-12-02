import { autosaveReducer, INITIAL_AUTOSAVE, saveStatus, shouldSave, type AutosaveEvent } from './autosave'

const run = (...events: AutosaveEvent[]) => events.reduce(autosaveReducer, INITIAL_AUTOSAVE)

describe('autosave state', () => {
  it('starts saved and becomes unsaved after an edit', () => {
    expect(saveStatus(INITIAL_AUTOSAVE)).toBe('saved')
    const edited = run({ type: 'edit' })
    expect(saveStatus(edited)).toBe('unsaved')
    expect(shouldSave(edited)).toBe(true)
  })

  it('is saving while a save is in flight, and saved after it', () => {
    const saving = run({ type: 'edit' }, { type: 'saveStarted', version: 1 })
    expect(saveStatus(saving)).toBe('saving')
    expect(shouldSave(saving)).toBe(false)
    expect(saveStatus(autosaveReducer(saving, { type: 'saveSucceeded', version: 1 }))).toBe('saved')
  })

  it('stays unsaved when typing continued during the save', () => {
    const state = run(
      { type: 'edit' },
      { type: 'saveStarted', version: 1 },
      { type: 'edit' },
      { type: 'saveSucceeded', version: 1 },
    )
    expect(saveStatus(state)).toBe('unsaved')
    expect(shouldSave(state)).toBe(true)
  })

  it('shows a failure until a later save succeeds', () => {
    const failed = run({ type: 'edit' }, { type: 'saveStarted', version: 1 }, { type: 'saveFailed', version: 1 })
    expect(saveStatus(failed)).toBe('failed')
    expect(shouldSave(failed)).toBe(true)
    const retried = run(
      { type: 'edit' },
      { type: 'saveStarted', version: 1 },
      { type: 'saveFailed', version: 1 },
      { type: 'saveStarted', version: 1 },
      { type: 'saveSucceeded', version: 1 },
    )
    expect(saveStatus(retried)).toBe('saved')
  })

  it('ignores a late failure of a version that was already saved', () => {
    const state = run(
      { type: 'edit' },
      { type: 'edit' },
      { type: 'saveStarted', version: 2 },
      { type: 'saveSucceeded', version: 2 },
      { type: 'saveFailed', version: 1 },
    )
    expect(saveStatus(state)).toBe('saved')
  })
})
