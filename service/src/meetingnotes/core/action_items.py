"""Action items from a meeting summary, without an engine: the action items section's lines split into
task, owner and due as the template asks ("task - owner - deadline"). Nothing is guessed: a line that
does not split cleanly is all task. English and Norwegian."""
import re
import unicodedata
from calendar import monthrange
from dataclasses import dataclass, replace
from datetime import date, datetime, timedelta

from meetingnotes.core.code_match import BULLET, is_known_section, plain_text, section_kind, summary_lines

MAX_TASK_CHARS = 500
MAX_FIELD_CHARS = 100
# An owner or a deadline is a few words; a longer part means the dashes were part of the task.
MAX_OWNER_WORDS = 6
MAX_DUE_WORDS = 8
# A deadline without a year this long before the meeting is next year's ("by 10 January" in December).
PAST_DAYS_FOR_NEXT_YEAR = 31
# A sub-heading over a group of items is taken as their owner only when it is this short.
MAX_LABEL_WORDS = 4
MAX_LABEL_CHARS = 40

_SEPARATOR = re.compile(r"\s+[-–—|]\s+")
_LABELLED = re.compile(
    r"^(?P<task>.+?)\s*\(\s*(?:owner|responsible|ansvarlig|eier)\s*:\s*(?P<owner>[^,;()]+?)\s*[,;]\s*"
    r"(?:deadline|due|frist)\s*:\s*(?P<due>[^()]+?)\s*\)\s*\.?$",
    re.IGNORECASE,
)
_OWNER_LABEL = re.compile(r"^(?:owner|responsible|ansvarlig|eier)\s*:\s*", re.IGNORECASE)
_DUE_LABEL = re.compile(r"^(?:deadline|due|due date|frist|tidsfrist)\s*:\s*", re.IGNORECASE)
_TABLE_ROW = re.compile(r"^\s*\|(.*)\|\s*$")
_TABLE_RULE = re.compile(r"^[\s|:-]+$")
_OTHER_BREAKS = re.compile(r"\r(?!\n)|[\v\f\x1c-\x1e\x85\u2028\u2029]")
_LABEL_HASHES = re.compile(r"^\s*#+\s*|\s*#+\s*$")
_LABEL_NUMBER = re.compile(r"^\d+[.)]\s*")
# A group label that names a time, a reason or a sentence is not an owner.
_NOT_AN_OWNER = re.compile(
    r"[.,;!?]|^(?:before|after|by|until|from|for|when|during|this|next|før|etter|innen|til|fra|når|under|"
    r"denne|neste)\b",
    re.IGNORECASE,
)
_GENERIC_LABELS = frozenset({
    "other", "others", "general", "misc", "miscellaneous", "various", "rest", "everything else", "all",
    "everyone", "team", "annet", "andre", "generelt", "diverse", "øvrig", "øvrige", "resten", "alle",
    "felles", "teamet",
})
_MARKS = re.compile(r"[*_`~\[\]()\"“”«»]")

_UNCLEAR = re.compile(
    r"[(?/]|\b(?:trolig|kanskje|muligens|antagelig|usikker|uklart|foresl\S*|probably|maybe|possibly|likely"
    r"|unclear|unsure|suggested|tbd|ikke|not|eller|or)\b",
    re.IGNORECASE,
)

_SPEAKER_LABEL = re.compile(r"me|meg|jeg|i|others|andre|speaker \d+", re.IGNORECASE)

