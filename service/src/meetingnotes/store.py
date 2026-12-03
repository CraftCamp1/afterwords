"""All SQL lives here. Functions take a connection and return plain dataclasses."""
import hashlib
import json
import sqlite3
from datetime import UTC, datetime

from meetingnotes.core import compare
from meetingnotes.core.prompts import DEFAULT_TEMPLATES
from meetingnotes.models import (
    ENGINE_NAMES,
    ME_LABEL,
    OTHERS_LABEL,
    STEPS,
    Comparison,
    ExportRecord,
    Job,
    Meeting,
    OtherNote,
    SearchHit,
    SearchPage,
    Segment,
    Speaker,
    Summary,
    Tag,
    Template,
)


def now_iso() -> str:
    return datetime.now(UTC).isoformat(timespec="seconds")


def _meeting(row: sqlite3.Row) -> Meeting:
    data = dict(row)
    data["label_speakers"] = bool(data["label_speakers"])
    data["recorded"] = bool(data["recorded"])
    return Meeting(**data)


_JOB_COLUMNS = (
    "id", "meeting_id", "step", "state", "progress", "error", "attempts", "engine", "kind", "with_summary",
)


def _check_engine(engine: str | None) -> None:
    if engine is not None and engine not in ENGINE_NAMES:
        raise ValueError(f"unknown summary engine {engine[:40]!r}; valid names: {', '.join(ENGINE_NAMES)}")


def _job(row: sqlite3.Row) -> Job:
    data = {k: row[k] for k in _JOB_COLUMNS}
    data["with_summary"] = bool(data["with_summary"])
    return Job(**data)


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
    _check_engine(engine)
    cur = conn.execute(
        "INSERT INTO meetings (title, started_at, space, status, engine, label_speakers, audio_dir)"
        " VALUES (?, ?, ?, 'recording', ?, ?, ?)",
        (title, started_at or now_iso(), space, engine, int(label_speakers), audio_dir),
    )
    return get_meeting(conn, cur.lastrowid)


def create_notes_meeting(
    conn: sqlite3.Connection, *, title: str, space: str, engine: str, started_at: str | None = None
) -> Meeting:
    """A meeting without a recording: done from the start, with no audio and no job."""
    _check_engine(engine)
    cur = conn.execute(
        "INSERT INTO meetings (title, started_at, space, status, engine, recorded)"
        " VALUES (?, ?, ?, 'done', ?, 0)",
        (title, started_at or now_iso(), space, engine),
    )
    return get_meeting(conn, cur.lastrowid)


def get_meeting(conn: sqlite3.Connection, meeting_id: int) -> Meeting:
    row = conn.execute("SELECT * FROM meetings WHERE id = ?", (meeting_id,)).fetchone()
    if row is None:
        raise KeyError(f"meeting {meeting_id}")
    return _meeting(row)


def list_meetings(
    conn: sqlite3.Connection,
    *,
    space: str | None = None,
    tag_id: int | None = None,
    status: str | None = None,
    started_from: str | None = None,
    started_before: str | None = None,
) -> list[Meeting]:
    """Newest first. started_from is inclusive, started_before exclusive; both in now_iso's format."""
    where, args = _meeting_filters(space, tag_id, status, started_from, started_before)
    sql = "SELECT * FROM meetings" + (" WHERE " + " AND ".join(where) if where else "")
    return [_meeting(r) for r in conn.execute(sql + " ORDER BY started_at DESC, id DESC", args)]


def _meeting_filters(
    space: str | None,
    tag_id: int | None,
    status: str | None,
    started_from: str | None,
    started_before: str | None,
    table: str = "meetings",
) -> tuple[list[str], list]:
    where: list[str] = []
    args: list = []
    if space:
        where.append(f"{table}.space = ?")
        args.append(space)
    if status:
        where.append(f"{table}.status = ?")
        args.append(status)
    if tag_id is not None:
        where.append(f"{table}.id IN (SELECT meeting_id FROM meeting_tags WHERE tag_id = ?)")
        args.append(tag_id)
    if started_from:
        where.append(f"{table}.started_at >= ?")
        args.append(started_from)
    if started_before:
        where.append(f"{table}.started_at < ?")
        args.append(started_before)
    return where, args


