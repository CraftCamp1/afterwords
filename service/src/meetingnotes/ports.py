"""The seams between the pipeline and the heavy parts, so each can be swapped or faked in tests."""
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Protocol

from meetingnotes.models import Segment, Track

Progress = Callable[[float], None]


@dataclass(frozen=True)
class TrackTranscript:
    track: Track
    language: str
    segments: list[Segment]


class Transcriber(Protocol):
    def detect_meeting_language(self, paths: list[Path]) -> str: ...

    def transcribe(
        self,
        audio_path: Path,
        track: Track,
        *,
        language: str | None = None,
        hotwords: list[str] | None = None,
        on_progress: Progress | None = None,
    ) -> TrackTranscript: ...


class SummaryEngine(Protocol):
    """A text-in, text-out model. It gets no tools: transcripts and code are untrusted text."""

    name: str
    model: str
    is_local: bool
    max_input_chars: int

    def complete(self, system: str, user: str) -> str: ...
