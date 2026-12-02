"""All SQL lives here. Functions take a connection and return plain dataclasses."""
import sqlite3
from datetime import UTC, datetime

from meetingnotes.core.prompts import DEFAULT_TEMPLATES
from meetingnotes.models import ME_LABEL, STEPS, Job, Meeting, Segment, Summary


def now_iso() -> str:
    return datetime.now(UTC).isoformat(timespec="seconds")


def _meeting(row: sqlite3.Row) -> Meeting:
    data = dict(row)
    data["label_speakers"] = bool(data["label_speakers"])
    return Meeting(**data)


_JOB_COLUMNS = ("id", "meeting_id", "step", "state", "progress", "error", "attempts")


def _job(row: sqlite3.Row) -> Job:
    return Job(**{k: row[k] for k in _JOB_COLUMNS})


# Meetings


def create_meeting(
    conn: sqlite3.Connection,
    *,
    title: str,
    space: str,
    engine: str,
    label_speakers: bool = False,
    started_at: str | None = None,
    audio_dir: str | None = None,
) -> Meeting:
    cur = conn.execute(
        "INSERT INTO meetings (title, started_at, space, status, engine, label_speakers, audio_dir)"
        " VALUES (?, ?, ?, 'recording', ?, ?, ?)",
        (title, started_at or now_iso(), space, engine, int(label_speakers), audio_dir),
    )
    return get_meeting(conn, cur.lastrowid)


def get_meeting(conn: sqlite3.Connection, meeting_id: int) -> Meeting:
    row = conn.execute("SELECT * FROM meetings WHERE id = ?", (meeting_id,)).fetchone()
    if row is None:
        raise KeyError(f"meeting {meeting_id}")
    return _meeting(row)


def list_meetings(conn: sqlite3.Connection, *, space: str | None = None) -> list[Meeting]:
    sql, args = "SELECT * FROM meetings", ()
    if space:
        sql, args = sql + " WHERE space = ?", (space,)
    return [_meeting(r) for r in conn.execute(sql + " ORDER BY started_at DESC, id DESC", args)]


_MEETING_FIELDS = {
    "title",
    "started_at",
    "ended_at",
    "language",
    "status",
    "engine",
    "label_speakers",
    "audio_dir",
    "audio_delete_after",
    "audio_deleted_at",
    "duration_ms",
}


def update_meeting(conn: sqlite3.Connection, meeting_id: int, **fields) -> Meeting:
    unknown = set(fields) - _MEETING_FIELDS
    if unknown:
        raise ValueError(f"cannot update {sorted(unknown)}")
    if fields:
        sets = ", ".join(f"{k} = ?" for k in fields)
        conn.execute(f"UPDATE meetings SET {sets} WHERE id = ?", (*fields.values(), meeting_id))
    return get_meeting(conn, meeting_id)


def delete_meeting(conn: sqlite3.Connection, meeting_id: int) -> None:
    conn.execute("DELETE FROM meetings WHERE id = ?", (meeting_id,))


def meetings_recording(conn: sqlite3.Connection) -> list[Meeting]:
    rows = conn.execute("SELECT * FROM meetings WHERE status = 'recording' ORDER BY id")
    return [_meeting(r) for r in rows]


def any_meeting_recording(conn: sqlite3.Connection) -> bool:
    return conn.execute("SELECT 1 FROM meetings WHERE status = 'recording' LIMIT 1").fetchone() is not None


def meetings_with_audio_due(conn: sqlite3.Connection, now: str | None = None) -> list[Meeting]:
    rows = conn.execute(
        "SELECT * FROM meetings WHERE audio_deleted_at IS NULL AND audio_delete_after IS NOT NULL"
        " AND audio_delete_after <= ?",
        (now or now_iso(),),
    )
    return [_meeting(r) for r in rows]


# Transcript


