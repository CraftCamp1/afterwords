import sys
from types import SimpleNamespace

import numpy as np
import pytest
import soundfile as sf

from meetingnotes.config import Settings
from meetingnotes.models import Segment
from meetingnotes.transcribe import (
    MAX_HOTWORDS_CHARS,
    AudioFormatError,
    WhisperTranscriber,
    hotwords_prompt,
)


def seg(start, end, text):
    return SimpleNamespace(start=start, end=end, text=text)


class FakeModel:
    def __init__(self, name, *, segments=(), language=("en", 0.9), no_speech=False):
        self.name = name
        self.segments = list(segments)
        self.language = language
        self.no_speech = no_speech
        self.transcribe_calls = []
        self.detect_calls = 0

    def transcribe(self, audio, **kwargs):
        self.transcribe_calls.append(kwargs)
        return iter(self.segments), SimpleNamespace(language=kwargs["language"])

    def detect_language(self, audio=None, **kwargs):
        self.detect_calls += 1
        assert kwargs["vad_filter"] is True
        if self.no_speech:
            raise ValueError("need at least one array to concatenate")
        return self.language[0], self.language[1], []


class FakePipeline:
    def __init__(self, model):
        self.model = model
        self.calls = []

    def transcribe(self, audio, **kwargs):
        self.calls.append(kwargs)
        return iter(self.model.segments), SimpleNamespace(language=kwargs["language"])


class Factory:
    """Builds models by name; per-name options come from `specs`."""

    def __init__(self, **specs):
        self.specs = specs
        self.loaded = []
        self.models = {}
        self.pipelines = []

    def model(self, name):
        self.loaded.append(name)
        self.models[name] = FakeModel(name, **self.specs.get(name, {}))
        return self.models[name]

    def pipeline(self, model):
        self.pipelines.append(FakePipeline(model))
        return self.pipelines[-1]


def make(factory, **settings):
    return WhisperTranscriber(
        Settings(**settings), model_factory=factory.model, pipeline_factory=factory.pipeline
    )


@pytest.fixture
def wav(tmp_path):
    def write(seconds=2.0, *, rate=16_000, channels=1, silent=False, name="track.wav"):
        n = int(seconds * rate)
        t = np.arange(n, dtype=np.float32) / rate
        mono = np.zeros(n, dtype=np.float32) if silent else 0.3 * np.sin(2 * np.pi * 220 * t)
        data = mono if channels == 1 else np.stack([mono] * channels, axis=1)
        path = tmp_path / name
        sf.write(path, data, rate, subtype="PCM_16")
        return path

    return write


def test_segments_are_converted_to_ms_stripped_and_tagged_with_the_track(wav):
    segments = [seg(0.0, 1.2345, "  Hello there. "), seg(1.5, 2.0, "Bye")]
    factory = Factory(**{"large-v3-turbo": {"segments": segments}})
    result = make(factory, whisper_batch_size=1).transcribe(wav(), "mic", language="en")

    assert result.track == "mic"
    assert result.language == "en"
    assert result.segments == [
        Segment(0, 1234, "Hello there.", "mic", None),
        Segment(1500, 2000, "Bye", "mic", None),
    ]


def test_empty_text_segments_are_dropped(wav):
    segments = [seg(0, 1, " "), seg(1, 1.5, ""), seg(1.5, 2, "ok")]
    factory = Factory(**{"large-v3-turbo": {"segments": segments}})
    result = make(factory, whisper_batch_size=1).transcribe(wav(), "system", language="en")

    assert [s.text for s in result.segments] == ["ok"]


def test_given_language_is_used_without_detection(wav):
    factory = Factory()
    make(factory, whisper_batch_size=1).transcribe(wav(), "mic", language="no")

    model = factory.models["large-v3-turbo"]
    assert model.detect_calls == 0
    assert model.transcribe_calls[0]["language"] == "no"


def test_missing_language_is_detected_and_used(wav):
    factory = Factory(**{"large-v3-turbo": {"language": ("de", 0.8)}})
    result = make(factory, whisper_batch_size=1).transcribe(wav(), "mic")

    model = factory.models["large-v3-turbo"]
    assert model.detect_calls == 1
    assert result.language == "de"
    assert model.transcribe_calls[0]["language"] == "de"


