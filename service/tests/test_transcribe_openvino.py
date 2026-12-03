import logging
import re
import sqlite3
import sys
import threading
import time
from types import SimpleNamespace

import numpy as np
import pytest
import soundfile as sf

from meetingnotes import app
from meetingnotes.config import Settings
from meetingnotes.models import Segment
from meetingnotes.transcribe import AudioFormatError, TranscriberUnavailableError, WhisperTranscriber
from meetingnotes.transcribe_openvino import (
    MODEL_FILES,
    OpenVinoTranscriber,
    _default_pipeline_factory,
    is_repetitive,
    is_repo_id,
    language_code,
    resolve_model_path,
    silero_regions,
)

RATE = 16_000


def chunk(start, end, text):
    return SimpleNamespace(start_ts=start, end_ts=end, text=text)


class FakeTokenizer:
    """One token per word."""

    def encode(self, text, add_special_tokens=True):
        assert add_special_tokens is False
        n = len(text.replace(",", " ").split())
        return SimpleNamespace(input_ids=SimpleNamespace(data=np.zeros((1, n))))


class FakePipeline:
    """Answers each transcription call with the next list of chunks, and detection with `languages`."""

    def get_tokenizer(self):
        return FakeTokenizer()

    def __init__(self, chunks=(), languages=("en",)):
        self.chunks = list(chunks)
        self.languages = list(languages)
        self.calls = []
        self.detect_calls = []

    def generate(self, audio, **kwargs):
        if "max_new_tokens" in kwargs:
            self.detect_calls.append((len(audio), kwargs))
            language = self.languages[min(len(self.detect_calls), len(self.languages)) - 1]
            return SimpleNamespace(language=language, chunks=None)
        self.calls.append((len(audio), kwargs))
        answer = self.chunks[len(self.calls) - 1] if len(self.calls) <= len(self.chunks) else []
        return SimpleNamespace(language="", chunks=answer)


class Factory:
    def __init__(self, pipeline=None, fail_on=()):
        self.pipeline = pipeline or FakePipeline()
        self.fail_on = set(fail_on)
        self.calls = []

    def __call__(self, path, device, properties):
        self.calls.append((path, device, dict(properties)))
        if device in self.fail_on:
            raise RuntimeError(f"cannot compile on {device}")
        return self.pipeline


def make(factory, regions=((0.0, 2.0),), cache_dir=None, **settings):
    return OpenVinoTranscriber(
        Settings(**settings),
        cache_dir=cache_dir,
        pipeline_factory=factory,
        speech_regions=lambda audio: list(regions),
        resolve_model=lambda name, revision: f"resolved/{name}",
    )


@pytest.fixture
def wav(tmp_path):
    def write(seconds=2.0, *, rate=RATE, channels=1, silent=False, name="track.wav"):
        n = int(seconds * rate)
        t = np.arange(n, dtype=np.float32) / rate
        mono = np.zeros(n, dtype=np.float32) if silent else 0.3 * np.sin(2 * np.pi * 220 * t)
        data = mono if channels == 1 else np.stack([mono] * channels, axis=1)
        path = tmp_path / name
        sf.write(path, data, rate, subtype="PCM_16")
        return path

    return write


def test_timestamps_of_several_speech_windows_land_on_the_track_timeline(wav):
    pipeline = FakePipeline(
        chunks=[[chunk(0.0, 1.5, " one ")], [chunk(0.5, 2.0, "two"), chunk(2.0, 3.0, "three")]]
    )
    regions = [(10.0, 12.0), (100.0, 103.0)]
    result = make(Factory(pipeline), regions).transcribe(wav(120), "system", language="en")

    assert result.segments == [
        Segment(10_000, 11_500, "one", "system", None),
        Segment(100_500, 102_000, "two", "system", None),
        Segment(102_000, 103_000, "three", "system", None),
    ]
    assert [n for n, _ in pipeline.calls] == [2 * RATE, 3 * RATE]


def test_only_speech_audio_is_sent_to_the_model(wav, tmp_path):
    n = 10 * RATE
    data = np.zeros(n, dtype=np.float32)
    data[3 * RATE : 5 * RATE] = 0.5
    path = tmp_path / "speech.wav"
    sf.write(path, data, RATE, subtype="FLOAT")
    sent = []

    class Recording(FakePipeline):
        def generate(self, audio, **kwargs):
            sent.append(np.asarray(audio))
            return super().generate(audio, **kwargs)

    make(Factory(Recording()), [(3.0, 5.0)]).transcribe(path, "mic", language="en")

    (audio,) = sent
    assert len(audio) == 2 * RATE
    assert np.all(audio == 0.5)


