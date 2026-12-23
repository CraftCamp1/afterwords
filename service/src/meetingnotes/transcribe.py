"""Local transcription with faster-whisper, one track at a time."""
import logging
from collections.abc import Callable, Iterable
from pathlib import Path
from typing import Any

import numpy as np
import soundfile as sf

from meetingnotes import runtime
from meetingnotes.config import Settings
from meetingnotes.core.invented import is_invented_credit
from meetingnotes.core.language import normalize_language
from meetingnotes.models import Segment, Track
from meetingnotes.pipeline import PipelineError
from meetingnotes.ports import ModelPresence, Progress, TrackTranscript

log = logging.getLogger(__name__)

SAMPLE_RATE = 16_000
# Up to 3 x 30 s of speech for language detection; it stops early once confident.
DETECT_SEGMENTS = 3
# faster-whisper silently keeps only the first 223 tokens of hotwords (max_length // 2 - 1), and they
# share the 448-token window with the decoded text, so keep the list well below that.
MAX_HOTWORDS_CHARS = 500
# Peak below this counts as digital silence: skip loading a model at all.
SILENCE_PEAK = 1e-4

ModelFactory = Callable[[str], Any]
PipelineFactory = Callable[[Any], Any]


class AudioFormatError(ValueError):
    pass


class TranscriberUnavailableError(PipelineError):
    pass


class WhisperTranscriber:
    def __init__(
        self,
        settings: Settings,
        *,
        model_factory: ModelFactory | None = None,
        pipeline_factory: PipelineFactory | None = None,
    ) -> None:
        self._settings = settings
        self._model_factory = model_factory or _default_model_factory(settings)
        self._pipeline_factory = pipeline_factory or _default_pipeline_factory
        self._model_name: str | None = None
        self._model: Any = None
        self._pipeline: Any = None

    def model_for(self, language: str) -> str:
        by_language = {normalize_language(k): v for k, v in self._settings.whisper_models_by_language.items()}
        return by_language.get(normalize_language(language), self._settings.whisper_model)

    def model_presence(self) -> ModelPresence:
        # faster-whisper fetches its models itself on first use; not checked.
        return ModelPresence(present=True)

    def download_model(self, on_progress: Progress | None = None) -> None:
        pass

    def prepare(self, on_progress: Progress | None = None) -> None:
        pass

    @property
    def detect_model(self) -> str:
        return self._settings.whisper_detect_model or self._settings.whisper_model

    def detect_meeting_language(self, paths: list[Path]) -> str:
        """Most confident detection across the tracks wins; tracks without speech do not vote."""
        best: tuple[str, float] | None = None
        for path in paths:
            detected = self._detect(load_audio(path))
            if detected and (best is None or detected[1] > best[1]):
                best = detected
        language = normalize_language(best[0]) if best else self._settings.default_language
        log.info("meeting language %s from %d tracks", language, len(paths))
        return language

    def transcribe(
        self,
        audio_path: Path,
        track: Track,
        *,
        language: str | None = None,
        hotwords: list[str] | None = None,
        on_progress: Progress | None = None,
    ) -> TrackTranscript:
        audio = load_audio(audio_path)
        if language is None:
            detected = self._detect(audio)
            if detected is None:
                return empty_transcript(track, self._settings.default_language, on_progress)
            language = normalize_language(detected[0])
        if is_silent(audio):
            return empty_transcript(track, language, on_progress)

        raw = self._run(audio, language, hotwords_prompt(hotwords or []))
        segments = collect_segments(raw, track, len(audio) / SAMPLE_RATE, on_progress)
        log.info("transcribed track %s: %d segments, language %s", track, len(segments), language)
        return TrackTranscript(track=track, language=language, segments=segments)

    def _detect(self, audio: np.ndarray) -> tuple[str, float] | None:
        if is_silent(audio):
            return None
        model = self._load(self.detect_model)
        try:
            language, probability, _ = model.detect_language(
                audio=audio, vad_filter=True, language_detection_segments=DETECT_SEGMENTS
            )
        except ValueError:
            # With no speech left after the VAD, faster-whisper's language vote runs max() on nothing.
            return None
        log.info("detected language %s (p=%.2f)", language, probability)
        return language, float(probability)

    def _run(self, audio: np.ndarray, language: str, hotwords: str | None) -> Iterable[Any]:
        model = self._load(self.model_for(language))
        kwargs = {"language": language, "vad_filter": True, "hotwords": hotwords}
        batch_size = self._settings.whisper_batch_size
        if batch_size > 1:
            if self._pipeline is None:
                self._pipeline = self._pipeline_factory(model)
            segments, _ = self._pipeline.transcribe(audio, batch_size=batch_size, **kwargs)
        else:
            segments, _ = model.transcribe(audio, **kwargs)
        return segments

    def _load(self, name: str) -> Any:
        if name != self._model_name:
            # Drop the old model before loading the next: each is 1 to 3 GB.
            self._model = self._pipeline = self._model_name = None
            log.info("loading whisper model %s", name)
            self._model = self._model_factory(name)
            self._model_name = name
        return self._model