MISSING = frozenset(
    part.strip()
    for part in """
    not stated|not specified|not mentioned|not given|not set|not decided|unknown|unclear|unassigned|none|
    n/a|na|tbd|tba|-|--|—|–|?|ikke oppgitt|ikke angitt|ikke nevnt|ikke spesifisert|ikke bestemt|ikke satt|
    ukjent|uklart|ingen|ikke avklart|ikke tydelig|not clear
    """.split("|")
)
_NONE_LINE = re.compile(
    r"^(?:none|no|ingen|nothing|not stated|ikke oppgitt)"
    r"(?:\s+(?:action items?|actions|tasks|follow-ups?|next steps|were agreed|agreed|tiltak|aksjonspunkter|"
    r"oppgaver|handlingspunkter|oppfølgingspunkter|gjøremål|ble avtalt|avtalt|stated|mentioned|nevnt|"
    r"oppgitt|identified|identifisert|was|were|ble)){0,4}$"
)
_TABLE_HEADERS = {
    "task": "task", "action": "task", "action item": "task", "item": "task", "what": "task",
    "oppgave": "task", "tiltak": "task", "aksjonspunkt": "task", "hva": "task",
    "owner": "owner", "responsible": "owner", "who": "owner", "ansvarlig": "owner", "eier": "owner",
    "hvem": "owner",
    "deadline": "due", "due": "due", "due date": "due", "when": "due", "frist": "due", "tidsfrist": "due",
    "når": "due",
}


@dataclass(frozen=True)
class Due:
    date: date | None
    # Worked out from the meeting's date ("Friday", "next week"), not written as a date.
    approximate: bool = False


@dataclass(frozen=True)
class ExtractedItem:
    task: str
    owner: str | None
    due_text: str | None
    due: Due


@dataclass(frozen=True)
class Extraction:
    items: list[ExtractedItem]
    # Line ranges (start, end exclusive) of action item sections whose every line became an item or
    # said there were none, so the items can stand in for them.
    whole_sections: list[tuple[int, int]]


def meeting_date(started_at: str) -> date:
    """The meeting's day on this PC's clock."""
    return datetime.fromisoformat(started_at).astimezone().date()


def match_key(task: str) -> str:
    """The task as it is compared across summary versions: case, marks, spacing and punctuation dropped."""
    text = unicodedata.normalize("NFKC", task).casefold()
    return " ".join(re.findall(r"\w+", text))


def extract(summary_markdown: str, day: date) -> Extraction:
    items: list[ExtractedItem] = []
    whole: list[tuple[int, int]] = []
    lines = summary_lines(summary_markdown)
    i = 0
    while i < len(lines):
        line = lines[i]
        if line.heading is None or line.level is None or not is_action_heading(line.heading):
            i += 1
            continue
        end = i + 1
        while end < len(lines) and not _ends_section(lines[end], line.level):
            end += 1
        found, clean = _section_items(lines[i + 1 : end], day)
        items.extend(found)
        if clean:
            whole.append((line.index, lines[end - 1].index + 1))
        i = end
    return Extraction(items, whole)


def _without_note(text: str) -> str:
    """The text without a note in brackets at its end: "Friday (tentative)" is "Friday"."""
    end = text.rstrip()
    if not end.endswith(")"):
        return text
    # From the first "(" after the ")" before, found without a regex, which is slow on many "(".
    start = end.find("(", end.rfind(")", 0, -1) + 1)
    return text if start == -1 else end[:start].rstrip()


def is_action_heading(name: str) -> bool:
    """An action items heading, also with a note in brackets: "Action items (task - owner - deadline)"."""
    return section_kind(name) == "action" or section_kind(_without_note(name).strip()) == "action"


def _ends_section(line, level: int) -> bool:
    # Sub-headings group the items (often by owner); a heading as high, or a known section, ends it.
    if line.heading is None or line.level is None:
        return False
    return line.level <= level or is_known_section(line.heading) or is_action_heading(line.heading)


def whole_sections(summary_markdown: str) -> list[tuple[int, int]]:
    """extract's whole_sections, or none when the text breaks lines anywhere but at LF or CRLF: the
    interface counts lines only at those, and must leave out the same ones."""
    if _OTHER_BREAKS.search(summary_markdown):
        return []
    return extract(summary_markdown, date.today()).whole_sections


