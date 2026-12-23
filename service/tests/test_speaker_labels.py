"""Speaker labelling through the pipeline and the job queue, with a fake diarizer."""

import logging
import sqlite3

import pytest

from fakes import SECRET_SPEECH, FakeDiarizer, FakeEngine, FakeTranscriber, make_ctx, summary_count, write_wav
from meetingnotes import jobqueue, pipeline, store
from meetingnotes.db.connection import connect, migrate
from meetingnotes.jobqueue import JobRunner
from meetingnotes.models import Segment, job_steps
from meetingnotes.ports import SpeakerTurn
from meetingnotes.speakers import SpeakersUnavailableError

SPEECH = {
    "mic": [Segment(0, 1000, "hello all", "mic")],
    "system": [
        Segment(1500, 3000, SECRET_SPEECH, "system"),
        Segment(3200, 5000, "second voice", "system"),
        Segment(5200, 7000, "first voice again", "system"),
    ],
}
TURNS = [
    SpeakerTurn(1400, 3100, "SPEAKER_07"),
    SpeakerTurn(3100, 5100, "SPEAKER_02"),
    SpeakerTurn(5100, 7100, "SPEAKER_07"),
]


def meeting_with_audio(conn, folder, *, tracks=("mic", "system"), seconds=1.0, **fields):
    folder.mkdir(parents=True, exist_ok=True)
    for track in tracks:
        write_wav(folder / f"{track}.wav", seconds)
    meeting = store.create_meeting(conn, title="Sync", space="work", engine="ollama", audio_dir=str(folder))
    meeting = store.update_meeting(conn, meeting.id, status="queued", **fields)
    store.enqueue_job(conn, meeting.id)
    return meeting


def runner(ctx):
    return JobRunner(ctx, is_recording=lambda: False, set_low_priority=lambda low: None)


def process(conn, tmp_path, *, diarizer=None, engine=None, label=True, **kwargs):
    ctx = make_ctx(conn, transcriber=FakeTranscriber(SPEECH), diarizer=diarizer, engine=engine)
    meeting = meeting_with_audio(conn, tmp_path / "a", label_speakers=label, **kwargs)
    assert runner(ctx).run_next()
    return ctx, store.get_meeting(conn, meeting.id)


def speakers_of(conn, meeting_id):
    return [(s.track, s.speaker) for s in store.get_segments(conn, meeting_id)]


# During processing


def test_processing_with_labels_names_the_computer_audio_speakers(conn, tmp_path):
    diarizer = FakeDiarizer(TURNS)
    ctx, meeting = process(conn, tmp_path, diarizer=diarizer)
    assert diarizer.calls == ["system.wav"]
    assert speakers_of(conn, meeting.id) == [
        ("mic", "me"),
        ("system", "Speaker 1"),
        ("system", "Speaker 2"),
        ("system", "Speaker 1"),
    ]
    assert (meeting.status, meeting.labels_state, meeting.labels_reason) == ("done", "done", None)
    assert [s.label for s in store.list_speakers(conn, meeting.id)] == ["me", "Speaker 1", "Speaker 2"]


def test_summary_gets_the_speaker_names(conn, tmp_path):
    engine = FakeEngine()
    _, meeting = process(conn, tmp_path, diarizer=FakeDiarizer(TURNS), engine=engine)
    assert "] Speaker 1: " in engine.users[0] and "] Speaker 2: " in engine.users[0]
    assert "] me: " in engine.users[0]


def test_summary_uses_renamed_speakers(conn, tmp_path):
    _, meeting = process(conn, tmp_path, diarizer=FakeDiarizer(TURNS))
    store.rename_speaker(conn, meeting.id, "Speaker 2", "Kari")
    engine = FakeEngine()
    ctx = make_ctx(conn, engine=engine)
    jobqueue.redo_summary(conn, meeting.id)
    runner(ctx).run_next()
    assert "] Kari: second voice" in engine.users[0]


def test_default_template_explains_the_speaker_names():
    from meetingnotes.core.prompts import DEFAULT_SUMMARY_TEMPLATE

    assert '"me" is the person who recorded' in DEFAULT_SUMMARY_TEMPLATE
    assert "never\ninvent a name" in DEFAULT_SUMMARY_TEMPLATE


def test_processing_with_labels_off_never_runs_the_diarizer(conn, tmp_path):
    diarizer = FakeDiarizer(TURNS)
    _, meeting = process(conn, tmp_path, diarizer=diarizer, label=False)
    assert diarizer.calls == []
    assert {s for _, s in speakers_of(conn, meeting.id)} == {"me", "others"}
    assert meeting.labels_state is None


