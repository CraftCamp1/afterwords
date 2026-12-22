"""The decision log of a series as one document for people without the app. Only what was decided,
changed or dropped, the day and the series, and the person when asked for; never anything from a
transcript."""

from __future__ import annotations

from typing import TYPE_CHECKING

from meetingnotes.core.export import inert, one_line, safe_stem

if TYPE_CHECKING:
    from collections.abc import Sequence

    from meetingnotes.decisions import Decision, Version

KIND_WORDS = {"agreed": "Agreed", "changed": "Changed", "dropped": "Dropped"}


def decision_id(number: int) -> str:
    return f"D-{number}"


def file_stem(series: str) -> str:
    return safe_stem(f"{one_line(series)} decisions")


def _who(version: Version, show_people: bool) -> str:
    return f" ({one_line(version.person)})" if show_people and version.person else ""


def render(series: str, decisions: Sequence[Decision], show_people: bool) -> str:
    """Markdown: a timeline, one heading per meeting day, newest first. A line that a later meeting
    changed or dropped says so."""
    blocks = [f"# {one_line(series)}: decisions"]
    newest = {d.id: d.versions[0].id for d in decisions if d.versions}
    versions = sorted((v for d in decisions for v in d.versions), key=lambda v: (v.number, v.id))
    if not versions:
        blocks.append("No decisions yet.")
    for day in sorted({v.decided_on for v in versions}, reverse=True):
        lines = []
        for v in versions:
            if v.decided_on != day:
                continue
            later = "" if newest[v.decision_id] == v.id else " *(replaced later)*"
            head = f"**{decision_id(v.number)} {KIND_WORDS[v.kind]}**"
            lines.append(f"- {head} {inert(one_line(v.text))}{_who(v, show_people)}{later}")
        blocks += [f"## {day}", "\n".join(lines)]
    return "\n\n".join(blocks) + "\n"
