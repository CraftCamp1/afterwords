"""The transcript of a running recording: reading the growing tracks, the pieces, and the hand over to
the transcribe step."""
import numpy as np
import pytest
from fastapi.testclient import TestClient

from fakes import FakeClock, FakeTranscriber, make_ctx, make_deps
from meetingnotes import api, jobqueue, store
from meetingnotes.live import DETECT_SPEECH_S, LiveTranscript, read_track, recorded_s
from meetingnotes.models import Segment
from meetingnotes.ports import LivePiece, LiveTranscriber
from meetingnotes.recorder.core import TARGET_RATE, TrackWriter


class FakeLive(FakeTranscriber):
    """Every 10 s of sound is a finished stretch with one line."""

    def __init__(self, **kwargs):
        super().__init__(segments={}, **kwargs)
        self.pieces = []
        self.gains = []
        self.wanted_speech = []
        self.starts = {}
        self.fail = False

    def live_language(self, tracks, speech_s):
        self.wanted_speech.append(speech_s)
        heard = max((len(a) / TARGET_RATE for a, _ in tracks if a.any()), default=0)
        return self.language if heard and heard >= speech_s else None

    def transcribe_next(self, audio, track, *, language, hotwords=None, gain=1.0):
        self.gains.append((track, gain))
        if self.fail:
            raise RuntimeError("driver")
        seconds = len(audio) / TARGET_RATE
        self.pieces.append((track, seconds, language))
        if not audio.any():
            return LivePiece([], max(0.0, seconds - 2), transcribed=False)
        if seconds < 10:
            return LivePiece([], 0.0, transcribed=False)
        return LivePiece([Segment(1000, 9000, f"{track} line", track)], 10.0, transcribed=True)

    def transcribe(self, audio_path, track, *, start_s=0.0, **kwargs):
        self.starts[track] = start_s
        done = super().transcribe(audio_path, track, **kwargs)
        after = Segment(round(start_s * 1000), round(start_s * 1000) + 500, "after", track)
        return type(done)(track, done.language, [after])


class Recording:
    """A meeting whose tracks are still open, as the recorder has them."""

    def __init__(self, conn, folder):
        folder.mkdir()
        self.conn = conn
        self.writers = {t: TrackWriter(folder / f"{t}.wav") for t in ("mic", "system")}
        self.meeting = store.create_meeting(conn, title="Sync", space="work", engine="ollama")
        store.update_meeting(conn, self.meeting.id, audio_dir=str(folder))

    def add(self, seconds, *, mic=0.2, system=0.0):
        for track, value in (("mic", mic), ("system", system)):
            block = np.full(round(seconds * TARGET_RATE), value, dtype=np.float32)
            self.writers[track].write(block, TARGET_RATE)

    def stop(self):
        for writer in self.writers.values():
            writer.close()
        store.update_meeting(self.conn, self.meeting.id, status="queued")
        return store.enqueue_job(self.conn, self.meeting.id)

    @property
    def lines(self):
        return [(s.start_ms, s.text) for s in store.get_segments(self.conn, self.meeting.id)]

    @property
    def done(self):
        return store.live_transcript(self.conn, self.meeting.id)


@pytest.fixture
def recording(conn, tmp_path):
    made = Recording(conn, tmp_path / "audio")
    yield made
    for writer in made.writers.values():
        writer.close()


def test_the_fakes_are_told_apart():
    assert isinstance(FakeLive(), LiveTranscriber)
    assert not isinstance(FakeTranscriber(), LiveTranscriber)


def test_a_track_is_read_while_the_recorder_has_it_open(tmp_path):
    writer = TrackWriter(tmp_path / "mic.wav")
    try:
        writer.write(np.full(TARGET_RATE, 0.25, dtype=np.float32), TARGET_RATE)
        writer.write(np.full(TARGET_RATE, -0.5, dtype=np.float32), TARGET_RATE)
        assert recorded_s(writer.path) == pytest.approx(2.0, abs=0.001)
        assert read_track(writer.path, 0, 0.5) == pytest.approx(np.full(8000, 0.25), abs=1e-3)
        assert read_track(writer.path, 1.5, 60) == pytest.approx(np.full(8000, -0.5), abs=1e-3)
        assert len(read_track(writer.path, 5, 60)) == 0
    finally:
        writer.close()
    assert recorded_s(writer.path) == 2.0


def test_a_missing_track_reads_as_empty(tmp_path):
    assert recorded_s(tmp_path / "mic.wav") == 0.0
    assert len(read_track(tmp_path / "mic.wav", 0, 1)) == 0


