"""Linked repo folders: indexing them locally and finding the code a meeting's summary talks about.
Nothing here leaves the PC, and logs hold ids, counts and reasons only, never file names or text."""
import hashlib
import logging
import os
import shutil
import sqlite3
import subprocess
import sys
import threading
import time
from collections.abc import Callable, Iterable
from dataclasses import dataclass, replace
from datetime import UTC, datetime, timedelta
from pathlib import Path

from meetingnotes import exporter, store
from meetingnotes.config import Settings, is_local_folder
from meetingnotes.core import code_index, code_match
from meetingnotes.models import SPACES, Repo, StoredCodeMatch

log = logging.getLogger(__name__)

GIT_TIMEOUT_S = 60
# A run whose heartbeat is older than this has died, and another may take the repo over.
STALE_AFTER = timedelta(minutes=5)
# Parsed files are written in batches of this many, or of this many bytes, each in a short transaction.
BATCH_FILES = 100
BATCH_BYTES = 4 * 1024 * 1024
# A run with nothing to write still beats this often, so it is not taken over while hashing.
HEARTBEAT_S = 60.0
# A folder such as a home folder stops being listed here instead of being walked for hours.
MAX_LISTED = 10 * code_index.MAX_FILES_PER_REPO
# The job's share of indexing; a first index that takes longer goes on at the next job.
JOB_INDEX_LIMIT_S = 120.0
# An unlinked repo's files go in transactions of this many, so none holds the write lock for long.
DELETE_BATCH_FILES = 300

Progress = Callable[[float], None]


class RepoError(ValueError):
    """A repo folder that cannot be linked; the message is safe to show."""


class IndexBusy(RuntimeError):
    pass


class IndexStopped(Exception):
    pass


class GitListFailed(Exception):
    pass


def check_folder(path_text: str) -> Path:
    """The folder as an absolute path on this PC. Refuses relative and network paths, a drive root
    and anything that is not an existing folder."""
    text = path_text.strip()
    if not text or not is_local_folder(text):
        raise RepoError("the repo folder must be a full path to a folder on this PC, not a network path")
    folder = Path(os.path.realpath(text))
    if not is_local_folder(str(folder)):
        raise RepoError("the repo folder must be on this PC, not on a network share")
    if folder.parent == folder:
        raise RepoError("a drive or file system root cannot be linked; choose the repo folder")
    if not folder.is_dir():
        raise RepoError("the repo folder does not exist or is not a folder")
    return folder


def app_folders(data_dir: Path, settings: Settings) -> list[Path]:
    """Folders holding meetings of both spaces, which a repo must neither be nor hold."""
    folders = [data_dir, exporter.export_dir(settings)]
    if settings.logseq_graph_dir:
        folders.append(Path(settings.logseq_graph_dir))
    return folders


def add_repo(
    conn: sqlite3.Connection,
    path_text: str,
    space: str,
    name: str | None = None,
    *,
    keep_out: Iterable[Path] = (),
) -> Repo:
    if space not in SPACES:
        raise RepoError(f"space must be one of {', '.join(SPACES)}")
    folder = check_folder(path_text)
    key = os.path.normcase(str(folder))
    for other in keep_out:
        other_key = os.path.normcase(os.path.realpath(other))
        if other_key == key or _within(other_key, key) or _within(key, other_key):
            raise RepoError("this folder is, holds or sits in the app's data or export folder")
    if any(os.path.normcase(r.path) == key for r in store.list_repos(conn)):
        raise RepoError("this folder is linked already")
    # An unlinked row still holds the path until its index is gone.
    finish_removals(conn)
    try:
        repo = store.add_repo(conn, path=str(folder), name=(name or "").strip() or folder.name, space=space)
    except sqlite3.IntegrityError:
        raise RepoError("this folder is linked already") from None
    log.info("repo %d linked to the %s space", repo.id, space)
    return repo


def remove_repo(conn: sqlite3.Connection, repo_id: int) -> bool:
    """Unlink the repo: it and its matches are hidden at once, then its index is deleted in short
    batches. The folder is not touched. False when there is no such repo."""
    if not store.mark_repo_deleting(conn, repo_id):
        return False
    log.info("repo %d unlinked", repo_id)
    finish_removals(conn)
    return True


def finish_removals(conn: sqlite3.Connection) -> None:
    """Delete the index of every unlinked repo, including one whose delete a crash cut short."""
    for repo_id in store.repos_being_deleted(conn):
        files = 0
        while deleted := store.delete_repo_files(conn, repo_id, DELETE_BATCH_FILES):
            files += deleted
        store.drop_repo(conn, repo_id)
        log.info("repo %d index deleted (%d files)", repo_id, files)


