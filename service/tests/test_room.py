import shutil

import pytest

from meetingnotes.recorder import room


def free(monkeypatch, amount):
    monkeypatch.setattr(room.shutil, "disk_usage", lambda path: shutil._ntuple_diskusage(10, 10, int(amount)))


@pytest.mark.parametrize(
    ("minutes", "said"),
    [(0, 0), (0.9, 0), (9.9, 9), (10, 10), (14.9, 10), (179.9, 175), (180, None), (9999, None)],
)
def test_says_about_how_many_minutes_fit_unless_a_long_meeting_does(tmp_path, monkeypatch, minutes, said):
    free(monkeypatch, minutes * room.BYTES_PER_MIN)
    assert room.low_space_min(tmp_path) == said


def test_an_hour_takes_about_230_mb():
    assert 60 * room.BYTES_PER_MIN == 230_400_000


def test_free_space_that_cannot_be_read_gives_no_warning(tmp_path):
    assert room.low_space_min(tmp_path / "gone") is None
