"""Counts what the app finds in saved answers, against what each meeting is known to hold. Needs no model.

uv run python summaries/count.py answers/2026-12-25            a folder in summaries/, or any other
uv run python summaries/count.py answers/2026-12-25 out/new    two runs side by side
uv run python summaries/count.py out/new --details             each item, and what it was taken for
uv run python summaries/count.py answers/2026-12-25 --redo answers/2026-12-25-redo
"""

import argparse
import json
import re
from collections import Counter
from dataclasses import dataclass, field
from pathlib import Path

from meetingnotes import decisions, store
from meetingnotes.core.action_items import match_key

from meetings import AMI, APART, HERE, INVENTED, Known, Meeting, add_to_app, all_in

# Words that one of the languages has and the others write in another way or seldom.
_WORDS = {
    "en": "the and of to was will is with",
    "no": "og ikke av ble blei vart er på å som skal ikkje ei",
    "da": "og ikke af blev er på at som skal bliver",
    "sv": "och inte av blev är på att som ska",
    "de": "und nicht von wurde ist auf zu der die das",
}
_AND = re.compile(r"\s*(?:,|/|&|\+|\b(?:and|og|och|und)\b)\s*", re.IGNORECASE)
_ME = frozenset("me i meg jeg eg mig jag ich mich".split())

# The numbers of a run kept beside its answers.
SAVED = "counts.json"
RIGHT, WRONG, MISSING = "right", "wrong", "missing"
FOUND, IN_TEXT, GONE = "found", "in the text only", "not there"


@dataclass(frozen=True)
class Item:
    """A decision or an action item as the app shows it, with the model's own line it came from."""

    text: str
    line: str
    owner: str | None = None
    due: str | None = None


@dataclass(frozen=True)
class Verdict:
    """How one known answer came out."""

    what: str
    state: str
    owner: str | None = None
    due: str | None = None
    # Whether the model's own lines name the owner and the deadline, whatever the app made of them.
    owner_in_line: bool | None = None
    due_in_line: bool | None = None


@dataclass
class Count:
    decisions: list[Verdict] = field(default_factory=list)
    tasks: list[Verdict] = field(default_factory=list)
    traps: list[str] = field(default_factory=list)
    # Items that match nothing known, to be read by a person.
    unlisted: list[str] = field(default_factory=list)
    # A known decision shown as an action item, or the other way round.
    misplaced: list[str] = field(default_factory=list)
    right_language: bool = False
    # Each item with what it was taken for.
    items: list[tuple[str, str, str]] = field(default_factory=list)


def language_of(text: str) -> str:
    words = Counter(re.findall(r"\w+", text.lower()))
    return max(_WORDS, key=lambda code: sum(words[w] for w in _WORDS[code].split()))


def people(owner: str) -> frozenset[str]:
    names = (n.strip().casefold() for n in _AND.split(owner))
    return frozenset("me" if n in _ME else n for n in names if n)


def what_the_app_shows(meeting: Meeting, body: str) -> tuple[list[Item], list[Item]]:
    """The decisions and the action items after the app has stored and read the summary."""
    conn, meeting_id = add_to_app(meeting, ":memory:")
    try:
        store.add_summary(conn, meeting_id, engine="ollama", model="", template_id=None, body_markdown=body)
        found = [d.text for d in decisions.meeting_decisions(conn, meeting_id).found]
        tasks = store.list_action_items(conn, meeting_id=meeting_id)
    finally:
        conn.close()
    return (
        [Item(text, line_of(text, body)) for text in found],
        [Item(t.task, line_of(t.task, body), t.owner, t.due_date) for t in tasks],
    )


def line_of(text: str, body: str) -> str:
    key = match_key(text.rstrip("…"))
    return next((line for line in body.splitlines() if key in match_key(line)), text)


def judge_owner(entry: Known, items: list[Item]) -> str:
    wanted = frozenset(name.casefold() for name in entry.owner or ())
    given = [people(item.owner) for item in items if item.owner]
    if any(g != wanted for g in given):
        return WRONG
    return RIGHT if given else MISSING


def judge_due(entry: Known, items: list[Item]) -> str:
    def fits(day: str | None) -> bool:
        return any(
            (first is None) == (day is None) and (day is None or str(first) <= day <= str(last))
            for first, last in entry.due or ()
        )

    if any(item.due and not fits(item.due) for item in items):
        return WRONG
    return RIGHT if any(fits(item.due) for item in items) else MISSING


