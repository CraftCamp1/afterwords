"""Action items from a meeting summary, without an engine: the action items section's lines split into
task, owner and due as the template asks ("task - owner - deadline"), or as small models write it. Nothing
is guessed: a line that does not split cleanly is all task. The words it goes by are in summary_words.py,
for every language."""
import re
import unicodedata
from calendar import monthrange
from collections.abc import Callable, Iterable
from dataclasses import dataclass, field, replace
from datetime import date, datetime, timedelta
from functools import lru_cache

from meetingnotes.core.code_match import (
    BULLET,
    is_known_section,
    plain_text,
    section_kind,
    summary_lines,
    without_note,
)
from meetingnotes.core.summary_words import LANGUAGES, VERSION, every, numbered, pattern

MAX_TASK_CHARS = 500
MAX_FIELD_CHARS = 100
# An owner or a deadline is a few words; a longer part means the dashes were part of the task.
MAX_OWNER_WORDS = 6
MAX_DUE_WORDS = 8
# In "Kari - Send the offer - next month", where the last part may also be more about the task.
MAX_SHORT_DUE_WORDS = 3
# A deadline without a year this long before the meeting is next year's ("by 10 January" in December).
PAST_DAYS_FOR_NEXT_YEAR = 31
# A sub-heading over a group of items is taken as their owner only when it is this short.
MAX_LABEL_WORDS = 4
MAX_LABEL_CHARS = 40


def _any(field: str, version: int = VERSION) -> str:
    return "|".join(re.escape(word) for word in every(field, version))


@lru_cache
def _labelled(version: int) -> re.Pattern:
    """A task with its owner and deadline in brackets: "Send the offer (owner: Kari, deadline: Friday)"."""
    # The first version knew fewer words for the deadline here than elsewhere.
    due = "deadline|due|frist" if version == 1 else _any("due_label", version)
    return re.compile(
        rf"^(?P<task>.+?)\s*\(\s*(?:{_any('owner_label', version)})\s*:\s*(?P<owner>[^,;()]+?)\s*[,;]\s*"
        rf"(?:{due})\s*:\s*(?P<due>[^()]+?)\s*\)\s*\.?$",
        re.IGNORECASE,
    )


_SEPARATOR = re.compile(r"\s+[-–—|]\s+")
_OWNER_LABEL = re.compile(rf"^(?:{_any('owner_label')})\s*:\s*", re.IGNORECASE)
_DUE_LABEL = re.compile(rf"^(?:{_any('due_label')})\s*:\s*", re.IGNORECASE)
_TABLE_ROW = re.compile(r"^\s*\|(.*)\|\s*$")
_TABLE_RULE = re.compile(r"^[\s|:-]+$")
_OTHER_BREAKS = re.compile(r"\r(?!\n)|[\v\f\x1c-\x1e\x85\u2028\u2029]")
_LABEL_HASHES = re.compile(r"^\s*#+\s*|\s*#+\s*$")
_LABEL_NUMBER = re.compile(r"^\d+[.)]\s*")
# A group label that names a time, a reason or a sentence is not an owner.
_NOT_AN_OWNER = re.compile(rf"[.,;!?]|^(?:{pattern('not_owner_pattern')})\b", re.IGNORECASE)
_GENERIC_LABELS = frozenset(every("group"))
_MARKS = re.compile(r"[*_`~\[\]()\"“”«»]")
_UNCLEAR = re.compile(rf"[(?]|\b(?:{pattern('unsure_pattern')})\b", re.IGNORECASE)
_SPEAKER_LABEL = re.compile(rf"{pattern('me_pattern')}|{pattern('speaker_pattern')}", re.IGNORECASE)
_TEAM = re.compile(pattern("team_pattern"), re.IGNORECASE)
_NOT_A_TEAM = re.compile(rf"\b(?:{pattern('not_team_pattern')})\b", re.IGNORECASE)
_BRACKET_SEPARATOR = re.compile(r"\s+[-–—|]\s+|\s*[,;]\s*")
_AND = re.compile(rf"\s*[,/]\s*|\s+[&+]\s+|\s+(?:{pattern('and_pattern')})\s+", re.IGNORECASE)
# What a name may have in small letters after its first word: "Dr. van der Berg".
_NAME_PARTICLES = frozenset("af al av bin da de del den der di dos du el la le ten ter van von zu".split())
_NO_WORDS = frozenset({"", "-", "--", "—", "–", "?"})
MISSING = frozenset({*every("missing"), *_NO_WORDS} - {""})
# The first version of the words from which a line is read in more shapes than "task - owner - deadline".
_MORE_SHAPES = 3
# A day that says nothing, to find out whether a text names a date at all. Its year has a 29 February and a
# week 53.
_ANY_DAY = date(2020, 1, 6)
_NONE_LINE = re.compile(rf"^(?:{_any('none')})(?:\s+(?:{_any('none_rest')})){{0,4}}$")
_TABLE_HEADERS = {
    name: column
    for column in ("task", "owner", "due")
    for name in every(f"{column}_column")
}