# Listing files


def list_files(root: Path, stop: threading.Event | None = None) -> tuple[list[str], str]:
    """Relative paths with forward slashes, at most MAX_LISTED, and how they were found: git when the
    folder is in a git work tree and git is on PATH (so .gitignore holds), otherwise a walk that skips
    known folders. GitListFailed when the folder has its own .git but git cannot list it: a walk
    would ignore its .gitignore."""
    listed = _git_files(root)
    if listed is not None:
        return listed[:MAX_LISTED], "git"
    return _walk_files(root, stop or threading.Event()), "walk"


def _git_files(root: Path) -> list[str] | None:
    git = shutil.which("git")
    if git is None:
        return None
    own_repo = (root / ".git").exists()
    options: dict = {"creationflags": subprocess.CREATE_NO_WINDOW} if sys.platform == "win32" else {}
    try:
        # The folder's own git config must not run anything: ls-files would start its fsmonitor hook.
        done = subprocess.run(
            [git, "-c", "core.fsmonitor=false", "-C", str(root),
             "ls-files", "-co", "--exclude-standard", "-z"],
            capture_output=True,
            timeout=GIT_TIMEOUT_S,
            stdin=subprocess.DEVNULL,
            env={**os.environ, "GIT_TERMINAL_PROMPT": "0"},
            **options,
        )
    except (OSError, subprocess.SubprocessError):
        if own_repo:
            raise GitListFailed from None
        return None
    if done.returncode != 0:
        if own_repo:
            raise GitListFailed
        return None
    paths = sorted({p for p in done.stdout.decode("utf-8", errors="replace").split("\0") if p})
    # Nothing listed: likely a folder that an outer repo ignores as a whole, so walk it instead.
    return paths if paths or own_repo else None


def _walk_files(root: Path, stop: threading.Event) -> list[str]:
    found: list[str] = []
    for folder, dirs, files in os.walk(root, followlinks=False):
        if stop.is_set():
            raise IndexStopped
        if len(found) >= MAX_LISTED:
            return found[:MAX_LISTED]
        here = Path(folder)
        dirs[:] = sorted(
            d for d in dirs if d.lower() not in code_index.SKIP_DIRS and not _is_link(here / d)
        )
        for name in sorted(files):
            found.append((here / name).relative_to(root).as_posix())
    return found


def _is_link(path: Path) -> bool:
    return path.is_symlink() or (hasattr(os.path, "isjunction") and os.path.isjunction(path))


def _within(path_key: str, folder_key: str) -> bool:
    return path_key.startswith(folder_key.rstrip(os.sep) + os.sep)


def _inside(root_real: str, path: Path) -> bool:
    return _within(os.path.normcase(os.path.realpath(path)), os.path.normcase(root_real))


# Indexing


@dataclass(frozen=True)
class IndexResult:
    repo_id: int
    state: str
    files: int = 0
    changed: int = 0
    removed: int = 0
    skipped: int = 0
    truncated: bool = False
    seconds: float = 0.0


@dataclass
class _Parsed:
    path: str
    size: int
    mtime_ns: int
    sha256: str
    language: str | None
    symbols: list[tuple[str, str, int]]
    chunks: list[tuple[int, int, str, str]]


def claim(conn: sqlite3.Connection, repo_id: int) -> bool:
    stale = (datetime.now(UTC) - STALE_AFTER).isoformat(timespec="seconds")
    return store.claim_repo_index(conn, repo_id, stale_before=stale)


def index_repo(
    conn: sqlite3.Connection,
    repo_id: int,
    *,
    claimed: bool = False,
    stop: threading.Event | None = None,
    on_progress: Progress | None = None,
) -> IndexResult:
    """Bring the repo's index up to date: new and changed files (size and time first, then a content
    hash) are parsed again, rows of files gone or now skipped are removed. A missing or unreadable
    folder is recorded on the repo, not raised; IndexBusy when another run holds the repo."""
    if not claimed and not claim(conn, repo_id):
        raise IndexBusy(f"repo {repo_id} is being indexed")
    t0 = time.perf_counter()
    try:
        repo = store.get_repo(conn, repo_id)
        result = _index(conn, repo, stop or threading.Event(), on_progress or (lambda p: None))
    except BaseException as exc:
        if conn.in_transaction:
            conn.execute("ROLLBACK")
        stopped = isinstance(exc, IndexStopped) or not isinstance(exc, Exception)
        reason = "indexing was stopped; index again" if stopped else f"indexing failed ({type(exc).__name__})"
        try:
            store.finish_repo_index(conn, repo_id, state="failed", error=reason)
        except sqlite3.Error:
            pass
        log.warning("repo %d index failed: %s", repo_id, type(exc).__name__)
        raise
    seconds = time.perf_counter() - t0
    log.info(
        "repo %d indexed (%s): %d files, %d changed, %d removed, %d skipped in %.1f s",
        repo_id, result.state, result.files, result.changed, result.removed, result.skipped, seconds,
    )
    return replace(result, seconds=seconds)


