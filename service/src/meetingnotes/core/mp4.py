"""The index of an MP4 file (M4A is one too): is the file whole, and how long is its sound.

The file is boxes in boxes, each with its size and a name of four letters. Nothing is decoded here.
"""

import struct
from collections.abc import Iterator
from typing import BinaryIO

_Box = tuple[bytes, int, int]  # name, where its content starts, where the box ends


class Mp4Error(ValueError):
    """The file cannot be used; the message is a plain sentence."""


def sound_length_s(file: BinaryIO, size: int) -> float:
    """Seconds of the first sound track, 0 when the index does not say. Mp4Error when the file is
    something else, has no sound, or ends before its last box does."""
    try:
        if _read(file, 4, ">4s")[0] != b"ftyp":
            raise Mp4Error("The file could not be read as audio.")
        index = None
        for name, start, end in _boxes(file, 0, size):
            if end > size:
                raise Mp4Error("The file is not complete. Copy it to this PC again.")
            if name == b"moov":
                index = (start, end)
        if index is None:
            raise Mp4Error("The file could not be read as audio.")
        return _first_sound_s(file, *index)
    except struct.error:
        raise Mp4Error("The file could not be read as audio.") from None


def _first_sound_s(file: BinaryIO, start: int, end: int) -> float:
    inside = list(_boxes(file, start, end))
    movie_scale = next((_scale_and_length(file, at)[0] for name, at, _ in inside if name == b"mvhd"), 0)
    for name, *track in inside:
        if name != b"trak":
            continue
        parts = _by_name(file, *track)
        media = _by_name(file, *parts.get(b"mdia", (0, 0)))
        if b"hdlr" not in media or _read(file, media[b"hdlr"][0] + 8, ">4s")[0] != b"soun":
            continue
        # What was recorded, and what a player plays of it: a trimmed recording can hold more than it
        # plays, and one that starts late plays longer than its sound.
        recorded = shown = 0.0
        if b"mdhd" in media:
            scale, length = _scale_and_length(file, media[b"mdhd"][0])
            recorded = length / scale if scale else 0.0
        if b"tkhd" in parts and movie_scale:
            shown = _shown_length(file, parts[b"tkhd"][0]) / movie_scale
        return min(recorded, shown) or max(recorded, shown)
    raise Mp4Error("The file holds no audio.")


def _boxes(file: BinaryIO, start: int, end: int) -> Iterator[_Box]:
    while end - start >= 8:
        size, name = _read(file, start, ">I4s")
        content = start + 8
        if size == 1:
            size, content = _read(file, content, ">Q")[0], start + 16
        elif size == 0:
            size = end - start
        if start + size < content:
            raise Mp4Error("The file could not be read as audio.")
        yield name, content, start + size
        start += size


def _by_name(file: BinaryIO, start: int, end: int) -> dict[bytes, tuple[int, int]]:
    return {name: (at, until) for name, at, until in _boxes(file, start, end)}


def _scale_and_length(file: BinaryIO, at: int) -> tuple[int, int]:
    """(units a second, length in units) of a movie header or a media header."""
    if _read(file, at, ">B")[0] == 1:
        scale, length = _read(file, at + 20, ">IQ")
        return scale, _known(length, 64)
    scale, length = _read(file, at + 12, ">II")
    return scale, _known(length, 32)


def _shown_length(file: BinaryIO, at: int) -> int:
    """A track header's length, in the movie's units."""
    if _read(file, at, ">B")[0] == 1:
        return _known(_read(file, at + 28, ">Q")[0], 64)
    return _known(_read(file, at + 20, ">I")[0], 32)


def _known(length: int, bits: int) -> int:
    # All ones means that the length is not known.
    return 0 if length == (1 << bits) - 1 else length


def _read(file: BinaryIO, at: int, layout: str) -> tuple:
    file.seek(at)
    return struct.unpack(layout, file.read(struct.calcsize(layout)))