def test_a_region_longer_than_a_window_is_sent_whole(wav):
    pipeline = FakePipeline(chunks=[[chunk(0.0, 20.0, "a"), chunk(20.0, 41.0, "b"), chunk(60.0, 75.0, "c")]])
    result = make(Factory(pipeline), [(5.0, 80.0)]).transcribe(wav(90), "mic", language="en")

    assert [n for n, _ in pipeline.calls] == [75 * RATE]
    assert [(s.start_ms, s.end_ms) for s in result.segments] == [
        (5_000, 25_000),
        (25_000, 46_000),
        (65_000, 80_000),
    ]


def test_speech_at_the_very_start_and_end_of_the_track(wav):
    pipeline = FakePipeline(chunks=[[chunk(0.0, 2.0, "first")], [chunk(0.0, 5.0, "last")]])
    result = make(Factory(pipeline), [(0.0, 2.0), (58.0, 60.0)]).transcribe(wav(60), "mic", language="en")

    assert [(s.start_ms, s.end_ms, s.text) for s in result.segments] == [
        (0, 2_000, "first"),
        (58_000, 60_000, "last"),
    ]


def test_chunk_times_past_the_window_are_clamped_and_kept_in_order(wav):
    pipeline = FakePipeline(chunks=[[chunk(1.0, 2.0, "a"), chunk(0.5, 9.0, "b")]])
    result = make(Factory(pipeline), [(20.0, 23.0)]).transcribe(wav(30), "mic", language="en")

    assert [(s.start_ms, s.end_ms) for s in result.segments] == [(21_000, 22_000), (21_000, 23_000)]


def test_empty_chunks_are_dropped_and_none_chunks_are_handled(wav):
    pipeline = FakePipeline(chunks=[[chunk(0, 1, "  "), chunk(1, 2, "ok")], None])
    result = make(Factory(pipeline), [(0.0, 2.0), (20.0, 22.0)]).transcribe(wav(30), "mic", language="en")

    assert [s.text for s in result.segments] == ["ok"]


def test_no_speech_found_returns_no_segments_without_loading_the_model(wav):
    factory = Factory()
    progress = []
    result = make(factory, []).transcribe(wav(), "mic", on_progress=progress.append)

    assert result.segments == []
    assert result.language == "en"
    assert factory.calls == []
    assert progress == [1.0]


def test_silent_track_returns_no_segments_without_running_detection_or_the_model(wav):
    factory = Factory()

    def no_vad(audio):
        raise AssertionError("voice detection must not run on a silent track")

    transcriber = OpenVinoTranscriber(
        Settings(default_language="no"),
        pipeline_factory=factory,
        speech_regions=no_vad,
        resolve_model=lambda name, revision: name,
    )
    progress = []
    result = transcriber.transcribe(wav(silent=True), "system", on_progress=progress.append)

    assert result.segments == []
    assert result.language == "no"
    assert progress == [1.0]
    assert factory.calls == []
    assert transcriber.detect_meeting_language([wav(silent=True, name="s.wav")]) == "no"


def test_empty_track_returns_no_segments(wav):
    factory = Factory()
    result = make(factory).transcribe(wav(seconds=0), "mic", language="en")

    assert result.segments == []
    assert factory.calls == []


def test_wrong_sample_rate_and_stereo_are_rejected(wav):
    with pytest.raises(AudioFormatError, match="44100 Hz"):
        make(Factory()).transcribe(wav(rate=44_100), "mic", language="en")
    with pytest.raises(AudioFormatError, match="2 channels"):
        make(Factory()).transcribe(wav(channels=2), "mic", language="en")


def test_given_language_is_passed_as_a_token_without_detection(wav):
    pipeline = FakePipeline()
    result = make(Factory(pipeline)).transcribe(wav(), "mic", language="nb")

    assert pipeline.detect_calls == []
    assert result.language == "no"
    _, kwargs = pipeline.calls[0]
    assert kwargs == {"language": "<|no|>", "task": "transcribe", "return_timestamps": True}


