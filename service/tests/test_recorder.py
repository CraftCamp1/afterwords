import numpy as np
import pytest
import soundfile as sf

from fakes import FakeClock, FakeSource
from meetingnotes.recorder import Recorder, RecorderStateError, TrackWriter, core
from meetingnotes.recorder.core import SLACK_S, TARGET_RATE, LinearResampler
from meetingnotes.recorder.wasapi import find_device

STEP_S = 0.05
SLACK = int(SLACK_S * TARGET_RATE)


def make(tmp_path, mic=None, system=None):
    clock = FakeClock()
    mic = mic or FakeSource(value=0.5)
    system = system or FakeSource(value=-0.25)
    rec = Recorder(tmp_path / "rec", mic, system, clock=clock, poll_interval=None)
    return rec, clock, mic, system


def run(rec, clock, seconds, *sources):
    for _ in range(round(seconds / STEP_S)):
        clock.t += STEP_S
        for source in sources:
            source.feed(STEP_S)
        rec.step()


def read(path):
    data, rate = sf.read(path, dtype="float32")
    assert rate == TARGET_RATE
    return data


def test_both_tracks_have_equal_length_matching_the_clock(tmp_path):
    rec, clock, mic, system = make(tmp_path)
    rec.start()
    run(rec, clock, 2.0, mic, system)
    result = rec.stop()

    mic_data, sys_data = read(result.mic_path), read(result.system_path)
    assert len(mic_data) == len(sys_data)
    assert abs(len(mic_data) - 2 * TARGET_RATE) <= SLACK
    assert abs(result.duration_ms - 2000) <= 100
    assert result.mic_path.name == "mic.wav" and result.system_path.name == "system.wav"
    assert np.allclose(mic_data[:30000], 0.5, atol=1e-3)
    assert np.allclose(sys_data[:30000], -0.25, atol=1e-3)


def test_silent_system_source_is_padded_so_later_audio_lands_at_its_clock_time(tmp_path):
    rec, clock, mic, system = make(tmp_path)
    rec.start()
    run(rec, clock, 1.0, mic)
    run(rec, clock, 1.0, mic, system)
    result = rec.stop()

    sys_data = read(result.system_path)
    first_sound = int(np.argmax(np.abs(sys_data) > 0.01))
    assert abs(first_sound - TARGET_RATE) <= 2
    assert np.all(sys_data[: TARGET_RATE - SLACK] == 0)
    assert len(sys_data) == len(read(result.mic_path))


def test_system_that_never_delivers_still_gets_a_full_length_silent_track(tmp_path):
    rec, clock, mic, system = make(tmp_path)
    rec.start()
    run(rec, clock, 3.0, mic)
    result = rec.stop()

    sys_data = read(result.system_path)
    assert len(sys_data) == len(read(result.mic_path)) >= 3 * TARGET_RATE - SLACK
    assert not sys_data.any()


def test_paused_time_is_cut_from_both_tracks_and_audio_meanwhile_is_dropped(tmp_path):
    rec, clock, mic, system = make(tmp_path)
    rec.start()
    run(rec, clock, 1.0, mic, system)
    rec.pause()
    paused_at = rec.status().elapsed_ms
    run(rec, clock, 5.0, mic, system)
    assert rec.status().state == "paused"
    assert rec.status().elapsed_ms == paused_at
    rec.resume()
    run(rec, clock, 1.0, mic, system)
    result = rec.stop()

    mic_data, sys_data = read(result.mic_path), read(result.system_path)
    assert len(mic_data) == len(sys_data)
    assert abs(len(mic_data) - 2 * TARGET_RATE) <= SLACK
    assert abs(result.duration_ms - 2000) <= 100


def test_stop_while_paused_keeps_only_recorded_time(tmp_path):
    rec, clock, mic, system = make(tmp_path)
    rec.start()
    run(rec, clock, 1.0, mic, system)
    rec.pause()
    clock.t += 30
    result = rec.stop()
    assert abs(result.duration_ms - 1000) <= 100


