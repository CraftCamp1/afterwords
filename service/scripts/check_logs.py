"""Check log files for meeting content before they are shared.

Reads the meetings database (read-only) and looks in the log files for meeting titles, names,
tags, series, action items, questions and lines of notes, summaries and transcripts. Prints
where a match is, never the matched text, so the output itself can be shared.

    uv run python scripts/check_logs.py [--db PATH] [LOG_FILE_OR_FOLDER ...]

With no log paths it checks the desktop app's log folder. Exit code 1 means something was found.
"""

import argparse
import os
import re
import sqlite3
import sys
from pathlib import Path
from urllib.parse import unquote_plus

DEFAULT_DB = Path(os.environ.get("LOCALAPPDATA", "~")).expanduser() / "MeetingNotes" / "meetingnotes.db"
DEFAULT_LOGS = Path(os.environ.get("LOCALAPPDATA", "~")).expanduser() / "app.afterwords.desktop" / "logs"

# Short or default values match too much by chance: "me", "Speaker 1", "Meeting 2026-12-09 12:05".
MIN_NAME = 4
MIN_LINE = 24
GENERIC = re.compile(r"^(me|others|speaker \d+|meeting \d{4}-\d{2}-\d{2}[ \d:]*|personal|work)$", re.I)
# Words the app's own log lines use; a meeting called "Test" is no leak.
LOG_WORDS = {"test", "standup", "claude", "ollama", "export", "backup", "search", "summary", "meeting"}
# The path of a request has ids only; its query string is checked.
REQUEST_PATH = re.compile(r'"([A-Z]+) [^ ?"]*')

NAMES = {
    "meeting title": "SELECT title FROM meetings",
    "speaker name": "SELECT display_name FROM speakers",
    "tag": "SELECT name FROM tags",
    "series": "SELECT name FROM series",
    "decision": "SELECT title FROM decisions",
    "action item": "SELECT task FROM action_items",
    "owner": "SELECT owner FROM action_items",
    "question": "SELECT question FROM questions",
}
TEXTS = {
    "note": "SELECT body_markdown FROM notes",
    "notes from others": "SELECT body_markdown FROM other_notes",
    "summary": "SELECT body_markdown FROM summaries",
    "answer": "SELECT answer_markdown FROM questions",
    "transcript": "SELECT text FROM segments",
}


def needles(db: Path) -> dict[str, str]:
    """Lower-cased text to look for, each with the kind it came from."""
    found: dict[str, str] = {}
    with sqlite3.connect(f"file:{db.as_posix()}?mode=ro", uri=True) as con:
        for kind, sql in NAMES.items():
            for (value,) in con.execute(sql):
                value = (value or "").strip()
                if len(value) >= MIN_NAME and not GENERIC.match(value) and value.lower() not in LOG_WORDS:
                    found.setdefault(value.lower(), kind)
        for kind, sql in TEXTS.items():
            for (body,) in con.execute(sql):
                for line in (body or "").splitlines():
                    line = line.strip(" -*#>\t")
                    if len(line) >= MIN_LINE:
                        found.setdefault(line[:MIN_LINE].strip().lower(), kind)
    return found


def log_files(paths: list[Path]) -> list[Path]:
    files: list[Path] = []
    for path in paths:
        files.extend(sorted(path.rglob("*.log")) if path.is_dir() else [path])
    return files


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--db", type=Path, default=DEFAULT_DB)
    parser.add_argument("logs", type=Path, nargs="*", default=[DEFAULT_LOGS])
    args = parser.parse_args(argv)

    if not args.db.is_file():
        print(f"No database at {args.db}", file=sys.stderr)
        return 2
    kinds = needles(args.db)
    # Whole words only, so a tag "Team" does not match "teams".
    wanted = {n: re.compile(r"(?<!\w)" + re.escape(n) + r"(?!\w)") for n in kinds}
    files = log_files(args.logs)
    if not files:
        print("No log files found", file=sys.stderr)
        return 2

    hits = 0
    for file in files:
        with file.open(encoding="utf-8", errors="replace") as lines:
            for number, line in enumerate(lines, 1):
                low = unquote_plus(REQUEST_PATH.sub(r'"\1 ', line)).lower()
                for needle, pattern in wanted.items():
                    if pattern.search(low):
                        kind = kinds[needle]
                        hits += 1
                        print(f"{file}:{number}: {kind}")
                        break
    print(f"{len(files)} log files, {len(wanted)} values looked for, {hits} lines with meeting content")
    return 1 if hits else 0


if __name__ == "__main__":
    sys.exit(main())