def judge(entry: Known, items: list[Item], body: str) -> Verdict:
    mine = [item for item in items if entry.fits(item.text)]
    if not mine:
        there = any(entry.fits(line) for line in body.splitlines())
        return Verdict(entry.what, IN_TEXT if there else GONE)
    lines = " ".join(item.line for item in mine)
    named = {name for name in entry.owner or () if re.search(rf"\b{re.escape(name)}\b", lines, re.IGNORECASE)}
    return Verdict(
        entry.what,
        FOUND,
        owner=judge_owner(entry, mine) if entry.owner else None,
        due=judge_due(entry, mine) if entry.due else None,
        owner_in_line=named == entry.owner if entry.owner else None,
        due_in_line=entry.due_named_in(lines) or judge_due(entry, mine) == RIGHT if entry.due else None,
    )


def count(meeting: Meeting, body: str) -> Count:
    shown_decisions, shown_tasks = what_the_app_shows(meeting, body)
    result = Count(
        decisions=[judge(entry, shown_decisions, body) for entry in meeting.decisions],
        tasks=[judge(entry, shown_tasks, body) for entry in meeting.tasks],
        right_language=language_of(body) in meeting.languages,
    )
    for kind, items, here, other in (
        ("decision", shown_decisions, meeting.decisions, meeting.tasks),
        ("task", shown_tasks, meeting.tasks, meeting.decisions),
    ):
        for item in items:
            taken_for = [f"= {k.what}" for k in here if k.fits(item.text)]
            traps = [k.what for k in meeting.traps if k.fits(item.text)]
            result.traps += traps
            taken_for += [f"TRAP: {what}" for what in traps]
            if not taken_for:
                elsewhere = [k.what for k in other if k.fits(item.text)]
                if elsewhere:
                    result.misplaced.append(item.text)
                    taken_for = [f"in the other list: {elsewhere[0]}"]
                elif known := [k.what for k in meeting.fine if k.fits(item.text)]:
                    taken_for = [f"fine: {known[0]}"]
                else:
                    result.unlisted.append(item.text)
                    taken_for = ["NOT ON THE LIST"]
            shown = item.text if kind == "decision" else f"{item.text} | {item.owner} | {item.due}"
            result.items.append((kind, shown, "; ".join(taken_for)))
    return result


def ticks_kept(meeting: Meeting, first: str, second: str) -> tuple[int, int]:
    """Of the known tasks in both answers, how many keep their tick when the second replaces the first."""
    conn, meeting_id = add_to_app(meeting, ":memory:")

    def show(body: str) -> list:
        store.add_summary(conn, meeting_id, engine="ollama", model="", template_id=None, body_markdown=body)
        return store.list_action_items(conn, meeting_id=meeting_id)

    try:
        before = show(first)
        for item in before:
            store.update_action_item(conn, meeting_id, item.id, done=True)
        after = [item for item in show(second) if item.in_summary]
    finally:
        conn.close()
    both = [
        [item for item in after if entry.fits(item.task)]
        for entry in meeting.tasks
        if any(entry.fits(item.task) for item in before)
    ]
    both = [items for items in both if items]
    return sum(all(item.done for item in items) for items in both), len(both)


def share(part: int, whole: int) -> str:
    return f"{part} of {whole}"


def totals(counts: list[Count]) -> dict[str, str]:
    """The numbers of one run, by what they are called in the table."""
    decided = [v for c in counts for v in c.decisions]
    tasks = [v for c in counts for v in c.tasks]
    owners = [v for v in tasks if v.owner]
    dues = [v for v in tasks if v.due]
    known = decided + tasks
    return {
        "Decisions found": share(sum(v.state == FOUND for v in decided), len(decided)),
        "Tasks found": share(sum(v.state == FOUND for v in tasks), len(tasks)),
        "Not in its list, but in the text": str(sum(v.state == IN_TEXT for v in known)),
        "Items not on the list": str(sum(len(c.unlisted) for c in counts)),
        "Items in the other list": str(sum(len(c.misplaced) for c in counts)),
        "Fell for a trap": str(sum(len(c.traps) for c in counts)),
        "Owner right in the app": share(sum(v.owner == RIGHT for v in owners), len(owners)),
        "Owner wrong in the app": str(sum(v.owner == WRONG for v in owners)),
        "Owner named by the model": share(sum(bool(v.owner_in_line) for v in owners), len(owners)),
        "Deadline right in the app": share(sum(v.due == RIGHT for v in dues), len(dues)),
        "Deadline wrong in the app": str(sum(v.due == WRONG for v in dues)),
        "Deadline named by the model": share(sum(bool(v.due_in_line) for v in dues), len(dues)),
        "In the meeting's language": share(sum(c.right_language for c in counts), len(counts)),
    }