_MEETING_FIELDS = {
    "title",
    "started_at",
    "space",
    "ended_at",
    "language",
    "status",
    "engine",
    "label_speakers",
    "audio_dir",
    "audio_delete_after",
    "audio_deleted_at",
    "duration_ms",
    "labels_state",
    "labels_reason",
}


# The same rule as api.labels_editable, in SQL: until the latest job is running its label step.
_LABELS_EDITABLE = """
    status = 'recording'
    OR (status != 'done' AND NOT EXISTS (SELECT 1 FROM jobs WHERE meeting_id = meetings.id))
    OR EXISTS (
        SELECT 1 FROM jobs j
        WHERE j.id = (SELECT MAX(id) FROM jobs WHERE meeting_id = meetings.id)
          AND j.kind = 'process' AND j.state != 'done'
          AND (j.step = 'transcribe' OR (j.step = 'label' AND j.state != 'running'))
    )
"""


def set_label_speakers(conn: sqlite3.Connection, meeting_id: int, on: bool) -> bool:
    """Set the switch only while it still decides, in one statement, so the worker cannot pass the
    label step between the check and the write. False when it was too late."""
    cursor = conn.execute(
        f"UPDATE meetings SET label_speakers = ? WHERE id = ? AND ({_LABELS_EDITABLE})",
        (int(on), meeting_id),
    )
    return cursor.rowcount == 1


def update_meeting(conn: sqlite3.Connection, meeting_id: int, **fields) -> Meeting:
    unknown = set(fields) - _MEETING_FIELDS
    if unknown:
        raise ValueError(f"cannot update {sorted(unknown)}")
    if "engine" in fields:
        _check_engine(fields["engine"])
    if fields:
        sets = ", ".join(f"{k} = ?" for k in fields)
        conn.execute(f"UPDATE meetings SET {sets} WHERE id = ?", (*fields.values(), meeting_id))
    return get_meeting(conn, meeting_id)


def delete_meeting(conn: sqlite3.Connection, meeting_id: int) -> None:
    # The cascade removes segments, summaries and the note, and their triggers the search rows.
    conn.execute("DELETE FROM meetings WHERE id = ?", (meeting_id,))


def revision(conn: sqlite3.Connection) -> int:
    return conn.execute("SELECT value FROM revision WHERE id = 1").fetchone()[0]


def meeting_ids(conn: sqlite3.Connection) -> set[int]:
    return {r[0] for r in conn.execute("SELECT id FROM meetings")}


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
        f"SELECT s.id, s.start_ms, s.end_ms, s.text, s.track, {speaker} AS speaker"
        " FROM segments s LEFT JOIN speakers p ON p.id = s.speaker_id WHERE s.meeting_id = ?"
    )
    args: tuple = (meeting_id,)
    if track:
        sql, args = sql + " AND s.track = ?", (meeting_id, track)
    return [Segment(**dict(r)) for r in conn.execute(sql + " ORDER BY s.start_ms, s.id", args)]


def list_speakers(conn: sqlite3.Connection, meeting_id: int) -> list[Speaker]:
    rows = conn.execute(
        "SELECT label, display_name, is_me FROM speakers WHERE meeting_id = ? ORDER BY is_me DESC, label",
        (meeting_id,),
    )
    return [Speaker(r["label"], r["display_name"], bool(r["is_me"])) for r in rows]


def rename_speaker(
    conn: sqlite3.Connection, meeting_id: int, label: str, display_name: str | None
) -> Speaker:
    cur = conn.execute(
        "UPDATE speakers SET display_name = ? WHERE meeting_id = ? AND label = ?",
        (display_name, meeting_id, label),
    )
    if cur.rowcount == 0:
        raise KeyError(f"speaker {label!r}")
    return next(s for s in list_speakers(conn, meeting_id) if s.label == label)


