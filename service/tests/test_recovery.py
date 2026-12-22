import struct

import numpy as np
import pytest
import soundfile as sf

from fakes import crashed_wav, write_wav
from meetingnotes import store
from meetingnotes.pipeline import delete_audio
from meetingnotes.recorder import repair
from meetingnotes.recorder.repair import DamagedTrackError, repair_wav
from meetingnotes.recovery import recover_recordings

RATE = 16_000


def header_sizes(path):
    data = path.read_bytes()
    return struct.unpack("<I", data[4:8])[0], struct.unpack("<I", data[40:44])[0], len(data)


def test_crashed_wav_has_empty_sizes_in_its_header(tmp_path):
    riff, data, size = header_sizes(crashed_wav(tmp_path / "mic.wav"))
    assert data == 0 and riff < size - 8


def test_repair_sets_the_sizes_from_the_file_length(tmp_path):
    path = crashed_wav(tmp_path / "mic.wav", seconds=1.5)
    assert repair_wav(path) == 24_000
    riff, data, size = header_sizes(path)
    assert (riff, data) == (size - 8, 24_000 * 2)
    audio, rate = sf.read(path, dtype="float32")
    assert rate == RATE and len(audio) == 24_000
    assert abs(float(audio[100]) - 0.25) < 1e-3


def test_repair_leaves_a_finished_wav_alone(tmp_path):
    path = write_wav(tmp_path / "mic.wav", seconds=0.5)
    before = path.read_bytes()
    assert repair_wav(path) == 8000
    assert path.read_bytes() == before


def test_repair_drops_a_half_written_sample(tmp_path):
    path = crashed_wav(tmp_path / "mic.wav", seconds=0.1)
    with open(path, "ab") as f:
        f.write(b"\x01")
    assert repair_wav(path) == 1600
    assert header_sizes(path)[2] == 44 + 1600 * 2


def test_repair_of_a_header_only_file_finds_no_frames(tmp_path):
    path = crashed_wav(tmp_path / "mic.wav", seconds=0)
    assert repair_wav(path) == 0


@pytest.mark.parametrize(
    "write",
    [
        lambda p: write_wav(p, rate=44_100),
        lambda p: write_wav(p, channels=2),
        lambda p: sf.write(str(p), np.zeros(1600, dtype=np.float32), RATE, subtype="FLOAT"),
        lambda p: p.write_bytes(b"not audio at all"),
        lambda p: p.write_bytes(b"RIFF\x00\x00\x00\x00WAVE"),
    ],
)
def test_repair_refuses_anything_but_our_format_and_leaves_it(tmp_path, write):
    path = tmp_path / "mic.wav"
    write(path)
    before = path.read_bytes()
    with pytest.raises(DamagedTrackError):
        repair_wav(path)
    assert path.read_bytes() == before


def test_repair_refuses_an_implausible_length(tmp_path, monkeypatch):
    monkeypatch.setattr(repair, "MAX_DATA_BYTES", 1000)
    path = crashed_wav(tmp_path / "mic.wav", seconds=0.1)
    before = path.read_bytes()
    with pytest.raises(DamagedTrackError, match="not plausible"):
        repair_wav(path)
    assert path.read_bytes() == before


def left_recording(deps, conn, tracks=("mic", "system"), seconds=1.0):
    meeting = store.create_meeting(conn, title="Crashed", space="work", engine="ollama")
    folder = deps.audio_dir_for(meeting.id)
    folder.mkdir(parents=True)
    for track in tracks:
        crashed_wav(folder / f"{track}.wav", seconds)
    return store.update_meeting(conn, meeting.id, audio_dir=str(folder))


def recover(deps, conn):
    return recover_recordings(conn, deps.recorder_lock(), deps.audio_dir_for)


def test_a_meeting_left_recording_is_repaired_and_queued(deps):
    conn = deps.connect()
    meeting = left_recording(deps, conn, seconds=2.0)
    assert store.any_meeting_recording(conn)

    assert recover(deps, conn) == [meeting.id]

    recovered = store.get_meeting(conn, meeting.id)
    assert recovered.status == "queued"
    assert recovered.duration_ms == 2000
    assert recovered.ended_at is not None and recovered.ended_at >= recovered.started_at[:19]
    job = store.latest_job(conn, meeting.id)
    assert (job.state, job.step) == ("queued", "transcribe")
    for name in ("mic.wav", "system.wav"):
        assert header_sizes(deps.audio_dir_for(meeting.id) / name)[1] == 2 * 32_000
    assert not store.any_meeting_recording(conn)
    assert recover(deps, conn) == []
    conn.close()


def test_a_live_recording_in_another_process_is_left_alone(deps):
    conn = deps.connect()
    meeting = left_recording(deps, conn)
    before = (deps.audio_dir_for(meeting.id) / "mic.wav").read_bytes()
    live = deps.recorder_lock()
    assert live.acquire()
    try:
        assert recover(deps, conn) == []
    finally:
        live.release()
    assert store.get_meeting(conn, meeting.id).status == "recording"
    assert store.latest_job(conn, meeting.id) is None
    assert (deps.audio_dir_for(meeting.id) / "mic.wav").read_bytes() == before
    conn.close()


