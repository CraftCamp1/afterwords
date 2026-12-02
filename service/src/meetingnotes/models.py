from dataclasses import dataclass
from typing import Literal

Space = Literal["work", "personal"]
SPACES = ("work", "personal")
# Summary engines; the interface calls them "free" (ollama) and "fast" (claude).
ENGINE_NAMES = ("ollama", "claude")
Track = Literal["mic", "system"]
MeetingStatus = Literal["recording", "queued", "processing", "done", "failed"]
JobState = Literal["queued", "running", "done", "failed"]
# "redo" runs from the summarize step for a meeting that is already processed.
JobKind = Literal["process", "redo"]
TemplateKind = Literal["summary", "code"]

# Order matters: a job resumes at its stored step and runs the rest in this order.
STEPS = ("transcribe", "label", "merge", "summarize", "cleanup")

ME_LABEL = "me"
OTHERS_LABEL = "others"


@dataclass(frozen=True)
class Meeting:
    id: int
    title: str
    started_at: str
    ended_at: str | None
    language: str | None
    space: Space
    status: MeetingStatus
    engine: str
    label_speakers: bool
    audio_dir: str | None
    audio_delete_after: str | None
    audio_deleted_at: str | None
    duration_ms: int | None = None


@dataclass(frozen=True)
class Segment:
    """One utterance. speaker is a label such as "me", "others" or "S1"; None before merging."""

    start_ms: int
    end_ms: int
    text: str
    track: Track
    speaker: str | None = None


@dataclass(frozen=True)
class Job:
    id: int
    meeting_id: int
    step: str
    state: JobState
    progress: float
    error: str | None
    attempts: int = 0
    # Summary engine for this job only; None uses the meeting's engine.
    engine: str | None = None
    kind: JobKind = "process"


@dataclass(frozen=True)
class Summary:
    id: int
    meeting_id: int
    engine: str
    model: str
    template_id: int | None
    body_markdown: str
    created_at: str
    job_id: int | None = None


@dataclass(frozen=True)
class Tag:
    id: int
    name: str
    color: str | None
    meeting_count: int = 0


@dataclass(frozen=True)
class Speaker:
    label: str
    display_name: str | None
    is_me: bool


@dataclass(frozen=True)
class Template:
    id: int
    name: str
    kind: TemplateKind
    prompt: str