def test_failed_labelling_still_gives_transcript_and_summary_with_the_reason(conn, tmp_path):
    diarizer = FakeDiarizer(error=SpeakersUnavailableError("No Hugging Face token is set."))
    _, meeting = process(conn, tmp_path, diarizer=diarizer)
    assert meeting.status == "done" and store.latest_job(conn, meeting.id).state == "done"
    assert meeting.labels_state == "failed"
    assert meeting.labels_reason == "SpeakersUnavailableError: No Hugging Face token is set."
    assert {s for _, s in speakers_of(conn, meeting.id)} == {"me", "others"}
    assert summary_count(conn, meeting.id) == 1


def test_unexpected_labelling_error_keeps_only_its_class_name(conn, tmp_path, caplog):
    diarizer = FakeDiarizer(error=RuntimeError(f"crashed on {SECRET_SPEECH} at C:\\Users\\x"))
    with caplog.at_level(logging.DEBUG):
        _, meeting = process(conn, tmp_path, diarizer=diarizer)
    assert (meeting.labels_state, meeting.labels_reason) == ("failed", "RuntimeError")
    assert SECRET_SPEECH not in caplog.text


def test_long_audio_is_skipped_with_a_clear_reason_and_no_diarizer_run(conn, tmp_path):
    diarizer = FakeDiarizer(TURNS)
    ctx = make_ctx(conn, transcriber=FakeTranscriber(SPEECH), diarizer=diarizer, speaker_labels_max_minutes=1)
    meeting = meeting_with_audio(conn, tmp_path / "a", seconds=61.0, label_speakers=True)
    runner(ctx).run_next()
    meeting = store.get_meeting(conn, meeting.id)
    assert diarizer.calls == [] and meeting.status == "done"
    assert meeting.labels_state == "skipped"
    assert "1-minute limit (speaker_labels_max_minutes)" in meeting.labels_reason


def test_meeting_without_computer_audio_is_skipped(conn, tmp_path):
    _, meeting = process(conn, tmp_path, diarizer=FakeDiarizer(TURNS), tracks=("mic",))
    assert meeting.labels_state == "skipped"
    assert meeting.labels_reason == "the meeting has no computer-audio track"


def test_silent_computer_audio_needs_no_diarizer(conn, tmp_path):
    diarizer = FakeDiarizer(TURNS)
    ctx = make_ctx(conn, transcriber=FakeTranscriber({"mic": SPEECH["mic"]}), diarizer=diarizer)
    meeting = meeting_with_audio(conn, tmp_path / "a", label_speakers=True)
    runner(ctx).run_next()
    assert diarizer.calls == [] and store.get_meeting(conn, meeting.id).labels_state == "done"


def test_segments_no_turn_reaches_go_to_the_speaker_before_them(conn, tmp_path):
    _, meeting = process(conn, tmp_path, diarizer=FakeDiarizer([SpeakerTurn(1400, 2000, "A")]))
    assert speakers_of(conn, meeting.id)[1:] == [("system", "Speaker 1")] * 3
    assert "others" not in [s.label for s in store.list_speakers(conn, meeting.id)]


def test_label_step_reports_progress(conn, tmp_path):
    ctx = make_ctx(conn, transcriber=FakeTranscriber(SPEECH), diarizer=FakeDiarizer(TURNS, progress_steps=4))
    meeting = meeting_with_audio(conn, tmp_path / "a", label_speakers=True)
    pipeline.transcribe(ctx, meeting.id, lambda p: None)
    values = []
    pipeline.label(ctx, meeting.id, values.append)
    assert values == sorted(values) and values[-1] == 1.0 and len(values) >= 4


def test_label_step_runs_again_after_a_crash_with_the_same_result(conn, tmp_path):
    ctx = make_ctx(conn, transcriber=FakeTranscriber(SPEECH), diarizer=FakeDiarizer(TURNS))
    meeting = meeting_with_audio(conn, tmp_path / "a", label_speakers=True)
    pipeline.transcribe(ctx, meeting.id, lambda p: None)
    pipeline.label(ctx, meeting.id, lambda p: None)
    first = store.get_segments(conn, meeting.id, raw_labels=True)
    pipeline.label(ctx, meeting.id, lambda p: None)
    assert store.get_segments(conn, meeting.id, raw_labels=True) == first