def test_missing_language_is_detected_then_used(wav):
    pipeline = FakePipeline(languages=["de"])
    result = make(Factory(pipeline)).transcribe(wav(), "mic")

    assert len(pipeline.detect_calls) == 1
    assert result.language == "de"
    assert pipeline.calls[0][1]["language"] == "<|de|>"


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("en", "en"),
        ("<|en|>", "en"),
        ("no", "no"),
        ("<|nb|>", "no"),
        ("NN", "no"),
        (" <|de|> ", "de"),
        ("", ""),
    ],
)
def test_language_formats_are_normalised(raw, expected):
    assert language_code(raw) == expected


def test_meeting_language_is_the_one_with_most_speech_across_tracks(wav):
    pipeline = FakePipeline(languages=["en", "no", "no"])
    regions = [(0.0, 10.0), (40.0, 50.0)]
    transcriber = make(Factory(pipeline), regions)

    assert transcriber.detect_meeting_language([wav(60, name="mic.wav"), wav(60, name="system.wav")]) == "no"


def test_detection_reads_at_most_three_windows_per_track_with_one_token(wav):
    pipeline = FakePipeline(languages=["en"])
    regions = [(i * 10.0, i * 10.0 + 2.0) for i in range(6)]
    make(Factory(pipeline), regions).detect_meeting_language([wav(70)])

    assert len(pipeline.detect_calls) == 3
    assert all(kwargs["max_new_tokens"] == 1 for _, kwargs in pipeline.detect_calls)


def test_detection_hears_at_most_30_s_of_a_long_stretch_of_speech(wav):
    pipeline = FakePipeline(languages=["en"])
    transcriber = make(Factory(pipeline), [(0.0, 75.0)])

    result = transcriber.transcribe(wav(80), "mic")

    assert [n for n, _ in pipeline.detect_calls] == [30 * RATE]
    assert [n for n, _ in pipeline.calls] == [75 * RATE]
    assert result.language == "en"


def test_detection_without_speech_falls_back_to_the_default_language(wav):
    factory = Factory()
    transcriber = make(factory, [], default_language="no")

    assert transcriber.detect_meeting_language([wav()]) == "no"
    assert factory.calls == []


def test_hotwords_are_passed_as_one_capped_string(wav):
    pipeline = FakePipeline()
    make(Factory(pipeline)).transcribe(wav(), "mic", language="en", hotwords=["RINF", " SHACL ", "", "rinf"])

    assert pipeline.calls[0][1]["hotwords"] == "RINF, SHACL"


def test_no_hotwords_leaves_the_argument_out(wav):
    pipeline = FakePipeline()
    make(Factory(pipeline)).transcribe(wav(), "mic", language="en", hotwords=[" "])

    assert "hotwords" not in pipeline.calls[0][1]


def test_progress_is_monotonic_and_ends_at_one(wav):
    pipeline = FakePipeline(
        chunks=[[chunk(0, 1, "a"), chunk(1, 2, "b")], [chunk(0, 1, "c")], [chunk(0, 0.5, "d")]]
    )
    regions = [(0.0, 2.0), (50.0, 52.0), (80.0, 81.0)]
    progress = []
    make(Factory(pipeline), regions).transcribe(wav(100), "mic", language="en", on_progress=progress.append)

    assert progress == sorted(progress)
    assert progress == [0.01, 0.02, 0.51, 0.805, 1.0]


def test_pipeline_is_loaded_once_and_reused(wav):
    factory = Factory()
    transcriber = make(factory)
    path = wav()
    transcriber.transcribe(path, "mic", language="en")
    transcriber.transcribe(path, "system")
    transcriber.detect_meeting_language([path])

    assert len(factory.calls) == 1
    assert factory.calls[0][:2] == ("resolved/OpenVINO/whisper-large-v3-turbo-int8-ov", "GPU")


def test_model_and_device_come_from_settings_and_the_cache_dir_is_used(wav, tmp_path):
    factory = Factory()
    cache = tmp_path / "cache"
    transcriber = make(factory, cache_dir=cache, openvino_model="local/model", openvino_device="NPU")
    transcriber.transcribe(wav(), "mic", language="en")

    assert factory.calls == [("resolved/local/model", "NPU", {"CACHE_DIR": str(cache)})]
    assert cache.is_dir()
    assert transcriber.device == "NPU"


def test_device_that_fails_falls_back_to_cpu_and_logs_once(wav, caplog):
    factory = Factory(fail_on={"GPU"})
    transcriber = make(factory)
    with caplog.at_level(logging.WARNING):
        transcriber.transcribe(wav(), "mic", language="en")
        transcriber.transcribe(wav(), "system", language="en")

    assert [device for _, device, _ in factory.calls] == ["GPU", "CPU"]
    assert transcriber.device == "CPU"
    warnings = [r for r in caplog.records if r.levelno == logging.WARNING]
    assert len(warnings) == 1
    assert "RuntimeError" in warnings[0].getMessage()
    assert "cannot compile" not in warnings[0].getMessage()


