import sqlite3

import pytest

from meetingnotes import store
from meetingnotes.db.connection import connect, migrate
from meetingnotes.models import Segment


def new_meeting(conn, **overrides):
    fields = {"title": "Sync", "space": "work", "engine": "claude"} | overrides
    return store.create_meeting(conn, **fields)


def test_migrate_is_idempotent(conn):
    version = conn.execute("PRAGMA user_version").fetchone()[0]
    assert version >= 1
    assert migrate(conn) == version


def test_reopening_a_database_keeps_data(tmp_path):
    first = connect(tmp_path / "a.db")
    meeting = new_meeting(first)
    first.close()
    assert store.get_meeting(connect(tmp_path / "a.db"), meeting.id).title == "Sync"


def test_space_is_restricted(conn):
    with pytest.raises(sqlite3.IntegrityError):
        new_meeting(conn, space="other")


def test_list_meetings_filters_by_space_newest_first(conn):
    new_meeting(conn, title="old", started_at="2026-01-01T09:00:00+00:00")
    new_meeting(conn, title="new", started_at="2026-01-02T09:00:00+00:00")
    new_meeting(conn, title="mine", space="personal")
    assert [m.title for m in store.list_meetings(conn, space="work")] == ["new", "old"]
    assert len(store.list_meetings(conn)) == 3


def test_update_meeting_rejects_unknown_fields(conn):
    meeting = new_meeting(conn)
    assert store.update_meeting(conn, meeting.id, status="queued").status == "queued"
    with pytest.raises(ValueError):
        store.update_meeting(conn, meeting.id, space="personal")


def test_segments_round_trip_with_speakers(conn):
    meeting = new_meeting(conn)
    store.replace_segments(
        conn,
        meeting.id,
        [
            Segment(2000, 3000, "hei på deg", "system", "others"),
            Segment(0, 1500, "hello", "mic", "me"),
        ],
    )
    segments = store.get_segments(conn, meeting.id)
    assert [(s.text, s.speaker) for s in segments] == [("hello", "me"), ("hei på deg", "others")]
    is_me = conn.execute("SELECT label, is_me FROM speakers ORDER BY label").fetchall()
    assert [tuple(r) for r in is_me] == [("me", 1), ("others", 0)]


def test_replace_segments_for_one_track_leaves_the_other(conn):
    meeting = new_meeting(conn)
    store.replace_segments(conn, meeting.id, [Segment(0, 1, "a", "mic"), Segment(0, 1, "b", "system")])
    store.replace_segments(conn, meeting.id, [Segment(0, 1, "c", "mic")], track="mic")
    assert sorted(s.text for s in store.get_segments(conn, meeting.id)) == ["b", "c"]


def test_renamed_speaker_shows_display_name(conn):
    meeting = new_meeting(conn)
    store.replace_segments(conn, meeting.id, [Segment(0, 1, "a", "system", "S1")])
    conn.execute("UPDATE speakers SET display_name = 'Kari' WHERE label = 'S1'")
    assert store.get_segments(conn, meeting.id)[0].speaker == "Kari"
    assert store.get_segments(conn, meeting.id, raw_labels=True)[0].speaker == "S1"


def test_note_is_upserted(conn):
    meeting = new_meeting(conn)
    assert store.get_note(conn, meeting.id) == ""
    store.save_note(conn, meeting.id, "first")
    store.save_note(conn, meeting.id, "second")
    assert store.get_note(conn, meeting.id) == "second"


def test_summaries_keep_every_version(conn):
    meeting = new_meeting(conn)
    template_id, prompt = store.get_template(conn, "summary")
    assert "transcript" in prompt
    for body in ("v1", "v2"):
        store.add_summary(
            conn, meeting.id, engine="ollama", model="m", template_id=template_id, body_markdown=body
        )
    assert store.latest_summary(conn, meeting.id).body_markdown == "v2"
    assert conn.execute("SELECT count(*) FROM summaries").fetchone()[0] == 2


