/** Saves what was typed last, which belongs to the data that is about to be set aside. False when it failed. */
export const saveNotes = () => (window.meetingNotes?.flushNotes() ?? Promise.resolve(true)).catch(() => false)