@dataclass(frozen=True)
class Due:
    date: date | None
    # Worked out from the meeting's date ("Friday", "next week"), not written as a date, or not all that
    # was said ("10 January at 12").
    approximate: bool = False


@dataclass(frozen=True)
class ExtractedItem:
    task: str
    owner: str | None
    due_text: str | None
    due: Due
    # The line of the summary it was read from.
    line: int = field(default=-1, compare=False)


@dataclass(frozen=True)
class Extraction:
    items: list[ExtractedItem]
    # Line ranges (start, end exclusive) of action item sections whose every line became an item or
    # said there were none, so the items can stand in for them. None when the text breaks lines anywhere
    # but at LF or CRLF: the interface counts lines only at those, and must leave out the same ones.
    whole_sections: list[tuple[int, int]]


def meeting_date(started_at: str) -> date:
    """The meeting's day on this PC's clock."""
    return datetime.fromisoformat(started_at).astimezone().date()


def match_key(task: str) -> str:
    """The task as it is compared across summary versions: case, marks, spacing and punctuation dropped."""
    text = unicodedata.normalize("NFKC", task).casefold()
    return " ".join(re.findall(r"\w+", text))


def extract(
    summary_markdown: str, day: date, people: frozenset[str] = frozenset(), version: int = VERSION
) -> Extraction:
    """The items of every action items section. A line that starts with one of the people (as name_starts
    gives them) is theirs. With an earlier version, the lines and tasks are those that a run which went by
    that version of the words found; their owners and deadlines are not."""
    items: list[ExtractedItem] = []
    whole: list[tuple[int, int]] = []
    lines = summary_lines(summary_markdown, version)
    i = 0
    while i < len(lines):
        line = lines[i]
        if line.heading is None or line.level is None or not is_action_heading(line.heading, version):
            i += 1
            continue
        end = i + 1
        while end < len(lines) and not _ends_section(lines[end], line.level, version):
            end += 1
        found, clean = _section_items(lines[i + 1 : end], day, people, version)
        items.extend(found)
        if clean:
            whole.append((line.index, lines[end - 1].index + 1))
        i = end
    return Extraction(items, [] if _OTHER_BREAKS.search(summary_markdown) else whole)


def is_action_heading(name: str, version: int = VERSION) -> bool:
    """An action items heading, also with a note in brackets: "Action items (task - owner - deadline)"."""
    return "action" in (section_kind(name, version), section_kind(without_note(name).strip(), version))


def _ends_section(line, level: int, version: int) -> bool:
    # Sub-headings group the items (often by owner); a heading as high, or a known section, ends it.
    if line.heading is None or line.level is None:
        return False
    return (
        line.level <= level
        or is_known_section(line.heading, version)
        or is_action_heading(line.heading, version)
    )


