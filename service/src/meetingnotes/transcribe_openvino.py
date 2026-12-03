"""Local transcription with an OpenVINO Whisper model. Only speech found by voice detection reaches it."""
import logging
import os
import re
import threading
import zlib
from collections.abc import Callable, Iterator
from pathlib import Path
from typing import Any, NamedTuple

import numpy as np

from meetingnotes.config import Settings
from meetingnotes.core.language import normalize_language
from meetingnotes.core.speech_windows import MAX_WINDOW_S, Region, map_chunks, plan_windows
from meetingnotes.models import Track
from meetingnotes.ports import Progress, TrackTranscript
from meetingnotes.transcribe import (
    SAMPLE_RATE,
    TranscriberUnavailableError,
    collect_segments,
    empty_transcript,
    is_silent,
    load_audio,
    missing_extra,
    unique_words,
)

log = logging.getLogger(__name__)

FALLBACK_DEVICE = "CPU"
# Language is detected from up to this many windows of speech per track.
DETECT_WINDOWS = 3
# Pauses shorter than this stay inside a region, so a region ends only at a real pause.
MIN_SILENCE_MS = 2000
SPEECH_PAD_MS = 400
# The word list goes in front of every window and shares the model's 448 tokens with the text:
# at about 380 the text was cut short, at about 440 the pipeline refuses the call.
HOTWORD_TOKENS = 150
# Whisper's own threshold for text that is one phrase repeated in a loop.
MAX_COMPRESSION_RATIO = 2.4
# A window longer than the model's 30 s is decoded in passes; each moves on at its last full segment,
# about 25 s of meeting speech. The streamer is called once per pass, without timestamps.
PASS_ADVANCE_S = 25.0
MODEL_FILES = (
    "openvino_encoder_model.xml",
    "openvino_encoder_model.bin",
    "openvino_decoder_model.xml",
    "openvino_decoder_model.bin",
    "openvino_tokenizer.xml",
    "openvino_tokenizer.bin",
    "openvino_detokenizer.xml",
    "openvino_detokenizer.bin",
    "config.json",
    "generation_config.json",
    "preprocessor_config.json",
)
_REPO_ID = re.compile(r"[\w-][\w.-]*/[\w.-]+")

PipelineFactory = Callable[[str, str, dict[str, str]], Any]
SpeechDetector = Callable[[np.ndarray], list[Region]]
ModelResolver = Callable[[str, str], str]


class RawSegment(NamedTuple):
    start: float
    end: float
    text: str


