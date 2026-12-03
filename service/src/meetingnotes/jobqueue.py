"""Runs queued jobs one at a time, step by step, resuming at the stored step after a restart."""
import logging
import re
import sqlite3
import threading
import time
from collections.abc import Callable

from meetingnotes import priority, store
from meetingnotes.config import Settings
from meetingnotes.core.compare import CompareError, build_request, label_notes
from meetingnotes.core.summarize import SummarizeError
from meetingnotes.engines import EngineError
from meetingnotes.models import COMPARE_STEP, Job
from meetingnotes.pipeline import (
    STEP_FUNCTIONS,
    PipelineContext,
    PipelineError,
    audio_minutes,
    check_draft_not_edited,
    cleanup,
    destination_now,
    iso,
    track_paths,
)
from meetingnotes.recorder import DeviceLost, RecorderStateError
from meetingnotes.transcribe import AudioFormatError

log = logging.getLogger(__name__)

# Progress is written to the job row only when it moved this much, so a long step writes ~50 rows.
PROGRESS_WRITE_DELTA = 0.02
MAX_ERROR_CHARS = 300
# A job that took the process down this often is given up, so it cannot block the queue for good.
MAX_ATTEMPTS = 3

# Our own errors, whose messages hold ids, step names, file names and settings only. Any other
# exception may carry a full path or text from the transcript, so only its class name is kept.
SAFE_ERRORS = (
    EngineError,
    PipelineError,
    SummarizeError,
    CompareError,
    AudioFormatError,
    RecorderStateError,
    DeviceLost,
)

# Server-supplied text (Ollama) can name a model file under the user's profile.
_PATH = re.compile(r"(?:\b[A-Za-z]:[\\/]|\\\\|(?<![\w:/.])/(?=[\w.-]+/))[^\s'\"<>|]*")


def redact_paths(text: str) -> str:
    return _PATH.sub("<path>", text)


def error_text(exc: BaseException) -> str:
    name = type(exc).__name__
    if not isinstance(exc, SAFE_ERRORS):
        return name
    message = redact_paths(str(exc)).strip()
    text = f"{name}: {message}" if message else name
    return text if len(text) <= MAX_ERROR_CHARS else text[: MAX_ERROR_CHARS - 3] + "..."


class JobRunner:
    def __init__(
        self,
        ctx: PipelineContext,
        *,
        is_recording: Callable[[], bool] | None = None,
        set_low_priority: Callable[[bool], None] | None = None,
        before_job: Callable[[], None] | None = None,
    ) -> None:
        self.ctx = ctx
        self._before_job = before_job
        self._is_recording = is_recording or (lambda: store.any_meeting_recording(ctx.conn))
        self._set_low_priority = set_low_priority or priority.set_low_priority
        self._low = False

    def check_priority(self) -> None:
        low = bool(self._is_recording())
        if low != self._low:
            self._set_low_priority(low)
            self._low = low
            log.info("worker priority %s", "low" if low else "normal")

    def run_next(self) -> bool:
        job = store.next_job(self.ctx.conn)
        if job is None:
            return False
        if self._before_job:
            self._before_job()
        self._run(job)
        return True

    def run_forever(self, stop: threading.Event, idle_seconds: float = 5.0) -> None:
        while not stop.is_set():
            try:
                worked = self.run_next()
                if not worked:
                    # Audio comes due while the queue is empty too, not only in a job's cleanup step.
                    cleanup(self.ctx, 0, lambda p: None)
            except Exception as exc:
                # A database error outside a step; wait and try again rather than end the worker.
                log.error("worker loop error: %s", type(exc).__name__)
                worked = False
            if not worked:
                self.check_priority()
                stop.wait(idle_seconds)

    def _run(self, job: Job) -> None:
        conn = self.ctx.conn
        if job.attempts >= MAX_ATTEMPTS:
            gave_up = f"gave up after {MAX_ATTEMPTS} attempts: processing stopped in this step each time"
            self._fail(job, job.step, gave_up)
            return
        job = store.start_job_attempt(conn, job.id)
        store.update_meeting(conn, job.meeting_id, status="processing")
        step = job.step
        steps = job.steps
        try:
            if step not in steps:
                raise PipelineError(f"unknown step {step!r}")
            for index in range(steps.index(step), len(steps)):
                step = steps[index]
                self._run_step(job, step, steps, index)
        except Exception as exc:
            self._rollback()
            self._fail(job, step, error_text(exc))
        except BaseException:
            # Ctrl+C or a supervised stop is not a crash: give the attempt back, the step runs again.
            self._rollback()
            store.update_job(conn, job.id, attempts=job.attempts - 1)
            raise

    def _rollback(self) -> None:
        if self.ctx.conn.in_transaction:
            self.ctx.conn.execute("ROLLBACK")

    def _fail(self, job: Job, step: str, error: str) -> None:
        conn = self.ctx.conn
        # A failed redo or label job leaves the transcript and the earlier summaries usable; the job
        # shows the error.
        status = "failed" if job.kind == "process" else "done"
        # One transaction: a redo accepted between the two writes would have its "queued" overwritten.
        conn.execute("BEGIN IMMEDIATE")
        try:
            store.update_job(conn, job.id, state="failed", error=error)
            store.update_meeting(conn, job.meeting_id, status=status)
            conn.execute("COMMIT")
        except Exception:
            conn.execute("ROLLBACK")
            raise
        log.warning("job %d meeting %d failed at %s: %s", job.id, job.meeting_id, step, error.split(":")[0])

    def _run_step(self, job: Job, step: str, steps: tuple[str, ...], index: int) -> None:
        conn = self.ctx.conn
        self.check_priority()
        last_written = 0.0

        def on_progress(p: float) -> None:
            nonlocal last_written
            p = min(max(p, 0.0), 1.0)
            if p - last_written >= PROGRESS_WRITE_DELTA:
                store.update_job(conn, job.id, progress=p)
                last_written = p
                self.check_priority()

        started_at = iso(self.ctx.now())
        t0 = time.perf_counter()
        STEP_FUNCTIONS[step](self.ctx, job.meeting_id, on_progress)
        seconds = time.perf_counter() - t0

        # Timing and resume point in one transaction, so a crash between them cannot log a step twice.
        conn.execute("BEGIN")
        store.record_step_run(conn, job.id, step, started_at, seconds)
        if index + 1 < len(steps):
            store.update_job(conn, job.id, step=steps[index + 1], progress=0.0)
        else:
            store.update_job(conn, job.id, state="done", progress=1.0)
            store.update_meeting(conn, job.meeting_id, status="done")
        conn.execute("COMMIT")
        log.info("job %d meeting %d step %s took %.2f s", job.id, job.meeting_id, step, seconds)


