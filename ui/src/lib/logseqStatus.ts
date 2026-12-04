import type { LogseqStatus } from '../api/types'

/** What stands between the app and an export, most basic first. */
export function logseqStatusText(s: LogseqStatus): string {
  if (s.address_problem) return s.address_problem
  if (!s.answers) return `${s.answer_problem ?? 'Logseq did not answer.'} The app asks at ${s.address}.`
  if (s.token_problem) return s.token_problem
  if (!s.token_stored) return 'Logseq answers. Save the token of its API server below.'
  if (s.answer_problem) return s.answer_problem
  if (s.chosen_problem) return s.chosen_problem
  if (!s.chosen_graph) return 'Connected. Choose the graph that exports may write to.'
  if (s.ready) return `Ready: the graph "${s.chosen_graph}" is open in Logseq.`
  const open = s.open_graph ? `the graph "${s.open_graph}" is open in Logseq` : 'Logseq does not say which graph is open'
  return `Connected, but ${open}. Exports wait until "${s.chosen_graph}" is open.`
}