class OpenVinoTranscriber:
    def __init__(
        self,
        settings: Settings,
        *,
        cache_dir: Path | None = None,
        pipeline_factory: PipelineFactory | None = None,
        speech_regions: SpeechDetector | None = None,
        resolve_model: ModelResolver | None = None,
    ) -> None:
        self._settings = settings
        self._cache_dir = cache_dir
        self._pipeline_factory = pipeline_factory or _default_pipeline_factory
        self._speech_regions = speech_regions or silero_regions
        self._resolve_model = resolve_model or resolve_model_path
        self._lock = threading.RLock()
        self._model_path: str | None = None
        self._pipe: Any = None
        self._fell_back = False
        self._warned: set[str] = set()
        self._streaming = True
        self.device: str | None = None

    def detect_meeting_language(self, paths: list[Path]) -> str:
        """The language with the most detected speech across the tracks."""
        self._start_call()
        votes: dict[str, float] = {}
        for path in paths:
            audio = load_audio(path)
            if is_silent(audio):
                continue
            for language, seconds in self._votes(audio, self._windows(audio)).items():
                votes[language] = votes.get(language, 0.0) + seconds
        language = max(votes, key=lambda k: votes[k]) if votes else self._settings.default_language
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
        self._start_call()
        audio = load_audio(audio_path)
        fallback = normalize_language(language) if language else self._settings.default_language
        if is_silent(audio):
            return empty_transcript(track, fallback, on_progress)
        windows = self._windows(audio)
        if language is None:
            votes = self._votes(audio, windows)
            language = max(votes, key=lambda k: votes[k]) if votes else fallback
        language = normalize_language(language)
        if not windows:
            return empty_transcript(track, language, on_progress)

        duration = len(audio) / SAMPLE_RATE
        report = rising(on_progress) if on_progress else None
        at_position = (lambda seconds: report(seconds / duration)) if report else None
        raw = self._run(audio, windows, language, hotwords or [], at_position)
        segments = collect_segments(raw, track, duration, report)
        log.info(
            "transcribed track %s: %d segments in %d windows, language %s",
            track,
            len(segments),
            len(windows),
            language,
        )
        return TrackTranscript(track=track, language=language, segments=segments)

    def _start_call(self) -> None:
        with self._lock:
            self._warned.clear()
            self._streaming = True
            if self._fell_back:
                # A device that failed during the last call gets another chance.
                self._pipe, self.device, self._fell_back = None, None, False

    def _windows(self, audio: np.ndarray) -> list[Region]:
        duration = len(audio) / SAMPLE_RATE
        windows = plan_windows(self._speech_regions(audio), duration)
        log.info("speech windows: %.0f s of %.0f s", sum(e - s for s, e in windows), duration)
        return windows

    def _votes(self, audio: np.ndarray, windows: list[Region]) -> dict[str, float]:
        votes: dict[str, float] = {}
        for window in windows[:DETECT_WINDOWS]:
            # The language token comes before any text, so one new token is enough.
            kwargs: dict[str, Any] = {"task": "transcribe", "max_new_tokens": 1}
            # Longer audio with one new token never finishes: the pipeline cannot move past its first 30 s.
            head = window_audio(audio, window)[: round(MAX_WINDOW_S * SAMPLE_RATE)]
            language = language_code(self._generate(head, kwargs).language)
            if language:
                votes[language] = votes.get(language, 0.0) + window[1] - window[0]
        return votes

    def _run(
        self,
        audio: np.ndarray,
        windows: list[Region],
        language: str,
        words: list[str],
        at_position: Callable[[float], None] | None = None,
    ) -> Iterator[RawSegment]:
        kwargs: dict[str, Any] = {
            "language": f"<|{language}|>",
            "task": "transcribe",
            "return_timestamps": True,
        }
        hotwords = self._hotwords(words)
        if hotwords:
            # The pipeline refuses hotwords=None.
            kwargs["hotwords"] = hotwords
        for window in windows:
            # A window of one pass is reported by its chunks; only longer ones need the streamer.
            long = window[1] - window[0] > MAX_WINDOW_S
            passes = PassCounter(window, at_position) if at_position and long else None
            chunks = self._window_chunks(window_audio(audio, window), kwargs, passes)
            spans = map_chunks([(c.start_ts, c.end_ts) for c in chunks], window)
            for chunk, (start, end) in zip(chunks, spans, strict=True):
                yield RawSegment(start, end, chunk.text)

    def _window_chunks(
        self, audio: np.ndarray, kwargs: dict[str, Any], passes: "PassCounter | None" = None
    ) -> list[Any]:
        chunks = self._generate(audio, kwargs, passes).chunks or []
        if "hotwords" in kwargs and any(is_repetitive(c.text) for c in chunks):
            # The model can get stuck repeating a listed word until the token limit.
            self._warn_once(
                "loop", "openvino text repeated in a loop with the word list, window redone without it"
            )
            without = {k: v for k, v in kwargs.items() if k != "hotwords"}
            chunks = self._generate(audio, without, passes).chunks or []
        return chunks

    def _hotwords(self, words: list[str]) -> str | None:
        words = unique_words(words)
        if not words:
            return None
        with self._lock:
            tokenizer = self._pipeline().get_tokenizer()
            kept: list[str] = []
            for word in words:
                if token_count(tokenizer, ", ".join([*kept, word])) > HOTWORD_TOKENS:
                    break
                kept.append(word)
        if len(kept) < len(words):
            log.info("hotwords: kept %d of %d (token limit)", len(kept), len(words))
        return ", ".join(kept) or None

    def _generate(
        self, audio: np.ndarray, kwargs: dict[str, Any], passes: "PassCounter | None" = None
    ) -> Any:
        with self._lock:
            pipe = self._pipeline()
            if passes is not None and self._streaming:
                passes.restart()
                try:
                    result = pipe.generate(audio, streamer=passes, **kwargs)
                except Exception as exc:
                    passes.raise_error()
                    # The pipeline documents its streamer for short audio only; a version that refuses
                    # it must not cost the transcript, so the same call goes on below without one.
                    self._streaming = False
                    self._warn_once(
                        "streamer",
                        "openvino failed with progress reporting (%s), going on without it",
                        type(exc).__name__,
                    )
                else:
                    passes.raise_error()
                    return result
            try:
                return pipe.generate(audio, **kwargs)
            except Exception as exc:
                error = exc
            if "hotwords" in kwargs:
                # Dropped for the rest of the track: a list the model refuses fails every window.
                del kwargs["hotwords"]
                self._warn_once(
                    "hotwords",
                    "openvino failed with the word list (%s), going on without it",
                    type(error).__name__,
                )
                try:
                    return pipe.generate(audio, **kwargs)
                except Exception as exc:
                    error = exc
            return self._retry_on_cpu(audio, kwargs, error)

    def _retry_on_cpu(self, audio: np.ndarray, kwargs: dict[str, Any], error: Exception) -> Any:
        failed = self.device
        # A pipeline that failed during a run (driver reset, out of memory) is not used again.
        self._pipe = None
        if failed is None or failed.upper() == FALLBACK_DEVICE:
            raise error
        log.warning(
            "openvino run on %s failed (%s), window again on %s",
            failed,
            type(error).__name__,
            FALLBACK_DEVICE,
        )
        assert self._model_path is not None
        self._pipe = self._pipeline_factory(self._model_path, FALLBACK_DEVICE, self._properties())
        self.device, self._fell_back = FALLBACK_DEVICE, True
        try:
            return self._pipe.generate(audio, **kwargs)
        except Exception:
            self._pipe = None
            raise

    def _warn_once(self, key: str, message: str, *args: Any) -> None:
        if key not in self._warned:
            self._warned.add(key)
            log.warning(message, *args)

    def _pipeline(self) -> Any:
        with self._lock:
            if self._pipe is None:
                if self._model_path is None:
                    self._model_path = self._resolve_model(
                        self._settings.openvino_model, self._settings.openvino_model_revision
                    )
                self._pipe, self.device = self._compile(self._model_path)
            return self._pipe

    def _properties(self) -> dict[str, str]:
        if self._cache_dir is None:
            return {}
        # Compiled-model cache: later GPU loads take about 1 s instead of 4 s.
        self._cache_dir.mkdir(parents=True, exist_ok=True)
        return {"CACHE_DIR": str(self._cache_dir)}

    def _compile(self, path: str) -> tuple[Any, str]:
        device = self._settings.openvino_device.strip() or FALLBACK_DEVICE
        properties = self._properties()
        log.info("loading openvino speech model on %s", device)
        try:
            return self._pipeline_factory(path, device, properties), device
        except TranscriberUnavailableError:
            raise
        except Exception as exc:
            if device.upper() == FALLBACK_DEVICE:
                raise
            log.warning(
                "openvino model could not be loaded on %s (%s), using %s",
                device,
                type(exc).__name__,
                FALLBACK_DEVICE,
            )
        return self._pipeline_factory(path, FALLBACK_DEVICE, properties), FALLBACK_DEVICE