def fixed_destination(
    conn: sqlite3.Connection, meeting_id: int, engine: str | None, settings: Settings | None
) -> str | None:
    """Where the job's engine sends the text now, to fix on the job; None without settings."""
    if settings is None:
        return None
    return destination_now(settings, engine or store.get_meeting(conn, meeting_id).engine)


def refresh_destination(conn: sqlite3.Connection, meeting_id: int, settings: Settings) -> None:
    """After the owner changed a meeting's engine: a waiting job that uses it goes to the new one."""
    job = store.latest_job(conn, meeting_id)
    if job is None or job.engine is not None or job.destination is None:
        return
    if job.state in ("queued", "running"):
        destination = fixed_destination(conn, meeting_id, None, settings)
        store.update_job(conn, job.id, destination=destination)


def retry(conn: sqlite3.Connection, meeting_id: int, settings: Settings | None = None) -> Job:
    """A retry is the person's own choice, so the job takes the address its engine has now."""
    latest = store.latest_job(conn, meeting_id)
    if latest is None or latest.state != "failed":
        raise ValueError(f"meeting {meeting_id} has no failed job")
    if latest.kind == "compare":
        check_draft_not_edited(conn, latest)
    fields: dict = {"state": "queued", "progress": 0.0, "error": None, "attempts": 0}
    if settings is not None:
        fields["destination"] = fixed_destination(conn, meeting_id, latest.engine, settings)
    job = store.update_job(conn, latest.id, **fields)
    store.update_meeting(conn, meeting_id, status="queued")
    return job


def redo_summary(
    conn: sqlite3.Connection, meeting_id: int, engine: str | None = None, *, settings: Settings | None = None
) -> Job:
    """Queue a job that runs from the summarize step; earlier summaries stay as versions.

    Only after processing finished, or after a failed redo (the earlier summary is still there). A
    failed first run is retried instead, so a redo cannot hide it.
    """
    meeting = store.get_meeting(conn, meeting_id)
    _check_recorded(meeting.recorded, meeting_id, "no transcript to summarize")
    _check_processed(conn, meeting_id, "can be summarized again")
    if not store.has_transcript(conn, meeting_id):
        raise ValueError(f"meeting {meeting_id} has no transcript to summarize")
    destination = fixed_destination(conn, meeting_id, engine, settings)
    job = store.enqueue_job(
        conn, meeting_id, step="summarize", engine=engine, kind="redo", destination=destination
    )
    store.update_meeting(conn, meeting_id, status="queued")
    return job


def _check_recorded(recorded: bool, meeting_id: int, what: str) -> None:
    if not recorded:
        raise ValueError(f"meeting {meeting_id} has no recording, so it has {what}")


def _check_processed(conn: sqlite3.Connection, meeting_id: int, what: str) -> None:
    latest = store.latest_job(conn, meeting_id)
    failed_rework = latest is not None and latest.state == "failed" and latest.kind != "process"
    if latest is None or (latest.state != "done" and not failed_rework):
        state = latest.state if latest else "not started"
        hint = "; retry it first" if state == "failed" else ""
        raise ValueError(f"meeting {meeting_id} {what} once processing is done (it is {state}{hint})")