def test_no_diarizer_set_up_is_a_failed_labelling_not_a_failed_meeting(conn, tmp_path):
    ctx = make_ctx(conn, transcriber=FakeTranscriber(SPEECH))
    ctx.diarizer = None
    meeting = meeting_with_audio(conn, tmp_path / "a", label_speakers=True)
    runner(ctx).run_next()
    meeting = store.get_meeting(conn, meeting.id)
    assert meeting.status == "done" and meeting.labels_state == "failed"


# Added afterwards


def processed_without_labels(conn, tmp_path, engine=None):
    _, meeting = process(conn, tmp_path, label=False, engine=engine)
    return meeting


def test_label_job_steps():
    assert job_steps("label") == ("label", "cleanup")
    assert job_steps("label", with_summary=True) == ("label", "summarize", "cleanup")


def test_adding_labels_afterwards_labels_in_place_without_a_new_summary(conn, tmp_path):
    meeting = processed_without_labels(conn, tmp_path)
    ids_before = [s.id for s in store.get_segments(conn, meeting.id)]
    job = jobqueue.add_speaker_labels(conn, meeting.id)
    assert (job.kind, job.step, job.with_summary) == ("label", "label", False)
    assert store.get_meeting(conn, meeting.id).status == "queued"

    diarizer = FakeDiarizer(TURNS)
    runner(make_ctx(conn, diarizer=diarizer)).run_next()
    meeting = store.get_meeting(conn, meeting.id)
    assert (meeting.status, meeting.labels_state, meeting.label_speakers) == ("done", "done", True)
    assert [s.id for s in store.get_segments(conn, meeting.id)] == ids_before
    assert speakers_of(conn, meeting.id)[1:] == [
        ("system", "Speaker 1"),
        ("system", "Speaker 2"),
        ("system", "Speaker 1"),
    ]
    assert "others" not in [s.label for s in store.list_speakers(conn, meeting.id)]
    assert summary_count(conn, meeting.id) == 1
    assert store.check_search_index(conn) == []
    steps = [step for step, _ in store.step_timings(conn, meeting.id)]
    assert steps[-2:] == ["label", "cleanup"]


def test_adding_labels_with_summary_writes_a_new_version_with_the_names(conn, tmp_path):
    meeting = processed_without_labels(conn, tmp_path)
    jobqueue.add_speaker_labels(conn, meeting.id, with_summary=True)
    engine = FakeEngine()
    runner(make_ctx(conn, diarizer=FakeDiarizer(TURNS), engine=engine)).run_next()
    assert summary_count(conn, meeting.id) == 2
    assert "] Speaker 2: second voice" in engine.users[0]


def test_search_still_finds_labelled_lines_with_the_new_name(conn, tmp_path):
    meeting = processed_without_labels(conn, tmp_path)
    jobqueue.add_speaker_labels(conn, meeting.id)
    runner(make_ctx(conn, diarizer=FakeDiarizer(TURNS))).run_next()
    store.rename_speaker(conn, meeting.id, "Speaker 2", "Kari")
    page = store.search(conn, '"second"')
    hits = page.meetings[0][2]
    assert [(h.source, h.speaker) for h in hits] == [("transcript", "Kari")]


def test_removing_one_speaker_puts_its_lines_under_others_and_keeps_the_rest(conn, tmp_path):
    meeting = processed_without_labels(conn, tmp_path)
    jobqueue.add_speaker_labels(conn, meeting.id)
    runner(make_ctx(conn, diarizer=FakeDiarizer(TURNS))).run_next()
    store.rename_speaker(conn, meeting.id, "Speaker 2", "Kari")
    before = {s.id: s.speaker for s in store.get_segments(conn, meeting.id)}
    moved = [i for i, speaker in before.items() if speaker == "Kari"]

    assert store.remove_speaker(conn, meeting.id, "Speaker 2") == len(moved) > 0
    after = {s.id: s.speaker for s in store.get_segments(conn, meeting.id)}
    assert all(after[i] == "others" for i in moved)
    assert all(after[i] == before[i] for i in before if i not in moved)
    labels = [s.label for s in store.list_speakers(conn, meeting.id)]
    assert "Speaker 2" not in labels and "Speaker 1" in labels and "others" in labels

    with pytest.raises(KeyError):
        store.remove_speaker(conn, meeting.id, "Speaker 2")
    for kept in ("me", "others"):
        with pytest.raises(ValueError, match="cannot be removed"):
            store.remove_speaker(conn, meeting.id, kept)


