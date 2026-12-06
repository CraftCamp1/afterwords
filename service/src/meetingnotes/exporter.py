"""Writes exports: Markdown files into the export folder, pages and journal links into a Logseq graph.

Every write stays inside its folder and is atomic. A file is replaced only when this app wrote it for
the same meeting and nobody changed it since (checked by hash); any other file keeps its place and the
export takes a numbered name. A journal only ever gets one line appended."""
import hashlib
import json
import logging
import os
import secrets
import sqlite3
from collections.abc import Callable, Iterable, Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path

from platformdirs import user_documents_dir

from meetingnotes import decisions, store
from meetingnotes.config import Settings, is_local_folder, replace_file
from meetingnotes.core import decision_export, docx, export
from meetingnotes.models import ExportTarget, Meeting, Space

log = logging.getLogger(__name__)

EXPORT_FOLDER_NAME = "Meeting notes"
GRAPH_MARKERS = ("pages", "journals", "logseq")
# Meetings get their own folder in the vault, beside the person's other notes.
OBSIDIAN_FOLDER = "Meetings"
# Not finished yet: an export now would miss the transcript or the summary.
BUSY_STATUSES = ("recording", "queued", "processing")


class ExportError(Exception):
    """The message is safe to show: it holds no meeting text and no file path."""


class ExportConfigError(ExportError):
    pass


class ExportBusyError(ExportConfigError):
    pass


class ExportWriteError(ExportError):
    pass


def documents_dir() -> Path:
    return Path(user_documents_dir())


def export_dir(settings: Settings) -> Path:
    return Path(settings.export_dir) if settings.export_dir else documents_dir() / EXPORT_FOLDER_NAME


def space_folder(root: Path, space: Space) -> Path:
    """Where a space's files go: its own folder when it has one, else a folder named after it in the
    export folder."""
    if space.export_dir:
        return Path(space.export_dir)
    return root / export.safe_stem(space.name)


def space_folders(conn: sqlite3.Connection, settings: Settings) -> list[Path]:
    root = export_dir(settings)
    return [space_folder(root, s) for s in store.list_spaces(conn)]


def logseq_graph(folder: str) -> Path:
    """The configured graph folder, or ExportConfigError saying what is wrong with it."""
    if not folder.strip():
        raise ExportConfigError("Set the Logseq folder in Settings.")
    path = Path(folder.strip())
    if not is_local_folder(str(path)):
        raise ExportConfigError("The Logseq folder must be a full path to a folder on this PC.")
    if not path.is_dir():
        raise ExportConfigError("The Logseq folder does not exist.")
    if not any((path / name).is_dir() for name in GRAPH_MARKERS):
        if (path / "db.sqlite").is_file():
            raise ExportConfigError(
                "The Logseq folder is a database graph. Leave it empty and set up the Logseq database "
                "graph in Settings instead."
            )
        raise ExportConfigError(
            "The Logseq folder does not look like a graph: it has no pages, journals or logseq folder."
        )
    return path.resolve()


def logseq_problem(folder: str) -> str | None:
    try:
        logseq_graph(folder)
    except ExportConfigError as exc:
        return str(exc)
    return None


def obsidian_vault(folder: str) -> Path:
    """The configured vault folder, or ExportConfigError saying what is wrong with it."""
    if not folder.strip():
        raise ExportConfigError("Set the Obsidian vault folder in Settings.")
    path = Path(folder.strip())
    if not is_local_folder(str(path)):
        raise ExportConfigError("The Obsidian vault must be a full path to a folder on this PC.")
    if not path.is_dir():
        raise ExportConfigError("The Obsidian vault folder does not exist.")
    return path.resolve()


def obsidian_problem(folder: str) -> str | None:
    try:
        obsidian_vault(folder)
    except ExportConfigError as exc:
        return str(exc)
    return None