def _section_items(lines, day: date) -> tuple[list[ExtractedItem], bool]:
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

    def close_group() -> bool:
        group = items[group_start:]
        owner = _label_owner(label) if label is not None else None
        if label is None:
            return True
        if not group or owner is None or any(item.owner for item in group):
            # The label says something the items do not: show the section as it is.
            return False
        items[group_start:] = [replace(item, owner=owner) for item in group]
        return True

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
                continue
            cells = [plain_text(c).strip() for c in row.group(1).split("|")]
            if not was_table:
                named = [_TABLE_HEADERS.get(c.lower().rstrip(":")) for c in cells]
                columns = [n or "" for n in named] if "task" in named else []
                clean = clean and bool(columns)
            elif columns:
                item = _table_item(cells, columns, day)
                if item:
                    items.append(item)
                elif any(cells):
                    # A task cell is only dropped when it says none; a row without one is not an item.
                    if cells[columns.index("task")]:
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
        task, owner, due_text = split_line(text)
        if not bullet and (owner is None and due_text is None) and not _SEPARATOR.search(text):
            # A plain sentence such as "These were agreed:" is not an item.
            clean = False
            continue
        if task:
            items.append(ExtractedItem(task, owner, due_text, parse_due(due_text, day)))
        else:
            clean = False
    clean = close_group() and clean
    # An empty section is not whole: there is nothing to show in its place.
    return items, clean and (bool(items) or said_none)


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
    if parse_due(label, date(2000, 1, 3)).date is not None or _WEEKDAY_ONLY.match(simple):
        return None
    return label


def _table_item(cells: list[str], columns: list[str], day: date) -> ExtractedItem | None:
    if len(cells) != len(columns):
        text = " | ".join(c for c in cells if c)
        return ExtractedItem(_clip(text, MAX_TASK_CHARS), None, None, Due(None)) if text else None
    fields = {name: cell for name, cell in zip(columns, cells, strict=True) if name}
    task = fields.get("task", "")
    if not task or is_none_line(task):
        return None
    owner = _owner(fields.get("owner", ""))
    due_text = _present(fields.get("due", ""))
    return ExtractedItem(_clip(task, MAX_TASK_CHARS), owner, due_text, parse_due(due_text, day))


def is_none_line(text: str) -> bool:
    simple = _simple(text)
    return simple in MISSING or bool(_NONE_LINE.match(simple))


def split_line(text: str) -> tuple[str, str | None, str | None]:
    """(task, owner, due) from "task - owner - deadline", with "not stated" as missing. A line of any
    other shape is all task."""
    plain = plain_text(text).strip()
    labelled = _LABELLED.match(plain)
    if labelled:
        parts = [labelled["task"], labelled["owner"], labelled["due"]]
    else:
        parts = _SEPARATOR.split(plain)
    if len(parts) == 3:
        task = parts[0].strip().rstrip(" :;,")
        owner = _OWNER_LABEL.sub("", parts[1].strip())
        due = _DUE_LABEL.sub("", parts[2].strip()).rstrip(" .;")
        if task and len(owner.split()) <= MAX_OWNER_WORDS and len(due.split()) <= MAX_DUE_WORDS:
            return _clip(task, MAX_TASK_CHARS), _owner(owner), _present(due)
    return _clip(plain, MAX_TASK_CHARS), None, None


def _owner(value: str) -> str | None:
    """An owner the summary was sure of, as a name alone: "Kari (unclear)", "probably Kari" or
    "Kari took the lead" is no owner."""
    owner = None if _UNCLEAR.search(value) else _present(value)
    return owner if owner and _is_name(owner) else None