def test_renames_survive_labelling_again_when_the_diarizer_renumbers(conn, tmp_path):
    meeting = processed_without_labels(conn, tmp_path)
    jobqueue.add_speaker_labels(conn, meeting.id)
    runner(make_ctx(conn, diarizer=FakeDiarizer(TURNS))).run_next()
    store.rename_speaker(conn, meeting.id, "Speaker 1", "Ola")
    store.rename_speaker(conn, meeting.id, "Speaker 2", "Kari")
    store.rename_speaker(conn, meeting.id, "me", "Nora")

    renumber = {"SPEAKER_07": "SPEAKER_00", "SPEAKER_02": "SPEAKER_01"}
    swapped = [SpeakerTurn(t.start_ms, t.end_ms, renumber[t.label]) for t in TURNS]
    jobqueue.add_speaker_labels(conn, meeting.id)
    runner(make_ctx(conn, diarizer=FakeDiarizer(swapped))).run_next()
    names = [s.speaker for s in store.get_segments(conn, meeting.id)]
    assert names == ["Nora", "Ola", "Kari", "Ola"]


def test_a_voice_not_found_again_loses_its_name_and_no_one_inherits_it(conn, tmp_path):
    meeting = processed_without_labels(conn, tmp_path)
    jobqueue.add_speaker_labels(conn, meeting.id)
    runner(make_ctx(conn, diarizer=FakeDiarizer(TURNS))).run_next()
    store.rename_speaker(conn, meeting.id, "Speaker 2", "Kari")
    one_voice = [SpeakerTurn(1400, 7100, "SPEAKER_00")]
    jobqueue.add_speaker_labels(conn, meeting.id)
    runner(make_ctx(conn, diarizer=FakeDiarizer(one_voice))).run_next()
    assert {s.speaker for s in store.get_segments(conn, meeting.id, track="system")} == {"Speaker 1"}
    assert [s.label for s in store.list_speakers(conn, meeting.id)] == ["me", "Speaker 1"]


def test_failed_label_job_fails_the_job_but_leaves_the_meeting_done(conn, tmp_path):
    meeting = processed_without_labels(conn, tmp_path)
    jobqueue.add_speaker_labels(conn, meeting.id)
    error = SpeakersUnavailableError("The speaker model's terms are not accepted.")
    runner(make_ctx(conn, diarizer=FakeDiarizer(error=error))).run_next()
    job = store.latest_job(conn, meeting.id)
    assert (job.state, job.step, job.kind) == ("failed", "label", "label")
    assert job.error == "SpeakersUnavailableError: The speaker model's terms are not accepted."
    assert store.get_meeting(conn, meeting.id).status == "done"
    assert {s for _, s in speakers_of(conn, meeting.id)} == {"me", "others"}

    again = jobqueue.retry(conn, meeting.id)
    assert (again.kind, again.step) == ("label", "label")
    runner(make_ctx(conn, diarizer=FakeDiarizer(TURNS))).run_next()
    assert store.get_meeting(conn, meeting.id).labels_state == "done"


def test_summary_redo_is_allowed_after_a_failed_label_job(conn, tmp_path):
    meeting = processed_without_labels(conn, tmp_path)
    jobqueue.add_speaker_labels(conn, meeting.id)
    runner(make_ctx(conn, diarizer=FakeDiarizer(error=RuntimeError("x")))).run_next()
    assert jobqueue.redo_summary(conn, meeting.id).kind == "redo"


def test_adding_labels_is_refused_once_the_audio_is_deleted(conn, tmp_path):
    meeting = processed_without_labels(conn, tmp_path)
    pipeline.delete_audio(meeting.audio_dir)
    store.update_meeting(conn, meeting.id, audio_deleted_at="2026-03-03T09:00:00+00:00")
    with pytest.raises(ValueError, match="audio was deleted"):
        jobqueue.add_speaker_labels(conn, meeting.id)


def test_label_job_whose_audio_went_while_queued_fails_with_the_reason(conn, tmp_path):
    meeting = processed_without_labels(conn, tmp_path)
    jobqueue.add_speaker_labels(conn, meeting.id)
    store.update_meeting(conn, meeting.id, audio_deleted_at="2026-03-03T09:00:00+00:00")
    runner(make_ctx(conn)).run_next()
    job = store.latest_job(conn, meeting.id)
    assert job.state == "failed" and "audio was deleted" in job.error