def _index(conn: sqlite3.Connection, repo: Repo, stop: threading.Event, on_progress: Progress) -> IndexResult:
    root = Path(repo.path)
    if not root.is_dir():
        store.finish_repo_index(conn, repo.id, state="missing", error="the folder is not there")
        return IndexResult(repo.id, "missing")
    try:
        listed, _ = list_files(root, stop)
    except GitListFailed:
        # The last index stays: an ownership or repo problem is often fixed outside the app.
        store.finish_repo_index(conn, repo.id, state="failed", error="git could not list this folder")
        return IndexResult(repo.id, "failed")
    except OSError as exc:
        store.finish_repo_index(
            conn, repo.id, state="failed", error=f"the folder could not be read ({type(exc).__name__})"
        )
        return IndexResult(repo.id, "failed")

    root_real = os.path.realpath(root)
    known = store.code_file_states(conn, repo.id)
    kept: set[str] = set()
    skipped = 0
    changed = 0
    candidates = [p for p in listed if code_index.skip_reason(p) is None]
    skipped += len(listed) - len(candidates)
    truncated = len(candidates) > code_index.MAX_FILES_PER_REPO or len(listed) >= MAX_LISTED
    candidates = candidates[: code_index.MAX_FILES_PER_REPO]

    batch: list[_Parsed] = []
    touched: list[tuple[int, int, int]] = []
    batch_bytes = 0
    written_at = time.monotonic()
    for number, rel in enumerate(candidates, start=1):
        if stop.is_set():
            raise IndexStopped
        if time.monotonic() - written_at > HEARTBEAT_S:
            _write(conn, repo.id, batch, touched)
            batch, touched, batch_bytes = [], [], 0
            written_at = time.monotonic()
        full = root / rel
        try:
            if _is_link(full) or not _inside(root_real, full):
                skipped += 1
                continue
            info = full.stat()
            if not full.is_file() or info.st_size == 0 or info.st_size > code_index.MAX_FILE_BYTES:
                skipped += 1
                continue
            before = known.get(rel)
            if before and before[1] == info.st_size and before[2] == info.st_mtime_ns:
                kept.add(rel)
                continue
            data = full.read_bytes()
        except OSError:
            skipped += 1
            continue
        if len(data) > code_index.MAX_FILE_BYTES or code_index.content_skip_reason(data):
            skipped += 1
            continue
        kept.add(rel)
        digest = hashlib.sha256(data).hexdigest()
        if before and before[3] == digest:
            touched.append((before[0], info.st_size, info.st_mtime_ns))
            continue
        batch.append(_parse(rel, data, info.st_size, info.st_mtime_ns, digest))
        batch_bytes += len(data)
        changed += 1
        if len(batch) >= BATCH_FILES or batch_bytes >= BATCH_BYTES:
            _write(conn, repo.id, batch, touched)
            batch, touched, batch_bytes = [], [], 0
            written_at = time.monotonic()
            on_progress(number / max(len(candidates), 1))
    gone = [file_id for path, (file_id, *_rest) in known.items() if path not in kept]
    _write(conn, repo.id, batch, touched, gone)
    store.finish_repo_index(
        conn, repo.id, state="ready", skipped=skipped, truncated=truncated, changed=bool(changed or gone)
    )
    on_progress(1.0)
    return IndexResult(repo.id, "ready", len(kept), changed, len(gone), skipped, truncated)


def _parse(rel: str, data: bytes, size: int, mtime_ns: int, digest: str) -> _Parsed:
    language = code_index.language_of(rel)
    text = code_index.decode(data)
    found = code_index.symbols(text, language)
    pieces = code_index.chunks(rel, text, found)
    return _Parsed(
        rel,
        size,
        mtime_ns,
        digest,
        language,
        [(s.name, s.kind, s.line) for s in found],
        [(c.start_line, c.end_line, c.terms, c.text) for c in pieces],
    )