def table(columns: dict[str, dict[str, str]]) -> str:
    rows = list(dict.fromkeys(row for column in columns.values() for row in column))
    head = f"| | {' | '.join(columns)} |\n|{' --- |' * (len(columns) + 1)}"
    body = (f"| {row} | {' | '.join(c.get(row, '') for c in columns.values())} |" for row in rows)
    return "\n".join([head, *body])


def known_meetings() -> dict[str, tuple[str, Meeting]]:
    return {
        meeting.name: (group, meeting)
        for group, folder in (("invented", INVENTED), ("kept apart", APART), ("AMI", AMI))
        for meeting in all_in(folder)
    }


def folder(text: str) -> Path:
    path = HERE / text if (HERE / text).is_dir() else Path(text)
    if not path.is_dir():
        raise argparse.ArgumentTypeError(f"no such folder: {text}")
    return path


def facts_of(run: Path) -> dict[str, dict]:
    """What measure.py noted down about each answer of a run."""
    return {
        p.stem: json.loads(p.read_text(encoding="utf-8"))
        for p in sorted(run.glob("*.json"))
        if p.name != SAVED
    }


def answers_in(run: Path) -> dict[str, str]:
    """The run's summaries by meeting; one the model could not write is empty, so all in it is missed."""
    written = {p.stem: p.read_text(encoding="utf-8") for p in sorted(run.glob("*.md"))}
    return dict.fromkeys(facts_of(run), "") | written


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawTextHelpFormatter)
    parser.add_argument("runs", nargs="+", type=folder, help="folders with a run's answers")
    parser.add_argument("--details", action="store_true", help="show each item and what it was taken for")
    parser.add_argument("--redo", type=folder, help="a second run, to see which ticks a redo would keep")
    parser.add_argument(
        "--save", action="store_true", help="keep the numbers beside the answers, for the test"
    )
    args = parser.parse_args()
    meetings = known_meetings()
    columns: dict[str, dict[str, str]] = {}
    for run in args.runs:
        groups: dict[str, list[Count]] = {}
        facts = facts_of(run)
        spent: dict[str, Counter] = {}
        for name, body in answers_in(run).items():
            if name not in meetings:
                print(f"{name}: not counted, its meeting is not here (see fetch_ami.py)")
                continue
            group, meeting = meetings[name]
            counted = count(meeting, body)
            groups.setdefault(group, []).append(counted)
            spent.setdefault(group, Counter()).update(facts.get(name, {}).get("spent", {}))
            if args.details:
                print_details(run, name, counted)
        if args.save:
            text = json.dumps(saved_counts(run), indent=1, ensure_ascii=False) + "\n"
            (run / SAVED).write_text(text, encoding="utf-8")
        for group, counts in groups.items():
            column = totals(counts)
            if spent[group]:
                column["Minutes for each"] = f"{spent[group]['seconds'] / 60 / len(counts):.0f}"
                column["Tokens in, out"] = f"{spent[group]['tokens_in']}, {spent[group]['tokens_out']}"
            if args.redo:
                again = answers_in(args.redo)
                kept = [
                    ticks_kept(meetings[name][1], body, again[name])
                    for name, body in answers_in(run).items()
                    if name in again and name in meetings and meetings[name][0] == group
                ]
                column["Ticks kept after Redo summary"] = share(
                    sum(k for k, _ in kept), sum(n for _, n in kept)
                )
            columns[f"{run.name}, {group} ({len(counts)})"] = column
    print(table(columns))


def saved_counts(run: Path) -> dict[str, dict[str, str]]:
    """The numbers of each meeting of a run, to keep beside its answers."""
    meetings = known_meetings()
    return {
        name: totals([count(meetings[name][1], body)])
        for name, body in answers_in(run).items()
        if name in meetings
    }


def print_details(run: Path, name: str, counted: Count) -> None:
    print(f"\n### {run.name}, {name}\n")
    for kind, text, taken_for in counted.items:
        print(f"- {kind}: {text}\n  - {taken_for}")
    for verdict in counted.decisions + counted.tasks:
        if verdict.state != FOUND:
            print(f"- missed ({verdict.state}): {verdict.what}")
        elif {verdict.owner, verdict.due} - {RIGHT, None}:
            print(f"- {verdict.what}: owner {verdict.owner}, deadline {verdict.due}")
    print("- language: " + ("right" if counted.right_language else "WRONG"))


if __name__ == "__main__":
    main()