def test_cpu_failure_is_not_hidden(wav):
    factory = Factory(fail_on={"GPU", "CPU"})
    with pytest.raises(RuntimeError, match="CPU"):
        make(factory).transcribe(wav(), "mic", language="en")


def test_cpu_device_that_fails_is_not_retried(wav):
    factory = Factory(fail_on={"CPU"})
    with pytest.raises(RuntimeError):
        make(factory, openvino_device="CPU").transcribe(wav(), "mic", language="en")
    assert len(factory.calls) == 1


def test_missing_openvino_extra_is_a_clear_error_and_no_fallback(wav, monkeypatch):
    monkeypatch.setitem(sys.modules, "openvino_genai", None)
    transcriber = OpenVinoTranscriber(
        Settings(), speech_regions=lambda audio: [(0.0, 1.0)], resolve_model=lambda name, revision: name
    )
    with pytest.raises(TranscriberUnavailableError) as error:
        transcriber.transcribe(wav(), "mic", language="en")

    message = str(error.value)
    assert "uv sync --extra openvino" in message
    assert '"transcriber": "faster-whisper"' in message


def test_silero_sample_positions_become_seconds(monkeypatch):
    seen = {}

    def get_speech_timestamps(audio, options):
        seen["options"] = options
        return [{"start": 8_000, "end": 40_000}, {"start": 160_000, "end": 176_000}]

    vad = SimpleNamespace(VadOptions=lambda **kw: kw, get_speech_timestamps=get_speech_timestamps)
    monkeypatch.setitem(sys.modules, "faster_whisper", SimpleNamespace(vad=vad))
    monkeypatch.setitem(sys.modules, "faster_whisper.vad", vad)

    assert silero_regions(np.zeros(RATE * 12, dtype=np.float32)) == [(0.5, 2.5), (10.0, 11.0)]
    assert seen["options"] == {"min_silence_duration_ms": 2000, "speech_pad_ms": 400}


def test_missing_voice_detection_is_a_clear_error(monkeypatch):
    monkeypatch.setitem(sys.modules, "faster_whisper", None)
    with pytest.raises(TranscriberUnavailableError, match="uv sync --extra openvino"):
        silero_regions(np.zeros(RATE, dtype=np.float32))


class NotCached(Exception):
    pass


def model_folder(path, missing=()):
    path.mkdir(parents=True, exist_ok=True)
    for name in MODEL_FILES:
        if name not in missing:
            (path / name).write_bytes(b"x")
    return path


def fake_hub(monkeypatch, tmp_path, *, cached, cached_missing=(), download_error=None, download_missing=()):
    calls = []
    folder = tmp_path / "hub"

    def snapshot_download(name, revision=None, local_files_only=False):
        calls.append((name, revision, local_files_only))
        if local_files_only:
            if not cached:
                raise NotCached
            return str(model_folder(folder, cached_missing))
        if download_error:
            raise download_error
        return str(model_folder(folder, download_missing))

    errors = SimpleNamespace(LocalEntryNotFoundError=NotCached)
    monkeypatch.setitem(sys.modules, "huggingface_hub", SimpleNamespace(snapshot_download=snapshot_download))
    monkeypatch.setitem(sys.modules, "huggingface_hub.errors", errors)
    return calls


def test_a_local_model_folder_is_used_as_is(tmp_path, monkeypatch):
    calls = fake_hub(monkeypatch, tmp_path, cached=False)
    folder = model_folder(tmp_path / "my-model")
    assert resolve_model_path(str(folder)) == str(folder)
    assert calls == []


def test_a_local_folder_missing_files_is_a_clear_error(tmp_path, monkeypatch):
    calls = fake_hub(monkeypatch, tmp_path, cached=False)
    folder = model_folder(tmp_path / "half", missing={"openvino_decoder_model.bin"})
    with pytest.raises(TranscriberUnavailableError, match="openvino_decoder_model.bin"):
        resolve_model_path(str(folder))
    assert calls == []