class PassCounter:
    """The pipeline's streamer for one long window: each call means one more pass decoded, so the
    track position moves on. Errors from reporting are kept for after the call, since raising inside
    the pipeline would look like a device failure."""

    def __init__(self, window: Region, at_position: Callable[[float], None]) -> None:
        self._window = window
        self._at_position = at_position
        self._passes = 0
        self._error: Exception | None = None

    def restart(self) -> None:
        self._passes = 0

    def __call__(self, _text: str) -> None:
        if self._error is not None:
            return
        self._passes += 1
        start, end = self._window
        try:
            self._at_position(min(start + self._passes * PASS_ADVANCE_S, end))
        except Exception as exc:
            self._error = exc

    def raise_error(self) -> None:
        if self._error is not None:
            error, self._error = self._error, None
            raise error


def rising(on_progress: Progress) -> Progress:
    """Passes on only values above the last one, so two sources of progress never step back."""
    done = 0.0

    def report(fraction: float) -> None:
        nonlocal done
        if fraction > done:
            done = fraction
            on_progress(fraction)

    return report


def window_audio(audio: np.ndarray, window: Region) -> np.ndarray:
    return audio[round(window[0] * SAMPLE_RATE) : round(window[1] * SAMPLE_RATE)]


def language_code(raw: str | None) -> str:
    """OpenVINO reports "no"; a language token such as "<|no|>" is accepted too."""
    code = (raw or "").strip().removeprefix("<|").removesuffix("|>")
    return normalize_language(code) if code else ""


