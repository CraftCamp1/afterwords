"""Compares a transcript with what was really said, and gives each wrong word a likely reason."""

import re
from collections import Counter
from collections.abc import Sequence
from dataclasses import dataclass

from rapidfuzz.distance import Levenshtein

# Hesitations the app is right to leave out, so they never count as errors.
FILLERS = frozenset("uh um uhm mm hmm mmm mhm eh ehm em øh øhm eee hm".split())

# Reasons, in the order they are tried.
CUT = "cut away before the speech model"
OVERLAP = "two people talking at once"
EMPTY = "heard as speech, but nothing written"
MISHEARD = "misheard"
MISSED = "left out"
INVENTED = "added"


@dataclass(frozen=True)
class Word:
    text: str
    start: float | None = None
    end: float | None = None
    speaker: str | None = None


@dataclass(frozen=True)
class Line:
    """One transcript segment, in seconds."""

    start: float
    end: float
    text: str


@dataclass(frozen=True)
class Mistake:
    """Neighbouring wrong words, as one place to look at."""

    said: str
    written: str
    before: str
    reason: str
    at: float | None
    words: int


@dataclass(frozen=True)
class Score:
    said: int
    wrong: int
    reasons: dict[str, int]
    mistakes: list[Mistake]
    # Listed words that were said, and how many of those were written.
    terms_said: int
    terms_written: int

    @property
    def error_rate(self) -> float:
        return self.wrong / self.said if self.said else 0.0


def words_of(text: str) -> list[str]:
    """Lower case, without punctuation; "week-two" is two words."""
    cleaned = re.sub(r"[^\w\s']", " ", text.lower().replace("’", "'"))
    return [w for w in (part.strip("'") for part in cleaned.split()) if w and w not in FILLERS]


def split_words(words: Sequence[Word]) -> list[Word]:
    return [Word(part, w.start, w.end, w.speaker) for w in words for part in words_of(w.text)]


def line_words(lines: Sequence[Line]) -> list[Word]:
    """The written words, each with its line's share of time: the model gives times per line only."""
    found: list[Word] = []
    for line in lines:
        parts = words_of(line.text)
        step = (line.end - line.start) / len(parts) if parts else 0.0
        found += [Word(p, line.start + i * step, line.start + (i + 1) * step) for i, p in enumerate(parts)]
    return found


def overlapped(words: Sequence[Word]) -> list[bool]:
    """Which words were said while someone else was talking."""
    marks = [False] * len(words)
    timed = sorted(
        (w.start, w.end, i) for i, w in enumerate(words) if w.start is not None and w.end is not None
    )
    open_words: list[tuple[float, int]] = []
    for start, end, i in timed:
        open_words = [(e, j) for e, j in open_words if e > start]
        for _, j in open_words:
            if words[j].speaker != words[i].speaker:
                marks[i] = marks[j] = True
        open_words.append((end, i))
    return marks


def inside(moment: float, spans: Sequence[tuple[float, float]]) -> bool:
    return any(start <= moment <= end for start, end in spans)


def compare(
    reference: Sequence[Word],
    lines: Sequence[Line],
    *,
    windows: Sequence[tuple[float, float]] | None = None,
    terms: Sequence[str] = (),
) -> Score:
    """windows: the stretches of sound the speech model was given, when known. A word outside them
    could never be written, whatever the model."""
    said = split_words(reference)
    written = line_words(lines)
    marks = overlapped(said)
    spans = [(line.start, line.end) for line in lines]

    def reason_for(i: int, op: str) -> str:
        word = said[i]
        if word.start is not None and word.end is not None:
            middle = (word.start + word.end) / 2
            if windows is not None and not inside(middle, windows):
                return CUT
            if marks[i]:
                return OVERLAP
            if op == "delete" and not inside(middle, spans):
                return EMPTY
        return MISHEARD if op == "replace" else MISSED

    reasons: Counter[str] = Counter()
    mistakes: list[Mistake] = []
    ops = Levenshtein.opcodes([w.text for w in said], [w.text for w in written])
    pending: list[tuple[int, int, int, int, list[str]]] = []
    for op in ops:
        if op.tag == "equal":
            continue
        if op.tag == "insert":
            found = [INVENTED] * (op.dest_end - op.dest_start)
        else:
            found = [reason_for(i, op.tag) for i in range(op.src_start, op.src_end)]
        reasons.update(found)
        if pending and pending[-1][1] == op.src_start and pending[-1][3] == op.dest_start:
            first = pending.pop()
            pending.append((first[0], op.src_end, first[2], op.dest_end, first[4] + found))
        else:
            pending.append((op.src_start, op.src_end, op.dest_start, op.dest_end, found))
    for src, src_end, dest, dest_end, found in pending:
        at = said[src].start if src < src_end else (written[dest].start if dest < dest_end else None)
        mistakes.append(
            Mistake(
                said=" ".join(w.text for w in said[src:src_end]),
                written=" ".join(w.text for w in written[dest:dest_end]),
                before=" ".join(w.text for w in said[max(0, src - 4) : src]),
                reason=Counter(found).most_common(1)[0][0],
                at=at,
                words=len(found),
            )
        )

    terms_said, terms_written = count_terms(said, written, terms)
    return Score(len(said), sum(reasons.values()), dict(reasons), mistakes, terms_said, terms_written)


def count_terms(said: Sequence[Word], written: Sequence[Word], terms: Sequence[str]) -> tuple[int, int]:
    said_text = f" {' '.join(w.text for w in said)} "
    written_text = f" {' '.join(w.text for w in written)} "
    total = right = 0
    for term in {" ".join(words_of(t)) for t in terms} - {""}:
        needed = count_phrase(said_text, term)
        total += needed
        right += min(needed, count_phrase(written_text, term))
    return total, right


def count_phrase(text: str, phrase: str) -> int:
    # Look-around keeps the space between two neighbours free for both.
    return len(re.findall(rf"(?<= ){re.escape(phrase)}(?= )", text))