@pytest.mark.parametrize("value", ["absolute", "C:/models/whisper", "./whisper", "..x", "", "a/b/c"])
def test_a_local_folder_that_does_not_exist_is_an_error_without_a_download(tmp_path, monkeypatch, value):
    calls = fake_hub(monkeypatch, tmp_path, cached=True)
    monkeypatch.chdir(tmp_path)
    if value == "absolute":
        value = str(tmp_path / "models" / "whisper")
    with pytest.raises(TranscriberUnavailableError, match="openvino_model"):
        resolve_model_path(value)
    assert calls == []


@pytest.mark.parametrize(
    ("value", "expected"),
    [
        ("OpenVINO/whisper-large-v3-turbo-int8-ov", True),
        ("org/model.v2", True),
        ("org_1/model", True),
        ("/abs/path", False),
        ("C:/models/x", False),
        ("models\\x", False),
        ("./x", False),
        (".hidden/x", False),
        ("org/..", False),
        ("a/b/c", False),
        ("model", False),
        ("org/", False),
    ],
)
def test_repo_id_shape(value, expected):
    assert is_repo_id(value) is expected


def test_an_existing_relative_folder_is_not_a_repo_id(tmp_path, monkeypatch):
    model_folder(tmp_path / "org" / "model")
    monkeypatch.chdir(tmp_path)
    assert is_repo_id("org/model") is False


def test_a_cached_model_is_not_downloaded_again(tmp_path, monkeypatch):
    calls = fake_hub(monkeypatch, tmp_path, cached=True)
    assert resolve_model_path("org/model", "abc123") == str(tmp_path / "hub")
    assert calls == [("org/model", "abc123", True)]


def test_a_model_not_in_the_cache_is_downloaded(tmp_path, monkeypatch):
    calls = fake_hub(monkeypatch, tmp_path, cached=False)
    assert resolve_model_path("org/model", " ") == str(tmp_path / "hub")
    assert calls == [("org/model", None, True), ("org/model", None, False)]


def test_an_incomplete_cached_snapshot_is_downloaded_again(tmp_path, monkeypatch):
    calls = fake_hub(monkeypatch, tmp_path, cached=True, cached_missing={"openvino_encoder_model.bin"})
    assert resolve_model_path("org/model", "abc") == str(tmp_path / "hub")
    assert [local for _, _, local in calls] == [True, False]


def test_a_failed_download_names_the_repo_and_hides_the_hub_error(tmp_path, monkeypatch):
    fake_hub(monkeypatch, tmp_path, cached=False, download_error=OSError("C:/Users/someone/.cache"))
    with pytest.raises(TranscriberUnavailableError) as error:
        resolve_model_path("org/model", "abc")
    message = str(error.value)
    assert "org/model at abc" in message
    assert "OSError" in message
    assert "someone" not in message


def test_a_download_that_is_not_an_openvino_model_is_an_error(tmp_path, monkeypatch):
    fake_hub(monkeypatch, tmp_path, cached=False, download_missing={"openvino_tokenizer.xml"})
    with pytest.raises(TranscriberUnavailableError, match="org/model.*openvino_tokenizer.xml"):
        resolve_model_path("org/model")


def test_the_model_revision_comes_from_settings(wav):
    seen = []
    transcriber = OpenVinoTranscriber(
        Settings(openvino_model="org/model", openvino_model_revision="abc"),
        pipeline_factory=Factory(),
        speech_regions=lambda audio: [(0.0, 1.0)],
        resolve_model=lambda name, revision: seen.append((name, revision)) or "path",
    )
    transcriber.transcribe(wav(), "mic", language="en")
    assert seen == [("org/model", "abc")]


def test_the_default_model_is_pinned_to_a_commit():
    assert re.fullmatch(r"[0-9a-f]{40}", Settings().openvino_model_revision)


def test_openvino_and_faster_whisper_are_not_imported():
    assert "openvino_genai" not in sys.modules
    assert "faster_whisper" not in sys.modules


def test_openvino_is_the_default_transcriber(tmp_path):
    transcriber = app.make_transcriber(Settings(), tmp_path)

    assert isinstance(transcriber, OpenVinoTranscriber)
    assert transcriber._cache_dir == tmp_path / app.OPENVINO_CACHE_NAME


def test_faster_whisper_is_chosen_by_setting(tmp_path):
    assert isinstance(
        app.make_transcriber(Settings(transcriber="faster-whisper"), tmp_path), WhisperTranscriber
    )