@pytest.mark.parametrize(
    "setup, message",
    [
        ("unprocessed", "once processing is done"),
        ("mic only", "no computer audio"),
        ("too long", "1-minute limit"),
        ("queued", "once processing is done"),
        ("unreadable", "not a readable audio file"),
    ],
)
def test_adding_labels_is_refused_when_it_cannot_run(conn, tmp_path, setup, message):
    if setup == "unprocessed":
        meeting = meeting_with_audio(conn, tmp_path / "a")
    elif setup == "mic only":
        _, meeting = process(conn, tmp_path, label=False, tracks=("mic",))
    else:
        meeting = processed_without_labels(conn, tmp_path)
        if setup == "queued":
            jobqueue.add_speaker_labels(conn, meeting.id)
        elif setup == "unreadable":
            (tmp_path / "a" / "system.wav").write_bytes(b"not audio")
        else:
            write_wav(tmp_path / "a" / "system.wav", 61)
    with pytest.raises(ValueError, match=message):
        jobqueue.add_speaker_labels(conn, meeting.id, max_minutes=1)


def test_removing_labels_puts_lines_back_under_others(conn, tmp_path):
    _, meeting = process(conn, tmp_path, diarizer=FakeDiarizer(TURNS))
    store.rename_speaker(conn, meeting.id, "me", "Nora")
    assert jobqueue.remove_speaker_labels(conn, meeting.id) == 3
    meeting = store.get_meeting(conn, meeting.id)
    assert (meeting.label_speakers, meeting.labels_state) == (False, None)
    assert [s.speaker for s in store.get_segments(conn, meeting.id)] == ["Nora", "others", "others", "others"]
    assert [s.label for s in store.list_speakers(conn, meeting.id)] == ["me", "others"]
    assert store.check_search_index(conn) == []


def test_removing_labels_is_refused_while_a_job_runs(conn, tmp_path):
    meeting = processed_without_labels(conn, tmp_path)
    jobqueue.add_speaker_labels(conn, meeting.id)
    with pytest.raises(ValueError, match="being processed"):
        jobqueue.remove_speaker_labels(conn, meeting.id)


# Migration 4


def test_migration_4_keeps_jobs_and_their_links(tmp_path, monkeypatch):
    path = tmp_path / "old.db"
    old = sqlite3.connect(path, isolation_level=None)
    old.execute("PRAGMA foreign_keys = ON")
    old.execute("PRAGMA user_version = 0")
    import meetingnotes.db.connection as connection

    files = connection.resources.files

    class UpTo3:
        def __init__(self, root):
            self.root = root

        def iterdir(self):
            return [f for f in self.root.iterdir() if f.name < "004"]

    with monkeypatch.context() as patch:
        patch.setattr(connection.resources, "files", lambda name: UpTo3(files(name)))
        assert migrate(old) == 3
    old.execute(
        "INSERT INTO meetings (id, title, started_at, space, status, engine)"
        " VALUES (1, 't', 'x', 'work', 'done', 'ollama')"
    )
    old.execute(
        "INSERT INTO jobs (id, meeting_id, step, state, created_at, engine, kind)"
        " VALUES (5, 1, 'cleanup', 'done', 'x', 'claude', 'redo')"
    )
    old.execute(
        "INSERT INTO job_step_runs (job_id, step, started_at, seconds) VALUES (5, 'summarize', 'x', 1.5)"
    )
    old.execute(
        "INSERT INTO summaries (meeting_id, engine, model, job_id, body_markdown, created_at)"
        " VALUES (1, 'claude', 'm', 5, 'body', 'x')"
    )
    old.close()

    conn = connect(path)
    assert conn.execute("PRAGMA user_version").fetchone()[0] == 30
    assert conn.execute("PRAGMA foreign_keys").fetchone()[0] == 1
    job = store.get_job(conn, 5)
    assert (job.kind, job.engine, job.with_summary, job.state) == ("redo", "claude_api", False, "done")
    assert conn.execute("SELECT job_id FROM summaries").fetchone()[0] == 5
    assert store.step_timings(conn, 1) == [("summarize", 1.5)]
    meeting = store.get_meeting(conn, 1)
    assert (meeting.labels_state, meeting.labels_reason) == (None, None)
    before = store.revision(conn)
    store.enqueue_job(conn, 1, step="label", kind="label", with_summary=True)
    assert store.revision(conn) == before + 1
    assert conn.execute("PRAGMA foreign_key_check").fetchall() == []
    with pytest.raises(sqlite3.IntegrityError):
        store.enqueue_job(conn, 1, kind="nonsense")
    conn.execute("DELETE FROM meetings WHERE id = 1")
    assert conn.execute("SELECT COUNT(*) FROM job_step_runs").fetchone()[0] == 0
    conn.close()