def set_segment_speakers(conn: sqlite3.Connection, meeting_id: int, labels: dict[int, str]) -> None:
    """Give segments (by id) a speaker label in place, creating speakers for new labels. Speakers no
    segment uses any more are removed, except the user's own. Text and ids stay, so the search index
    and links to lines are untouched."""
    conn.execute("BEGIN")
    try:
        speaker_ids = {
            r["label"]: r["id"]
            for r in conn.execute("SELECT id, label FROM speakers WHERE meeting_id = ?", (meeting_id,))
        }
        for segment_id, label in labels.items():
            if label not in speaker_ids:
                cur = conn.execute(
                    "INSERT INTO speakers (meeting_id, label, is_me) VALUES (?, ?, ?)",
                    (meeting_id, label, int(label == ME_LABEL)),
                )
                speaker_ids[label] = cur.lastrowid
            conn.execute(
                "UPDATE segments SET speaker_id = ? WHERE id = ? AND meeting_id = ?",
                (speaker_ids[label], segment_id, meeting_id),
            )
        _delete_unused_speakers(conn, meeting_id)
        conn.execute("COMMIT")
    except Exception:
        conn.execute("ROLLBACK")
        raise


def clear_speaker_labels(conn: sqlite3.Connection, meeting_id: int, track: str = "system") -> int:
    """Put the track's lines back under "others" and remove the speakers that leaves unused. Returns
    the number of lines changed."""
    segment_ids = [
        r[0]
        for r in conn.execute(
            "SELECT s.id FROM segments s LEFT JOIN speakers p ON p.id = s.speaker_id"
            " WHERE s.meeting_id = ? AND s.track = ? AND (p.label IS NULL OR p.label != ?)",
            (meeting_id, track, OTHERS_LABEL),
        )
    ]
    set_segment_speakers(conn, meeting_id, dict.fromkeys(segment_ids, OTHERS_LABEL))
    return len(segment_ids)


def _delete_unused_speakers(conn: sqlite3.Connection, meeting_id: int) -> None:
    conn.execute(
        "DELETE FROM speakers WHERE meeting_id = ? AND is_me = 0 AND id NOT IN"
        " (SELECT speaker_id FROM segments WHERE meeting_id = ? AND speaker_id IS NOT NULL)",
        (meeting_id, meeting_id),
    )


def has_transcript(conn: sqlite3.Connection, meeting_id: int) -> bool:
    """True when any segment holds text; the summarize step skips a meeting without."""
    rows = conn.execute("SELECT text FROM segments WHERE meeting_id = ?", (meeting_id,))
    return any(r[0].strip() for r in rows)


# Tags


def _tag(row: sqlite3.Row) -> Tag:
    return Tag(row["id"], row["name"], row["color"], row["meeting_count"])


_TAG_SELECT = (
    "SELECT t.id, t.name, t.color, (SELECT COUNT(*) FROM meeting_tags m WHERE m.tag_id = t.id)"
    " AS meeting_count FROM tags t"
)


def create_tag(conn: sqlite3.Connection, name: str, color: str | None = None) -> Tag:
    """Raises sqlite3.IntegrityError when the name exists already, in any letter case."""
    cur = conn.execute("INSERT INTO tags (name, color) VALUES (?, ?)", (name, color))
    return get_tag(conn, cur.lastrowid)


def get_tag(conn: sqlite3.Connection, tag_id: int) -> Tag:
    row = conn.execute(_TAG_SELECT + " WHERE t.id = ?", (tag_id,)).fetchone()
    if row is None:
        raise KeyError(f"tag {tag_id}")
    return _tag(row)


def list_tags(conn: sqlite3.Connection) -> list[Tag]:
    return [_tag(r) for r in conn.execute(_TAG_SELECT + " ORDER BY t.name COLLATE NOCASE, t.id")]