def replace_segments(
    conn: sqlite3.Connection, meeting_id: int, segments: list[Segment], *, track: str | None = None
) -> None:
    """Replace the meeting's segments (or one track's), creating speakers for new labels."""
    conn.execute("BEGIN")
    try:
        if track:
            conn.execute("DELETE FROM segments WHERE meeting_id = ? AND track = ?", (meeting_id, track))
        else:
            conn.execute("DELETE FROM segments WHERE meeting_id = ?", (meeting_id,))
        speaker_ids = {
            r["label"]: r["id"]
            for r in conn.execute("SELECT id, label FROM speakers WHERE meeting_id = ?", (meeting_id,))
        }
        for s in segments:
            if s.speaker and s.speaker not in speaker_ids:
                cur = conn.execute(
                    "INSERT INTO speakers (meeting_id, label, is_me) VALUES (?, ?, ?)",
                    (meeting_id, s.speaker, int(s.speaker == ME_LABEL)),
                )
                speaker_ids[s.speaker] = cur.lastrowid
            conn.execute(
                "INSERT INTO segments (meeting_id, speaker_id, start_ms, end_ms, text, track)"
                " VALUES (?, ?, ?, ?, ?, ?)",
                (meeting_id, speaker_ids.get(s.speaker), s.start_ms, s.end_ms, s.text, s.track),
            )
        conn.execute("COMMIT")
    except Exception:
        conn.execute("ROLLBACK")
        raise


def get_segments(
    conn: sqlite3.Connection, meeting_id: int, *, track: str | None = None, raw_labels: bool = False
) -> list[Segment]:
    """Segments in time order. speaker is the display name when renamed, unless raw_labels is set."""
    speaker = "p.label" if raw_labels else "COALESCE(p.display_name, p.label)"
    sql = (
        f"SELECT s.start_ms, s.end_ms, s.text, s.track, {speaker} AS speaker"
        " FROM segments s LEFT JOIN speakers p ON p.id = s.speaker_id WHERE s.meeting_id = ?"
    )
    args: tuple = (meeting_id,)
    if track:
        sql, args = sql + " AND s.track = ?", (meeting_id, track)
    return [Segment(**dict(r)) for r in conn.execute(sql + " ORDER BY s.start_ms, s.id", args)]


# Notes, words, templates, summaries


def get_note(conn: sqlite3.Connection, meeting_id: int) -> str:
    row = conn.execute("SELECT body_markdown FROM notes WHERE meeting_id = ?", (meeting_id,)).fetchone()
    return row[0] if row else ""


def save_note(conn: sqlite3.Connection, meeting_id: int, body_markdown: str) -> None:
    conn.execute(
        "INSERT INTO notes (meeting_id, body_markdown, updated_at) VALUES (?, ?, ?)"
        " ON CONFLICT (meeting_id) DO UPDATE SET body_markdown = excluded.body_markdown,"
        " updated_at = excluded.updated_at",
        (meeting_id, body_markdown, now_iso()),
    )


def get_words(conn: sqlite3.Connection) -> list[str]:
    return [r[0] for r in conn.execute("SELECT word FROM words ORDER BY word")]


def set_words(conn: sqlite3.Connection, words: list[str]) -> None:
    conn.execute("DELETE FROM words")
    conn.executemany(
        "INSERT OR IGNORE INTO words (word) VALUES (?)", [(w.strip(),) for w in words if w.strip()]
    )


def get_template(conn: sqlite3.Connection, kind: str) -> tuple[int, str]:
    """The first template of a kind, as (id, prompt). Seeds the defaults on first use."""
    conn.executemany(
        "INSERT OR IGNORE INTO templates (name, kind, prompt) VALUES (?, ?, ?)", DEFAULT_TEMPLATES
    )
    row = conn.execute(
        "SELECT id, prompt FROM templates WHERE kind = ? ORDER BY id LIMIT 1", (kind,)
    ).fetchone()
    return row["id"], row["prompt"]