def _section_items(
    lines, day: date, people: frozenset[str], version: int
) -> tuple[list[ExtractedItem], bool]:
    items: list[ExtractedItem] = []
    clean = True
    said_none = False
    # The open table's columns; empty for a table without a task column, which holds no items.
    columns: list[str] = []
    in_table = False
    indent: int | None = None
    # The group label above the items since it, and where they start in items.
    label: str | None = None
    group_start = 0
    # The lines whose owner is only the first word of their sentence.
    said: set[int] = set()

    def close_group() -> bool:
        if label is None:
            return True
        group = items[group_start:]
        owner = _label_owner(label)
        # "Kari gets the list" under the label "Ola" is Ola's; "Send the list - Kari - Friday" is not.
        if not group or owner is None:
            return False
        others = {item.line for item in group if item.owner and not _is_first_name(item.owner, owner)}
        if others - said:
            # The label says something the items do not: show the section as it is.
            return False
        # The label may be a topic, such as "Budget": someone the app knows comes before that.
        kept = set() if _is_known(owner, people) else others
        items[group_start:] = [item if item.line in kept else replace(item, owner=owner) for item in group]
        return not kept

    for line in lines:
        raw = line.text
        if line.heading is not None and not line.fenced:
            clean = close_group() and clean
            label = _label_text(raw)
            group_start = len(items)
            in_table = False
            continue
        row = _TABLE_ROW.match(raw)
        was_table, in_table = in_table, bool(row)
        if not raw.strip():
            continue
        if line.fenced:
            clean = False
            continue
        if row:
            if _TABLE_RULE.match(row.group(1)):
                # Without heads it is not sure what the columns are.
                clean = clean and was_table
                continue
            cells = [plain_text(c).strip() for c in row.group(1).split("|")]
            if not was_table:
                names = [c.lower().rstrip(":") for c in cells]
                columns = [_TABLE_HEADERS.get(n, "") for n in names]
                # Of two heads for the same, such as "Action" and "Task", an item has only the last.
                columns = [c if c not in columns[i:] else "" for i, c in enumerate(columns, start=1)]
                if not any(n in every("task_column", version) for n in names):
                    columns = []
                clean = clean and bool(columns)
            elif columns:
                item, all_kept = _table_item(cells, columns, day)
                if item:
                    items.append(replace(item, line=line.index))
                    clean = clean and all_kept
                elif any(cells):
                    # A row is only dropped when it says none; one without a task is not an item.
                    if all_kept and cells[columns.index("task")]:
                        said_none = True
                    else:
                        clean = False
            continue
        bullet = BULLET.match(raw)
        if bullet:
            depth = len(raw) - len(raw.lstrip())
            if indent is None:
                indent = depth
            if depth > indent + 1:
                # A nested point belongs to the item above; it is not an item of its own.
                clean = False
                continue
            text = bullet.group(1)
        else:
            text = raw.strip()
        if is_none_line(text):
            said_none = True
            continue
        if _is_sample(text) and version >= _MORE_SHAPES:
            continue
        read = _read_line(text, people, version)
        if not bullet and read.sentence:
            # A plain sentence such as "These were agreed:" is not an item.
            clean = False
            continue
        if read.task:
            items.append(ExtractedItem(read.task, read.owner, read.due, parse_due(read.due, day), line.index))
            clean = clean and read.all_kept
            if read.said:
                said.add(line.index)
        else:
            clean = False
    clean = close_group() and clean
    # An empty section is not whole: there is nothing to show in its place.
    return items, clean and (bool(items) or said_none)


def _is_first_name(name: str, whole: str) -> bool:
    """Whether the name is the whole one, or the first name of that one person."""
    name, whole = name.casefold(), whole.casefold()
    return name == whole or (whole.startswith(f"{name} ") and not _AND.search(whole))


def _label_text(raw: str) -> str:
    text = plain_text(_LABEL_HASHES.sub("", raw.strip())).strip().rstrip(":").strip()
    return _LABEL_NUMBER.sub("", text)


def _label_owner(label: str) -> str | None:
    """A group label ("Speaker 1") as the owner of its items; None for a generic word ("Other"), a time
    ("Next week") or anything longer than a name."""
    label = _OWNER_LABEL.sub("", label).strip()
    if not label or len(label) > MAX_LABEL_CHARS or len(label.split()) > MAX_LABEL_WORDS:
        return None
    simple = _simple(label)
    if simple in _GENERIC_LABELS or simple in MISSING or _NOT_AN_OWNER.search(label):
        return None
    if parse_due(label, _ANY_DAY).date is not None or _WEEKDAY_ONLY.match(simple):
        return None
    return sure_owner(label)