def test_labels_state_is_checked(conn):
    meeting = store.create_meeting(conn, title="t", space="work", engine="ollama")
    with pytest.raises(sqlite3.IntegrityError):
        store.update_meeting(conn, meeting.id, labels_state="maybe")


JOB_CASES = [
    None,
    ("process", "transcribe", "queued"),
    ("process", "transcribe", "running"),
    ("process", "label", "queued"),
    ("process", "label", "running"),
    ("process", "merge", "running"),
    ("process", "cleanup", "done"),
    ("process", "summarize", "failed"),
    ("redo", "summarize", "running"),
    ("label", "label", "queued"),
]


@pytest.mark.parametrize("job", JOB_CASES)
@pytest.mark.parametrize("status", ["recording", "queued", "processing", "done", "failed"])
def test_the_switch_write_follows_the_same_rule_as_the_editable_flag(conn, status, job):
    from meetingnotes.api import labels_editable

    meeting = store.create_meeting(conn, title="x", space="work", engine="ollama")
    store.update_meeting(conn, meeting.id, status=status)
    if job:
        kind, step, state = job
        queued = store.enqueue_job(conn, meeting.id, step=step, kind=kind)
        store.update_job(conn, queued.id, state=state)
    expected = labels_editable(store.get_meeting(conn, meeting.id), store.latest_job(conn, meeting.id))
    assert store.set_label_speakers(conn, meeting.id, True) is expected
    assert store.get_meeting(conn, meeting.id).label_speakers is expected


def test_the_switch_cannot_be_set_once_the_worker_runs_the_label_step(conn):
    meeting = store.create_meeting(conn, title="x", space="work", engine="ollama")
    store.update_meeting(conn, meeting.id, status="processing")
    job = store.enqueue_job(conn, meeting.id)
    store.update_job(conn, job.id, state="running")
    assert store.set_label_speakers(conn, meeting.id, True) is True
    # The worker commits the move to the label step; from then on the switch no longer decides.
    store.update_job(conn, job.id, step="label")
    assert store.set_label_speakers(conn, meeting.id, False) is False
    assert store.get_meeting(conn, meeting.id).label_speakers is True


def version_3_database(path, monkeypatch):
    import meetingnotes.db.connection as connection

    files = connection.resources.files

    class UpTo3:
        def __init__(self, root):
            self.root = root

        def iterdir(self):
            return [f for f in self.root.iterdir() if f.name < "004"]

    old = sqlite3.connect(path, isolation_level=None)
    with monkeypatch.context() as patch:
        patch.setattr(connection.resources, "files", lambda name: UpTo3(files(name)))
        assert migrate(old) == 3
    old.execute(
        "INSERT INTO meetings (id, title, started_at, space, status, engine)"
        " VALUES (1, 't', 'x', 'work', 'done', 'ollama')"
    )
    old.close()


class OtherProcessFirst:
    """A connection that lets `other` run right before its first transaction starts."""

    def __init__(self, conn, other):
        self.conn = conn
        self.other = other

    def execute(self, sql, *args):
        if sql.startswith("BEGIN") and self.other:
            other, self.other = self.other, None
            other()
        return self.conn.execute(sql, *args)


def test_two_processes_opening_an_old_database_at_once_both_succeed(tmp_path, monkeypatch):
    path = tmp_path / "old.db"
    version_3_database(path, monkeypatch)
    first = sqlite3.connect(path, isolation_level=None)
    second = sqlite3.connect(path, isolation_level=None)
    for c in (first, second):
        c.execute("PRAGMA foreign_keys = ON")

    # The second has read version 3 and is about to migrate when the first finishes migrating.
    assert migrate(OtherProcessFirst(second, lambda: migrate(first))) == 30

    for c in (first, second):
        assert c.execute("PRAGMA user_version").fetchone()[0] == 30
        assert c.execute("PRAGMA foreign_keys").fetchone()[0] == 1
    assert second.execute("SELECT labels_state FROM meetings WHERE id = 1").fetchone()[0] is None
    first.close()
    second.close()
