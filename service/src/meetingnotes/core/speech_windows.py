"""Speech regions grouped into model windows, and times in a window mapped back to the track.

A window is one stretch of the track. Regions are never joined across a long silence, and audio
from different times is never glued together, which made the model drop sentences in tests.
"""
Region = tuple[float, float]

MAX_WINDOW_S = 30.0
# Silence up to this long stays inside a window; longer silence never reaches the model.
MAX_GAP_S = 5.0


def clean_regions(regions: list[Region], duration_s: float) -> list[Region]:
    """Inside the track, sorted, without empty regions, overlapping or touching ones joined."""
    out: list[Region] = []
    for start, end in sorted((max(0.0, s), min(e, duration_s)) for s, e in regions):
        if end <= start:
            continue
        if out and start <= out[-1][1]:
            out[-1] = (out[-1][0], max(out[-1][1], end))
        else:
            out.append((start, end))
    return out


def plan_windows(
    regions: list[Region],
    duration_s: float,
    max_window_s: float = MAX_WINDOW_S,
    max_gap_s: float = MAX_GAP_S,
) -> list[Region]:
    """Neighbouring regions joined while the gap is short and the window stays within max_window_s.

    A region longer than max_window_s is a window of its own and is not cut: the model's long-form
    decoding moves on at segment boundaries, which a cut here could not do.
    """
    windows: list[Region] = []
    for start, end in clean_regions(regions, duration_s):
        if windows and start - windows[-1][1] <= max_gap_s and end - windows[-1][0] <= max_window_s:
            windows[-1] = (windows[-1][0], end)
        else:
            windows.append((start, end))
    return windows


def map_chunks(chunks: list[tuple[float | None, float | None]], window: Region) -> list[Region]:
    """Window-relative (start, end) pairs as track times: inside the window, starts never going back.

    A missing or negative end runs to the window's end: OpenVINO gives -1 to a chunk the model never
    closed, such as one cut off at the token limit.
    """
    first, last = window
    out: list[Region] = []
    floor = first
    for start, end in chunks:
        track_start = min(max(first + (start or 0.0), floor), last)
        track_end = last if end is None or end < 0 else min(max(first + end, track_start), last)
        out.append((track_start, track_end))
        floor = track_start
    return out
