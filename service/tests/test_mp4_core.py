import io
import struct
from pathlib import Path

import pytest

from meetingnotes.core.mp4 import Mp4Error, sound_length_s

MEDIA = Path(__file__).parent / "media"
FTYP = b"\0\0\0\x10ftypM4A \0\0\0\0"


def box(name, *content):
    data = b"".join(content)
    return struct.pack(">I4s", len(data) + 8, name) + data


def movie_header(scale):
    return box(b"mvhd", struct.pack(">IIIII", 0, 0, 0, scale, 0))


def track(kind=b"soun", *, scale=48_000, recorded=0, shown=0, long=False):
    if long:
        media_header = struct.pack(">IQQIQ", 1 << 24, 0, 0, scale, recorded)
        track_header = struct.pack(">IQQIIQ", 1 << 24, 0, 0, 1, 0, shown)
    else:
        media_header = struct.pack(">IIIII", 0, 0, 0, scale, recorded)
        track_header = struct.pack(">IIIIII", 0, 0, 0, 1, 0, shown)
    handler = box(b"hdlr", bytes(8), kind, bytes(12))
    return box(b"trak", box(b"tkhd", track_header), box(b"mdia", box(b"mdhd", media_header), handler))


def length(data):
    return sound_length_s(io.BytesIO(data), len(data))


@pytest.mark.parametrize("name, seconds", [("tone.m4a", 2), ("tone.mp4", 2), ("lossless.m4a", 0.2)])
def test_reads_the_length_of_real_files(name, seconds):
    assert length((MEDIA / name).read_bytes()) == pytest.approx(seconds, abs=0.07)


@pytest.mark.parametrize("long", [False, True])
def test_takes_the_sound_track_and_not_the_picture(long):
    picture = track(b"vide", recorded=48_000 * 99, shown=99_000, long=long)
    sound = track(recorded=48_000 * 60, shown=60_000, long=long)
    assert length(FTYP + box(b"moov", movie_header(1000), picture, sound)) == 60


def test_a_trimmed_recording_is_as_long_as_what_it_plays():
    sound = track(recorded=48_000 * 3600, shown=600_000)
    assert length(FTYP + box(b"moov", movie_header(1000), sound)) == 600


def test_sound_that_starts_late_is_as_long_as_what_was_recorded():
    sound = track(recorded=48_000 * 50, shown=60_000)
    assert length(FTYP + box(b"moov", movie_header(1000), sound)) == 50


@pytest.mark.parametrize("recorded, shown", [(0, 0), (0xFFFFFFFF, 0xFFFFFFFF)])
def test_a_length_the_index_does_not_know_is_zero(recorded, shown):
    assert length(FTYP + box(b"moov", movie_header(1000), track(recorded=recorded, shown=shown))) == 0


def test_a_box_over_4_gb_has_its_size_in_eight_bytes():
    sound = box(b"moov", movie_header(1000), track(recorded=48_000 * 5, shown=5000))
    content = b"x" * 100
    large = struct.pack(">I4sQ", 1, b"mdat", len(content) + 16) + content
    assert length(FTYP + large + sound) == 5
    with pytest.raises(Mp4Error, match="not complete"):
        length(FTYP + sound + large[:-1])


@pytest.mark.parametrize(
    "data",
    [
        b"",
        b"RIFF....WAVE",
        FTYP,
        FTYP + box(b"mdat", b"sound"),
        FTYP + b"\0\0\0\x03moov",
        FTYP + box(b"moov", box(b"trak", box(b"mdia", box(b"hdlr", bytes(8), b"soun"), box(b"mdhd")))),
    ],
)
def test_refuses_what_is_no_whole_index(data):
    with pytest.raises(Mp4Error, match="could not be read as audio"):
        length(data)


def test_says_when_there_is_no_sound():
    with pytest.raises(Mp4Error, match="holds no audio"):
        length(FTYP + box(b"moov", movie_header(1000), track(b"vide", recorded=1, shown=1)))