def test_next_job_prefers_interrupted_job_then_oldest(conn):
    first = store.enqueue_job(conn, new_meeting(conn).id)
    second = store.enqueue_job(conn, new_meeting(conn).id)
    assert store.next_job(conn).id == first.id
    store.update_job(conn, second.id, state="running", step="merge")
    resumed = store.next_job(conn)
    assert (resumed.id, resumed.step) == (second.id, "merge")
    store.update_job(conn, second.id, state="done")
    store.update_job(conn, first.id, state="failed", error="boom")
    assert store.next_job(conn) is None


def test_step_timings(conn):
    meeting = new_meeting(conn)
    job = store.enqueue_job(conn, meeting.id)
    store.record_step_run(conn, job.id, "transcribe", store.now_iso(), 12.5)
    assert store.step_timings(conn, meeting.id) == [("transcribe", 12.5)]


def test_deleting_a_meeting_removes_its_rows(conn):
    meeting = new_meeting(conn)
    store.replace_segments(conn, meeting.id, [Segment(0, 1, "a", "mic", "me")])
    store.save_note(conn, meeting.id, "n")
    store.enqueue_job(conn, meeting.id)
    conn.execute("DELETE FROM meetings WHERE id = ?", (meeting.id,))
    for table in ("segments", "speakers", "notes", "jobs"):
        assert conn.execute(f"SELECT count(*) FROM {table}").fetchone()[0] == 0


def test_search_index_matches_norwegian_letters_exactly(conn):
    conn.execute(
        "INSERT INTO search_index (meeting_id, source, text) VALUES (1, 'note', 'Vi må måle på øya')"
    )
    hit = conn.execute("SELECT count(*) FROM search_index WHERE search_index MATCH 'øya'").fetchone()[0]
    miss = conn.execute("SELECT count(*) FROM search_index WHERE search_index MATCH 'oya'").fetchone()[0]
    assert (hit, miss) == (1, 0)


def test_get_job_of_an_unknown_id_raises_key_error(conn):
    with pytest.raises(KeyError):
        store.get_job(conn, 42)


def test_latest_job_is_the_newest_for_that_meeting(conn):
    meeting, other = new_meeting(conn), new_meeting(conn)
    assert store.latest_job(conn, meeting.id) is None
    store.enqueue_job(conn, meeting.id)
    newest = store.enqueue_job(conn, meeting.id, step="summarize")
    store.enqueue_job(conn, other.id)
    assert store.latest_job(conn, meeting.id) == newest


def test_start_job_attempt_counts_and_clears_the_error(conn):
    job = store.enqueue_job(conn, new_meeting(conn).id)
    assert job.attempts == 0
    store.update_job(conn, job.id, state="failed", error="boom")
    started = store.start_job_attempt(conn, job.id)
    assert (started.state, started.error, started.attempts) == ("running", None, 1)
    assert store.start_job_attempt(conn, job.id).attempts == 2


def test_summary_remembers_its_job(conn):
    meeting = new_meeting(conn)
    job = store.enqueue_job(conn, meeting.id)
    assert not store.job_has_summary(conn, job.id)
    summary = store.add_summary(
        conn, meeting.id, engine="ollama", model="m", template_id=None, body_markdown="v1", job_id=job.id
    )
    assert summary.job_id == job.id
    assert store.job_has_summary(conn, job.id)
    conn.execute("DELETE FROM jobs WHERE id = ?", (job.id,))
    assert store.latest_summary(conn, meeting.id).job_id is None


def test_duration_is_stored_on_the_meeting(conn):
    meeting = new_meeting(conn)
    assert meeting.duration_ms is None
    assert store.update_meeting(conn, meeting.id, duration_ms=1234).duration_ms == 1234


def test_meetings_recording(conn):
    assert not store.any_meeting_recording(conn)
    live = new_meeting(conn)
    store.update_meeting(conn, new_meeting(conn).id, status="done")
    assert store.any_meeting_recording(conn)
    assert [m.id for m in store.meetings_recording(conn)] == [live.id]


def test_delete_meeting(conn):
    meeting = new_meeting(conn)
    store.delete_meeting(conn, meeting.id)
    with pytest.raises(KeyError):
        store.get_meeting(conn, meeting.id)
