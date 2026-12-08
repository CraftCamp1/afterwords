import { screen, within } from '@testing-library/react'
import userEvent, { type UserEvent } from '@testing-library/user-event'

/** Opens one of the meeting's tabs, once the meeting has loaded. */
export async function openTab(user: UserEvent | null, name: string | RegExp) {
  await (user ?? userEvent.setup()).click(await screen.findByRole('tab', { name }, { timeout: 4000 }))
}

/** Picks recent or archived meetings from the side menu. */
export async function pickShown(user: UserEvent, name: string) {
  await user.click(screen.getByRole('button', { name: /^Meetings shown: / }))
  await user.click(within(screen.getByRole('menu', { name: 'Meetings shown' })).getByText(name))
}