def _table_item(cells: list[str], columns: list[str], day: date) -> tuple[ExtractedItem | None, bool]:
    """The row's item, and whether it says all that the row does. No item says all of "None"."""
    if len(cells) != len(columns):
        text = " | ".join(c for c in cells if c)
        item = ExtractedItem(_clip(text, MAX_TASK_CHARS), None, None, Due(None)) if text else None
        return item, len(text) <= MAX_TASK_CHARS
    fields = {name: cell for name, cell in zip(columns, cells, strict=True) if name}
    task = fields.get("task", "")
    if not task or is_none_line(task):
        # "None" says that there are no tasks, but not beside a cell that says something.
        return None, not any(_present(cell) and not is_none_line(cell) for cell in cells)
    owner = sure_owner(fields.get("owner", ""))
    due_text = _present(fields.get("due", ""))
    others = [cell for name, cell in zip(columns, cells, strict=True) if not name]
    if others and not columns[0] and re.fullmatch(r"#?\d+[.)]?", others[0]):
        # The number of the row says nothing.
        others = others[1:]
    all_kept = (
        (owner is not None or _present(fields.get("owner", "")) is None)
        and not any(_present(cell) for cell in others)
        and len(task) <= MAX_TASK_CHARS
    )
    return ExtractedItem(_clip(task, MAX_TASK_CHARS), owner, due_text, parse_due(due_text, day)), all_kept


def is_none_line(text: str) -> bool:
    simple = _simple(text)
    return simple in MISSING or bool(_NONE_LINE.match(simple))


@dataclass(frozen=True)
class _Line:
    task: str
    owner: str | None = None
    due: str | None = None
    # False when the line says something that is in none of the three.
    all_kept: bool = True
    # Not in any of the shapes with an owner or a deadline.
    sentence: bool = False
    # The owner is only what the sentence starts with.
    said: bool = False


def split_line(text: str, people: frozenset[str] = frozenset()) -> tuple[str, str | None, str | None]:
    """(task, owner, due) of a line, with "not stated" as missing. A line of a shape that is not known is
    all task."""
    line = _read_line(text, people, VERSION)
    return line.task, line.owner, line.due


def name_starts(names: Iterable[str]) -> frozenset[str]:
    """What a line about one of these people can start with: the whole name, and the first name."""
    whole = {" ".join(name.split()) for name in names}
    first = {name.split()[0] for name in whole if name}
    return frozenset(n for n in whole | first if len(n) > 1 and n[0].isupper() and _is_name(n))


def _read_line(text: str, people: frozenset[str], version: int) -> _Line:
    plain = plain_text(text).strip()
    parts = _SEPARATOR.split(plain)
    if labelled := _labelled(version).match(plain):
        line = _in_order(labelled["task"], labelled["owner"], labelled["due"])
        if line and version < _MORE_SHAPES and len(parts) == 1:
            line = replace(line, sentence=not _was_found(labelled["owner"], labelled["due"], version))
    elif version < _MORE_SHAPES:
        line = _in_order(*parts) if len(parts) == 3 else None
    else:
        line = _bracketed(plain, people) or _dashed(plain, parts, people)
        if line is None:
            line = _starts_with_owner(plain, people, sentence=len(parts) == 1)
        elif not line.owner and line.all_kept and (first := _starts_with_owner(line.task, people)):
            # "Kari sends the offer - Friday".
            line = replace(first, due=line.due)
    return line or _Line(
        _clip(plain, MAX_TASK_CHARS), all_kept=len(plain) <= MAX_TASK_CHARS, sentence=len(parts) == 1
    )


def _was_found(owner: str, due: str, version: int) -> bool:
    """Whether the versions before _MORE_SHAPES took one of the two, by the words that they knew: a deadline,
    or an owner that is one person or a label."""
    missing = {*every("missing", version), *_NO_WORDS}
    if _simple(due) not in missing:
        return True
    unsure = rf"[(?/]|\b(?:{pattern('unsure_pattern', version)})\b"
    if _simple(owner) in missing or re.search(unsure, owner, re.IGNORECASE):
        return False
    labels = f"{pattern('me_pattern', version)}|{pattern('speaker_pattern', version)}"
    if re.fullmatch(labels, owner, re.IGNORECASE):
        return True
    words = owner.split()
    return len(words) <= 3 and all(w[0].isupper() and re.sub("[.-]", "", w).isalpha() for w in words)