def test_detection_uses_the_default_model_not_the_language_model(wav):
    factory = Factory(**{"large-v3-turbo": {"language": ("no", 0.95)}})
    transcriber = make(factory, whisper_models_by_language={"no": "nb-whisper"})

    assert transcriber.detect_meeting_language([wav()]) == "no"
    assert factory.loaded == ["large-v3-turbo"]


def test_meeting_language_comes_from_the_most_confident_track(wav):
    mic, system = wav(name="mic.wav"), wav(name="system.wav")
    answers = iter([("en", 0.55), ("no", 0.9)])

    class Model(FakeModel):
        def detect_language(self, audio=None, **kwargs):
            language, p = next(answers)
            return language, p, []

    transcriber = WhisperTranscriber(Settings(), model_factory=lambda name: Model(name))
    assert transcriber.detect_meeting_language([mic, system]) == "no"


def test_meeting_language_skips_silent_tracks_and_falls_back_when_all_are_silent(wav):
    factory = Factory(**{"large-v3-turbo": {"language": ("no", 0.4)}})
    transcriber = make(factory)
    silent = wav(silent=True, name="silent.wav")

    assert transcriber.detect_meeting_language([silent, wav(name="speech.wav")]) == "no"
    assert transcriber.detect_meeting_language([silent]) == "en"


def test_detection_with_no_speech_found_by_vad_falls_back_and_returns_no_segments(wav):
    factory = Factory(**{"large-v3-turbo": {"no_speech": True, "segments": [seg(0, 1, "ghost")]}})
    result = make(factory).transcribe(wav(), "mic")

    assert result.segments == []
    assert result.language == "en"


def test_model_is_chosen_per_language(wav):
    factory = Factory()
    transcriber = make(factory, whisper_batch_size=1, whisper_models_by_language={"no": "nb-whisper-large"})

    transcriber.transcribe(wav(), "mic", language="no")
    assert factory.loaded == ["nb-whisper-large"]
    transcriber.transcribe(wav(), "mic", language="en")
    assert factory.loaded == ["nb-whisper-large", "large-v3-turbo"]


def test_model_is_loaded_once_and_reused(wav):
    factory = Factory()
    transcriber = make(factory)
    path = wav()

    transcriber.transcribe(path, "mic", language="en")
    transcriber.transcribe(path, "system", language="en")
    transcriber.detect_meeting_language([path])

    assert factory.loaded == ["large-v3-turbo"]
    assert len(factory.pipelines) == 1


def test_switching_model_rebuilds_the_batched_pipeline_for_the_new_model(wav):
    factory = Factory()
    transcriber = make(factory, whisper_models_by_language={"no": "nb"})

    transcriber.transcribe(wav(), "mic", language="en")
    transcriber.transcribe(wav(), "mic", language="no")

    assert [p.model.name for p in factory.pipelines] == ["large-v3-turbo", "nb"]


def test_batched_pipeline_is_used_when_batch_size_is_above_one(wav):
    factory = Factory()
    make(factory, whisper_batch_size=8).transcribe(wav(), "mic", language="en")

    (pipeline,) = factory.pipelines
    assert pipeline.calls[0]["batch_size"] == 8
    assert pipeline.calls[0]["vad_filter"] is True
    assert factory.models["large-v3-turbo"].transcribe_calls == []


def test_plain_model_is_used_when_batch_size_is_one(wav):
    factory = Factory()
    make(factory, whisper_batch_size=1).transcribe(wav(), "mic", language="en")

    assert factory.pipelines == []
    (call,) = factory.models["large-v3-turbo"].transcribe_calls
    assert call["vad_filter"] is True
    assert "batch_size" not in call


def test_hotwords_are_passed_as_one_string(wav):
    factory = Factory()
    make(factory, whisper_batch_size=1).transcribe(
        wav(), "mic", language="en", hotwords=["Data Factory", " RINF ", "", "rinf", "SHACL"]
    )

    assert factory.models["large-v3-turbo"].transcribe_calls[0]["hotwords"] == "Data Factory, RINF, SHACL"


def test_no_hotwords_passes_none(wav):
    factory = Factory()
    make(factory).transcribe(wav(), "mic", language="en", hotwords=[])

    assert factory.pipelines[0].calls[0]["hotwords"] is None