def update_tag(conn: sqlite3.Connection, tag_id: int, **fields) -> Tag:
    unknown = set(fields) - {"name", "color"}
    if unknown:
        raise ValueError(f"cannot update {sorted(unknown)}")
    get_tag(conn, tag_id)
    if fields:
        sets = ", ".join(f"{k} = ?" for k in fields)
        conn.execute(f"UPDATE tags SET {sets} WHERE id = ?", (*fields.values(), tag_id))
    return get_tag(conn, tag_id)


def delete_tag(conn: sqlite3.Connection, tag_id: int) -> bool:
    return conn.execute("DELETE FROM tags WHERE id = ?", (tag_id,)).rowcount > 0


def add_meeting_tag(conn: sqlite3.Connection, meeting_id: int, tag_id: int) -> None:
    conn.execute(
        "INSERT OR IGNORE INTO meeting_tags (meeting_id, tag_id) VALUES (?, ?)", (meeting_id, tag_id)
    )


def remove_meeting_tag(conn: sqlite3.Connection, meeting_id: int, tag_id: int) -> None:
    conn.execute("DELETE FROM meeting_tags WHERE meeting_id = ? AND tag_id = ?", (meeting_id, tag_id))


def tags_by_meeting(conn: sqlite3.Connection, meeting_ids: list[int]) -> dict[int, list[Tag]]:
    found: dict[int, list[Tag]] = {i: [] for i in meeting_ids}
    if not meeting_ids:
        return found
    # json_each takes any number of ids, so a long list needs no placeholder string.
    rows = conn.execute(
        "SELECT m.meeting_id, t.id, t.name, t.color,"
        " (SELECT COUNT(*) FROM meeting_tags c WHERE c.tag_id = t.id) AS meeting_count"
        " FROM meeting_tags m JOIN tags t ON t.id = m.tag_id"
        " WHERE m.meeting_id IN (SELECT value FROM json_each(?)) ORDER BY t.name COLLATE NOCASE, t.id",
        (json.dumps(meeting_ids),),
    )
    for r in rows:
        found[r["meeting_id"]].append(_tag(r))
    return found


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


def seed_templates(conn: sqlite3.Connection) -> None:
    conn.executemany(
        "INSERT OR IGNORE INTO templates (name, kind, prompt) VALUES (?, ?, ?)", DEFAULT_TEMPLATES
    )


def get_template(conn: sqlite3.Connection, kind: str) -> tuple[int, str]:
    """The first template of a kind, as (id, prompt). Seeds the defaults on first use."""
    seed_templates(conn)
    row = conn.execute(
        "SELECT id, prompt FROM templates WHERE kind = ? ORDER BY id LIMIT 1", (kind,)
    ).fetchone()
    return row["id"], row["prompt"]


def list_templates(conn: sqlite3.Connection) -> list[Template]:
    rows = conn.execute("SELECT id, name, kind, prompt FROM templates ORDER BY id")
    return [Template(**dict(r)) for r in rows]


def get_template_by_id(conn: sqlite3.Connection, template_id: int) -> Template:
    row = conn.execute("SELECT id, name, kind, prompt FROM templates WHERE id = ?", (template_id,)).fetchone()
    if row is None:
        raise KeyError(f"template {template_id}")
    return Template(**dict(row))


def set_template_prompt(conn: sqlite3.Connection, template_id: int, prompt: str) -> Template:
    if conn.execute("UPDATE templates SET prompt = ? WHERE id = ?", (prompt, template_id)).rowcount == 0:
        raise KeyError(f"template {template_id}")
    return get_template_by_id(conn, template_id)


def default_prompt(name: str) -> str | None:
    return next((prompt for n, _, prompt in DEFAULT_TEMPLATES if n == name), None)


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