def test_lost_system_device_is_padded_and_reopened_while_mic_continues(tmp_path):
    rec, clock, mic, system = make(tmp_path)
    rec.start()
    run(rec, clock, 1.0, mic, system)

    system.lost = True
    system.failing_opens = 2
    run(rec, clock, 0.2, mic, system)
    status = rec.status()
    assert status.mic_active and not status.system_active

    run(rec, clock, 3.0, mic, system)
    assert rec.status().system_active
    assert system.opens == 2 and system.closes == 1
    result = rec.stop()

    mic_data, sys_data = read(result.mic_path), read(result.system_path)
    assert len(mic_data) == len(sys_data)
    assert np.allclose(mic_data[: 4 * TARGET_RATE - SLACK], 0.5, atol=1e-3)
    gap = sys_data[int(1.1 * TARGET_RATE) : int(1.5 * TARGET_RATE)]
    assert not gap.any()
    assert np.allclose(sys_data[-TARGET_RATE // 2 - SLACK : -SLACK], -0.25, atol=1e-3)


def test_retries_back_off_instead_of_reopening_every_poll(tmp_path):
    rec, clock, mic, system = make(tmp_path)
    system.failing_opens = 1000
    rec.start()
    run(rec, clock, 10.0, mic)
    attempts = 1000 - system.failing_opens
    # 0.5, 1, 2, 4, 5, 5 ... seconds apart, so about six tries in ten seconds, not two hundred
    assert 4 <= attempts <= 8
    assert not rec.status().system_active
    result = rec.stop()
    assert len(read(result.system_path)) == len(read(result.mic_path))


def test_mic_unavailable_at_start_records_system_and_recovers(tmp_path):
    rec, clock, mic, system = make(tmp_path)
    mic.failing_opens = 1
    rec.start()
    assert not rec.status().mic_active and rec.status().system_active
    run(rec, clock, 2.0, mic, system)
    assert rec.status().mic_active
    result = rec.stop()
    mic_data = read(result.mic_path)
    assert not mic_data[: int(0.45 * TARGET_RATE)].any()
    assert np.allclose(mic_data[int(0.6 * TARGET_RATE) : int(1.8 * TARGET_RATE)], 0.5, atol=1e-3)


def test_track_running_ahead_of_the_clock_is_capped(tmp_path):
    rec, clock, mic, system = make(tmp_path)
    rec.start()
    for _ in range(40):
        clock.t += STEP_S
        mic.feed(STEP_S * 1.1)
        system.feed(STEP_S)
        rec.step()
    result = rec.stop()
    assert len(read(result.mic_path)) == len(read(result.system_path)) <= 2 * TARGET_RATE + SLACK


def test_device_rate_and_channels_are_converted(tmp_path):
    mic = FakeSource(rate=48_000, channels=2, value=0.5)
    system = FakeSource(rate=44_100, channels=6, value=0.3)
    rec, clock, mic, system = make(tmp_path, mic, system)
    rec.start()
    run(rec, clock, 1.0, mic, system)
    result = rec.stop()
    assert len(read(result.mic_path)) == len(read(result.system_path))
    assert np.allclose(read(result.system_path)[100:15000], 0.3, atol=1e-3)


def test_resampling_48k_stereo_to_16k_mono_keeps_length_and_signal(tmp_path):
    t = np.arange(48_000) / 48_000
    tone = 0.5 * np.sin(2 * np.pi * 440 * t)
    stereo = np.stack([tone, np.zeros_like(tone)], axis=1).astype(np.float32)
    writer = TrackWriter(tmp_path / "x.wav")
    for start in range(0, len(stereo), 1013):
        writer.write(stereo[start : start + 1013], 48_000)
    writer.close()

    data = read(tmp_path / "x.wav")
    assert abs(len(data) - TARGET_RATE) <= 1
    expected = 0.25 * np.sin(2 * np.pi * 440 * np.arange(len(data)) / TARGET_RATE)
    assert np.max(np.abs(data - expected)) < 0.01


def test_resampler_at_target_rate_passes_samples_through():
    block = np.linspace(-1, 1, 1000, dtype=np.float32)
    resampler = LinearResampler(TARGET_RATE)
    out = np.concatenate([resampler.process(block[:333]), resampler.process(block[333:])])
    assert np.allclose(out, block)


def test_resampler_handles_blocks_shorter_than_one_output_step():
    resampler = LinearResampler(48_000)
    out = [resampler.process(np.ones(1, dtype=np.float32)) for _ in range(300)]
    assert sum(len(o) for o in out) == 100


def test_invalid_state_transitions_raise(tmp_path):
    rec, clock, mic, system = make(tmp_path)
    for action in (rec.pause, rec.resume, rec.stop):
        with pytest.raises(RecorderStateError, match="idle"):
            action()
    rec.start()
    with pytest.raises(RecorderStateError):
        rec.start()
    with pytest.raises(RecorderStateError):
        rec.resume()
    rec.pause()
    with pytest.raises(RecorderStateError):
        rec.pause()
    rec.stop()
    for action in (rec.start, rec.pause, rec.resume, rec.stop):
        with pytest.raises(RecorderStateError, match="stopped"):
            action()


def test_status_reports_state_elapsed_and_sources(tmp_path):
    rec, clock, mic, system = make(tmp_path)
    assert rec.status().state == "idle"
    assert not rec.status().mic_active
    rec.start()
    run(rec, clock, 1.5, mic, system)
    status = rec.status()
    assert status.state == "recording" and status.elapsed_ms == 1500
    assert status.mic_active and status.system_active
    rec.stop()
    status = rec.status()
    assert status.state == "stopped" and not status.mic_active and not status.system_active


def test_stop_closes_files_and_sources_so_they_can_be_deleted(tmp_path):
    rec, clock, mic, system = make(tmp_path)
    rec.start()
    run(rec, clock, 0.5, mic, system)
    result = rec.stop()

    info = sf.info(result.mic_path)
    assert (info.samplerate, info.channels, info.subtype) == (TARGET_RATE, 1, "PCM_16")
    assert not mic.is_open and not system.is_open
    result.mic_path.unlink()
    result.system_path.unlink()
    assert not any((tmp_path / "rec").iterdir())


def test_threaded_poll_is_off_when_poll_interval_is_none(tmp_path):
    rec, clock, mic, system = make(tmp_path)
    rec.start()
    assert rec._thread is None
    rec.stop()


def test_find_device_prefers_exact_name_then_case_insensitive_part():
    devices = [{"name": "Headset Microphone (USB)"}, {"name": "Microphone"}]
    assert find_device(devices, "Microphone") is devices[1]
    assert find_device(devices, "headset") is devices[0]
    assert find_device(devices, "Webcam") is None


def test_levels_follow_the_loudness_of_each_source_and_fall_after_it(tmp_path):
    rec, clock, mic, system = make(tmp_path, system=FakeSource(value=0.001))
    assert rec.levels() is None
    rec.start()
    run(rec, clock, 0.5, mic, system)
    levels = rec.levels()
    assert levels.mic.level == pytest.approx(1 + 20 * np.log10(0.5) / 60, abs=0.01)
    assert levels.system.level == pytest.approx(1 + 20 * np.log10(0.001) / 60, abs=0.01)
    assert levels.mic.signal and levels.system.signal

    run(rec, clock, 0.2)
    assert levels.mic.level - 0.35 < rec.levels().mic.level < levels.mic.level
    run(rec, clock, 1.0)
    assert rec.levels().mic.level == 0.0
    rec.stop()
    assert rec.levels() is None


def test_a_source_without_sound_for_five_seconds_has_no_signal(tmp_path):
    rec, clock, mic, system = make(tmp_path, mic=FakeSource(value=0.0))
    rec.start()
    run(rec, clock, 4.0, mic, system)
    assert rec.levels().mic.signal
    run(rec, clock, 1.5, mic, system)
    levels = rec.levels()
    assert not levels.mic.signal and levels.mic.level == 0.0
    assert levels.system.signal


def test_a_lost_source_has_no_signal_and_a_paused_recording_shows_quiet_meters(tmp_path):
    rec, clock, mic, system = make(tmp_path)
    rec.start()
    run(rec, clock, 1.0, mic, system)
    system.lost = True
    system.failing_opens = 1000
    run(rec, clock, 10.0, mic, system)
    assert rec.levels().system.signal
    run(rec, clock, 6.0, mic, system)
    assert not rec.levels().system.signal and rec.levels().mic.signal

    rec.pause()
    paused = rec.levels()
    assert (paused.mic.level, paused.mic.signal, paused.system.signal) == (0.0, True, True)
    run(rec, clock, 10.0, mic)
    rec.resume()
    # Time in the pause does not count as silence.
    assert rec.levels().mic.signal
    rec.stop()


def test_call_quiet_counts_from_the_last_computer_audio_once_a_call_was_heard(tmp_path, monkeypatch):
    monkeypatch.setattr(core, "CALL_SOUND_S", 2.0)
    rec, clock, mic, system = make(tmp_path)
    assert rec.call_quiet_s() is None
    rec.start()
    # A short sound is not a call, however long the silence after it.
    run(rec, clock, 1.0, mic, system)
    run(rec, clock, 30.0, mic)
    assert rec.call_quiet_s() is None
    run(rec, clock, 1.5, mic, system)
    assert rec.call_quiet_s() == pytest.approx(0.0, abs=0.2)
    run(rec, clock, 20.0, mic)
    assert rec.call_quiet_s() == pytest.approx(20.0, abs=0.2)

    rec.pause()
    assert rec.call_quiet_s() is None
    run(rec, clock, 60.0, mic)
    rec.resume()
    # Time in the pause does not count.
    assert rec.call_quiet_s() == pytest.approx(0.0, abs=0.2)
    system.lost = True
    system.failing_opens = 1000
    run(rec, clock, 10.0, mic)
    assert rec.call_quiet_s() is None
    # Nor does the time the device was lost.
    system.failing_opens = 0
    run(rec, clock, 6.0, mic)
    assert rec.call_quiet_s() < 6.0
    rec.stop()
    assert rec.call_quiet_s() is None
