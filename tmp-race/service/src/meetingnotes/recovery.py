"""Finish meetings left in status 'recording' by a process that died while recording."""
import logging
import sqlite3
from collections.abc import Callable
from datetime import UTC, datetime
from pathlib import Path

from meetingnotes import store
from meetingnotes.config import Settings
from meetingnotes.locks import FileLock
from meetingnotes.models import Meeting
from meetingnotes.pipeline import DAMAGED_SUFFIX, TRACK_FILES, destination_now, iso
from meetingnotes.recorder.core import TARGET_RATE
from meetingnotes.recorder.repair import DamagedTrackError, repair_wav

log = logging.getLogger(__name__)


def recover_recordings(
    conn: sqlite3.Connection,
    lock: FileLock,
    audio_dir_for: Callable[[int], Path],
    settings: Settings | None = None,
) -> list[int]:
    """Queue each meeting left 'recording', or fail it when it has no usable audio. Returns their ids.

    lock is the recorder lock: while another process holds it, its recording is live and nothing is
    touched. Only the track files in audio_dir_for(meeting id) are ever changed.
    """
    if not lock.acquire():
        return []
    try:
        meetings = store.meetings_recording(conn)
        for meeting in meetings:
            _recover(conn, meeting, audio_dir_for(meeting.id), settings)
        return [m.id for m in meetings]
    finally:
        lock.release()


def _recover(
    conn: sqlite3.Connection, meeting: Meeting, expected_dir: Path, settings: Settings | None = None
) -> None:
    frames, blocked, last_write = _repair_tracks(meeting, expected_dir)
    ended_at = iso(last_write) if last_write else store.now_iso()
    duration_ms = max(frames, default=0) * 1000 // TARGET_RATE
    if blocked or not any(frames):
        store.update_meeting(conn, meeting.id, status="failed", ended_at=ended_at, duration_ms=duration_ms)
        log.warning("meeting %d was left recording and has no usable audio: failed", meeting.id)
        return
    destination = destination_now(settings, meeting.engine) if settings else None
    # Together: a meeting queued without its job would wait forever.
    with store.transaction(conn):
        store.update_meeting(conn, meeting.id, status="queued", ended_at=ended_at, duration_ms=duration_ms)
        job = store.enqueue_job(conn, meeting.id, destination=destination)
    log.info("meeting %d was left recording: %d ms recovered, job %d queued", meeting.id, duration_ms, job.id)


def _repair_tracks(meeting: Meeting, expected_dir: Path) -> tuple[list[int], bool, datetime | None]:
    """(frames per usable track, whether a track is in the way, time of the last write). A damaged track
    is set aside when the other one holds sound, so it does not cost that one."""
    if not meeting.audio_dir or Path(meeting.audio_dir).resolve() != expected_dir.resolve():
        return [], False, None
    frames: list[int] = []
    unreadable = False
    damaged: list[Path] = []
    last_write: datetime | None = None
    for name in TRACK_FILES.values():
        path = expected_dir / name
        if not path.is_file():
            continue
        written = datetime.fromtimestamp(path.stat().st_mtime, UTC)
        last_write = max(last_write, written) if last_write else written
        try:
            count = repair_wav(path)
        except DamagedTrackError as exc:
            log.warning("meeting %d %s not repaired: %s", meeting.id, name, type(exc).__name__)
            damaged.append(path)
            continue
        except OSError as exc:
            log.warning("meeting %d %s not read: %s", meeting.id, name, type(exc).__name__)
            unreadable = True
            continue
        if count == 0:
            path.unlink()
        frames.append(count)
    if any(frames) and not unreadable:
        for path in damaged:
            try:
                path.replace(path.with_name(path.name + DAMAGED_SUFFIX))
            except OSError as exc:
                log.warning("meeting %d %s not set aside: %s", meeting.id, path.name, type(exc).__name__)
                unreadable = True
    return frames, unreadable, last_write