def _write(
    conn: sqlite3.Connection,
    repo_id: int,
    parsed: list[_Parsed],
    touched: list[tuple[int, int, int]],
    gone: list[int] | None = None,
) -> None:
    conn.execute("BEGIN IMMEDIATE")
    try:
        for p in parsed:
            store.replace_code_file(
                conn, repo_id, p.path, size=p.size, mtime_ns=p.mtime_ns, sha256=p.sha256,
                language=p.language, symbols=p.symbols, chunks=p.chunks,
            )
        for file_id, size, mtime_ns in touched:
            store.touch_code_file(conn, file_id, size, mtime_ns)
        if gone:
            store.delete_code_files(conn, gone)
        store.repo_heartbeat(conn, repo_id)
        conn.execute("COMMIT")
    except BaseException:
        conn.execute("ROLLBACK")
        raise


def index_space(
    conn: sqlite3.Connection,
    space: str,
    on_progress: Progress | None = None,
    stop: threading.Event | None = None,
) -> list[IndexResult]:
    """Index every repo of a space; a repo another run holds is left to it."""
    repos = store.list_repos(conn, space=space)
    results: list[IndexResult] = []
    progress = on_progress or (lambda p: None)
    for i, repo in enumerate(repos):
        if stop is not None and stop.is_set():
            break
        try:
            results.append(
                index_repo(
                    conn, repo.id, stop=stop, on_progress=lambda p, i=i: progress((i + p) / len(repos))
                )
            )
        except IndexBusy:
            log.info("repo %d is being indexed by another run", repo.id)
        except Exception:
            pass  # recorded on the repo and logged by index_repo; the other repos still run
    return results


# Matches


@dataclass(frozen=True)
class MatchResult:
    meeting_id: int
    summary_id: int | None
    space: str
    topics: list[code_match.Topic]
    matches: list[StoredCodeMatch]


def find_matches(conn: sqlite3.Connection, meeting_id: int) -> MatchResult:
    """Topics from the meeting's latest summary and their best matches in the repos of the meeting's
    space only. Topics without a strong enough match get no rows."""
    meeting = store.get_meeting(conn, meeting_id)
    summary = store.latest_summary(conn, meeting_id)
    repo_ids = [r.id for r in store.list_repos(conn, space=meeting.space)]
    topics = code_match.extract_topics(summary.body_markdown) if summary else []
    found: list[StoredCodeMatch] = []
    total = store.code_chunk_count(conn, repo_ids) if repo_ids else 0
    counts: dict[str, int] = {}
    if total:
        for index, topic in enumerate(topics):
            new = {
                t: code_match.match_expression(code_match.Topic(t, topic.kind, (t,)))
                for t in topic.terms
                if t not in counts
            }
            counts.update(store.code_term_counts(conn, repo_ids, new))
            rows = store.code_candidates(
                conn, repo_ids, code_match.match_expression(topic), code_match.CANDIDATES_PER_TOPIC
            )
            candidates = [
                code_match.Candidate(
                    r["repo_id"], r["repo_name"], r["path"], r["start_line"], r["end_line"], r["text"],
                    symbols,
                )
                for r, symbols in rows
            ]
            for m in code_match.best_matches(topic, candidates, counts, total):
                found.append(
                    StoredCodeMatch(
                        index, topic.text, topic.kind, m.repo_id, m.repo_name, m.path, m.symbol, m.kind,
                        m.line, m.score,
                    )
                )
    return MatchResult(meeting_id, summary.id if summary else None, meeting.space, topics, found)


def refresh_matches(conn: sqlite3.Connection, meeting_id: int) -> MatchResult:
    result = find_matches(conn, meeting_id)
    store.save_code_matches(
        conn,
        meeting_id,
        summary_id=result.summary_id,
        space=result.space,
        topic_count=len(result.topics),
        matches=result.matches,
    )
    log.info(
        "meeting %d code matches: %d topics, %d with a match, %d matches",
        meeting_id, len(result.topics), len({m.topic_index for m in result.matches}), len(result.matches),
    )
    return result


def update_for_meeting(conn: sqlite3.Connection, meeting_id: int, on_progress: Progress) -> None:
    """The job's code step: index the repos of the meeting's space for at most JOB_INDEX_LIMIT_S, then
    store its matches. With no repo in the space nothing is stored."""
    space = store.get_meeting(conn, meeting_id).space
    if not store.count_repos(conn, space):
        on_progress(1.0)
        return
    stop = threading.Event()
    timer = threading.Timer(JOB_INDEX_LIMIT_S, stop.set)
    timer.daemon = True
    timer.start()
    try:
        index_space(conn, space, lambda p: on_progress(p * 0.9), stop)
    finally:
        timer.cancel()
    refresh_matches(conn, meeting_id)
    on_progress(1.0)
