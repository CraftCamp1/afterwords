import { autosaveReducer, INITIAL_AUTOSAVE, saveStatus, shouldSave, type AutosaveEvent, type AutosaveState, type SaveStatus } from './autosave'

export interface NoteDraft {
  text: string
  state: AutosaveState
  status: SaveStatus
  error: unknown
}

interface Options {
  /** Sends the note. Rejects with `{ status: 404 }` (an ApiError) when the meeting is gone. */
  save: (meetingId: number, text: string) => Promise<void>
  delayMs?: number
  retryMs?: number
}

/**
 * Notes typed but not yet stored by the service, per meeting. They live outside the editor, so a
 * tab or meeting switch cannot lose them, and a refetch cannot replace them with older text. A
 * draft is dropped once the service has its latest version.
 */
export class NoteDrafts {
  private readonly drafts = new Map<number, NoteDraft>()
  private readonly timers = new Map<number, ReturnType<typeof setTimeout>>()
  private readonly inFlight = new Map<number, Promise<void>>()
  private readonly listeners = new Set<() => void>()
  private readonly save: Options['save']
  private readonly delayMs: number
  private readonly retryMs: number

  constructor({ save, delayMs = 800, retryMs = 5000 }: Options) {
    this.save = save
    this.delayMs = delayMs
    this.retryMs = retryMs
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  get = (meetingId: number): NoteDraft | undefined => this.drafts.get(meetingId)

  hasPending(): boolean {
    return [...this.drafts.values()].some((d) => d.status !== 'saved')
  }

  edit(meetingId: number, text: string) {
    this.update(meetingId, { type: 'edit' }, { text })
    this.schedule(meetingId, this.delayMs)
  }

  /** Saves now instead of after the pause. */
  flush(meetingId: number): Promise<void> {
    this.clearTimer(meetingId)
    return this.run(meetingId)
  }

  /** Saves the meeting's note now; true when the service has its latest text. Before an export. */
  async saveNow(meetingId: number): Promise<boolean> {
    for (let round = 0; round < 3; round++) {
      const status = this.drafts.get(meetingId)?.status
      if (status === undefined || status === 'saved') return true
      await this.flush(meetingId)
      if (this.drafts.get(meetingId)?.status === 'failed') return false
    }
    return (this.drafts.get(meetingId)?.status ?? 'saved') === 'saved'
  }

  /** Saves every pending note; true when the service has all of them. For the window closing. */
  async flushAll(): Promise<boolean> {
    // An edit made while a save is in flight needs one more round after it.
    for (let round = 0; round < 3; round++) {
      const pending = [...this.drafts.keys()].filter((id) => this.drafts.get(id)?.status !== 'saved')
      if (pending.length === 0) return true
      await Promise.all(pending.map((id) => this.flush(id)))
      if (pending.some((id) => this.drafts.get(id)?.status === 'failed')) return false
    }
    return !this.hasPending()
  }

  /** Forgets a meeting's draft and stops saving it, for a meeting that is gone. */
  discard(meetingId: number) {
    this.clearTimer(meetingId)
    if (this.drafts.delete(meetingId)) this.emit()
  }

  private run(meetingId: number): Promise<void> {
    const draft = this.drafts.get(meetingId)
    if (!draft || !shouldSave(draft.state)) return this.inFlight.get(meetingId) ?? Promise.resolve()
    const version = draft.state.version
    this.update(meetingId, { type: 'saveStarted', version })
    const request = this.save(meetingId, draft.text).then(
      () => {
        const current = this.update(meetingId, { type: 'saveSucceeded', version }, { error: null })
        if (current?.status === 'saved') this.discard(meetingId)
        else this.schedule(meetingId, this.delayMs)
      },
      (error: unknown) => {
        if (isGone(error)) {
          this.discard(meetingId)
          return
        }
        this.update(meetingId, { type: 'saveFailed', version }, { error })
        this.schedule(meetingId, this.retryMs)
      },
    )
    const tracked = request.finally(() => {
      if (this.inFlight.get(meetingId) === tracked) this.inFlight.delete(meetingId)
    })
    this.inFlight.set(meetingId, tracked)
    return tracked
  }

  private update(meetingId: number, event: AutosaveEvent, patch: Partial<Pick<NoteDraft, 'text' | 'error'>> = {}) {
    const old = this.drafts.get(meetingId)
    if (!old && event.type !== 'edit') return undefined
    const state = autosaveReducer(old?.state ?? INITIAL_AUTOSAVE, event)
    const next: NoteDraft = { text: old?.text ?? '', error: old?.error ?? null, ...patch, state, status: saveStatus(state) }
    this.drafts.set(meetingId, next)
    this.emit()
    return next
  }

  private schedule(meetingId: number, ms: number) {
    this.clearTimer(meetingId)
    this.timers.set(
      meetingId,
      setTimeout(() => {
        this.timers.delete(meetingId)
        void this.run(meetingId)
      }, ms),
    )
  }

  private clearTimer(meetingId: number) {
    clearTimeout(this.timers.get(meetingId))
    this.timers.delete(meetingId)
  }

  private emit() {
    for (const listener of this.listeners) listener()
  }
}

function isGone(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'status' in error && error.status === 404
}
