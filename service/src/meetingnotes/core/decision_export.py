"""The decision log of a series as files for people without the app: one page that opens in a
browser, and one Markdown file per decision. Only what was decided, changed or dropped, the day and
the series, and the person when asked for; never anything from a transcript."""

from __future__ import annotations

import json
from html import escape
from typing import TYPE_CHECKING

from meetingnotes.core.export import one_line, safe_stem

if TYPE_CHECKING:
    from collections.abc import Sequence

    from meetingnotes.decisions import Decision, Version

PAGE_NAME = "index.html"
KIND_WORDS = {"agreed": "Agreed", "changed": "Changed", "dropped": "Dropped"}


def decision_id(number: int) -> str:
    return f"D-{number:03d}"


def file_name(decision: Decision) -> str:
    return safe_stem(f"{decision_id(decision.number)} {one_line(decision.title)}") + ".md"


def _plain(text: str) -> str:
    """One paragraph that cannot start a heading, a list or front matter of its own."""
    line = one_line(text)
    return "\\" + line if line[:1] in "#-+*>|`=" else line


def render_file(series: str, decision: Decision, show_people: bool) -> str:
    lines = [
        "---",
        f"id: {decision_id(decision.number)}",
        f"title: {json.dumps(one_line(decision.title), ensure_ascii=False)}",
        f"status: {decision.status}",
        f"series: {json.dumps(one_line(series), ensure_ascii=False)}",
        "---",
    ]
    for version in reversed(decision.versions):
        lines += ["", f"## {version.decided_on}: {version.kind}", "", _plain(version.text)]
        if show_people and version.person:
            lines += ["", f"Decided by: {_plain(version.person)}"]
    return "\n".join(lines) + "\n"


_POLICY = "default-src 'none'; style-src 'unsafe-inline'"
_STYLE = """
:root { color-scheme: light dark; }
body { font: 16px/1.5 system-ui, "Segoe UI", sans-serif; max-width: 760px; margin: 40px auto;
  padding: 0 20px; }
h1 { font-size: 28px; margin: 0 0 4px; }
h2 { font-size: 19px; margin: 36px 0 8px; }
h3 { font-size: 16px; margin: 0 0 6px; }
.meta, .when, .who { color: GrayText; font-size: 14px; }
article { border-top: 1px solid color-mix(in srgb, currentColor 18%, transparent); padding: 14px 0; }
.id { font-weight: 600; margin-right: 6px; }
ol { list-style: none; margin: 0; padding: 0; }
li { margin: 6px 0; }
li.old { color: GrayText; }
.kind { font-weight: 600; font-size: 14px; margin: 0 6px; }
.dropped h3 { text-decoration: line-through; }
"""


def _line(version: Version, show_people: bool, *, old: bool = False, with_id: bool = False) -> str:
    who = ""
    if show_people and version.person:
        who = f' <span class="who">({escape(one_line(version.person))})</span>'
    label = f'<span class="id">{decision_id(version.number)}</span>' if with_id else ""
    when = "" if with_id else f'<span class="when">{escape(version.decided_on)}</span>'
    item = '<li class="old">' if old else "<li>"
    return (
        f"{item}{label}{when}"
        f'<span class="kind">{KIND_WORDS[version.kind]}</span>{escape(one_line(version.text))}{who}</li>'
    )


def _article(decision: Decision, show_people: bool) -> str:
    lines = "\n".join(_line(v, show_people, old=i > 0) for i, v in enumerate(decision.versions))
    return (
        f'<article class="{decision.status}">\n'
        f'<h3><span class="id">{decision_id(decision.number)}</span>{escape(one_line(decision.title))}</h3>\n'
        f"<ol>\n{lines}\n</ol>\n</article>"
    )


def render_page(series: str, decisions: Sequence[Decision], show_people: bool) -> str:
    """Self-contained: no script, no link, nothing fetched."""
    title = escape(one_line(series))
    days = [v.decided_on for d in decisions for v in d.versions]
    parts = [f"<h1>{title}</h1>"]
    if days:
        latest = max(days)
        at_latest = [v for d in decisions for v in d.versions if v.decided_on == latest]
        at_latest.sort(key=lambda v: (v.number, v.id))
        parts.append(f'<p class="meta">Decision log, last meeting {escape(latest)}</p>')
        parts.append(f"<h2>Decided on {escape(latest)}</h2>")
        parts.append("<ol>\n" + "\n".join(_line(v, show_people, with_id=True) for v in at_latest) + "\n</ol>")
        parts.append("<h2>All decisions</h2>")
        parts += [_article(d, show_people) for d in decisions]
    else:
        parts.append('<p class="meta">Decision log, no decisions yet</p>')
    return (
        '<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n'
        f'<meta http-equiv="Content-Security-Policy" content="{_POLICY}">\n'
        '<meta name="viewport" content="width=device-width, initial-scale=1">\n'
        f"<title>{title}: decisions</title>\n<style>{_STYLE}</style>\n</head>\n<body>\n"
        + "\n".join(parts)
        + "\n</body>\n</html>\n"
    )