@pytest.mark.parametrize("name", [" OpenVINO ", "openvino", "OPENVINO"])
def test_transcriber_setting_ignores_case_and_spaces(tmp_path, name):
    assert isinstance(app.make_transcriber(Settings(transcriber=name), tmp_path), OpenVinoTranscriber)


def test_unknown_transcriber_fails_only_when_transcribing(tmp_path, wav):
    transcriber = app.build_deps(tmp_path, Settings(transcriber="whisper.cpp")).transcriber
    with pytest.raises(TranscriberUnavailableError, match='"openvino" or "faster-whisper"'):
        transcriber.transcribe(wav(), "mic", language="en")
    with pytest.raises(TranscriberUnavailableError, match="whisper.cpp"):
        transcriber.detect_meeting_language([wav()])


def test_build_deps_uses_the_transcriber_setting(tmp_path):
    Settings(transcriber="faster-whisper").save(tmp_path)
    assert isinstance(app.build_deps(tmp_path).transcriber, WhisperTranscriber)


class BrokenPipeline(FakePipeline):
    """Fails `failures` transcription calls (or only calls with hotwords), then answers."""

    def __init__(self, failures=1, *, only_with_hotwords=False, **kwargs):
        super().__init__(**kwargs)
        self.failures = failures
        self.only_with_hotwords = only_with_hotwords
        self.attempts = []

    def generate(self, audio, **kwargs):
        self.attempts.append(dict(kwargs))
        if self.failures and (not self.only_with_hotwords or "hotwords" in kwargs):
            self.failures -= 1
            raise RuntimeError("device lost, see C:/driver/dump")
        return super().generate(audio, **kwargs)


class DeviceFactory:
    def __init__(self, **pipelines):
        self.pipelines = pipelines
        self.calls = []

    def __call__(self, path, device, properties):
        self.calls.append(device)
        return self.pipelines[device]


def test_a_failed_run_on_the_gpu_redoes_the_window_on_cpu_and_logs_once(wav, caplog):
    gpu = BrokenPipeline(failures=5)
    cpu = FakePipeline(chunks=[[chunk(0.0, 1.0, "a")], [chunk(0.0, 1.0, "b")]])
    factory = DeviceFactory(GPU=gpu, CPU=cpu)
    transcriber = make(factory, [(0.0, 2.0), (20.0, 22.0)])
    with caplog.at_level(logging.WARNING):
        result = transcriber.transcribe(wav(30), "mic", language="en")

    assert [s.text for s in result.segments] == ["a", "b"]
    assert factory.calls == ["GPU", "CPU"]
    assert len(gpu.attempts) == 1
    assert transcriber.device == "CPU"
    warnings = [r.getMessage() for r in caplog.records if r.levelno == logging.WARNING]
    assert len(warnings) == 1
    assert "RuntimeError" in warnings[0] and "driver" not in warnings[0]


def test_after_a_failed_run_the_next_call_tries_the_configured_device_again(wav):
    gpu = BrokenPipeline(failures=1)
    factory = DeviceFactory(GPU=gpu, CPU=FakePipeline())
    transcriber = make(factory)
    transcriber.transcribe(wav(), "mic", language="en")
    transcriber.transcribe(wav(), "system", language="en")

    assert factory.calls == ["GPU", "CPU", "GPU"]
    assert transcriber.device == "GPU"


def test_a_failed_run_on_cpu_raises_and_the_pipeline_is_not_reused(wav):
    cpu = BrokenPipeline(failures=1)
    factory = DeviceFactory(CPU=cpu)
    transcriber = make(factory, openvino_device="CPU")
    with pytest.raises(RuntimeError):
        transcriber.transcribe(wav(), "mic", language="en")
    transcriber.transcribe(wav(), "mic", language="en")

    assert factory.calls == ["CPU", "CPU"]


def test_when_the_cpu_retry_fails_too_the_error_is_raised(wav):
    factory = DeviceFactory(GPU=BrokenPipeline(failures=1), CPU=BrokenPipeline(failures=1))
    transcriber = make(factory)
    with pytest.raises(RuntimeError):
        transcriber.transcribe(wav(), "mic", language="en")
    assert transcriber._pipe is None


def test_detection_failure_falls_back_to_cpu_too(wav):
    factory = DeviceFactory(GPU=BrokenPipeline(failures=1), CPU=FakePipeline(languages=["no"]))
    assert make(factory).detect_meeting_language([wav()]) == "no"
    assert factory.calls == ["GPU", "CPU"]


