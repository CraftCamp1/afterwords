import { NoteDrafts } from './noteDrafts'

function deferred() {
  let resolve!: () => void
  let reject!: (error: unknown) => void
  const promise = new Promise<void>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('NoteDrafts', () => {
  it('saves after the pause and drops the draft once the service has it', async () => {
    const save = vi.fn(() => Promise.resolve())
    const drafts = new NoteDrafts({ save, delayMs: 800 })
    drafts.edit(1, 'a')
    drafts.edit(1, 'ab')
    expect(drafts.get(1)?.status).toBe('unsaved')
    await vi.advanceTimersByTimeAsync(800)
    expect(save).toHaveBeenCalledExactlyOnceWith(1, 'ab')
    expect(drafts.get(1)).toBeUndefined()
  })

  it('keeps the text after a failed save and retries until it is stored', async () => {
    const save = vi.fn().mockRejectedValueOnce(new Error('disk full')).mockResolvedValue(undefined)
    const drafts = new NoteDrafts({ save, delayMs: 10, retryMs: 1000 })
    drafts.edit(1, 'keep me')
    await vi.advanceTimersByTimeAsync(10)
    expect(drafts.get(1)).toMatchObject({ text: 'keep me', status: 'failed' })
    await vi.advanceTimersByTimeAsync(1000)
    expect(save).toHaveBeenCalledTimes(2)
    expect(drafts.get(1)).toBeUndefined()
  })

  it('saves text typed during a save once that save settles', async () => {
    const first = deferred()
    const save = vi.fn().mockReturnValueOnce(first.promise).mockResolvedValue(undefined)
    const drafts = new NoteDrafts({ save, delayMs: 10 })
    drafts.edit(1, 'one')
    await vi.advanceTimersByTimeAsync(10)
    drafts.edit(1, 'one two')
    await vi.advanceTimersByTimeAsync(10)
    expect(save).toHaveBeenCalledTimes(1)
    expect(drafts.get(1)?.text).toBe('one two')
    first.resolve()
    await vi.advanceTimersByTimeAsync(10)
    expect(save).toHaveBeenLastCalledWith(1, 'one two')
    expect(drafts.get(1)).toBeUndefined()
  })

  it('flushAll saves every meeting now and reports a failure', async () => {
    const save = vi.fn((id: number) => (id === 2 ? Promise.reject(new Error('down')) : Promise.resolve()))
    const drafts = new NoteDrafts({ save, delayMs: 60_000 })
    drafts.edit(1, 'one')
    expect(await drafts.flushAll()).toBe(true)
    drafts.edit(2, 'two')
    expect(await drafts.flushAll()).toBe(false)
    expect(drafts.hasPending()).toBe(true)
  })

  it('saveNow says whether the service has the latest text, also after a save in flight', async () => {
    const first = deferred()
    const save = vi
      .fn()
      .mockReturnValueOnce(first.promise)
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error('down'))
    const drafts = new NoteDrafts({ save, delayMs: 10 })
    expect(await drafts.saveNow(1)).toBe(true)
    drafts.edit(1, 'one')
    await vi.advanceTimersByTimeAsync(10)
    drafts.edit(1, 'one two')
    const saved = drafts.saveNow(1)
    first.resolve()
    expect(await saved).toBe(true)
    expect(save).toHaveBeenLastCalledWith(1, 'one two')
    drafts.edit(1, 'three')
    expect(await drafts.saveNow(1)).toBe(false)
    expect(drafts.get(1)?.status).toBe('failed')
  })

  it('stops saving a meeting that is gone', async () => {
    const save = vi.fn(() => Promise.reject(Object.assign(new Error('gone'), { status: 404 })))
    const drafts = new NoteDrafts({ save, delayMs: 10, retryMs: 10 })
    drafts.edit(1, 'x')
    await vi.advanceTimersByTimeAsync(100)
    expect(save).toHaveBeenCalledTimes(1)
    expect(drafts.get(1)).toBeUndefined()
  })
})