def load(conn: sqlite3.Connection, meeting_id: int) -> export.MeetingExport:
    """The meeting with its latest summary and combined draft, notes, tags and transcript. KeyError when
    it is missing."""
    meeting = store.get_meeting(conn, meeting_id)
    return _load(conn, meeting)


def load_finished(conn: sqlite3.Connection, meeting_id: int) -> export.MeetingExport:
    """As load, but ExportBusyError while the meeting is still recording or being processed."""
    meeting = store.get_meeting(conn, meeting_id)
    if meeting.status in BUSY_STATUSES:
        raise ExportBusyError("The meeting is still being recorded or processed.")
    return _load(conn, meeting)


def _load(conn: sqlite3.Connection, meeting: Meeting) -> export.MeetingExport:
    meeting_id = meeting.id
    summary = store.latest_summary(conn, meeting_id)
    combined = store.latest_comparison(conn, meeting_id)
    return export.MeetingExport(
        title=meeting.title,
        started_at=datetime.fromisoformat(meeting.started_at).astimezone(),
        duration_ms=meeting.duration_ms,
        space=store.get_space(conn, meeting.space).name,
        tags=tuple(t.name for t in store.tags_by_meeting(conn, [meeting_id])[meeting_id]),
        summary=summary.body_markdown if summary else None,
        notes=store.get_note(conn, meeting_id),
        transcript=tuple(store.get_segments(conn, meeting_id)),
        combined=combined.body_markdown if combined else None,
        other_notes=tuple((n.author, n.body_markdown) for n in store.list_other_notes(conn, meeting_id)),
    )


@dataclass(frozen=True)
class FileResult:
    path: Path
    folder: Path
    replaced: bool


@dataclass(frozen=True)
class LogseqResult:
    page: str
    path: Path
    journal: Path
    folder: Path
    replaced: bool
    journal_added: bool


def export_file(
    conn: sqlite3.Connection, meeting_id: int, folder: Path, parts: Iterable[str] | None = None
) -> FileResult:
    """Writes <folder>/<Space>/<date title>.md, or <date title>.md in the space's own folder when it
    has one. A meeting moved to another space is written there; the file in the old space's folder is
    left as it is."""
    meeting, parts = export.for_file(load_finished(conn, meeting_id), parts)
    text = export.render_markdown(meeting, parts)
    return _export_to_space(conn, meeting_id, meeting, folder, "file", ".md", text)


def export_word(
    conn: sqlite3.Connection, meeting_id: int, folder: Path, parts: Iterable[str] | None = None
) -> FileResult:
    """The same text as export_file, as a Word file in the same folder."""
    meeting, parts = export.for_file(load_finished(conn, meeting_id), parts)
    data = docx.render_docx(export.render_markdown(meeting, parts))
    return _export_to_space(conn, meeting_id, meeting, folder, "word", ".docx", data)


def _export_to_space(
    conn: sqlite3.Connection,
    meeting_id: int,
    meeting: export.MeetingExport,
    folder: Path,
    target: ExportTarget,
    suffix: str,
    content: str | bytes,
) -> FileResult:
    space = store.get_space(conn, store.get_meeting(conn, meeting_id).space)
    with _writing():
        if space.export_dir:
            root = into = _prepare(Path(space.export_dir))
        else:
            root = _prepare(folder)
            into = _inside(root, space_folder(root, space))
            into.mkdir(exist_ok=True)
        path, replaced = _write_owned(
            conn, meeting_id, target, root, into, export.file_stem(meeting), lambda _: content, suffix
        )
    log.info("meeting %d exported to a %s file (%s)", meeting_id, suffix, "replaced" if replaced else "new")
    return FileResult(path=path, folder=root, replaced=replaced)


