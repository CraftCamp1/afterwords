"""Which speaker said each transcript segment, from the speaker turns found in the same audio."""

from collections import defaultdict
from collections.abc import Collection, Mapping, Sequence

from meetingnotes.models import ME_LABEL, OTHERS_LABEL, Segment
from meetingnotes.ports import SpeakerTurn

# Turns this short are mostly crosstalk or a cough; they decide a segment only when nothing longer overlaps.
MIN_TURN_MS = 300
# A segment that no turn overlaps takes the nearest turn within this distance, else no speaker.
MAX_GAP_MS = 1000
SPEAKER_PREFIX = "Speaker "
# The model leaves fragments of a voice as speakers of their own: a found speaker who said less
# than MIN_SPEAKER_MS in total, and less than MINOR_SHARE of what the longest one said, is not told apart.
MIN_SPEAKER_MS = 30_000
MINOR_SHARE = 0.1
# The microphone also picks up a call played on loudspeakers. A voice heard there this much of its time
# while the call had speech is the call, not someone in the room.
ECHO_SHARE = 0.7


def assign_speakers(
    segments: Sequence[Segment],
    turns: Sequence[SpeakerTurn],
    *,
    min_turn_ms: int = MIN_TURN_MS,
    max_gap_ms: int = MAX_GAP_MS,
) -> list[str | None]:
    """The turn label for each segment: the speaker with the most overlap in total.

    A segment that spans two speakers goes to the one who spoke most of it; text cannot be split
    without word times.
    """
    usable = [t for t in turns if t.end_ms > t.start_ms]
    long_turns = [t for t in usable if t.end_ms - t.start_ms >= min_turn_ms]
    return [_speaker_for(s, long_turns, usable, max_gap_ms) for s in segments]


def _speaker_for(
    segment: Segment, long_turns: list[SpeakerTurn], turns: list[SpeakerTurn], max_gap_ms: int
) -> str | None:
    for candidates in (long_turns, turns):
        label = _largest_overlap(segment, candidates)
        if label is not None:
            return label
    return _nearest(segment, turns, max_gap_ms)


def _largest_overlap(segment: Segment, turns: list[SpeakerTurn]) -> str | None:
    total: dict[str, int] = defaultdict(int)
    first: dict[str, int] = {}
    for turn in turns:
        overlap = min(segment.end_ms, turn.end_ms) - max(segment.start_ms, turn.start_ms)
        if overlap > 0:
            total[turn.label] += overlap
            first[turn.label] = min(first.get(turn.label, turn.start_ms), turn.start_ms)
    if not total:
        return None
    # Equal overlap: the speaker who started first.
    return max(total, key=lambda label: (total[label], -first[label]))


def _nearest(segment: Segment, turns: list[SpeakerTurn], max_gap_ms: int) -> str | None:
    best: tuple[int, int, str] | None = None
    for turn in turns:
        gap = max(turn.start_ms - segment.end_ms, segment.start_ms - turn.end_ms, 0)
        if gap <= max_gap_ms and (best is None or (gap, turn.start_ms) < best[:2]):
            best = (gap, turn.start_ms, turn.label)
    return best[2] if best else None


def drop_minor_speakers(found: Sequence[str | None], weights: Sequence[int]) -> list[str | None]:
    """The found speakers, with None for those too brief beside the others to trust."""
    total: dict[str, int] = defaultdict(int)
    for label, weight in zip(found, weights, strict=True):
        if label is not None:
            total[label] += weight
    floor = min(MIN_SPEAKER_MS, max(total.values(), default=0) * MINOR_SHARE)
    return [label if label is not None and total[label] >= floor else None for label in found]


def fill_gaps(found: Sequence[str | None]) -> list[str | None]:
    """Each segment without a speaker takes the one before it, or the one after at the start.

    A line the model could not place is most often the same voice going on, and a leftover
    "others" beside the speakers that were found reads as an extra person.
    """
    filled = list(found)
    last: str | None = None
    for i, label in enumerate(filled):
        if label is None:
            filled[i] = last
        else:
            last = label
    first = next((label for label in filled if label is not None), None)
    return [label if label is not None else first for label in filled]


def final_labels(
    previous: Sequence[str | None],
    found: Sequence[str | None],
    weights: Sequence[int],
    reserved: Collection[str] = (),
) -> list[str | None]:
    """Stored labels for newly found speakers, per segment.

    A found speaker who said most of what an earlier "Speaker N" said keeps that label, so a rename
    stays with the same voice when a meeting is labelled again. Each earlier label goes to one found
    speaker at most. The others get "Speaker N" numbers no earlier label used, in order of first
    appearance, so no one inherits another person's name. reserved holds more labels not to give out:
    those a summary still speaks of.
    """
    if not len(previous) == len(found) == len(weights):
        raise ValueError("previous, found and weights must have the same length")
    shared: dict[tuple[str, str], int] = defaultdict(int)
    for old, new, weight in zip(previous, found, weights, strict=True):
        if new is not None and old is not None and old not in (ME_LABEL, OTHERS_LABEL):
            shared[(new, old)] += max(weight, 1)

    mapping: dict[str, str] = {}
    used: set[str] = set()
    for (new, old), _ in sorted(shared.items(), key=lambda item: (-item[1], item[0])):
        if new not in mapping and old not in used:
            mapping[new] = old
            used.add(old)

    taken = {label for label in previous if label is not None} | used | set(reserved)
    number = 0
    for new in found:
        if new is None or new in mapping:
            continue
        number += 1
        while f"{SPEAKER_PREFIX}{number}" in taken:
            number += 1
        mapping[new] = f"{SPEAKER_PREFIX}{number}"
        taken.add(mapping[new])
    return [mapping[new] if new is not None else None for new in found]


def echoed_voices(
    segments: Sequence[Segment], found: Sequence[str | None], call: Sequence[Segment]
) -> set[str]:
    """The voices on the microphone that are the call coming out of the loudspeakers."""
    spoken = _joined([(s.start_ms, s.end_ms) for s in call])
    total: dict[str, int] = defaultdict(int)
    during: dict[str, int] = defaultdict(int)
    for segment, label in zip(segments, found, strict=True):
        if label is None:
            continue
        total[label] += segment.end_ms - segment.start_ms
        during[label] += sum(
            max(min(segment.end_ms, end) - max(segment.start_ms, start), 0) for start, end in spoken
        )
    return {label for label, ms in total.items() if ms > 0 and during[label] >= ms * ECHO_SHARE}


def _joined(spans: list[tuple[int, int]]) -> list[tuple[int, int]]:
    joined: list[tuple[int, int]] = []
    for start, end in sorted(spans):
        if joined and start <= joined[-1][1]:
            joined[-1] = (joined[-1][0], max(joined[-1][1], end))
        else:
            joined.append((start, end))
    return joined


def own_voice(
    previous: Sequence[str | None],
    found: Sequence[str | None],
    weights: Sequence[int],
    loudness: Mapping[str, float],
) -> str | None:
    """Which voice on the microphone is the person who recorded.

    When the microphone was told apart before, the one with most of the lines that were theirs, so a
    correction made by hand stays. Otherwise the loudest: the microphone is on their PC.
    """
    voices = sorted({label for label in found if label is not None})
    if not voices:
        return None
    if any(label not in (None, ME_LABEL) for label in previous):
        mine: dict[str, int] = defaultdict(int)
        for old, new, weight in zip(previous, found, weights, strict=True):
            if old == ME_LABEL and new is not None:
                mine[new] += max(weight, 1)
        if mine:
            return max(voices, key=lambda label: mine[label])
    return max(voices, key=lambda label: loudness.get(label, 0.0))
