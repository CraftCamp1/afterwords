import { screen } from '@testing-library/react'
import userEvent, { type UserEvent } from '@testing-library/user-event'

/** Opens one of the meeting's tabs, once the meeting has loaded. */
export async function openTab(user: UserEvent | null, name: string | RegExp) {
  await (user ?? userEvent.setup()).click(await screen.findByRole('tab', { name }, { timeout: 4000 }))
}
