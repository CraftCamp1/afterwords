import sqlite3
import time
from datetime import UTC, datetime, timedelta

import pytest

from fakes import make_deps
from meetingnotes import daily_copy, store
from meetingnotes.daily_copy import DailyCopy
from meetingnotes.db import safety
from test_api import client_for

DAY = timedelta(days=1)


@pytest.fixture
def deps(tmp_path, monkeypatch):
    return make_deps(tmp_path / "data", monkeypatch)


def add(deps, title="Planning"):
    conn = deps.connect()
    store.create_meeting(conn, title=title, space="work", engine="ollama")
    conn.close()


def copies(deps):
    return safety.list_auto_backups(deps.data_dir, safety.DAILY_PREFIX)


def test_at_most_one_copy_a_day_and_only_when_something_changed(deps):
    now = datetime.now(UTC)
    add(deps)
    assert DailyCopy(deps.db_path).look(now) == "done"
    add(deps)
    assert DailyCopy(deps.db_path).look(now) == "not_due"
    assert DailyCopy(deps.db_path).look(now + DAY) == "done"
    [newest, _] = copies(deps)
    safety.check_copy(newest.path, newest.version)
    # Opened and closed since, as each start does, but nothing written.
    deps.connect().close()
    look = DailyCopy(deps.db_path)
    assert look.look(now + 2 * DAY) == "unchanged"
    assert look.look(now + 2 * DAY) == "unchanged"
    assert len(copies(deps)) == 2
    add(deps)
    assert look.look(now + 2 * DAY) == "done"


def test_a_note_alone_counts_as_a_change(deps):
    now = datetime.now(UTC)
    add(deps)
    DailyCopy(deps.db_path).look(now)
    conn = deps.connect()
    store.save_note(conn, 1, "one more line")
    conn.close()
    assert DailyCopy(deps.db_path).look(now + DAY) == "done"


def test_the_copies_have_their_own_limit(deps, monkeypatch):
    add(deps)
    version = copies_made = 0
    conn = sqlite3.connect(deps.db_path)
    version = conn.execute("PRAGMA user_version").fetchone()[0]
    conn.close()
    safety.safety_copy(deps.db_path, version, purpose="a test")
    safety.safety_copy(deps.db_path, version, purpose="a test", prefix=safety.RETENTION_PREFIX)
    for copies_made in range(8):
        add(deps, str(copies_made))
        safety.safety_copy(
            deps.db_path, version, purpose="a test", prefix=safety.DAILY_PREFIX, keep=safety.DAILY_KEEP
        )
    assert len(copies(deps)) == safety.DAILY_KEEP
    assert len(safety.list_auto_backups(deps.data_dir)) == 1
    assert len(safety.list_auto_backups(deps.data_dir, safety.RETENTION_PREFIX)) == 1


@pytest.mark.parametrize("tick", range(9))
def test_the_limit_holds_wherever_the_second_changes(deps, monkeypatch, tick):
    made = 0

    class Clock(datetime):
        @classmethod
        def now(cls, tz=None):
            return datetime(2026, 1, 1, 12, 0, int(made >= tick), tzinfo=tz)

    monkeypatch.setattr(safety, "datetime", Clock)
    version = deps.connect().execute("PRAGMA user_version").fetchone()[0]
    for made in range(8):  # noqa: B007 the clock reads it
        latest = safety.safety_copy(
            deps.db_path, version, purpose="a test", prefix=safety.DAILY_PREFIX, keep=safety.DAILY_KEEP
        )
        assert copies(deps)[0].path == latest
    assert len(copies(deps)) == safety.DAILY_KEEP


def test_a_copy_dated_by_a_wrong_clock_does_not_stop_the_daily_ones(deps):
    add(deps)
    now = datetime.now(UTC)
    assert DailyCopy(deps.db_path).look(now) == "done"
    assert DailyCopy(deps.db_path).look(now - 400 * DAY) == "done"


def test_a_damaged_database_is_noticed_and_keeps_the_good_copies(deps):
    now = datetime.now(UTC)
    for n in range(300):
        add(deps, f"Meeting {n}")
    assert DailyCopy(deps.db_path).look(now) == "done"
    good = copies(deps)
    data = bytearray(deps.db_path.read_bytes())
    data[8192:] = b"\xff" * (len(data) - 8192)
    deps.db_path.write_bytes(data)
    assert DailyCopy(deps.db_path).look(now + DAY) == "damaged"
    assert copies(deps) == good


def test_a_full_disk_is_not_taken_for_damage(deps, monkeypatch):
    add(deps)

    def full(*args):
        raise OSError(28, "No space left on device")

    monkeypatch.setattr(safety, "copy_database", full)
    assert DailyCopy(deps.db_path).look() == "failed"


def test_the_service_makes_the_copy_by_itself(deps, monkeypatch):
    add(deps)
    monkeypatch.setattr(daily_copy, "FIRST_LOOK_AFTER_S", 0.0)
    with client_for(deps, daily_copies=True) as client:
        deadline = time.monotonic() + 10
        while client.get("/backup").json()["daily_count"] == 0:
            assert time.monotonic() < deadline
            time.sleep(0.02)
        body = client.get("/backup").json()
    assert (body["daily_count"], body["daily_keep"], body["automatic_count"]) == (1, 5, 0)
    assert body["remind"] is True  # it does not replace a backup on another drive
