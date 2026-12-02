"""Runs queued jobs one at a time, step by step, resuming at the stored step after a restart."""
import logging
import re
import sqlite3
import threading
import time
from collections.abc import Callable

from meetingnotes import priority, store
from meetingnotes.core.summarize import SummarizeError
from meetingnotes.engines import EngineError
from meetingnotes.models import STEPS, Job
from meetingnotes.pipeline import STEP_FUNCTIONS, PipelineContext, PipelineError, cleanup, iso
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
SAFE_ERRORS = (EngineError, PipelineError, SummarizeError, AudioFormatError, RecorderStateError, DeviceLost)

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
        try:
            if step not in STEPS:
                raise PipelineError(f"unknown step {step!r}")
            for index in range(STEPS.index(step), len(STEPS)):
                step = STEPS[index]
                self._run_step(job, step, index)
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
        store.update_job(self.ctx.conn, job.id, state="failed", error=error)
        # A failed redo leaves the transcript and the earlier summaries usable; the job shows the error.
        status = "done" if job.kind == "redo" else "failed"
        store.update_meeting(self.ctx.conn, job.meeting_id, status=status)
        log.warning("job %d meeting %d failed at %s: %s", job.id, job.meeting_id, step, error.split(":")[0])

    def _run_step(self, job: Job, step: str, index: int) -> None:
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
        if index + 1 < len(STEPS):
            store.update_job(conn, job.id, step=STEPS[index + 1], progress=0.0)
        else:
            store.update_job(conn, job.id, state="done", progress=1.0)
            store.update_meeting(conn, job.meeting_id, status="done")
        conn.execute("COMMIT")
        log.info("job %d meeting %d step %s took %.2f s", job.id, job.meeting_id, step, seconds)


def retry(conn: sqlite3.Connection, meeting_id: int) -> Job:
    latest = store.latest_job(conn, meeting_id)
    if latest is None or latest.state != "failed":
        raise ValueError(f"meeting {meeting_id} has no failed job")
    job = store.update_job(conn, latest.id, state="queued", progress=0.0, error=None, attempts=0)
    store.update_meeting(conn, meeting_id, status="queued")
    return job


def redo_summary(conn: sqlite3.Connection, meeting_id: int, engine: str | None = None) -> Job:
    """Queue a job that runs from the summarize step; earlier summaries stay as versions.

    Only after processing finished, or after a failed redo (the earlier summary is still there). A
    failed first run is retried instead, so a redo cannot hide it.
    """
    store.get_meeting(conn, meeting_id)
    latest = store.latest_job(conn, meeting_id)
    failed_redo = latest is not None and latest.state == "failed" and latest.kind == "redo"
    if latest is None or (latest.state != "done" and not failed_redo):
        state = latest.state if latest else "not started"
        hint = "; retry it first" if state == "failed" else ""
        raise ValueError(
            f"meeting {meeting_id} can be summarized again once processing is done (it is {state}{hint})"
        )
    if not store.has_transcript(conn, meeting_id):
        raise ValueError(f"meeting {meeting_id} has no transcript to summarize")
    job = store.enqueue_job(conn, meeting_id, step="summarize", engine=engine, kind="redo")
    store.update_meeting(conn, meeting_id, status="queued")
    return job
