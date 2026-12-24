export type Track = 'mic' | 'system'

/** One line that was said in a scene; the times are seconds after the scene started. */
export interface Said {
  person: string
  track: Track
  text: string
  start: number
  end: number
}

/** One line of the transcript. */
export interface Written {
  track: Track
  speaker: string
  text: string
  start: number
}

/** Lower case, without punctuation. */
export const wordsOf = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean)

/** Which words of `a` are in `b`, in the same order: the pairs of the cheapest way to turn one into the other. */
export function matching(a: string[], b: string[]): [number, number][] {
  const cost = Array.from({ length: a.length + 1 }, (_, i) => new Uint16Array(b.length + 1).fill(i, 0, 1))
  for (let j = 0; j <= b.length; j++) cost[0]![j] = j
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      cost[i]![j] = Math.min(cost[i - 1]![j]! + 1, cost[i]![j - 1]! + 1, cost[i - 1]![j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1))
  const pairs: [number, number][] = []
  for (let i = a.length, j = b.length; i > 0 && j > 0; ) {
    const here = cost[i]![j]!
    if (here === cost[i - 1]![j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1)) {
      if (a[i - 1] === b[j - 1]) pairs.push([i - 1, j - 1])
      i--
      j--
    } else if (here === cost[i - 1]![j]! + 1) i--
    else j--
  }
  return pairs.reverse()
}

const share = (part: number, whole: number) => (whole === 0 ? 0 : part / whole)

/** How much of what one track heard was written, and how much was written that nobody said there. */
export function judgeTrack(track: Track, said: Said[], written: Written[]) {
  const spoken = said.filter((line) => line.track === track).flatMap((line) => wordsOf(line.text))
  const got = written.filter((line) => line.track === track).flatMap((line) => wordsOf(line.text))
  const right = matching(spoken, got).length
  return { said: spoken.length, lost: share(spoken.length - right, spoken.length), added: share(got.length - right, spoken.length) }
}

/**
 * Whether each person has a name tag of their own. For every line that was said: the tag of most of its words.
 * `right` is the share of lines whose tag is the one its person mostly has, and that nobody else mostly has.
 */
export function judgePeople(said: Said[], written: Written[]) {
  const spoken = said.flatMap((line, index) => wordsOf(line.text).map((word) => ({ word, index })))
  const got = written.flatMap((line) => wordsOf(line.text).map((word) => ({ word, speaker: line.speaker })))
  const votes = said.map(() => new Map<string, number>())
  for (const [a, b] of matching(spoken.map((w) => w.word), got.map((w) => w.word))) {
    const vote = votes[spoken[a]!.index]!
    vote.set(got[b]!.speaker, (vote.get(got[b]!.speaker) ?? 0) + 1)
  }
  const top = (counts: Map<string, number>) => [...counts].sort((x, y) => y[1] - x[1])[0]?.[0] ?? 'nobody'
  const tags = votes.map(top)
  const own = new Map<string, string>()
  for (const person of new Set(said.map((line) => line.person))) {
    const counts = new Map<string, number>()
    said.forEach((line, i) => line.person === person && counts.set(tags[i]!, (counts.get(tags[i]!) ?? 0) + 1))
    own.set(person, top(counts))
  }
  const shared = (tag: string) => [...own.values()].filter((other) => other === tag).length > 1
  const right = said.filter((line, i) => tags[i] === own.get(line.person) && !shared(tags[i]!)).length
  return { tags: new Set(written.map((line) => line.speaker)).size, right: share(right, said.length), own: Object.fromEntries(own) }
}

/** What stood on the screen, seconds after the scene started. */
export interface Shot {
  at: number
  text: string
}

/** How long after a word was said it stood on the screen, in seconds: for the middle word, and for nine out of ten. */
export function judgeLive(said: Said[], shots: Shot[]) {
  const spoken = said.flatMap((line) => {
    const words = wordsOf(line.text)
    return words.map((word, i) => ({ word, end: line.start + ((line.end - line.start) * (i + 1)) / words.length }))
  })
  const seen = new Map<number, number>()
  let before = ''
  for (const shot of shots) {
    if (shot.text === before) continue
    before = shot.text
    const soFar = spoken.filter((word) => word.end <= shot.at)
    for (const [index] of matching(soFar.map((w) => w.word), wordsOf(shot.text))) {
      if (!seen.has(index)) seen.set(index, shot.at - spoken[index]!.end)
    }
  }
  const behind = [...seen.values()].sort((x, y) => x - y)
  return { shown: share(behind.length, spoken.length), middle: behind[Math.floor(behind.length / 2)], most: behind[Math.floor(behind.length * 0.9)] }
}