def load_audio(path: Path) -> np.ndarray:
    info = sf.info(str(path))
    if info.samplerate != SAMPLE_RATE or info.channels != 1:
        raise AudioFormatError(
            f"{Path(path).name}: expected {SAMPLE_RATE} Hz mono WAV, "
            f"got {info.samplerate} Hz with {info.channels} channels"
        )
    audio, _ = sf.read(str(path), dtype="float32")
    return audio


def unique_words(words: list[str]) -> list[str]:
    """Stripped, without empty ones and case-insensitive repeats, in the given order."""
    kept: list[str] = []
    seen: set[str] = set()
    for word in (w.strip() for w in words):
        if word and word.casefold() not in seen:
            kept.append(word)
            seen.add(word.casefold())
    return kept


def hotwords_prompt(words: list[str]) -> str | None:
    kept: list[str] = []
    length = 0
    for word in unique_words(words):
        added = len(word) + (2 if kept else 0)
        if length + added > MAX_HOTWORDS_CHARS:
            break
        kept.append(word)
        length += added
    if len(kept) < len(words):
        log.info("hotwords: kept %d of %d", len(kept), len(words))
    return ", ".join(kept) or None


def collect_segments(
    raw: Iterable[Any], track: Track, duration_s: float, on_progress: Progress | None
) -> list[Segment]:
    segments: list[Segment] = []
    done = 0.0
    for item in raw:
        text = item.text.strip()
        start_ms = round(item.start * 1000)
        if is_invented_credit(text):
            log.info("left out a subtitle credit the speech model invented")
        elif text:
            segments.append(Segment(start_ms, max(start_ms, round(item.end * 1000)), text, track))
        if on_progress and duration_s > 0:
            fraction = min(1.0, item.end / duration_s)
            if fraction > done:
                done = fraction
                on_progress(done)
    if on_progress and done < 1.0:
        on_progress(1.0)
    return segments


def is_silent(audio: np.ndarray) -> bool:
    # max/min instead of abs() so a 90-minute track is not copied.
    return audio.size == 0 or max(float(audio.max()), -float(audio.min())) < SILENCE_PEAK


def empty_transcript(track: Track, language: str, on_progress: Progress | None) -> TrackTranscript:
    if on_progress:
        on_progress(1.0)
    return TrackTranscript(track=track, language=language, segments=[])


def missing_extra(transcriber: str, extra: str) -> str:
    other = "faster-whisper" if transcriber == "openvino" else "openvino"
    if runtime.installed_build():
        if transcriber == "openvino":
            return f"The {transcriber} transcriber could not be loaded: {runtime.REINSTALL}."
        return runtime.NOT_INCLUDED.format(f"the {transcriber} transcriber") + " Choose OpenVINO in Settings."
    return (
        f"The {transcriber} transcriber is not installed: run `uv sync --extra {extra}`, "
        f'or set "transcriber": "{other}" in settings.json.'
    )


def _default_model_factory(settings: Settings) -> ModelFactory:
    def load(name: str) -> Any:
        try:
            from faster_whisper import WhisperModel
        except ImportError as exc:
            raise TranscriberUnavailableError(missing_extra("faster-whisper", "transcribe")) from exc

        return WhisperModel(name, device="cpu", compute_type=settings.whisper_compute_type)

    return load


def _default_pipeline_factory(model: Any) -> Any:
    from faster_whisper import BatchedInferencePipeline

    return BatchedInferencePipeline(model)