def add_speaker_labels(
    conn: sqlite3.Connection,
    meeting_id: int,
    *,
    with_summary: bool = False,
    max_minutes: int | None = None,
    settings: Settings | None = None,
) -> Job:
    """Queue labelling of a processed meeting's computer audio, while that audio is still kept.

    Labels and renames already there are kept where the same voice is found again. The summary is
    written again only with with_summary; earlier versions stay.
    """
    meeting = store.get_meeting(conn, meeting_id)
    _check_recorded(meeting.recorded, meeting_id, "no computer audio to label")
    _check_processed(conn, meeting_id, "can get speaker labels")
    system = track_paths(meeting.audio_dir).get("system")
    if meeting.audio_deleted_at:
        raise ValueError(
            f"meeting {meeting_id}: the audio was deleted, so speaker labels can no longer be added"
        )
    if system is None or not system.is_file():
        raise ValueError(f"meeting {meeting_id} has no computer audio to label")
    try:
        minutes = audio_minutes(system)
    except PipelineError as exc:
        raise ValueError(f"meeting {meeting_id}: {exc}") from None
    if max_minutes is not None and minutes > max_minutes:
        raise ValueError(
            f"meeting {meeting_id}: the computer audio is longer than the {max_minutes}-minute limit"
            " (speaker_labels_max_minutes)"
        )
    if with_summary and not store.has_transcript(conn, meeting_id):
        raise ValueError(f"meeting {meeting_id} has no transcript to summarize")
    destination = fixed_destination(conn, meeting_id, None, settings) if with_summary else None
    job = store.enqueue_job(
        conn, meeting_id, step="label", kind="label", with_summary=with_summary, destination=destination
    )
    store.update_meeting(conn, meeting_id, status="queued")
    return job


def remove_speaker_labels(conn: sqlite3.Connection, meeting_id: int) -> int:
    """Put the computer-audio lines back under "others" and turn the meeting's labelling off. Needs no
    audio. Returns the number of lines changed."""
    meeting = store.get_meeting(conn, meeting_id)
    _check_recorded(meeting.recorded, meeting_id, "no speaker labels")
    latest = store.latest_job(conn, meeting_id)
    if latest is not None and latest.state in ("queued", "running"):
        raise ValueError(f"meeting {meeting_id} is being processed; try again when it is done")
    changed = store.clear_speaker_labels(conn, meeting_id)
    store.update_meeting(conn, meeting_id, label_speakers=False, labels_state=None, labels_reason=None)
    return changed


def check_can_compare(conn: sqlite3.Connection, meeting_id: int) -> None:
    """ValueError saying why the meeting's notes cannot be compared now."""
    meeting = store.get_meeting(conn, meeting_id)
    if meeting.status == "recording":
        raise ValueError(f"meeting {meeting_id} is recording; stop it first")
    latest = store.latest_job(conn, meeting_id)
    if latest is not None and latest.state in ("queued", "running"):
        raise ValueError(f"meeting {meeting_id} is being processed; try again when it is done")
    if meeting.recorded:
        _check_processed(conn, meeting_id, "can be compared")
    others = [(n.id, n.author, n.body_markdown) for n in store.list_other_notes(conn, meeting_id)]
    if len(label_notes(store.get_note(conn, meeting_id), others)) < 2:
        raise ValueError(f"meeting {meeting_id} needs at least two notes with text to compare")


def check_notes_fit(conn: sqlite3.Connection, meeting_id: int, input_limit: int) -> None:
    """CompareError when the notes alone do not fit the engine's input, as the run would find."""
    _, template = store.get_template(conn, "combine")
    others = [(n.id, n.author, n.body_markdown) for n in store.list_other_notes(conn, meeting_id)]
    build_request(template, label_notes(store.get_note(conn, meeting_id), others), [], input_limit)


def compare_notes(
    conn: sqlite3.Connection,
    meeting_id: int,
    engine: str | None = None,
    *,
    after_edit: bool = False,
    settings: Settings | None = None,
) -> Job:
    """Queue a comparison of the meeting's notes, with its transcript when it has one. Each run adds a
    version and never changes an earlier draft; after an edit the run must be asked for with
    after_edit, so the edited draft does not stop being the latest without the owner knowing."""
    check_can_compare(conn, meeting_id)
    previous = store.latest_comparison(conn, meeting_id)
    if previous is not None and previous.edited and not after_edit:
        raise ValueError(
            f"meeting {meeting_id}: the latest combined draft was edited; ask for a new version to keep"
            " it as an earlier version"
        )
    # Fixed now, so a later change of the meeting's engine cannot send the notes elsewhere.
    engine = engine or store.get_meeting(conn, meeting_id).engine
    job = store.enqueue_job(
        conn,
        meeting_id,
        step=COMPARE_STEP,
        engine=engine,
        kind="compare",
        compare_base=previous,
        destination=fixed_destination(conn, meeting_id, engine, settings),
    )
    store.update_meeting(conn, meeting_id, status="queued")
    return job