def export_obsidian(
    conn: sqlite3.Connection, meeting_id: int, vault: Path, parts: Iterable[str] | None = None
) -> FileResult:
    """Writes <vault>/Meetings/<date title>.md with the date, space and tags as properties."""
    meeting, parts = export.for_file(load_finished(conn, meeting_id), parts)
    text = export.render_obsidian(meeting, parts)
    with _writing():
        root = _prepare(vault)
        into = _inside(root, root / OBSIDIAN_FOLDER)
        into.mkdir(exist_ok=True)
        path, replaced = _write_owned(
            conn, meeting_id, "obsidian", root, into, export.file_stem(meeting), lambda _: text
        )
    log.info("meeting %d exported to Obsidian (%s)", meeting_id, "replaced" if replaced else "new")
    return FileResult(path=path, folder=root, replaced=replaced)


def export_logseq(
    conn: sqlite3.Connection,
    meeting_id: int,
    graph: Path,
    parts: Iterable[str] | None = None,
    content: str = "all",
) -> LogseqResult:
    meeting, parts = export.for_logseq(load_finished(conn, meeting_id), parts, content)
    with _writing():
        root = graph.resolve()
        pages = _inside(root, root / "pages")
        pages.mkdir(exist_ok=True)
        # The page is named after its file, so a numbered file is a numbered page too.
        path, replaced = _write_owned(
            conn,
            meeting_id,
            "logseq",
            root,
            pages,
            export.page_name(meeting),
            lambda stem: export.render_logseq_page(meeting, stem, parts),
        )
        page = path.stem
        journal, added = _append_journal(root, meeting.started_at, page)
    log.info(
        "meeting %d exported to Logseq (%s, journal line %s)",
        meeting_id,
        "replaced" if replaced else "new",
        "added" if added else "there already",
    )
    return LogseqResult(
        page=page, path=path, journal=journal, folder=root, replaced=replaced, journal_added=added
    )


@dataclass(frozen=True)
class BatchResult:
    folder: Path
    matched: int
    created: int
    replaced: int
    skipped: int
    failed: int
    # Meetings written, by space key.
    spaces: dict[str, int]


class Batch:
    """Exports meetings one at a time, so the caller can let other work run in between. Meetings
    still recording or processing are skipped; one that cannot be written is counted and the rest go
    on."""

    def __init__(
        self,
        conn: sqlite3.Connection,
        target: ExportTarget,
        folder: Path,
        parts: Iterable[str] | None = None,
        logseq_content: str = "all",
    ) -> None:
        self.conn = conn
        self.target = target
        # Unnamed parts stay unnamed: a file leaves the transcript out, Logseq goes by its setting.
        self.parts = None if parts is None else export.choose_parts(parts)
        self.logseq_content = logseq_content
        self.root = _writing_folder(folder) if target == "file" else folder
        self.matched = self.created = self.replaced = self.skipped = self.failed = 0
        self.spaces: dict[str, int] = {}

    def add(self, meeting_id: int) -> None:
        try:
            space = store.get_meeting(self.conn, meeting_id).space
            if self.target == "file":
                replaced = export_file(self.conn, meeting_id, self.root, self.parts).replaced
            else:
                replaced = export_logseq(
                    self.conn, meeting_id, self.root, self.parts, self.logseq_content
                ).replaced
        except KeyError:
            return  # Deleted while the batch ran.
        except ExportBusyError:
            self.matched += 1
            self.skipped += 1
            return
        except ExportError as exc:
            log.warning("meeting %d not exported: %s", meeting_id, exc)
            self.matched += 1
            self.failed += 1
            return
        self.matched += 1
        self.spaces[space] = self.spaces.get(space, 0) + 1
        if replaced:
            self.replaced += 1
        else:
            self.created += 1

    def result(self) -> BatchResult:
        log.info(
            "batch export to %s: %d meetings, %d new, %d replaced, %d skipped, %d failed",
            self.target, self.matched, self.created, self.replaced, self.skipped, self.failed,
        )
        return BatchResult(
            folder=self.root.resolve(),
            matched=self.matched,
            created=self.created,
            replaced=self.replaced,
            skipped=self.skipped,
            failed=self.failed,
            spaces=dict(self.spaces),
        )