def _in_order(task: str, owner: str, due: str) -> _Line | None:
    task = task.strip().rstrip(" :;,")
    owner = _OWNER_LABEL.sub("", owner.strip())
    due = _DUE_LABEL.sub("", due.strip()).rstrip(" .;")
    if not task or len(owner.split()) > MAX_OWNER_WORDS or len(due.split()) > MAX_DUE_WORDS:
        return None
    name = sure_owner(owner)
    all_kept = (name is not None or _present(owner) is None) and len(task) <= MAX_TASK_CHARS
    return _Line(_clip(task, MAX_TASK_CHARS), name, _present(due), all_kept)


def _bracketed(plain: str, people: frozenset[str]) -> _Line | None:
    """ "Send the offer (Kari - Friday)" or "(Kari, Friday)": only when it is sure who and when, since
    brackets hold all kinds of things, such as "(Friday, 4 December)" and "(Oslo, 14 January)"."""
    task, bracket, inside = plain.rstrip(" .").rpartition("(")
    parts = _BRACKET_SEPARATOR.split(inside[:-1].strip()) if inside.endswith(")") else []
    if not bracket or len(parts) != 2 or ")" in inside[:-1] or _SEPARATOR.search(task):
        return None
    owner, due = parts
    if _is_missing(owner):
        return _in_order(task, "", due) if _is_clear_day(due) else None
    if not _is_known(owner, people) and not _OWNER_LABEL.match(owner):
        return None
    return _in_order(task, owner, due) if _is_clear_day(due) or _is_missing(due) else None


def _dashed(plain: str, parts: list[str], people: frozenset[str]) -> _Line | None:
    """The parts between dashes: "task - owner - deadline", also with the owner first, with more dashes in
    the task, or with one of the two left out."""
    if len(parts) == 1:
        return None
    first, last = parts[0], parts[-1]
    starts = _is_known(first, people)
    if len(parts) == 2:
        if _OWNER_LABEL.match(last) or _is_known(last, people):
            return _in_order(first, last, "")
        if starts:
            # "Kari - Friday" has no task.
            return _in_order(last, first, "") if not _is_clear_day(last) else None
        return _in_order(first, "", last) if _DUE_LABEL.match(last) or _is_clear_day(last) else None
    middle = _OWNER_LABEL.sub("", parts[-2])
    dashes = list(_SEPARATOR.finditer(plain))
    before_last = plain[: dashes[-1].start()]
    closed = _is_clear_day(last) or _is_missing(last)
    if starts and not _is_known(middle, people) and not _is_missing(middle):
        # "Kari - Send the offer - next month", and "Kari - Send the offer - when Berg has seen it".
        short = len(last.split()) <= MAX_SHORT_DUE_WORDS and not _is_known(last, people)
        closed = closed or (len(parts) == 3 and short)
        rest = (before_last if closed else plain)[dashes[0].end() :]
        return _in_order(rest, first, last if closed else "")
    if len(parts) == 3:
        if not _is_name(first) or sure_owner(middle) or _is_missing(middle) or _UNCLEAR.search(middle):
            return _in_order(*parts)
        # "Jonas - Send the offer - Friday": Jonas may be a person or a topic, so both stay in the task.
        return _in_order(before_last, "", last) if closed else None
    if (
        _is_known(middle, people)
        or _OWNER_LABEL.match(parts[-2])
        or (closed and (sure_owner(middle) or _is_missing(middle)))
    ):
        return _in_order(plain[: dashes[-2].start()], middle, last)
    return None


def _starts_with_owner(plain: str, people: frozenset[str], sentence: bool = False) -> _Line | None:
    """ "Kari sends the offer" and "Kari: send the offer" are Kari's; the first stays as it is."""
    match = _start(people).match(plain)
    if not match:
        return None
    task = plain[match.end() :].strip() if match["colon"] else plain
    all_kept = len(task) <= MAX_TASK_CHARS
    owner = match["owner"] or match["said"]
    return _Line(_clip(task, MAX_TASK_CHARS), owner, None, all_kept, sentence, said=not match["colon"])


