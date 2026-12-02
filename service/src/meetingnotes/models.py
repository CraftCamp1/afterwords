from dataclasses import dataclass, field
from typing import Literal

Space = Literal["work", "personal"]
SPACES = ("work", "personal")
# Summary engines; the interface calls them "free" (ollama) and "fast" (claude).
ENGINE_NAMES = ("ollama", "claude")
Track = Literal["mic", "system"]
MeetingStatus = Literal["recording", "queued", "processing", "done", "failed"]
JobState = Literal["queued", "running", "done", "failed"]
# "redo" runs from the summarize step for a meeting that is already processed; "label" adds speaker
# labels to one, and summarizes again only when asked.
JobKind = Literal["process", "redo", "label"]
# How speaker labelling went for a meeting; None when it was not asked for.
LabelsState = Literal["done", "skipped", "failed"]
TemplateKind = Literal["summary", "code"]
SearchSource = Literal["transcript", "summary", "note"]
ExportTarget = Literal["file", "logseq"]

# Order matters: a job resumes at its stored step and runs the rest in this order.
STEPS = ("transcribe", "label", "merge", "summarize", "cleanup")

ME_LABEL = "me"
OTHERS_LABEL = "others"


def job_steps(kind: str, with_summary: bool = False) -> tuple[str, ...]:
    """The steps a job of this kind runs, in order. A label job keeps the merged transcript as it is."""
    if kind == "label":
        return ("label", "summarize", "cleanup") if with_summary else ("label", "cleanup")
    return STEPS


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
    labels_state: LabelsState | None = None
    # Why labelling was skipped or failed; safe to show (no text, no paths).
    labels_reason: str | None = None


@dataclass(frozen=True)
class Segment:
    """One utterance. speaker is a label such as "me", "others" or "S1"; None before merging."""

    start_ms: int
    end_ms: int
    text: str
    track: Track
    speaker: str | None = None
    # The stored row's id, set when read from the database; not part of a segment's value.
    id: int | None = field(default=None, compare=False)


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
    # A label job summarizes again only when this is set.
    with_summary: bool = False

    @property
    def steps(self) -> tuple[str, ...]:
        return job_steps(self.kind, self.with_summary)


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


@dataclass(frozen=True)
class SearchHit:
    """ref_id is the segment id, the summary id or (for a note) the meeting id."""

    meeting_id: int
    source: SearchSource
    ref_id: int
    start_ms: int | None
    speaker: str | None
    text: str


@dataclass(frozen=True)
class SearchPage:
    total: int
    # Each meeting with its number of hits and its first hits.
    meetings: list[tuple[Meeting, int, list[SearchHit]]]


@dataclass(frozen=True)
class ExportRecord:
    """The file a meeting was last exported to in one folder; rel_path is relative to that folder."""

    meeting_id: int
    target: ExportTarget
    folder: str
    rel_path: str
    sha256: str
    exported_at: str
