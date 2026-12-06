"""Decisions as a meeting's text states them, and which earlier decision each may be about."""

import re
from dataclasses import dataclass
from typing import Literal

from meetingnotes.core.action_items import is_none_line, match_key
from meetingnotes.core.code_match import BULLET, summary_lines

Kind = Literal["agreed", "changed", "dropped"]
MAX_TEXT_CHARS = 1000
MAX_TITLE_CHARS = 80
MAX_PERSON_CHARS = 100
# Two lines say the same when nearly all their words are shared; one may change the other when it
# holds half of the shorter line's words. A wrong guess only pre-selects a choice the person can change.
_SAME, _RELATED = 0.85, 0.5
_MIN_SHARED = 3
_MARKS = re.compile(r"\*\*|__|`")


@dataclass(frozen=True)
class Candidate:
    key: str
    text: str


@dataclass(frozen=True)
class Suggestion:
    decision_id: int
    kind: Literal["same", "changed"]


def extract(markdown: str) -> list[Candidate]:
    """The lines under a Decisions heading, once each."""
    found: dict[str, Candidate] = {}
    for line in summary_lines(markdown):
        if line.section != "decision" or line.heading is not None or line.fenced:
            continue
        bullet = BULLET.match(line.text)
        text = _MARKS.sub("", bullet.group(1) if bullet else line.text).strip()
        key = match_key(text)
        if not key or is_none_line(text) or key in found:
            continue
        found[key] = Candidate(key, text[:MAX_TEXT_CHARS])
    return list(found.values())


def title_of(text: str) -> str:
    line = " ".join(text.split())
    return line if len(line) <= MAX_TITLE_CHARS else line[: MAX_TITLE_CHARS - 1].rstrip() + "…"


def suggest(text: str, standing: list[tuple[int, str]]) -> Suggestion | None:
    """The standing decision (id, its newest text) this text most likely repeats or changes."""
    words = set(match_key(text).split())
    best: tuple[float, bool, int] | None = None
    for decision_id, other in standing:
        theirs = set(match_key(other).split())
        shared = len(words & theirs)
        if shared < min(_MIN_SHARED, len(words), len(theirs)) or not shared:
            continue
        same = shared / len(words | theirs) >= _SAME
        score = shared / min(len(words), len(theirs))
        if score >= _RELATED and (best is None or (score, same) > best[:2]):
            best = (score, same, decision_id)
    if best is None:
        return None
    return Suggestion(best[2], "same" if best[1] else "changed")