def test_lines_come_while_recording_with_times_of_the_whole_recording(conn, recording):
    live = LiveTranscript(make_ctx(conn, FakeLive()))
    before = store.revision(conn)
    recording.add(25)
    assert live.step() is True
    assert store.get_meeting(conn, recording.meeting.id).language == "no"
    assert live.step() is True
    assert recording.lines == [(1000, "mic line"), (11_000, "mic line")]
    assert live.step() is False
    recording.add(10)
    assert live.step() is True
    assert recording.lines[-1] == (21_000, "mic line")
    assert recording.done.mic_ms == 30_000
    assert store.revision(conn) > before


def test_silence_is_passed_over(conn, recording):
    live = LiveTranscript(make_ctx(conn, FakeLive()))
    recording.add(60)
    while live.step():
        pass
    assert recording.done.system_ms == 58_000
    assert {track for track, _, _ in live.ctx.transcriber.pieces} == {"mic", "system"}


def test_a_quiet_track_waits_until_it_is_clear_that_it_is_quiet(conn, recording):
    transcriber = FakeLive()
    live = LiveTranscript(make_ctx(conn, transcriber))
    recording.add(60, mic=0.002, system=0.2)
    while live.step():
        pass
    assert {track for track, _ in transcriber.gains} == {"system"}
    recording.add(70, mic=0.002, system=0.2)
    while live.step():
        pass
    assert max(gain for track, gain in transcriber.gains if track == "mic") > 20
    assert recording.done.mic_ms == 130_000


def test_a_pause_in_a_loud_track_is_not_raised(conn, recording):
    transcriber = FakeLive()
    live = LiveTranscript(make_ctx(conn, transcriber))
    recording.add(30, mic=0.2, system=0.2)
    while live.step():
        pass
    recording.add(120, mic=0.002, system=0.2)
    while live.step():
        pass
    assert {gain for _, gain in transcriber.gains} == {1.0}


def test_the_language_waits_for_enough_speech(conn, recording):
    transcriber = FakeLive()
    live = LiveTranscript(make_ctx(conn, transcriber))
    recording.add(12)
    assert live.step() is False
    assert transcriber.wanted_speech == [DETECT_SPEECH_S]
    # Not looked at again before there is clearly more to hear.
    recording.add(1)
    assert live.step() is False
    assert len(transcriber.wanted_speech) == 1
    recording.add(10)
    assert live.step() is True


def test_a_long_silent_start_is_passed_over(conn, recording):
    transcriber = FakeLive()
    live = LiveTranscript(make_ctx(conn, transcriber))
    recording.add(130, mic=0.0)
    assert live.step() is False
    assert (recording.done.mic_ms, recording.done.system_ms) == (110_000, 110_000)
    assert recording.lines == []


@pytest.mark.parametrize("why", ["setting", "model", "transcriber", "not recording"])
def test_nothing_happens(conn, recording, why):
    transcriber = FakeTranscriber() if why == "transcriber" else FakeLive()
    transcriber.model_present = why != "model"
    live = LiveTranscript(make_ctx(conn, transcriber, live_transcript=why != "setting"))
    recording.add(30)
    if why == "not recording":
        recording.stop()
    assert live.step() is False
    assert recording.done is None and recording.lines == []


def test_a_pc_that_does_not_keep_up_stops_trying(conn, recording):
    clock = FakeClock()
    live = LiveTranscript(make_ctx(conn, FakeLive()), clock)
    recording.add(200)
    assert live.step() is True
    for _ in range(3):
        # Each stretch of 10 s takes a minute.
        clock.t += 60
        recording.add(60)
        live.step()
    assert recording.done.state == "off"
    lines = recording.lines
    assert lines and live.step() is False and recording.lines == lines


def test_catching_up_after_another_job_is_not_too_slow(conn, recording):
    clock = FakeClock()
    live = LiveTranscript(make_ctx(conn, FakeLive()), clock)
    recording.add(600)
    for _ in range(50):
        clock.t += 5
        assert live.step() is True
    assert recording.done.state == "on"


def test_it_ends_after_failing_again_and_again(conn, recording, caplog):
    transcriber = FakeLive()
    live = LiveTranscript(make_ctx(conn, transcriber))
    recording.add(30)
    transcriber.fail = True
    for _ in range(3):
        assert recording.done is None or recording.done.state == "on"
        assert live.step() is False
    assert recording.done.state == "off" and not recording.done.busy