def list_summaries(conn: sqlite3.Connection, meeting_id: int) -> list[Summary]:
    rows = conn.execute("SELECT * FROM summaries WHERE meeting_id = ? ORDER BY id DESC", (meeting_id,))
    return [Summary(**dict(r)) for r in rows]


def get_summary(conn: sqlite3.Connection, meeting_id: int, summary_id: int) -> Summary:
    row = conn.execute(
        "SELECT * FROM summaries WHERE id = ? AND meeting_id = ?", (summary_id, meeting_id)
    ).fetchone()
    if row is None:
        raise KeyError(f"summary {summary_id}")
    return Summary(**dict(row))


def job_has_summary(conn: sqlite3.Connection, job_id: int) -> bool:
    return conn.execute("SELECT 1 FROM summaries WHERE job_id = ? LIMIT 1", (job_id,)).fetchone() is not None


# Notes from other people


def list_other_notes(conn: sqlite3.Connection, meeting_id: int) -> list[OtherNote]:
    """Oldest first, the order they were added in."""
    rows = conn.execute("SELECT * FROM other_notes WHERE meeting_id = ? ORDER BY id", (meeting_id,))
    return [OtherNote(**dict(r)) for r in rows]


def count_other_notes(conn: sqlite3.Connection, meeting_id: int) -> int:
    return conn.execute("SELECT COUNT(*) FROM other_notes WHERE meeting_id = ?", (meeting_id,)).fetchone()[0]


def get_other_note(conn: sqlite3.Connection, meeting_id: int, note_id: int) -> OtherNote:
    row = conn.execute(
        "SELECT * FROM other_notes WHERE id = ? AND meeting_id = ?", (note_id, meeting_id)
    ).fetchone()
    if row is None:
        raise KeyError(f"note {note_id}")
    return OtherNote(**dict(row))


def add_other_note(conn: sqlite3.Connection, meeting_id: int, author: str, body_markdown: str) -> OtherNote:
    now = now_iso()
    cur = conn.execute(
        "INSERT INTO other_notes (meeting_id, author, body_markdown, created_at, updated_at)"
        " VALUES (?, ?, ?, ?, ?)",
        (meeting_id, author, body_markdown, now, now),
    )
    return get_other_note(conn, meeting_id, cur.lastrowid)


def update_other_note(conn: sqlite3.Connection, meeting_id: int, note_id: int, **fields) -> OtherNote:
    unknown = set(fields) - {"author", "body_markdown"}
    if unknown:
        raise ValueError(f"cannot update {sorted(unknown)}")
    get_other_note(conn, meeting_id, note_id)
    if fields:
        sets = ", ".join(f"{k} = ?" for k in fields)
        conn.execute(
            f"UPDATE other_notes SET {sets}, updated_at = ? WHERE id = ? AND meeting_id = ?",
            (*fields.values(), now_iso(), note_id, meeting_id),
        )
    return get_other_note(conn, meeting_id, note_id)


def delete_other_note(conn: sqlite3.Connection, meeting_id: int, note_id: int) -> bool:
    cur = conn.execute("DELETE FROM other_notes WHERE id = ? AND meeting_id = ?", (note_id, meeting_id))
    return cur.rowcount > 0


# Comparisons


def add_comparison(
    conn: sqlite3.Connection,
    meeting_id: int,
    *,
    engine: str,
    model: str,
    template_id: int | None,
    result_json: str,
    draft_markdown: str,
    job_id: int | None = None,
    notes_hash: str | None = None,
) -> Comparison:
    cur = conn.execute(
        "INSERT INTO comparisons (meeting_id, job_id, engine, model, template_id, result_json,"
        " generated_markdown, body_markdown, created_at, notes_hash) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        (
            meeting_id, job_id, engine, model, template_id, result_json, draft_markdown, draft_markdown,
            now_iso(), notes_hash,
        ),
    )
    return get_comparison(conn, meeting_id, cur.lastrowid)