def token_count(tokenizer: Any, text: str) -> int:
    return int(tokenizer.encode(text, add_special_tokens=False).input_ids.data.shape[-1])


def is_repetitive(text: str) -> bool:
    data = text.encode("utf-8")
    return bool(data) and len(data) / len(zlib.compress(data)) > MAX_COMPRESSION_RATIO


def silero_regions(audio: np.ndarray) -> list[Region]:
    try:
        from faster_whisper.vad import VadOptions, get_speech_timestamps
    except ImportError as exc:
        raise TranscriberUnavailableError(missing_extra("openvino", "openvino")) from exc
    options = VadOptions(min_silence_duration_ms=MIN_SILENCE_MS, speech_pad_ms=SPEECH_PAD_MS)
    return [(s["start"] / SAMPLE_RATE, s["end"] / SAMPLE_RATE) for s in get_speech_timestamps(audio, options)]


def is_repo_id(value: str) -> bool:
    """owner/name, and not something that looks like or is a local path."""
    return (
        bool(_REPO_ID.fullmatch(value))
        and all(part.strip(".") for part in value.split("/"))
        and not Path(value).exists()
    )


def missing_model_files(folder: Path) -> list[str]:
    return [name for name in MODEL_FILES if not (folder / name).is_file()]


def resolve_model_path(name: str, revision: str = "") -> str:
    name = name.strip()
    if is_repo_id(name):
        return _hub_model(name, revision.strip() or None)
    folder = Path(name).expanduser()
    if not name or not folder.is_dir():
        raise TranscriberUnavailableError(
            "The openvino_model setting is neither a model folder on this PC nor a Hugging Face "
            "repo id (owner/name)."
        )
    missing = missing_model_files(folder)
    if missing:
        raise TranscriberUnavailableError(f"The openvino_model folder lacks {', '.join(missing[:3])}.")
    return str(folder)


def _hub_model(repo_id: str, revision: str | None) -> str:
    try:
        from huggingface_hub import snapshot_download
        from huggingface_hub.errors import LocalEntryNotFoundError
    except ImportError as exc:
        raise TranscriberUnavailableError(missing_extra("openvino", "openvino")) from exc
    label = f"{repo_id} at {revision}" if revision else repo_id
    try:
        path = snapshot_download(repo_id, revision=revision, local_files_only=True)
        # The hub only checks a cached snapshot when it also cached the file list.
        if not missing_model_files(Path(path)):
            return path
        log.info("speech model %s incomplete in the cache, downloading", label)
    except LocalEntryNotFoundError:
        log.info("downloading speech model %s", label)
    try:
        path = snapshot_download(repo_id, revision=revision)
    except Exception as exc:
        raise TranscriberUnavailableError(
            f"Could not download the speech model {label} ({type(exc).__name__}). Check the internet "
            "connection and the openvino_model and openvino_model_revision settings."
        ) from exc
    missing = missing_model_files(Path(path))
    if missing:
        raise TranscriberUnavailableError(
            f"The speech model {label} lacks {', '.join(missing[:3])}: not an OpenVINO Whisper model?"
        )
    return path


def _default_pipeline_factory(path: str, device: str, properties: dict[str, str]) -> Any:
    # The runtime sends nothing (only the model conversion tools do); opt out in case that changes.
    os.environ.setdefault("OPENVINO_TELEMETRY_OPTOUT", "1")
    try:
        import openvino_genai
    except ImportError as exc:
        raise TranscriberUnavailableError(missing_extra("openvino", "openvino")) from exc
    return openvino_genai.WhisperPipeline(path, device, **properties)
