import importlib.util
import sqlite3
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "check_logs.py"
spec = importlib.util.spec_from_file_location("check_logs", SCRIPT)
assert spec and spec.loader
check_logs = importlib.util.module_from_spec(spec)
spec.loader.exec_module(check_logs)


def make_db(path: Path) -> Path:
    con = sqlite3.connect(path)
    con.executescript(
        """
        CREATE TABLE meetings (title TEXT);
        CREATE TABLE speakers (display_name TEXT);
        CREATE TABLE tags (name TEXT);
        CREATE TABLE series (name TEXT);
        CREATE TABLE decisions (title TEXT);
        CREATE TABLE action_items (task TEXT, owner TEXT);
        CREATE TABLE questions (question TEXT, answer_markdown TEXT);
        CREATE TABLE notes (body_markdown TEXT);
        CREATE TABLE other_notes (body_markdown TEXT);
        CREATE TABLE summaries (body_markdown TEXT);
        CREATE TABLE segments (text TEXT);
        INSERT INTO meetings VALUES ('Budget review'), ('Test'), ('Meeting 2026-12-09 12:05');
        INSERT INTO speakers VALUES ('Kari Nordmann'), ('me');
        INSERT INTO tags VALUES ('Team');
        INSERT INTO action_items VALUES ('Send the price list', 'Ola');
        INSERT INTO summaries VALUES ('- The export dialog moves to the next release.');
        """
    )
    con.commit()
    con.close()
    return path


def test_finds_meeting_content_and_prints_where_not_what(tmp_path, capsys):
    db = make_db(tmp_path / "m.db")
    log = tmp_path / "app.log"
    log.write_text(
        'INFO uvicorn.access: 127.0.0.1:1 - "GET /meetings/3 HTTP/1.1" 200\n'
        "INFO meetingnotes.api: meeting 3 updated: title\n"
        "INFO engine test claude: ok in 20 ms\n"
        "INFO the teams are fine\n"
        "ERROR could not save Budget review\n"
        'INFO uvicorn.access: 127.0.0.1:1 - "GET /action-items?owner=Kari%20Nordmann HTTP/1.1" 200\n'
        "DEBUG prompt: the export dialog moves to the next release.\n",
        encoding="utf-8",
    )
    assert check_logs.main(["--db", str(db), str(tmp_path)]) == 1
    out = capsys.readouterr().out
    assert "app.log:5: meeting title" in out
    assert "app.log:6: speaker name" in out
    assert "app.log:7: summary" in out
    assert "3 lines with meeting content" in out
    assert "Budget" not in out and "export dialog" not in out


def test_a_clean_log_passes(tmp_path, capsys):
    db = make_db(tmp_path / "m.db")
    log = tmp_path / "app.log"
    log.write_text('INFO uvicorn.access: - "GET /meetings/3/test HTTP/1.1" 200\n', encoding="utf-8")
    assert check_logs.main(["--db", str(db), str(log)]) == 0
    assert "0 lines with meeting content" in capsys.readouterr().out
