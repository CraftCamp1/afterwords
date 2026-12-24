"""Archive and delete meetings older than a chosen number of days. Both rules are off unless set.

A run never happens during a recording, never touches a kept meeting or one with work still to do,
deletes through the same path as the delete button, and makes a checked database copy first."""
import logging
import sqlite3
import threading
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

from meetingnotes import store
from meetingnotes.app import Deps, delete_meeting
from meetingnotes.config import RETENTION_MAX_DAYS, RETENTION_MIN_DAYS, Settings
from meetingnotes.db import safety
from meetingnotes.models import Meeting, RetentionRun

log = logging.getLogger(__name__)

# The first run waits a little, so the start of the app is not slowed by it.
FIRST_RUN_AFTER_S = 120.0
RUN_EVERY = timedelta(days=1)
# How often the scheduler looks at the clock; a PC that slept still runs soon after it wakes.
CHECK_EVERY_S = 3600.0
# A clock this far past the newest meeting and the last run is more likely wrong than right.
CLOCK_JUMP_LIMIT = timedelta(days=400)
# A run that would delete more than half of all meetings, and more than this many, waits for the person.
TOO_MANY_MIN = 20


class AlreadyRunning(RuntimeError):
    """Another run of the rules (the daily one or the CLI) holds retention.lock."""


@dataclass(frozen=True)
class Plan:
    archive_ids: list[int]
    delete_ids: list[int]


def days_problem(archive_days: int | None, delete_days: int | None) -> str | None:
    """The sentence that refuses a pair of settings, or None when they can be saved."""
    for days in (archive_days, delete_days):
        if days is not None and not RETENTION_MIN_DAYS <= days <= RETENTION_MAX_DAYS:
            return f"Choose between {RETENTION_MIN_DAYS} and {RETENTION_MAX_DAYS} days."
    if archive_days is not None and delete_days is not None and delete_days <= archive_days:
        return (
            "Delete must be set to more days than archive, so meetings are archived before they are"
            " deleted."
        )
    return None


def _moment(text: str | None) -> datetime | None:
    try:
        moment = datetime.fromisoformat(text) if text else None
    except (TypeError, ValueError):
        return None
    return moment if moment is not None and moment.tzinfo is not None else None


def _age_from(meeting: Meeting) -> datetime | None:
    """The later of the start and when the row was made, so an import or a back-dated meeting made
    today is young. None for a start that is no date or has no offset: such a row is left alone."""
    started = _moment(meeting.started_at)
    if started is None:
        return None
    created = _moment(meeting.created_at)
    return max(started, created) if created is not None else started


def _older_than(meeting: Meeting, days: int, now: datetime) -> bool:
    # Compared as moments, not strings: an offset other than UTC still counts right.
    since = _age_from(meeting)
    return since is not None and since < now - timedelta(days=days)


def plan(conn: sqlite3.Connection, archive_days: int | None, delete_days: int | None, now: datetime) -> Plan:
    """What a run would do now. Read-only. A meeting the delete rule takes is not counted as archived."""
    archive_ids: list[int] = []
    delete_ids: list[int] = []
    for meeting in store.retention_candidates(conn):
        if delete_days is not None and _older_than(meeting, delete_days, now):
            delete_ids.append(meeting.id)
        elif (
            archive_days is not None
            and meeting.archived_at is None
            and meeting.unarchived_at is None
            and _older_than(meeting, archive_days, now)
        ):
            archive_ids.append(meeting.id)
    return Plan(archive_ids=archive_ids, delete_ids=delete_ids)


def clock_problem(conn: sqlite3.Connection, now: datetime) -> bool:
    """True when the clock looks wrong: before the last run that trusted it, or far past both the newest
    meeting and that run. Deleting by a wrong clock could take every meeting at once."""
    last = _moment(store.last_trusted_retention_run_at(conn))
    if last is not None and now < last:
        return True
    known = [m for m in (_moment(t) for t in store.meeting_created_times(conn)) if m is not None]
    if last is not None:
        known.append(last)
    return bool(known) and now - max(known) > CLOCK_JUMP_LIMIT


def too_many(would_delete: int, meeting_count: int) -> bool:
    return would_delete > TOO_MANY_MIN and would_delete * 2 > meeting_count


def _now() -> datetime:
    return datetime.now(UTC)