def test_a_meeting_left_recording_without_audio_is_failed(deps):
    conn = deps.connect()
    no_folder = store.create_meeting(conn, title="x", space="work", engine="ollama")
    silent = left_recording(deps, conn, seconds=0)
    recover(deps, conn)
    for meeting_id in (no_folder.id, silent.id):
        meeting = store.get_meeting(conn, meeting_id)
        assert meeting.status == "failed" and meeting.ended_at is not None
        assert store.latest_job(conn, meeting_id) is None
    assert not (deps.audio_dir_for(silent.id) / "mic.wav").exists()
    conn.close()


def test_a_header_only_track_is_dropped_and_the_other_is_kept(deps):
    conn = deps.connect()
    meeting = left_recording(deps, conn, tracks=("mic",), seconds=1.0)
    crashed_wav(deps.audio_dir_for(meeting.id) / "system.wav", seconds=0)
    recover(deps, conn)
    assert store.get_meeting(conn, meeting.id).status == "queued"
    folder = deps.audio_dir_for(meeting.id)
    assert (folder / "mic.wav").is_file() and not (folder / "system.wav").exists()
    conn.close()


def test_a_damaged_track_is_set_aside_and_the_other_is_processed(deps):
    conn = deps.connect()
    meeting = left_recording(deps, conn, tracks=("mic",))
    folder = deps.audio_dir_for(meeting.id)
    (folder / "system.wav").write_bytes(b"garbage")
    recover(deps, conn)
    assert store.get_meeting(conn, meeting.id).status == "queued"
    assert store.latest_job(conn, meeting.id).state == "queued"
    assert not (folder / "system.wav").exists()
    assert (folder / "system.wav.damaged").read_bytes() == b"garbage"
    # It goes with the rest of the audio.
    delete_audio(str(folder))
    assert not folder.exists()
    conn.close()


def test_two_damaged_tracks_fail_the_meeting_and_keep_the_files(deps):
    conn = deps.connect()
    meeting = left_recording(deps, conn, tracks=())
    for name in ("mic.wav", "system.wav"):
        (deps.audio_dir_for(meeting.id) / name).write_bytes(b"garbage")
    recover(deps, conn)
    assert store.get_meeting(conn, meeting.id).status == "failed"
    for name in ("mic.wav", "system.wav"):
        assert (deps.audio_dir_for(meeting.id) / name).read_bytes() == b"garbage"
    conn.close()


def test_a_track_that_cannot_be_read_now_is_not_given_up_for_the_other(deps, monkeypatch):
    conn = deps.connect()
    meeting = left_recording(deps, conn)

    def locked(path):
        if path.name == "system.wav":
            raise PermissionError("in use")
        return repair_wav(path)

    monkeypatch.setattr("meetingnotes.recovery.repair_wav", locked)
    recover(deps, conn)
    assert store.get_meeting(conn, meeting.id).status == "failed"
    assert (deps.audio_dir_for(meeting.id) / "system.wav").is_file()
    conn.close()


def test_a_recording_of_more_than_twelve_hours_is_recovered(deps):
    conn = deps.connect()
    meeting = left_recording(deps, conn, tracks=("mic",))
    with open(deps.audio_dir_for(meeting.id) / "mic.wav", "r+b") as f:
        f.truncate(44 + 13 * 3600 * RATE * 2)
    recover(deps, conn)
    recovered = store.get_meeting(conn, meeting.id)
    assert (recovered.status, recovered.duration_ms) == ("queued", 13 * 3600 * 1000)
    conn.close()


def test_a_stop_between_queueing_and_the_job_leaves_the_meeting_to_recover_again(deps, monkeypatch):
    conn = deps.connect()
    meeting = left_recording(deps, conn)
    with monkeypatch.context() as patch:
        patch.setattr(store, "enqueue_job", lambda *a, **k: 1 / 0)
        with pytest.raises(ZeroDivisionError):
            recover(deps, conn)
    assert store.get_meeting(conn, meeting.id).status == "recording"
    recover(deps, conn)
    assert store.latest_job(conn, meeting.id).state == "queued"
    conn.close()


def test_audio_outside_the_meetings_own_folder_is_never_touched(deps, tmp_path):
    conn = deps.connect()
    elsewhere = tmp_path / "elsewhere"
    elsewhere.mkdir()
    outside = crashed_wav(elsewhere / "mic.wav")
    before = outside.read_bytes()
    meeting = store.create_meeting(conn, title="x", space="work", engine="ollama", audio_dir=str(elsewhere))
    recover(deps, conn)
    assert outside.read_bytes() == before
    assert store.get_meeting(conn, meeting.id).status == "failed"
    conn.close()


def test_a_recovered_meeting_is_processed_by_the_worker(deps):
    conn = deps.connect()
    meeting = left_recording(deps, conn)
    recover(deps, conn)
    assert deps.job_runner(conn).run_next() is True
    assert store.get_meeting(conn, meeting.id).status == "done"
    conn.close()