@lru_cache(maxsize=64)
def _start(people: frozenset[str]) -> re.Pattern:
    names = "|".join(re.escape(name) for name in sorted(people, key=len, reverse=True)) or r"(?!)"
    # The last + stops the search from trying every way to read a long list of names.
    several = rf"(?:{names})(?:(?:{_AND.pattern})(?:{names}))*+"
    speaker = rf"(?i:{pattern('speaker_pattern')})"
    # Only before a word that says what someone does: "Mark the tickets" and "Kari or Ola sends it" name
    # nobody. "I" is another word in Danish, so "me" goes with the words of its own language.
    does = rf"(?=\s+(?:%s)\b(?!['’]|\s+(?:{pattern('unsure_pattern')})\b))"
    me = "|".join(rf"(?i:{w.me_pattern}){does % w.does_pattern}" for w in LANGUAGES if w.me_pattern)
    return re.compile(
        rf"(?P<owner>{several}|(?i:{pattern('me_pattern')})|{speaker})(?P<colon>\s*:(?=\s+\S))"
        rf"|(?P<said>(?:{several}|{speaker}(?<=\d)){does % pattern('does_pattern')}|{me})"
    )


def _is_known(value: str, people: frozenset[str]) -> bool:
    """Whether the value is surely who: people of the meetings, or labels a transcript line starts with."""
    return all(name in people or _SPEAKER_LABEL.fullmatch(name) for name in _AND.split(value.strip()))


def _is_missing(value: str) -> bool:
    return bool(value.strip()) and _present(value) is None


def _is_clear_day(value: str) -> bool:
    """Whether the value can only be a deadline: not "1.2" or "3 days", and not "Tor", who may be a person."""
    value = _DUE_LABEL.sub("", value)
    # The end of "(Monday - Friday)" is not one either.
    whole = value.count("(") == value.count(")")
    bare = _simple(without_note(value) or value)
    return whole and parse_due(value, _ANY_DAY).date is not None and not _MAYBE_A_DAY.match(bare)


def _is_sample(text: str) -> bool:
    """The template's own "task - owner - deadline", which small models copy."""
    names = [_simple(part).strip("<>") for part in _SEPARATOR.split(plain_text(text))]
    return [_TABLE_HEADERS.get(name) for name in names] == ["task", "owner", "due"]


def sure_owner(value: str) -> str | None:
    """Who the summary was sure of, as names alone, one or more, or a team: "Kari (unclear)", "probably
    Kari" or "Kari took the lead" is no owner."""
    names = _AND.split(value.strip())
    if any(_UNCLEAR.search(name) or not _is_person(name) for name in names):
        return None
    return _present(value)


def people_in(owner: str) -> list[str]:
    """The people of an owner, each alone: "Kari og Ola" is two. What someone typed can be any text, and
    there only a comma is sure to be between two."""
    names = _AND.split(owner.strip())
    if all(_is_person(name) for name in names):
        return names
    return [name for part in owner.split(",") if (name := part.strip())]


def each_person(owner: str, name_of: Callable[[str], str]) -> str:
    """The owner with each of its people under another name, once each, and the words between them kept."""
    several = len(people_in(owner)) > 1
    parts = re.split(f"({_AND.pattern})", owner, flags=re.IGNORECASE) if several else [owner]
    text = ""
    seen: set[str] = set()
    for i in range(0, len(parts), 2):
        name = name_of(parts[i])
        if name.casefold() not in seen:
            text += (parts[i - 1] if text else "") + name
            seen.add(name.casefold())
    return text


def _is_person(value: str) -> bool:
    if _TEAM.fullmatch(value):
        return not _NOT_A_TEAM.search(value)
    return _is_name(value) and value.casefold() not in _DAY_NAMES


def _is_name(value: str) -> bool:
    """One to three capitalised words, or a label a transcript line starts with."""
    if _SPEAKER_LABEL.fullmatch(value):
        return True
    words = [w for i, w in enumerate(value.split()) if i == 0 or w not in _NAME_PARTICLES]
    return 0 < len(words) <= 3 and all(
        w[0].isupper() and re.sub(r"[.'’-]", "", w).isalpha() for w in words
    )


def _present(value: str) -> str | None:
    value = value.strip()
    if not value or _simple(value) in MISSING:
        return None
    return _clip(value, MAX_FIELD_CHARS)