def run(
    deps: Deps,
    conn: sqlite3.Connection,
    settings: Settings,
    *,
    now: Callable[[], datetime] = _now,
    recording: Callable[[], bool] = lambda: False,
    allow_deletes: int | None = None,
) -> RetentionRun | None:
    """Apply the saved rules once and record what was done. None when both rules are off.

    allow_deletes lets one run delete up to that many meetings even when that is too many (see
    too_many); the person confirmed the number. AlreadyRunning when another run holds the lock."""
    archive_days, delete_days = settings.archive_after_days, settings.delete_after_days
    if archive_days is None and delete_days is None:
        return None
    if days_problem(archive_days, delete_days):
        # Settings.load turns such a pair off; a hand-made Settings could still hold one.
        delete_days = None
    lock = deps.retention_lock()
    if not lock.acquire():
        raise AlreadyRunning
    moment = now()

    def finish(outcome: str, archived: int = 0, deleted: int = 0, **extra) -> RetentionRun:
        store.add_retention_run(
            conn, ran_at=_iso(moment), outcome=outcome, archived=archived, deleted=deleted,
            reason=extra.pop("reason", None), **extra,
        )
        log.info("retention run %s: %d archived, %d deleted", outcome, archived, deleted)
        return store.last_retention_run(conn)

    try:
        return _apply(deps, conn, archive_days, delete_days, moment, recording, allow_deletes, finish)
    except Exception as exc:
        try:
            finish("error", reason=type(exc).__name__)
        except Exception:
            pass  # the database itself may be what failed; the log has the error
        raise
    finally:
        lock.release()


def _apply(
    deps: Deps,
    conn: sqlite3.Connection,
    archive_days: int | None,
    delete_days: int | None,
    moment: datetime,
    recording: Callable[[], bool],
    allow_deletes: int | None,
    finish: Callable[..., RetentionRun],
) -> RetentionRun:
    def busy() -> bool:
        return recording() or store.any_meeting_recording(conn)

    if busy():
        return finish("skipped_recording")
    if clock_problem(conn, moment):
        return finish("skipped_clock")
    todo = plan(conn, archive_days, delete_days, moment)
    deleting = todo.delete_ids
    outcome = "done"
    extra: dict[str, int] = {}
    total = store.meeting_count(conn)
    if too_many(len(deleting), total) and (allow_deletes is None or len(deleting) > allow_deletes):
        # Archiving still runs; deleting waits for the person to confirm the number.
        outcome, extra = "skipped_too_many", {"would_delete": len(deleting), "meeting_count": total}
        deleting = []
    deleted = 0
    if deleting:
        try:
            _copy_first(conn)
        except safety.SafetyCopyError as exc:
            return finish("copy_failed", reason=str(exc))
        for meeting_id in deleting:
            if busy():
                return finish("skipped_recording", deleted=deleted)
            try:
                meeting = store.get_meeting(conn, meeting_id)
            except KeyError:
                continue  # deleted by someone else since the plan
            if not _older_than(meeting, delete_days, moment):
                continue
            # The statement checks again that no job was queued and the meeting was not kept.
            if delete_meeting(deps, conn, meeting, only_if_open=True):
                deleted += 1
    archived = 0
    at = _iso(moment)
    for meeting_id in todo.archive_ids:
        if store.archive_by_rule(conn, meeting_id, at):
            archived += 1
    return finish(outcome, archived, deleted, **extra)


def _iso(moment: datetime) -> str:
    return moment.astimezone(UTC).isoformat(timespec="seconds")


def _copy_first(conn: sqlite3.Connection) -> None:
    path = safety.database_file(conn)
    if path is None:
        raise safety.SafetyCopyError("the database is not a file")
    version = conn.execute("PRAGMA user_version").fetchone()[0]
    safety.safety_copy(
        path, version, purpose="deleting old meetings", prefix=safety.RETENTION_PREFIX,
        keep=safety.RETENTION_KEEP,
    )


class Scheduler:
    """Runs once FIRST_RUN_AFTER_S after the start, then once a day by the wall clock."""

    def __init__(
        self,
        run_once: Callable[[], object],
        stop: threading.Event | None,
        *,
        now: Callable[[], datetime] = _now,
        wait: Callable[[float], bool] | None = None,
        first_after_s: float | None = None,
        check_every_s: float | None = None,
    ) -> None:
        self._run_once = run_once
        self._now = now
        self._wait = wait or stop.wait
        self._first_after_s = FIRST_RUN_AFTER_S if first_after_s is None else first_after_s
        self._check_every_s = CHECK_EVERY_S if check_every_s is None else check_every_s

    def loop(self) -> None:
        """Until the wait says stop (returns True). A run skipped for a recording is tried again at the
        next look at the clock, not a day later."""
        if self._wait(self._first_after_s):
            return
        while True:
            started = self._now()
            result = None
            try:
                result = self._run_once()
            except AlreadyRunning:
                result = "busy"
            except Exception as exc:
                # One bad run must not end the daily runs; the next one tries again.
                log.warning("retention run failed: %s", type(exc).__name__)
            skipped = result == "busy" or (
                isinstance(result, RetentionRun) and result.outcome == "skipped_recording"
            )
            next_at = started if skipped else started + RUN_EVERY
            while True:
                if self._wait(self._check_every_s):
                    return
                if self._now() >= next_at:
                    break
