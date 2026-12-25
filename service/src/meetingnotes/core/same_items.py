"""Which action item of a meeting is which task of its new summary. An item keeps its tick and what the person
changed, so these must not go to another task. Where nothing tells which task an item is, one that the person
has touched is none of them, and stays in the list as it was."""

from collections import Counter, defaultdict
from collections.abc import Callable, Hashable, Iterable, Iterator, Sequence
from dataclasses import dataclass

# How much more it says that two have the person or the label in common than only the day, the line or the
# place.
_MUCH = 2
# Of more tasks with the same words than this, only those that are quite the same are found again.
MAX_COMPARED = 100


@dataclass(frozen=True)
class Said:
    """What an item or a task says, as far as it is compared; what it does not say is empty. `first_part` is
    the task up to its first dash, and `owner` only what the line itself has: the label over it can be a
    person too."""

    read_from: str | None
    line: str
    task: str
    first_part: str
    owner: str
    label: str
    due: str
    done: bool = False
    edited: bool = False
    in_summary: bool = True

    @property
    def who(self) -> str:
        return self.owner or self.label

    @property
    def is_touched(self) -> bool:
        return self.done or self.edited


# Two that have one of these in common say the same.
_THE_SAME: tuple[Callable[[Said], Hashable], ...] = (
    lambda said: said.read_from,
    lambda said: (said.task, said.label, said.owner, said.due),
)


def pairs(items: Sequence[Said], tasks: Sequence[Said]) -> list[int | None]:
    """For each task of the summary the place in `items` of the one that has it already, if any."""
    matching = _Matching(items, tasks)
    for part in _THE_SAME:
        matching.pair_same(part)
    matching.pair_alike([i for i, item in enumerate(items) if item.in_summary])
    # One that was gone is not one of several that changed, unless it says who it is for.
    listed = {item.first_part for item in items if item.in_summary}
    gone = [i for i, item in enumerate(items) if not item.in_summary]
    matching.pair_alike([i for i in gone if items[i].first_part not in listed])
    matching.pair_alike(gone, least=_MUCH)
    return matching.found