def add_summary(
    conn: sqlite3.Connection,
    meeting_id: int,
    *,
    engine: str,
    model: str,
    template_id: int | None,
    body_markdown: str,
    job_id: int | None = None,
) -> Summary:
    cur = conn.execute(
        "INSERT INTO summaries (meeting_id, engine, model, template_id, job_id, body_markdown, created_at)"
        " VALUES (?, ?, ?, ?, ?, ?, ?)",
        (meeting_id, engine, model, template_id, job_id, body_markdown, now_iso()),
    )
    row = conn.execute("SELECT * FROM summaries WHERE id = ?", (cur.lastrowid,)).fetchone()
    return Summary(**dict(row))


def latest_summary(conn: sqlite3.Connection, meeting_id: int) -> Summary | None:
    row = conn.execute(
        "SELECT * FROM summaries WHERE meeting_id = ? ORDER BY id DESC LIMIT 1", (meeting_id,)
    ).fetchone()
    return Summary(**dict(row)) if row else None


def job_has_summary(conn: sqlite3.Connection, job_id: int) -> bool:
    return conn.execute("SELECT 1 FROM summaries WHERE job_id = ? LIMIT 1", (job_id,)).fetchone() is not None


# Jobs


def enqueue_job(conn: sqlite3.Connection, meeting_id: int, *, step: str = STEPS[0]) -> Job:
    cur = conn.execute(
        "INSERT INTO jobs (meeting_id, step, state, created_at) VALUES (?, ?, 'queued', ?)",
        (meeting_id, step, now_iso()),
    )
    return get_job(conn, cur.lastrowid)


def get_job(conn: sqlite3.Connection, job_id: int) -> Job:
    row = conn.execute("SELECT * FROM jobs WHERE id = ?", (job_id,)).fetchone()
    if row is None:
        raise KeyError(f"job {job_id}")
    return _job(row)


def latest_job(conn: sqlite3.Connection, meeting_id: int) -> Job | None:
    row = conn.execute(
        "SELECT * FROM jobs WHERE meeting_id = ? ORDER BY id DESC LIMIT 1", (meeting_id,)
    ).fetchone()
    return _job(row) if row else None


def next_job(conn: sqlite3.Connection) -> Job | None:
    """The oldest unfinished job. A job left 'running' by a crash is picked up again at its step."""
    row = conn.execute(
        "SELECT * FROM jobs WHERE state IN ('running', 'queued')"
        " ORDER BY state = 'running' DESC, id LIMIT 1"
    ).fetchone()
    return _job(row) if row else None


def update_job(conn: sqlite3.Connection, job_id: int, **fields) -> Job:
    unknown = set(fields) - {"step", "state", "progress", "error", "attempts"}
    if unknown:
        raise ValueError(f"cannot update {sorted(unknown)}")
    sets = ", ".join(f"{k} = ?" for k in fields)
    conn.execute(f"UPDATE jobs SET {sets} WHERE id = ?", (*fields.values(), job_id))
    return get_job(conn, job_id)


def start_job_attempt(conn: sqlite3.Connection, job_id: int) -> Job:
    conn.execute(
        "UPDATE jobs SET state = 'running', error = NULL, attempts = attempts + 1 WHERE id = ?", (job_id,)
    )
    return get_job(conn, job_id)


def record_step_run(
    conn: sqlite3.Connection, job_id: int, step: str, started_at: str, seconds: float
) -> None:
    conn.execute(
        "INSERT INTO job_step_runs (job_id, step, started_at, seconds) VALUES (?, ?, ?, ?)",
        (job_id, step, started_at, seconds),
    )


def step_timings(conn: sqlite3.Connection, meeting_id: int) -> list[tuple[str, float]]:
    rows = conn.execute(
        "SELECT r.step, r.seconds FROM job_step_runs r JOIN jobs j ON j.id = r.job_id"
        " WHERE j.meeting_id = ? ORDER BY r.id",
        (meeting_id,),
    )
    return [(r["step"], r["seconds"]) for r in rows]