def get_comparison(conn: sqlite3.Connection, meeting_id: int, comparison_id: int) -> Comparison:
    row = conn.execute(
        "SELECT * FROM comparisons WHERE id = ? AND meeting_id = ?", (comparison_id, meeting_id)
    ).fetchone()
    if row is None:
        raise KeyError(f"comparison {comparison_id}")
    return Comparison(**dict(row))


def latest_comparison(conn: sqlite3.Connection, meeting_id: int) -> Comparison | None:
    row = conn.execute(
        "SELECT * FROM comparisons WHERE meeting_id = ? ORDER BY id DESC LIMIT 1", (meeting_id,)
    ).fetchone()
    return Comparison(**dict(row)) if row else None


def list_comparisons(conn: sqlite3.Connection, meeting_id: int) -> list[Comparison]:
    rows = conn.execute("SELECT * FROM comparisons WHERE meeting_id = ? ORDER BY id DESC", (meeting_id,))
    return [Comparison(**dict(r)) for r in rows]


def save_combined_draft(
    conn: sqlite3.Connection, meeting_id: int, comparison_id: int, body_markdown: str
) -> Comparison:
    cur = conn.execute(
        "UPDATE comparisons SET body_markdown = ?, edited_at = ? WHERE id = ? AND meeting_id = ?",
        (body_markdown, now_iso(), comparison_id, meeting_id),
    )
    if cur.rowcount == 0:
        raise KeyError(f"comparison {comparison_id}")
    return get_comparison(conn, meeting_id, comparison_id)


def notes_fingerprint(conn: sqlite3.Connection, meeting_id: int) -> str:
    others = [(n.id, n.author, n.body_markdown) for n in list_other_notes(conn, meeting_id)]
    return compare.notes_fingerprint(get_note(conn, meeting_id), others)


def draft_hash(comparison: Comparison) -> str:
    return hashlib.sha256(comparison.body_markdown.encode("utf-8")).hexdigest()


def compare_base(conn: sqlite3.Connection, job_id: int) -> tuple[int | None, str | None]:
    row = conn.execute(
        "SELECT compare_base_id, compare_base_draft FROM jobs WHERE id = ?", (job_id,)
    ).fetchone()
    return (row[0], row[1]) if row else (None, None)


def job_has_comparison(conn: sqlite3.Connection, job_id: int) -> bool:
    row = conn.execute("SELECT 1 FROM comparisons WHERE job_id = ? LIMIT 1", (job_id,)).fetchone()
    return row is not None


def segments_by_id(conn: sqlite3.Connection, meeting_id: int, segment_ids: list[int]) -> dict[int, Segment]:
    """This meeting's segments among the ids; ids of other meetings or of lines gone since are left out."""
    if not segment_ids:
        return {}
    rows = conn.execute(
        "SELECT s.id, s.start_ms, s.end_ms, s.text, s.track, COALESCE(p.display_name, p.label) AS speaker"
        " FROM segments s LEFT JOIN speakers p ON p.id = s.speaker_id"
        " WHERE s.meeting_id = ? AND s.id IN (SELECT value FROM json_each(?))",
        (meeting_id, json.dumps(segment_ids)),
    )
    return {r["id"]: Segment(**dict(r)) for r in rows}


# Exports


def get_export(conn: sqlite3.Connection, meeting_id: int, target: str, folder: str) -> ExportRecord | None:
    row = conn.execute(
        "SELECT meeting_id, target, folder, rel_path, sha256, exported_at FROM exports"
        " WHERE meeting_id = ? AND target = ? AND folder = ?",
        (meeting_id, target, folder),
    ).fetchone()
    return ExportRecord(**dict(row)) if row else None


def save_export(
    conn: sqlite3.Connection, meeting_id: int, target: str, folder: str, rel_path: str, sha256: str
) -> None:
    conn.execute(
        "INSERT INTO exports (meeting_id, target, folder, rel_path, sha256, exported_at)"
        " VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (meeting_id, target, folder) DO UPDATE SET"
        " rel_path = excluded.rel_path, sha256 = excluded.sha256, exported_at = excluded.exported_at",
        (meeting_id, target, folder, rel_path, sha256, now_iso()),
    )


