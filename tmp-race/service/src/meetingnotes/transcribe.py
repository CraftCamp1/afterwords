"""What any local transcriber needs: reading a track, silence, and turning model output into segments."""
import logging
from collections.abc import Iterable
from pathlib import Path
from typing import Any

import numpy as np
import soundfile as sf

from meetingnotes import runtime
from meetingnotes.core.invented import is_invented_credit
from meetingnotes.models import Segment, Track
from meetingnotes.pipeline import PipelineError
from meetingnotes.ports import Progress, TrackTranscript

log = logging.getLogger(__name__)

SAMPLE_RATE = 16_000
# Peak below this counts as digital silence: skip loading a model at all.
SILENCE_PEAK = 1e-4


class AudioFormatError(ValueError):
    pass


class TranscriberUnavailableError(PipelineError):
    pass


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


def openvino_missing() -> str:
    return runtime.hint(
        "The OpenVINO transcriber is not installed: run `uv sync --extra openvino`.",
        f"The OpenVINO transcriber could not be loaded: {runtime.REINSTALL}.",
    )
