"""The processing steps of a meeting. Each step is idempotent: after a crash it runs again from its start."""
import logging
import sqlite3
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from pathlib import Path

from meetingnotes import store
from meetingnotes.config import Settings
from meetingnotes.core.language import normalize_language
from meetingnotes.core.merge import merge_tracks
from meetingnotes.core.summarize import summarize as summarize_segments
from meetingnotes.models import Track
from meetingnotes.ports import Progress, SummaryEngine, TrackTranscript, Transcriber

log = logging.getLogger(__name__)

TRACK_FILES: dict[Track, str] = {"mic": "mic.wav", "system": "system.wav"}


def utc_now() -> datetime:
    return datetime.now(UTC)


def iso(moment: datetime) -> str:
    # Same format as store.now_iso, so string comparisons in SQL hold.
    return moment.astimezone(UTC).isoformat(timespec="seconds")


@dataclass
class PipelineContext:
    conn: sqlite3.Connection
    settings: Settings
    transcriber: Transcriber
    engine_for: Callable[[str], SummaryEngine]
    now: Callable[[], datetime] = field(default=utc_now)


class PipelineError(RuntimeError):
    """A processing failure whose message is safe to store: ids and step names only."""


class NoAudioError(PipelineError):
    pass


def track_paths(audio_dir: str | None) -> dict[Track, Path]:
    if not audio_dir:
        return {}
    folder = Path(audio_dir)
    return {track: folder / name for track, name in TRACK_FILES.items()}


def transcribe(ctx: PipelineContext, meeting_id: int, on_progress: Progress) -> None:
    meeting = store.get_meeting(ctx.conn, meeting_id)
    existing = {t: p for t, p in track_paths(meeting.audio_dir).items() if p.is_file()}
    if not existing:
        raise NoAudioError(f"meeting {meeting_id} has no audio tracks")

    language = meeting.language
    if not language:
        language = normalize_language(ctx.transcriber.detect_meeting_language(list(existing.values())))
        store.update_meeting(ctx.conn, meeting_id, language=language)

    hotwords = store.get_words(ctx.conn)
    count = len(existing)
    for i, (track, path) in enumerate(existing.items()):

        def track_progress(p: float, i: int = i) -> None:
            on_progress((i + min(max(p, 0.0), 1.0)) / count)

        result = ctx.transcriber.transcribe(
            path, track, language=language, hotwords=hotwords, on_progress=track_progress
        )
        store.replace_segments(ctx.conn, meeting_id, result.segments, track=track)
        log.info("meeting %d track %s: %d segments", meeting_id, track, len(result.segments))

    delete_after = ctx.now() + timedelta(hours=ctx.settings.audio_retention_hours)
    store.update_meeting(ctx.conn, meeting_id, audio_delete_after=iso(delete_after))
    on_progress(1.0)


def label(ctx: PipelineContext, meeting_id: int, on_progress: Progress) -> None:
    # Speaker labelling arrives in phase 3; the step stays so stored step names stay stable.
    on_progress(1.0)


def merge(ctx: PipelineContext, meeting_id: int, on_progress: Progress) -> None:
    meeting = store.get_meeting(ctx.conn, meeting_id)
    tracks = [
        TrackTranscript(
            track=track,
            language=meeting.language or "",
            segments=store.get_segments(ctx.conn, meeting_id, track=track, raw_labels=True),
        )
        for track in TRACK_FILES
    ]
    merged = merge_tracks(tracks)
    store.replace_segments(ctx.conn, meeting_id, merged)
    log.info("meeting %d merged: %d segments", meeting_id, len(merged))
    on_progress(1.0)


def summarize(ctx: PipelineContext, meeting_id: int, on_progress: Progress) -> None:
    if not store.has_transcript(ctx.conn, meeting_id):
        log.info("meeting %d has no speech, no summary", meeting_id)
        on_progress(1.0)
        return
    # The meeting's latest job is the one running; a summary it already stored was made before a crash.
    job = store.latest_job(ctx.conn, meeting_id)
    if job is not None and store.job_has_summary(ctx.conn, job.id):
        log.info("meeting %d already summarized by job %d", meeting_id, job.id)
        on_progress(1.0)
        return

    meeting = store.get_meeting(ctx.conn, meeting_id)
    template_id, template = store.get_template(ctx.conn, "summary")
    notes = store.get_note(ctx.conn, meeting_id)
    engine = ctx.engine_for((job.engine if job else None) or meeting.engine)
    body = summarize_segments(engine, template, store.get_segments(ctx.conn, meeting_id), notes)
    store.add_summary(
        ctx.conn,
        meeting_id,
        engine=engine.name,
        model=engine.model,
        template_id=template_id,
        body_markdown=body,
        job_id=job.id if job else None,
    )
    log.info("meeting %d summarized with %s (%d chars)", meeting_id, engine.name, len(body))
    on_progress(1.0)


def delete_audio(audio_dir: str | None) -> int:
    """Delete only the two track files, then the folder if it is empty. Returns files deleted."""
    deleted = 0
    for path in track_paths(audio_dir).values():
        if path.is_file():
            path.unlink(missing_ok=True)
            deleted += 1
    if audio_dir:
        try:
            Path(audio_dir).rmdir()
        except OSError:
            pass  # gone already, or holds files that are not ours
    return deleted


def cleanup(ctx: PipelineContext, meeting_id: int, on_progress: Progress) -> None:
    now = iso(ctx.now())
    due = store.meetings_with_audio_due(ctx.conn, now)
    for i, meeting in enumerate(due, start=1):
        try:
            deleted = delete_audio(meeting.audio_dir)
        except OSError as exc:
            # Often another meeting's file held open by a player; it must not fail this job. Retried later.
            log.warning("meeting %d audio not deleted yet: %s", meeting.id, type(exc).__name__)
            continue
        store.update_meeting(ctx.conn, meeting.id, audio_deleted_at=now)
        log.info("meeting %d audio deleted (%d files)", meeting.id, deleted)
        on_progress(i / len(due))
    on_progress(1.0)


StepFunction = Callable[[PipelineContext, int, Progress], None]

STEP_FUNCTIONS: dict[str, StepFunction] = {
    "transcribe": transcribe,
    "label": label,
    "merge": merge,
    "summarize": summarize,
    "cleanup": cleanup,
}