# Jobs


def enqueue_job(
    conn: sqlite3.Connection,
    meeting_id: int,
    *,
    step: str = STEPS[0],
    engine: str | None = None,
    kind: str = "process",
    with_summary: bool = False,
    compare_base: Comparison | None = None,
) -> Job:
    _check_engine(engine)
    base_id, base_draft = (compare_base.id, draft_hash(compare_base)) if compare_base else (None, None)
    cur = conn.execute(
        "INSERT INTO jobs (meeting_id, step, state, created_at, engine, kind, with_summary,"
        " compare_base_id, compare_base_draft) VALUES (?, ?, 'queued', ?, ?, ?, ?, ?, ?)",
        (meeting_id, step, now_iso(), engine, kind, int(with_summary), base_id, base_draft),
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


def latest_jobs(conn: sqlite3.Connection, meeting_ids: list[int]) -> dict[int, Job]:
    if not meeting_ids:
        return {}
    rows = conn.execute(
        "SELECT * FROM jobs WHERE id IN (SELECT MAX(id) FROM jobs"
        " WHERE meeting_id IN (SELECT value FROM json_each(?)) GROUP BY meeting_id)",
        (json.dumps(meeting_ids),),
    )
    return {r["meeting_id"]: _job(r) for r in rows}


def active_jobs(conn: sqlite3.Connection) -> list[Job]:
    """Queued and running jobs, in the order the worker takes them."""
    rows = conn.execute(
        "SELECT * FROM jobs WHERE state IN ('running', 'queued') ORDER BY state = 'running' DESC, id"
    )
    return [_job(r) for r in rows]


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


# Search


# Each index and the table its text comes from.
SEARCH_INDEXES = {
    "segments_fts": "segments",
    "summaries_fts": "summaries",
    "notes_fts": "notes",
    "other_notes_fts": "other_notes",
    "comparisons_fts": "comparisons",
}

# Only the latest summary and combined draft are searchable; earlier versions stay indexed so a new
# version is one insert.
_SEARCH_HITS = """
WITH hits (meeting_id, source, sort, ref_id, start_ms) AS (
  SELECT n.meeting_id, 'note', 0, n.meeting_id, NULL
    FROM notes_fts JOIN notes n ON n.meeting_id = notes_fts.rowid WHERE notes_fts MATCH ?
  UNION ALL
  SELECT o.meeting_id, 'other_note', 1, o.id, NULL
    FROM other_notes_fts JOIN other_notes o ON o.id = other_notes_fts.rowid WHERE other_notes_fts MATCH ?
  UNION ALL
  SELECT c.meeting_id, 'combined', 2, c.id, NULL
    FROM comparisons_fts JOIN comparisons c ON c.id = comparisons_fts.rowid
   WHERE comparisons_fts MATCH ?
     AND c.id = (SELECT MAX(l.id) FROM comparisons l WHERE l.meeting_id = c.meeting_id)
  UNION ALL
  SELECT s.meeting_id, 'summary', 3, s.id, NULL
    FROM summaries_fts JOIN summaries s ON s.id = summaries_fts.rowid
   WHERE summaries_fts MATCH ?
     AND s.id = (SELECT MAX(l.id) FROM summaries l WHERE l.meeting_id = s.meeting_id)
  UNION ALL
  SELECT g.meeting_id, 'transcript', 4, g.id, g.start_ms
    FROM segments_fts JOIN segments g ON g.id = segments_fts.rowid WHERE segments_fts MATCH ?
)
"""
_HIT_SOURCES = 5


def search(
    conn: sqlite3.Connection,
    match: str,
    *,
    space: str | None = None,
    tag_id: int | None = None,
    status: str | None = None,
    started_from: str | None = None,
    started_before: str | None = None,
    limit: int = 20,
    offset: int = 0,
    hits_per_meeting: int = 5,
) -> SearchPage:
    """Meetings with a hit, newest first, and their first hits: own note, added notes, combined draft,
    summary, then transcript in time order. match is an FTS5 expression; build it with core.search,
    never from user text directly."""
    where, args = _meeting_filters(space, tag_id, status, started_from, started_before, table="m")
    rows = conn.execute(
        _SEARCH_HITS
        + "SELECT m.*, COUNT(*) AS hit_count FROM hits h JOIN meetings m ON m.id = h.meeting_id"
        + (" WHERE " + " AND ".join(where) if where else "")
        + " GROUP BY m.id ORDER BY m.started_at DESC, m.id DESC",
        (*[match] * _HIT_SOURCES, *args),
    ).fetchall()
    page = rows[offset : offset + limit]
    counts = {r["id"]: r["hit_count"] for r in page}
    meetings = [_meeting({k: r[k] for k in r.keys() if k != "hit_count"}) for r in page]
    hits: dict[int, list[SearchHit]] = {m.id: [] for m in meetings}
    if meetings:
        found = conn.execute(
            _SEARCH_HITS
            + """
, ranked AS (
  SELECT h.*, ROW_NUMBER() OVER (
    PARTITION BY h.meeting_id ORDER BY h.sort, h.start_ms, h.ref_id
  ) AS n
  FROM hits h WHERE h.meeting_id IN (SELECT value FROM json_each(?))
)
SELECT r.meeting_id, r.source, r.ref_id, r.start_ms,
       CASE r.source WHEN 'transcript' THEN g.text WHEN 'summary' THEN s.body_markdown
                     WHEN 'other_note' THEN o.body_markdown WHEN 'combined' THEN c.body_markdown
                     ELSE n.body_markdown END AS text,
       COALESCE(p.display_name, p.label) AS speaker,
       o.author AS author
  FROM ranked r
  LEFT JOIN segments g ON r.source = 'transcript' AND g.id = r.ref_id
  LEFT JOIN speakers p ON p.id = g.speaker_id
  LEFT JOIN summaries s ON r.source = 'summary' AND s.id = r.ref_id
  LEFT JOIN notes n ON r.source = 'note' AND n.meeting_id = r.ref_id
  LEFT JOIN other_notes o ON r.source = 'other_note' AND o.id = r.ref_id
  LEFT JOIN comparisons c ON r.source = 'combined' AND c.id = r.ref_id
 WHERE r.n <= ?
 ORDER BY r.meeting_id, r.n
""",
            (*[match] * _HIT_SOURCES, json.dumps(list(hits)), hits_per_meeting),
        )
        for r in found:
            hits[r["meeting_id"]].append(SearchHit(**dict(r)))
    return SearchPage(
        total=len(rows),
        meetings=[(m, counts[m.id], hits[m.id]) for m in meetings],
    )


def check_search_index(conn: sqlite3.Connection) -> list[str]:
    """The search indexes that do not match their source tables; empty when all are in step."""
    broken: list[str] = []
    for name in SEARCH_INDEXES:
        try:
            # rank 1 compares the index with the source table, not only with itself.
            conn.execute(f"INSERT INTO {name} ({name}, rank) VALUES ('integrity-check', 1)")
        except sqlite3.DatabaseError:
            broken.append(name)
    return broken


def rebuild_search_index(conn: sqlite3.Connection) -> dict[str, int]:
    """Rebuilds every search index from its source table in one transaction. Returns rows per source."""
    conn.execute("BEGIN IMMEDIATE")
    try:
        for name in SEARCH_INDEXES:
            conn.execute(f"INSERT INTO {name} ({name}) VALUES ('rebuild')")
        conn.execute("COMMIT")
    except Exception:
        conn.execute("ROLLBACK")
        raise
    count = "SELECT COUNT(*) FROM {}"
    return {table: conn.execute(count.format(table)).fetchone()[0] for table in SEARCH_INDEXES.values()}