def test_a_word_list_the_model_refuses_is_dropped_for_the_rest_of_the_track(wav, caplog):
    pipeline = BrokenPipeline(
        failures=1, only_with_hotwords=True, chunks=[[chunk(0, 1, "a")], [chunk(0, 1, "b")]]
    )
    factory = Factory(pipeline)
    with caplog.at_level(logging.WARNING):
        result = make(factory, [(0.0, 2.0), (20.0, 22.0)]).transcribe(
            wav(30), "mic", language="en", hotwords=["RINF"]
        )

    assert [s.text for s in result.segments] == ["a", "b"]
    assert ["hotwords" in a for a in pipeline.attempts] == [True, False, False]
    assert len(factory.calls) == 1
    assert len([r for r in caplog.records if r.levelno == logging.WARNING]) == 1


def test_hotwords_are_capped_by_tokens_keeping_the_first_whole_words(wav):
    pipeline = FakePipeline()
    words = [f"two words{i}" for i in range(100)]
    make(Factory(pipeline)).transcribe(wav(), "mic", language="en", hotwords=words)

    sent = pipeline.calls[0][1]["hotwords"].split(", ")
    assert sent == words[: len(sent)]
    assert len(sent) == 75


def test_a_window_stuck_in_a_loop_with_hotwords_is_redone_without_them(wav):
    loop = ", ".join(["Term1"] * 60)
    pipeline = FakePipeline(chunks=[[chunk(0, 1, "fine"), chunk(1, -1.0, loop)], [chunk(0, 1, "clean")]])
    result = make(Factory(pipeline)).transcribe(wav(), "mic", language="en", hotwords=["Term1"])

    assert [s.text for s in result.segments] == ["clean"]
    assert "hotwords" in pipeline.calls[0][1]
    assert "hotwords" not in pipeline.calls[1][1]


def test_a_loop_without_hotwords_is_kept_and_runs_to_the_window_end(wav):
    loop = ", ".join(["Term1"] * 60)
    pipeline = FakePipeline(chunks=[[chunk(0.5, -1.0, loop)]])
    result = make(Factory(pipeline), [(3.0, 5.0)]).transcribe(wav(10), "mic", language="en")

    assert [(s.start_ms, s.end_ms) for s in result.segments] == [(3_500, 5_000)]
    assert len(pipeline.calls) == 1


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        (", ".join(["Term1"] * 60), True),
        ("thank you " * 30, True),
        ("We want it to be original, something that people haven't thought of.", False),
        ("Okay.", False),
        ("", False),
        ("Hvis du allerede kan et romansk språk, vil det være lettere for deg å lære portugisisk.", False),
    ],
)
def test_repeated_text_is_recognised(text, expected):
    assert is_repetitive(text) is expected


def test_generate_calls_do_not_overlap_between_threads(wav):
    active = []
    overlaps = []

    class Slow(FakePipeline):
        def generate(self, audio, **kwargs):
            active.append(1)
            if len(active) > 1:
                overlaps.append(True)
            time.sleep(0.01)
            active.pop()
            return super().generate(audio, **kwargs)

    factory = Factory(Slow())
    transcriber = make(factory, [(0.0, 1.0), (10.0, 11.0), (20.0, 21.0)])
    path = wav(30)
    threads = [
        threading.Thread(target=transcriber.transcribe, args=(path, "mic"), kwargs={"language": "en"})
        for _ in range(4)
    ]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()

    assert overlaps == []
    assert len(factory.calls) == 1


def test_openvino_telemetry_is_opted_out_before_the_pipeline_is_made(monkeypatch):
    environ = {}
    monkeypatch.setattr("meetingnotes.transcribe_openvino.os.environ", environ)
    seen = {}

    def pipeline(path, device, **properties):
        seen["optout"] = environ.get("OPENVINO_TELEMETRY_OPTOUT")
        return "pipe"

    monkeypatch.setitem(sys.modules, "openvino_genai", SimpleNamespace(WhisperPipeline=pipeline))
    assert _default_pipeline_factory("model", "GPU", {}) == "pipe"
    assert seen["optout"] == "1"


