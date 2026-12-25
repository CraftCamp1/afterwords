"""Which action item of a meeting is which task of its new summary. An item keeps its tick and what the person
changed, so these must not go to another task. Where nothing tells which task an item is, one that the person
has touched is none of them, and stays in the list as it was."""

import itertools
from collections import Counter
from collections.abc import Sequence
from dataclasses import dataclass
from operator import attrgetter


@dataclass(frozen=True)
class Said:
    """What an item or a task says, as far as it is compared. The owner of a line without one is the label
    over it, and `first_part` is the task up to its first dash."""

    read_from: str | None
    line: str
    task: str
    first_part: str
    owner: str
    due: str
    done: bool = False
    edited: bool = False
    in_summary: bool = True


# What an item and a task have in common, the most first, and whether that is all they say.
_IN_COMMON = (
    (attrgetter("read_from"), True),
    (attrgetter("line", "owner", "due"), True),
    (attrgetter("task", "owner", "due"), True),
    (attrgetter("line", "owner"), False),
    (attrgetter("task", "owner"), False),
    (attrgetter("line", "due"), False),
    (attrgetter("task", "due"), False),
    (attrgetter("line"), False),
    (attrgetter("task"), False),
)


def pairs(items: Sequence[Said], tasks: Sequence[Said]) -> list[int | None]:
    """For each task of the summary the place in `items` of the one that has it already, if any."""
    found: list[int | None] = [None] * len(tasks)
    left = dict.fromkeys(range(len(items)))
    # The ones that could be several tasks. What they are is not known in a later round either.
    unclear: set[int] = set()
    stood, stands = _places(items), _places(tasks)
    current = {item.first_part for item in items if item.in_summary}

    for part, is_all in _IN_COMMON:
        alike: dict[object, tuple[list[int], list[int]]] = {}
        for i in left:
            # One that was gone from the summary is not one of several that changed.
            if is_all or items[i].in_summary or items[i].first_part not in current:
                alike.setdefault(part(items[i]), ([], []))[0].append(i)
        for t, task in enumerate(tasks):
            if found[t] is None and (both := alike.get(part(task))):
                both[1].append(t)
        for mine, new in alike.values():
            if not new:
                continue
            same: dict[int, int] = {}
            if len(mine) != len(new):
                # As many of them as before, so the one that stands where it stood is the same.
                at = {place: i for i in mine if (place := stood[i])}
                same = {t: at[stands[t]] for t in new if stands[t] in at}
            of_items = [i for i in mine if i not in same.values()]
            of_tasks = [t for t in new if t not in same]
            is_either = len(of_items) == len(of_tasks) or _is_either(
                [items[i] for i in of_items], [tasks[t] for t in of_tasks], is_all
            )
            if not is_either or not unclear.isdisjoint(of_items):
                unclear.update(i for i in of_items if items[i].done or items[i].edited)
                of_items = [i for i in of_items if i not in unclear]
            for t, i in itertools.chain(same.items(), zip(of_tasks, of_items, strict=False)):
                found[t] = i
                del left[i]
    return found


def _is_either(items: Sequence[Said], tasks: Sequence[Said], is_all: bool) -> bool:
    """Whether it makes no difference which of the items is which of the tasks."""
    if len(items) < len(tasks):
        return is_all or len({task.read_from for task in tasks}) == 1
    return all(item.done and not item.edited for item in items)


def _places(said: Sequence[Said]) -> list[tuple[str, int, int] | None]:
    """Where each one of the summary stands among those that start with the same words, and how many these
    are."""
    many = Counter(one.first_part for one in said if one.in_summary)
    before: Counter[str] = Counter()
    places: list[tuple[str, int, int] | None] = []
    for one in said:
        first_part = one.first_part
        places.append((first_part, before[first_part], many[first_part]) if one.in_summary else None)
        before[first_part] += one.in_summary
    return places
