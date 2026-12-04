import type { LogseqStatus } from '../api/types'
import { logseqStatusText } from './logseqStatus'

const status = (over: Partial<LogseqStatus> = {}): LogseqStatus => ({
  token_stored: true,
  token_problem: null,
  address: 'http://127.0.0.1:12315/api',
  address_problem: null,
  answers: true,
  answer_problem: null,
  open_graph: null,
  chosen_graph: 'Work',
  chosen_problem: null,
  ready: false,
  ...over,
})

describe('logseqStatusText', () => {
  it("shows the service's reason when Logseq does not answer, and where the app asks", () => {
    const s = status({ answers: false, answer_problem: 'Logseq did not answer in time. Try again when Logseq is not busy.' })
    expect(logseqStatusText(s)).toBe(
      'Logseq did not answer in time. Try again when Logseq is not busy. The app asks at http://127.0.0.1:12315/api.',
    )
  })

  it('says when Logseq does not name the open graph', () => {
    expect(logseqStatusText(status())).toBe(
      'Connected, but Logseq does not say which graph is open. Exports wait until "Work" is open.',
    )
    expect(logseqStatusText(status({ open_graph: 'Other' }))).toBe(
      'Connected, but the graph "Other" is open in Logseq. Exports wait until "Work" is open.',
    )
  })
})