def export_many(
    conn: sqlite3.Connection,
    meetings: list[Meeting],
    target: ExportTarget,
    folder: Path,
    parts: Iterable[str] | None = None,
) -> BatchResult:
    batch = Batch(conn, target, folder, parts)
    for meeting in meetings:
        batch.add(meeting.id)
    return batch.result()


# Decision log

DECISION_LOG_FOLDER = "Decision log"
_MANIFEST = ".decision-log.json"


@dataclass(frozen=True)
class DecisionLogResult:
    folder: Path
    page: Path
    files: int


def _manifest(folder: Path, series_id: int) -> dict[str, str] | None:
    """The files an earlier export of this series wrote here, by hash. None when the folder holds
    another series' export."""
    try:
        data = json.loads((folder / _MANIFEST).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    if not isinstance(data, dict) or not isinstance(data.get("files"), dict):
        return {}
    if data.get("series") != series_id:
        return None
    return {k: v for k, v in data["files"].items() if isinstance(k, str) and isinstance(v, str)}


def export_decision_log(
    conn: sqlite3.Connection, settings: Settings, series_id: int, *, show_people: bool
) -> DecisionLogResult:
    """Writes the page and one file per decision to "Decision log/<series>" in the export folder.
    Only files an earlier export wrote and nobody changed since are replaced or removed; a changed or
    foreign file in the way stops the export before anything is written."""
    series = decisions.get_series(conn, series_id)
    entries = decisions.series_decisions(conn, series_id)
    wanted = {decision_export.PAGE_NAME: decision_export.render_page(series.name, entries, show_people)}
    for decision in entries:
        wanted[decision_export.file_name(decision)] = decision_export.render_file(
            series.name, decision, show_people
        )
    data = {name: _bytes(content) for name, content in wanted.items()}
    with _writing():
        root = _prepare(export_dir(settings))
        folder = _inside(root, root / DECISION_LOG_FOLDER / export.safe_stem(series.name))
        folder.mkdir(parents=True, exist_ok=True)
        ours = _manifest(folder, series_id)
        if ours is None:
            raise ExportConfigError("Another series with a similar name is exported to the same folder.")
        known = {os.path.normcase(n): sha256 for n, sha256 in ours.items()}
        for name, content in data.items():
            path = _inside(folder, folder / name)
            # Already the same bytes: what an export cut short before its manifest left behind.
            if path.exists() and not any(
                _is_ours(path, h) for h in (known.get(os.path.normcase(name)), _hash(content)) if h
            ):
                raise ExportConfigError(
                    "The folder has a file the app did not write, or one changed since the last export."
                    " Move it away and export again."
                )
        written: dict[str, str] = {}
        names = {os.path.normcase(n) for n in data}
        for name, content in data.items():
            _atomic_write(folder / name, content)
            written[name] = _hash(content)
        for name, sha256 in ours.items():
            # A decision removed or renamed since: its old file goes, unless someone edited it.
            if os.path.normcase(name) in names:
                continue
            # Not _inside: an odd manifest entry is skipped, it must not stop a half-done export.
            stale = (folder / name).resolve()
            if stale.parent == folder and _is_ours(stale, sha256):
                stale.unlink(missing_ok=True)
        manifest = json.dumps({"series": series_id, "files": written}, indent=1)
        _atomic_write(folder / _MANIFEST, _bytes(manifest))
    return DecisionLogResult(folder=folder, page=folder / decision_export.PAGE_NAME, files=len(entries))


# Writing


@contextmanager
def _writing() -> Iterator[None]:
    """Turns an OSError into an ExportWriteError that names only the kind of failure."""
    try:
        yield
    except OSError as exc:
        raise ExportWriteError(f"The export could not be written ({type(exc).__name__}).") from None


def _writing_folder(folder: Path) -> Path:
    with _writing():
        return _prepare(folder)


def _prepare(folder: Path) -> Path:
    if not is_local_folder(str(folder)):
        raise ExportConfigError("The export folder must be a full path to a folder on this PC.")
    folder.mkdir(parents=True, exist_ok=True)
    return folder.resolve()


def _inside(root: Path, path: Path) -> Path:
    resolved = path.resolve()
    if not resolved.is_relative_to(root):
        raise ExportConfigError("The export would be written outside its folder.")
    return resolved


def _folder_key(root: Path) -> str:
    return os.path.normcase(str(root))


def _hash(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _is_ours(path: Path, sha256: str) -> bool:
    try:
        return path.is_file() and _hash(path.read_bytes()) == sha256
    except OSError:
        return False


def _write_owned(
    conn: sqlite3.Connection,
    meeting_id: int,
    target: ExportTarget,
    root: Path,
    folder: Path,
    stem: str,
    content: Callable[[str], str | bytes],
    suffix: str = ".md",
) -> tuple[Path, bool]:
    """Writes the meeting's file in folder: over its earlier export when that is unchanged, else
    under the first free name of stem, stem (2), stem (3) and so on. Returns the path and whether it
    replaced the earlier export."""
    key = _folder_key(root)
    record = store.get_export(conn, meeting_id, target, key)
    first: list[Path] = []
    if record is not None:
        previous = _inside(root, root / record.rel_path)
        if previous.parent == folder and _is_ours(previous, record.sha256):
            data = _bytes(content(previous.stem))
            _atomic_write(previous, data)
            store.save_export(conn, meeting_id, target, key, _relative(root, previous), _hash(data))
            return previous, True
        if previous.parent == folder and not previous.exists():
            # Deleted since: the export goes back to the name it had.
            first.append(previous)
    for path in first + [folder / f"{s}{suffix}" for s in export.candidate_stems(stem)]:
        path = _inside(root, path)
        if not _reserve(path):
            continue
        data = _bytes(content(path.stem))
        try:
            _atomic_write(path, data)
        except BaseException:
            path.unlink(missing_ok=True)
            raise
        store.save_export(conn, meeting_id, target, key, _relative(root, path), _hash(data))
        return path, False
    raise ExportWriteError("No free file name was left for the export.")


def _bytes(content: str | bytes) -> bytes:
    return content if isinstance(content, bytes) else content.encode("utf-8")


def _relative(root: Path, path: Path) -> str:
    return path.relative_to(root).as_posix()


def _reserve(path: Path) -> bool:
    """Creates the file empty, only if no file has the name: an existing one is never touched."""
    try:
        with open(path, "xb"):
            pass
    except FileExistsError:
        return False
    return True


def _atomic_write(target: Path, data: bytes) -> None:
    # A dot name with .tmp: Logseq and editors that watch the folder skip it.
    scratch = target.with_name(f".{target.name}.{secrets.token_hex(4)}.tmp")
    try:
        with open(scratch, "xb") as f:
            f.write(data)
            f.flush()
            os.fsync(f.fileno())
        replace_file(scratch, target)
    finally:
        scratch.unlink(missing_ok=True)


def _append_journal(root: Path, started_at: datetime, page: str) -> tuple[Path, bool]:
    """Adds the page's link line to that day's journal, unless the journal links the page already.
    Appends in place instead of replacing the file, so an edit Logseq saves at the same moment is
    not lost."""
    journals = _inside(root, root / "journals")
    journals.mkdir(exist_ok=True)
    path = _inside(root, journals / export.journal_file_name(started_at.date()))
    existing = path.read_bytes() if path.exists() else b""
    if export.journal_has_link(existing.decode("utf-8", errors="replace"), page):
        return path, False
    # The journal's own line ending, so the file does not end up with two kinds.
    newline = b"\r\n" if b"\r\n" in existing else b"\n"
    line = export.journal_line(page).encode("utf-8") + newline
    if existing and not existing.endswith(b"\n"):
        line = newline + line
    with open(path, "ab") as f:
        f.write(line)
    return path, True