def _simple(text: str) -> str:
    text = _MARKS.sub("", plain_text(text)).strip().rstrip(".!:;,").strip().lower()
    return " ".join(text.split())


def _clip(text: str, limit: int) -> str:
    return text if len(text) <= limit else text[: limit - 1].rstrip() + "…"


# Due dates

_MONTHS = {name: number + 1 for name, number in numbered("months").items()}
_WEEKDAYS = numbered("weekdays")
_NUMBERS = {name: number + 1 for name, number in numbered("numbers").items()}
# The short forms are left out, since Tor is a name too.
_DAY_NAMES = frozenset(name for name in _WEEKDAYS if len(name) > 4)
_MONTH = "|".join(sorted(_MONTHS, key=len, reverse=True))
_WEEKDAY = "|".join(sorted(_WEEKDAYS, key=len, reverse=True))
_ORDINAL = pattern("ordinal_pattern")
_PREFIX = re.compile(rf"^(?:{_any('before')})\s+")
_ISO = re.compile(r"^(\d{4})-(\d{2})-(\d{2})$")
_DAY_MONTH = re.compile(rf"^(\d{{1,2}})(?:{_ORDINAL}|\.)?\s+(?:of\s+)?({_MONTH})\.?,?(?:\s+(\d{{4}}))?$")
_MONTH_DAY = re.compile(rf"^({_MONTH})\.?\s+(\d{{1,2}})(?:{_ORDINAL})?,?(?:\s+(\d{{4}}))?$")
_DOTTED = re.compile(r"^(\d{1,2})\.(\d{1,2})(?:\.(\d{4}|\d{2}))?$")
_SLASHED = re.compile(r"^(\d{1,2})/(\d{1,2})(?:/(\d{4}))?$")
# Also "Freitag, den 8. Januar" and "fredag den 8. januar".
_LEADING_WEEKDAY = re.compile(rf"^(?:{_WEEKDAY})\.?,?\s+(?:de[nm]\s+)?(?=\d|{_MONTH})")
_NEXT = pattern("next_pattern")
_WEEKDAY_ONLY = re.compile(rf"^(?:(?:{_NEXT}|{pattern('this_pattern')})\s+)?({_WEEKDAY})$")
_NEXT_WEEKDAY = re.compile(rf"^(?:{_NEXT})\s")
_WEEK_UNITS = frozenset(every("week_unit"))
_IN_SPAN = re.compile(
    rf"^(?:{_any('within')})?\s*(\d{{1,2}}|{'|'.join(_NUMBERS)})\s+({_any('day_unit')}|{_any('week_unit')})$"
)
_MAYBE_A_DAY = re.compile(
    rf"^(?:\d{{1,2}}[./]\d{{1,2}}|(?:\d{{1,2}}|{'|'.join(_NUMBERS)})\s+(?:{_any('day_unit')}|{_any('week_unit')})"
    rf"|{'|'.join(_WEEKDAYS.keys() - _DAY_NAMES)})$"
)
_WEEK_NUMBER = re.compile(rf"^(?:{pattern('week_number_pattern')})\s*(\d{{1,2}})$")
_END_OF = re.compile(rf"^(?:{pattern('end_of_pattern')})\s+({_MONTH})$")
_BEFORE_CHRISTMAS = re.compile(rf"^(?:{pattern('before_christmas_pattern')})$")
_TIME = re.compile(rf",?\s+(?:{pattern('time_pattern')})$")
_NEXT_WEEK = re.compile(rf"^(?:{pattern('next_week_pattern')})$")
_THIS_WEEK = re.compile(rf"^(?:{pattern('this_week_pattern')})$")
_END_OF_MONTH = re.compile(rf"^(?:{pattern('end_of_month_pattern')})$")
_RELATIVE_DAYS = {
    word: days
    for days, field in enumerate(("today", "tomorrow", "day_after_tomorrow"))
    for word in every(field)
}