def test_hotwords_are_capped_keeping_the_first_whole_words():
    words = [f"term{i:03d}" for i in range(200)]
    prompt = hotwords_prompt(words)

    assert len(prompt) <= MAX_HOTWORDS_CHARS
    assert prompt.startswith("term000, term001")
    assert all(part in words for part in prompt.split(", "))


def test_progress_is_monotonic_and_ends_at_one(wav):
    segments = [seg(0, 0.5, "a"), seg(0.4, 1.0, "b"), seg(0.9, 0.95, "c"), seg(1.0, 1.5, "d")]
    factory = Factory(**{"large-v3-turbo": {"segments": segments}})
    progress = []
    make(factory).transcribe(wav(seconds=2.0), "mic", language="en", on_progress=progress.append)

    assert progress == [0.25, 0.5, 0.75, 1.0]


def test_progress_is_capped_at_one_and_not_repeated(wav):
    factory = Factory(**{"large-v3-turbo": {"segments": [seg(0, 2.5, "past the end")]}})
    progress = []
    make(factory).transcribe(wav(seconds=2.0), "mic", language="en", on_progress=progress.append)

    assert progress == [1.0]


def test_wrong_sample_rate_is_rejected(wav):
    with pytest.raises(AudioFormatError, match="44100 Hz"):
        make(Factory()).transcribe(wav(rate=44_100), "mic", language="en")


def test_stereo_is_rejected(wav):
    with pytest.raises(AudioFormatError, match="2 channels"):
        make(Factory()).transcribe(wav(channels=2), "mic", language="en")


def test_silent_track_returns_no_segments_without_loading_a_model(wav):
    factory = Factory()
    progress = []
    result = make(factory).transcribe(wav(silent=True), "system", on_progress=progress.append)

    assert result.segments == []
    assert factory.loaded == []
    assert progress == [1.0]


def test_empty_track_returns_no_segments(wav):
    factory = Factory()
    result = make(factory).transcribe(wav(seconds=0), "mic", language="en")

    assert result.segments == []
    assert result.language == "en"
    assert factory.loaded == []


def test_faster_whisper_is_not_imported():
    assert "faster_whisper" not in sys.modules


ENGLISH_ONLY = {"whisper_model": "distil-large-v3", "whisper_detect_model": "large-v3"}


def test_detection_uses_the_detect_model_when_set(wav):
    factory = Factory(**{"large-v3": {"language": ("no", 0.9)}})
    transcriber = make(factory, whisper_batch_size=1, **ENGLISH_ONLY)

    assert transcriber.detect_meeting_language([wav()]) == "no"
    assert factory.loaded == ["large-v3"]
    transcriber.transcribe(wav(), "mic", language="en")
    assert factory.loaded == ["large-v3", "distil-large-v3"]


def test_detection_inside_transcribe_uses_the_detect_model_too(wav):
    factory = Factory(**{"large-v3": {"language": ("de", 0.9)}})
    transcriber = make(factory, whisper_batch_size=1, **ENGLISH_ONLY)
    assert transcriber.transcribe(wav(), "mic").language == "de"
    assert factory.loaded == ["large-v3", "distil-large-v3"]


@pytest.mark.parametrize("detected", ["nn", "nb", "no"])
def test_norwegian_variants_are_reported_as_no(wav, detected):
    factory = Factory(**{"large-v3-turbo": {"language": (detected, 0.9)}})
    assert make(factory).detect_meeting_language([wav()]) == "no"


@pytest.mark.parametrize("language", ["no", "nb", "nn"])
@pytest.mark.parametrize("key", ["no", "nb", "nn"])
def test_norwegian_variants_find_the_norwegian_model(language, key):
    transcriber = make(Factory(), whisper_models_by_language={key: "nb-whisper-large"})
    assert transcriber.model_for(language) == "nb-whisper-large"
    assert transcriber.model_for("en") == "large-v3-turbo"


def test_default_language_is_used_without_speech(wav):
    factory = Factory()
    transcriber = make(factory, default_language="no")
    silent = wav(silent=True)
    assert transcriber.detect_meeting_language([silent]) == "no"
    assert transcriber.transcribe(silent, "mic").language == "no"
    assert factory.loaded == []
