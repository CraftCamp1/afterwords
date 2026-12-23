"""The results of a run as one page: how much went wrong, why, and the places themselves."""

from collections import Counter
from collections.abc import Sequence
from html import escape
from pathlib import Path
from typing import Any

# The longest places first: one missing sentence matters more than one wrong ending.
PLACES = 40

STYLE = """
body{font:16px/1.5 system-ui,sans-serif;max-width:1000px;margin:40px auto;padding:0 20px;color:#0b0c0f}
table{border-collapse:collapse;width:100%;margin:12px 0 32px}
th,td{text-align:left;padding:7px 14px 7px 0;border-bottom:1px solid #ececee;vertical-align:top}
th{color:#5b5e68;font-weight:500}.n{text-align:right;font-variant-numeric:tabular-nums}
.q{color:#5b5e68}
"""


def clock(seconds: float | None) -> str:
    if seconds is None:
        return ""
    return f"{int(seconds) // 60}:{int(seconds) % 60:02d}"


def table(heads: Sequence[str], rows: Sequence[Sequence[str]]) -> str:
    """Cells are HTML already; numbers are right-aligned when their head starts with "#"."""
    marks = [' class="n"' if h.startswith("#") else "" for h in heads]
    top = "".join(f"<th{m}>{escape(h.removeprefix('#'))}</th>" for h, m in zip(heads, marks, strict=True))
    body = "".join(
        "<tr>" + "".join(f"<td{m}>{c}</td>" for c, m in zip(row, marks, strict=True)) + "</tr>"
        for row in rows
    )
    return f"<table><tr>{top}</tr>{body}</table>"


def render(name: str, results: Sequence[Any]) -> str:
    reasons: Counter[str] = Counter()
    for r in results:
        reasons.update(r.score.reasons)
    said = sum(r.score.said for r in results)
    wrong = sum(reasons.values())
    rate = wrong / said if said else 0.0

    samples = [
        [
            escape(r.sample),
            f"{r.score.error_rate:.1%}",
            str(r.score.said),
            f"{r.score.terms_written} of {r.score.terms_said}" if r.score.terms_said else "none listed",
            f"{r.speech_s / 60:.1f} of {r.audio_s / 60:.1f} min",
            f"{r.audio_s / r.run_s:.1f} x",
            escape(r.device),
        ]
        for r in results
    ]
    why = [[escape(reason), str(n), f"{n / wrong:.0%}"] for reason, n in reasons.most_common()]
    places = sorted(((m, r.sample) for r in results for m in r.score.mistakes), key=lambda p: -p[0].words)
    listed = [
        [
            escape(sample),
            clock(m.at),
            f'<span class="q">{escape(m.before)}</span> {escape(m.said) or "nothing"}',
            escape(m.written) or "nothing",
            escape(m.reason),
        ]
        for m, sample in places[:PLACES]
    ]
    return (
        f'<!doctype html><html lang="en"><meta charset="utf-8"><title>{escape(name)}</title>'
        f"<style>{STYLE}</style><h1>{escape(name)}</h1>"
        f"<p>{wrong} of {said} words went wrong ({rate:.1%}). Hesitations such as “um” are not counted.</p>"
        + table(
            ["Sample", "#Wrong", "#Words said", "Listed words right", "Speech found", "#Speed", "Ran on"],
            samples,
        )
        + "<h2>Why</h2>"
        + table(["Reason", "#Words", "#Share"], why)
        + f"<h2>The {len(listed)} longest places</h2>"
        + table(["Sample", "At", "What was said", "What was written", "Reason"], listed)
    )


def write_report(path: Path, name: str, results: Sequence[Any]) -> Path:
    path.write_text(render(name, results), encoding="utf-8")
    return path