def parse_due(text: str | None, day: date) -> Due:
    """The date a deadline names, when that is clear. Weekdays and weeks are counted from the meeting's
    day and marked approximate; anything else, such as "soon" or 3/4, gets no date."""
    if not text:
        return Due(None)
    # "Friday (tentative)" is Friday.
    value = whole = _simple(without_note(text) or text)
    while (stripped := _PREFIX.sub("", value)) != value:
        value = stripped
    value = _LEADING_WEEKDAY.sub("", value)

    if match := _ISO.match(value):
        return Due(_date(int(match[1]), int(match[2]), int(match[3])))
    if match := _DAY_MONTH.match(value):
        return Due(_day_month(int(match[1]), _MONTHS[match[2]], match[3], day))
    if match := _MONTH_DAY.match(value):
        return Due(_day_month(int(match[2]), _MONTHS[match[1]], match[3], day))
    if match := _DOTTED.match(value):
        return Due(_day_month(int(match[1]), int(match[2]), match[3], day))
    if match := _SLASHED.match(value):
        first, second = int(match[1]), int(match[2])
        if first > 12 >= second:
            return Due(_day_month(first, second, match[3], day))
        if second > 12 >= first:
            return Due(_day_month(second, first, match[3], day))
        if first == second:
            return Due(_day_month(first, first, match[3], day))
        return Due(None)
    for said in (value, whole):
        if said in _RELATIVE_DAYS:
            return Due(day + timedelta(days=_RELATIVE_DAYS[said]))
    if match := _WEEKDAY_ONLY.match(value):
        if _NEXT_WEEKDAY.match(value):
            # The coming one or the one in the week after: either could be meant.
            return Due(None)
        ahead = (_WEEKDAYS[match[1]] - day.weekday() - 1) % 7 + 1
        return Due(day + timedelta(days=ahead), approximate=True)
    if _NEXT_WEEK.match(value):
        return Due(day + timedelta(days=7 - day.weekday() + 4), approximate=True)
    if _THIS_WEEK.match(value):
        return Due(max(day, day + timedelta(days=4 - day.weekday())), approximate=True)
    if _END_OF_MONTH.match(value):
        return Due(day.replace(day=monthrange(day.year, day.month)[1]), approximate=True)
    # Also as it was written: "inden for to uger" starts with a word that goes before a day too.
    if match := _IN_SPAN.match(value) or _IN_SPAN.match(whole):
        count = int(match[1]) if match[1].isdigit() else _NUMBERS[match[1]]
        unit = 7 if match[2] in _WEEK_UNITS else 1
        return Due(day + timedelta(days=count * unit), approximate=True)
    if match := _WEEK_NUMBER.match(value):
        friday = _soonest(day, lambda year: _friday(year, int(match[1])))
        return Due(friday, approximate=friday is not None)
    if match := _END_OF.match(value):
        month = _MONTHS[match[1]]
        last = _soonest(day, lambda year: date(year, month, monthrange(year, month)[1]))
        return Due(last, approximate=True)
    if _BEFORE_CHRISTMAS.match(whole):
        return Due(_soonest(day, lambda year: date(year, 12, 23), past_days=0), approximate=True)
    # "Monday morning" and "10 January at 12" are more than the day alone.
    if (without_time := _TIME.sub("", value)) != value:
        due = parse_due(without_time, day)
        return replace(due, approximate=due.date is not None)
    return Due(None)


def _friday(year: int, week: int) -> date | None:
    try:
        return date.fromisocalendar(year, week, 5)
    except ValueError:
        return None


def _soonest(
    meeting: date, in_year: Callable[[int], date | None], past_days: int = PAST_DAYS_FOR_NEXT_YEAR
) -> date | None:
    """The day in the meeting's year, or in the next one when it was too long before the meeting."""
    found = in_year(meeting.year)
    return in_year(meeting.year + 1) if found and (meeting - found).days > past_days else found


def _date(year: int, month: int, day: int) -> date | None:
    try:
        return date(year, month, day)
    except ValueError:
        return None


def _day_month(day_of_month: int, month: int, year: str | None, meeting: date) -> date | None:
    if year:
        full = int(year) + (2000 if len(year) == 2 else 0)
        return _date(full, month, day_of_month)
    found = _date(meeting.year, month, day_of_month)
    if found is None and month == 2 and day_of_month == 29:
        found = _date(meeting.year + 1, month, day_of_month)
    if found is not None and found < meeting - timedelta(days=PAST_DAYS_FOR_NEXT_YEAR):
        found = _date(meeting.year + 1, month, day_of_month)
    return found