def test_a_model_that_ended_the_worker_is_not_run_again_in_this_recording(conn, recording):
    recording.add(30)
    store.set_live_busy(conn, recording.meeting.id, True)
    transcriber = FakeLive()
    assert LiveTranscript(make_ctx(conn, transcriber)).step() is False
    assert recording.done.state == "off" and transcriber.pieces == []


def make_runner(ctx):
    return jobqueue.JobRunner(ctx, set_low_priority=lambda low: None)


def test_the_transcribe_step_goes_on_where_the_recording_ended(conn, recording):
    transcriber = FakeLive()
    live = LiveTranscript(make_ctx(conn, transcriber))
    recording.add(25)
    while live.step():
        pass
    # A run that was cut off after writing its lines: they are not written twice.
    store.replace_segments(
        conn,
        recording.meeting.id,
        [
            *store.get_segments(conn, recording.meeting.id, track="mic"),
            Segment(20_000, 20_500, "after", "mic"),
        ],
        track="mic",
    )
    recording.stop()
    make_runner(make_ctx(conn, transcriber)).run_next()
    assert transcriber.starts["mic"] == 20.0 and transcriber.detect_calls == []
    assert [line for line in recording.lines if line[1] != "after" or line[0] == 20_000] == [
        (1000, "mic line"), (11_000, "mic line"), (20_000, "after"),
    ]
    assert {s.speaker for s in store.get_segments(conn, recording.meeting.id)} == {"me", "others"}
    assert store.get_meeting(conn, recording.meeting.id).status == "done"
    assert recording.done is None


def test_a_transcriber_that_cannot_go_on_does_the_whole_recording(conn, recording):
    recording.add(10)
    store.add_live_segments(conn, recording.meeting.id, "mic", [Segment(0, 1, "old", "mic")], 5000)
    recording.stop()
    make_runner(make_ctx(conn, FakeTranscriber({"mic": [Segment(0, 1, "new", "mic")]}))).run_next()
    assert recording.lines == [(0, "new")]


def test_starting_again_after_a_stop_is_from_the_beginning(conn, recording):
    recording.add(10)
    store.add_live_segments(conn, recording.meeting.id, "mic", [Segment(0, 1, "old", "mic")], 5000)
    recording.stop()
    jobqueue.stop_transcription(conn, recording.meeting.id)
    assert recording.done is not None
    jobqueue.retry(conn, recording.meeting.id)
    transcriber = FakeLive()
    make_runner(make_ctx(conn, transcriber)).run_next()
    assert transcriber.starts == {"mic": 0.0, "system": 0.0}
    assert "old" not in [text for _, text in recording.lines]


def test_the_worker_follows_a_recording_between_jobs(conn, recording):
    recording.add(25)
    priorities = []
    ctx = make_ctx(conn, FakeLive())
    runner = jobqueue.JobRunner(ctx, set_low_priority=priorities.append)

    class Stop:
        looks = 0

        def is_set(self):
            self.looks += 1
            return self.looks > 4

        def wait(self, _seconds):
            return False

    runner.run_forever(Stop())
    assert len(recording.lines) == 2
    assert priorities == [True]


def test_lines_of_a_deleted_meeting_are_dropped(conn, recording):
    meeting_id = recording.meeting.id
    store.set_live_busy(conn, meeting_id, True)
    store.delete_meeting(conn, meeting_id)
    store.set_live_busy(conn, meeting_id, False)
    assert store.live_transcript(conn, meeting_id) is None


def test_the_api_says_how_the_live_transcript_comes_along(tmp_path, monkeypatch):
    transcriber = FakeLive()
    deps = make_deps(tmp_path, monkeypatch, transcriber=transcriber)

    def state():
        return client.get("/recording/status").json()["live_transcript"]

    app = api.create_app(deps, "test-token-0123456789", run_jobs=False)
    with TestClient(app, headers={"Authorization": "Bearer test-token-0123456789"}) as client:
        assert state() == "off"
        meeting_id = client.post("/recording/start").json()["meeting_id"]
        assert state() == "starting"
        transcriber.model_present = False
        assert state() == "off"
        transcriber.model_present = True
        conn = deps.connect()
        store.add_live_segments(conn, meeting_id, "system", [Segment(0, 900, "hello", "system")], 1000)
        assert state() == "on"
        transcript = client.get(f"/meetings/{meeting_id}/transcript").json()
        assert [(s["speaker"], s["text"]) for s in transcript["segments"]] == [("others", "hello")]
        assert client.patch("/settings", json={"live_transcript": False}).json()["live_transcript"] is False
        assert state() == "off"
        store.end_live_transcript(conn, meeting_id)
        assert state() == "ended"
        conn.close()
        client.post("/recording/stop")