class _Matching:
    def __init__(self, items: Sequence[Said], tasks: Sequence[Said]) -> None:
        self.items = items
        self.tasks = tasks
        self.found: list[int | None] = [None] * len(tasks)
        self.left = set(range(len(items)))
        # The items that could be several tasks, and these tasks.
        self.unclear: set[int] = set()
        self.contested: set[int] = set()

    def pair_same(self, part: Callable[[Said], Hashable]) -> None:
        """Pair those that have this part in common."""
        same: defaultdict[Hashable, tuple[list[int], list[int]]] = defaultdict(lambda: ([], []))
        for i in sorted(self.left):
            same[part(self.items[i])][0].append(i)
        for t in self._free_tasks():
            same[part(self.tasks[t])][1].append(t)
        stayed = self._stayed()
        for mine, new in same.values():
            if len(mine) != len(new):
                of_mine = set(mine)
                for t in new:
                    if stayed.get(t) in of_mine:
                        self._pair([stayed[t]], [t])
                mine = [i for i in mine if i in self.left]
                new = [t for t in new if self.found[t] is None]
            self._pair_any(mine, new)

    def pair_alike(self, mine: Iterable[int], least: int = 0) -> None:
        """Pair those with the same words, the ones that have the most else in common first."""
        with_words: defaultdict[str, set[int]] = defaultdict(set)
        for i in self.left.intersection(mine):
            item = self.items[i]
            for words in (item.task, item.line or item.task):
                with_words[words].add(i)
        stayed = self._stayed()
        alike: defaultdict[int, list[tuple[int, int]]] = defaultdict(list)
        for t in self._free_tasks():
            task = self.tasks[t]
            same = with_words.get(task.task, set()) | with_words.get(task.line, set())
            if len(same) <= MAX_COMPARED:
                for i in same:
                    alike[_likeness(self.items[i], task) + (stayed.get(t) == i)].append((i, t))
        for likeness in sorted(alike, reverse=True):
            if likeness >= least:
                free = [(i, t) for i, t in alike[likeness] if i in self.left and self.found[t] is None]
                for group in _groups(free):
                    of_mine, new = sorted({i for i, _ in group}), sorted({t for _, t in group})
                    is_any = len(group) == len(of_mine) * len(new)
                    if len(of_mine) == len(new) and (only := _only_way(group)):
                        is_any = True
                        of_mine, new = [i for i, _ in only], [t for _, t in only]
                    self._pair_any(of_mine, new, is_any)

    def _pair_any(self, mine: list[int], new: list[int], is_any: bool = True) -> None:
        """Pair these in their order, as far as nothing that the person touched can go to another task.
        `is_any` is false when not each of the items is as much like each of the tasks."""
        if not (is_any and self._is_either(mine, new)):
            touched = {i for i in mine if self.items[i].is_touched}
            mine = [i for i in mine if i not in touched]
            if touched and new:
                self.unclear |= touched
                self.contested.update(new)
        self._pair(mine, new)

    def _is_either(self, mine: list[int], new: list[int]) -> bool:
        """Whether it makes no difference which of these items is which of the tasks."""
        if not self.unclear.isdisjoint(mine) or not self.contested.isdisjoint(new):
            return False
        if len(mine) > len(new):
            return all(self.items[i].done and not self.items[i].edited for i in mine)
        return len(mine) == len(new) or len({self.tasks[t].read_from for t in new}) == 1

    def _pair(self, mine: list[int], new: list[int]) -> None:
        for i, t in zip(mine, new, strict=False):
            self.found[t] = i
            self.left.remove(i)

    def _free_tasks(self) -> list[int]:
        return [t for t, i in enumerate(self.found) if i is None]

    def _stayed(self) -> dict[int, int]:
        """For each task that is left the item that stood in its place among those that start with the same
        words, when there are as many of them as before."""
        before, now = (defaultdict(list) for _ in range(2))
        for i in sorted(self.left):
            if self.items[i].in_summary:
                before[self.items[i].first_part].append(i)
        for t in self._free_tasks():
            now[self.tasks[t].first_part].append(t)
        return {
            t: i
            for words, places in now.items()
            if len(before[words]) == len(places)
            for t, i in zip(places, before[words], strict=True)
        }


def _likeness(item: Said, task: Said) -> int:
    """How much the two have in common besides their words."""
    is_theirs = item.who == task.who != "" and bool(item.owner or task.owner)
    return (
        _MUCH * is_theirs
        + _MUCH * (item.label == task.label != "")
        + (item.due == task.due != "")
        + (item.line == task.line != "")
    )


def _groups(alike: list[tuple[int, int]]) -> Iterator[list[tuple[int, int]]]:
    """The pairs of an item and a task, those that share one of the two together."""
    of_item, of_task = defaultdict(list), defaultdict(list)
    for i, t in alike:
        of_item[i].append(t)
        of_task[t].append(i)
    while of_item:
        group: list[tuple[int, int]] = []
        waiting = [next(iter(of_item))]
        while waiting:
            i = waiting.pop()
            for t in of_item.pop(i, []):
                group.append((i, t))
                waiting += of_task.pop(t, [])
        yield group


def _only_way(group: list[tuple[int, int]]) -> list[tuple[int, int]]:
    """These pairs with each item and each task once, when that can be done in one way only."""
    many = len({i for i, _ in group})
    found: list[tuple[int, int]] = []
    while group:
        of_item, of_task = Counter(i for i, _ in group), Counter(t for _, t in group)
        last = next(((i, t) for i, t in group if of_item[i] == 1 or of_task[t] == 1), None)
        if last is None:
            return []
        found.append(last)
        group = [(i, t) for i, t in group if i != last[0] and t != last[1]]
    return found if len(found) == many else []