def _is_name(value: str) -> bool:
    """One to three capitalised words, or a label a transcript line starts with."""
    if _SPEAKER_LABEL.fullmatch(value):
        return True
    words = value.split()
    return len(words) <= 3 and all(
        w[0].isupper() and w.replace(".", "").replace("-", "").isalpha() for w in words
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

_MONTHS = {
    name: number
    for number, names in enumerate(
        (
            ("january", "jan", "januar"),
            ("february", "feb", "februar"),
            ("march", "mar", "mars"),
            ("april", "apr"),
            ("may", "mai"),
            ("june", "jun", "juni"),
            ("july", "jul", "juli"),
            ("august", "aug"),
            ("september", "sep", "sept"),
            ("october", "oct", "oktober", "okt"),
            ("november", "nov"),
            ("december", "dec", "desember", "des"),
        ),
        start=1,
    )
    for name in names
}
_WEEKDAYS = {
    name: number
    for number, names in enumerate(
        (
            ("monday", "mon", "mandag", "man"),
            ("tuesday", "tue", "tues", "tirsdag", "tir"),
            ("wednesday", "wed", "onsdag", "ons"),
            ("thursday", "thu", "thur", "thurs", "torsdag", "tor", "tors"),
            ("friday", "fri", "fredag", "fre"),
            ("saturday", "sat", "lørdag", "lør"),
            ("sunday", "sun", "søndag", "søn"),
        )
    )
    for name in names
}
_NUMBERS = {
    "one": 1, "a": 1, "two": 2, "three": 3, "four": 4, "en": 1, "ett": 1, "ei": 1, "to": 2, "tre": 3,
    "fire": 4,
}
_MONTH = "|".join(sorted(_MONTHS, key=len, reverse=True))
_WEEKDAY = "|".join(sorted(_WEEKDAYS, key=len, reverse=True))
_PREFIX = re.compile(
    r"^(?:by|before|on|due|until|till|no later than|innen|før|på|til|senest|seinast|the|den)\s+"
)
_ISO = re.compile(r"^(\d{4})-(\d{2})-(\d{2})$")
_DAY_MONTH = re.compile(rf"^(\d{{1,2}})(?:st|nd|rd|th|\.)?\s+(?:of\s+)?({_MONTH})\.?,?(?:\s+(\d{{4}}))?$")
_MONTH_DAY = re.compile(rf"^({_MONTH})\.?\s+(\d{{1,2}})(?:st|nd|rd|th)?,?(?:\s+(\d{{4}}))?$")
_DOTTED = re.compile(r"^(\d{1,2})\.(\d{1,2})(?:\.(\d{4}|\d{2}))?$")
_SLASHED = re.compile(r"^(\d{1,2})/(\d{1,2})(?:/(\d{4}))?$")
_LEADING_WEEKDAY = re.compile(rf"^(?:{_WEEKDAY})\.?,?\s+(?=\d|{_MONTH})")
_WEEKDAY_ONLY = re.compile(rf"^(?:(?:next|this|coming|neste|denne|kommende|førstkommende)\s+)?({_WEEKDAY})$")
_NEXT_WEEKDAY = re.compile(r"^(?:next|neste)\s")
_IN_SPAN = re.compile(
    r"^(?:in|within|om)?\s*(\d{1,2}|" + "|".join(_NUMBERS) + r")\s+(days?|weeks?|dager?|uker?)$"
)
_NEXT_WEEK = re.compile(r"^(?:(?:the\s+)?end of\s+)?next week$|^(?:slutten av\s+)?neste (?:uke|veke)$")
_THIS_WEEK = re.compile(
    r"^(?:this week|(?:the\s+)?end of (?:the |this )?week|the weekend|denne (?:uka|uken|veka)|"
    r"slutten av (?:uka|uken|denne uka|denne uken)|helgen|ukeslutt)$"
)
_END_OF_MONTH = re.compile(
    r"^(?:(?:the\s+)?end of (?:the |this )?month|slutten av (?:måneden|denne måneden)|månedsslutt|"
    r"utgangen av måneden)$"
)
_RELATIVE_DAYS = {
    "today": 0, "i dag": 0, "idag": 0, "tomorrow": 1, "i morgen": 1, "imorgen": 1,
    "the day after tomorrow": 2, "i overmorgen": 2, "overmorgen": 2,
}


def parse_due(text: str | None, day: date) -> Due:
    """The date a deadline names, when that is clear. Weekdays and weeks are counted from the meeting's
    day and marked approximate; anything else, such as "soon" or 3/4, gets no date."""
    if not text:
        return Due(None)
    # "Friday (tentative)" is Friday.
    value = _simple(_without_note(text) or text)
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
    if value in _RELATIVE_DAYS:
        return Due(day + timedelta(days=_RELATIVE_DAYS[value]))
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
    if match := _IN_SPAN.match(value):
        count = int(match[1]) if match[1].isdigit() else _NUMBERS[match[1]]
        unit = 7 if match[2].startswith(("week", "uke")) else 1
        return Due(day + timedelta(days=count * unit), approximate=True)
    return Due(None)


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
