export const SEARCH_INPUT_ID = 'search-input'

/** Moves the keyboard from the search box to the first result. False when there is none. */
export function focusFirstResult(): boolean {
  const first = document.querySelector<HTMLElement>('[data-search-result]')
  first?.focus()
  return first != null
}