class StreamingPipeline(FakePipeline):
    """Calls the streamer once per 30-second pass of the audio, as the real pipeline does, and notes
    the progress seen before each pass."""

    def __init__(self, progress, **kwargs):
        super().__init__(**kwargs)
        self.progress = progress
        self.seen_during = []
        self.streamed = []

    def generate(self, audio, *, streamer=None, **kwargs):
        self.streamed.append(streamer is not None)
        if streamer is not None:
            for _ in range(-(-len(audio) // (30 * RATE))):
                streamer("text of one pass")
                self.seen_during.append(self.progress[-1] if self.progress else 0.0)
        return super().generate(audio, **kwargs)


def test_progress_moves_inside_a_long_window_and_across_tracks(wav):
    progress = []
    long_chunks = [chunk(0, 25, "a"), chunk(25, 50, "b"), chunk(50, 75, "c"), chunk(75, 100, "d")]
    pipeline = StreamingPipeline(progress, chunks=[[chunk(0, 1, "x")], long_chunks] * 2)
    regions = [(1.0, 3.0), (10.0, 110.0)]
    transcriber = make(Factory(pipeline), regions)
    path = wav(120)
    for i, track in enumerate(("mic", "system")):
        transcriber.transcribe(
            path, track, language="en", on_progress=lambda p, i=i: progress.append((i + p) / 2)
        )

    assert progress == sorted(progress)
    assert all(0.0 <= p <= 1.0 for p in progress)
    assert progress[-1] == 1.0
    # The short window goes without a streamer; the long one reports each pass before its chunks come.
    assert pipeline.streamed == [False, True, False, True]
    first_track = pipeline.seen_during[:4]
    assert first_track == sorted(set(first_track))
    assert 0.0 < first_track[0] < first_track[-1] < 0.5
    second_track = pipeline.seen_during[4:]
    assert 0.5 < second_track[0] < second_track[-1] < 1.0


def test_progress_does_not_change_the_transcript(wav):
    regions = [(10.0, 110.0)]
    answer = [[chunk(0, 40, "a"), chunk(40, 100, "b")]]
    plain = make(Factory(FakePipeline(chunks=answer)), regions).transcribe(wav(120), "mic", language="en")
    progress = []
    streamed = make(Factory(StreamingPipeline(progress, chunks=answer)), regions).transcribe(
        wav(120), "mic", language="en", on_progress=progress.append
    )
    assert streamed == plain


def test_a_pipeline_that_refuses_the_streamer_goes_on_without_it_on_the_same_device(wav, caplog):
    class Refusing(FakePipeline):
        def generate(self, audio, **kwargs):
            if "streamer" in kwargs:
                raise RuntimeError("streamer is supported for short-form audio only")
            return super().generate(audio, **kwargs)

    factory = DeviceFactory(GPU=Refusing(chunks=[[chunk(0, 50, "a")], [chunk(0, 50, "b")]]))
    transcriber = make(factory, [(0.0, 60.0), (70.0, 130.0)])
    progress = []
    with caplog.at_level(logging.WARNING):
        result = transcriber.transcribe(wav(140), "mic", language="en", on_progress=progress.append)

    assert [s.text for s in result.segments] == ["a", "b"]
    assert factory.calls == ["GPU"]
    assert progress[-1] == 1.0
    warnings = [r.getMessage() for r in caplog.records if r.levelno == logging.WARNING]
    assert len(warnings) == 1 and "progress" in warnings[0]


def test_a_failure_to_store_progress_is_raised_and_is_not_taken_for_a_device_failure(wav):
    factory = DeviceFactory(GPU=StreamingPipeline([], chunks=[[chunk(0, 50, "a")]]), CPU=FakePipeline())

    def failing(_p):
        raise sqlite3.OperationalError("database is locked")

    with pytest.raises(sqlite3.OperationalError):
        make(factory, [(0.0, 60.0)]).transcribe(wav(70), "mic", language="en", on_progress=failing)
    assert factory.calls == ["GPU"]


def test_a_failure_to_store_progress_is_raised_when_the_pipeline_then_fails_too(wav):
    class FailsAfterAPass(StreamingPipeline):
        def generate(self, audio, *, streamer=None, **kwargs):
            if streamer is not None:
                streamer("text of one pass")
                raise RuntimeError("device lost")
            return super().generate(audio, **kwargs)

    gpu = FailsAfterAPass([], chunks=[[chunk(0, 50, "a")]])
    factory = DeviceFactory(GPU=gpu, CPU=FakePipeline())

    def failing(_p):
        raise sqlite3.OperationalError("database is locked")

    with pytest.raises(sqlite3.OperationalError):
        make(factory, [(0.0, 60.0)]).transcribe(wav(70), "mic", language="en", on_progress=failing)
    # The window is not decoded again once progress could not be stored.
    assert gpu.streamed == []
