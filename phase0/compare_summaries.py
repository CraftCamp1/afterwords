"""Phase 0 test 2: summarize the same transcript with several engines and save each result.

Run from the repo root, with Ollama running and Claude Code signed in:

  uv run --project service --all-extras python phase0/compare_summaries.py \
      fixtures/private/meeting-en.txt --ollama qwen3:14b gemma3:12b --claude

Optional: --notes notes.md, --template template.txt. Results go to phase0/out/summaries/.
The transcript is sent to Claude only when --claude is given.
"""
import argparse
import json
import time
from dataclasses import replace
from pathlib import Path

from meetingnotes.config import Settings
from meetingnotes.core.prompts import DEFAULT_SUMMARY_TEMPLATE
from meetingnotes.core.summarize import summarize_text
from meetingnotes.engines import get_engine

OUT = Path(__file__).parent / "out" / "summaries"


class CountingEngine:
    """Passes calls through to an engine and counts them."""

    def __init__(self, engine) -> None:
        self.engine = engine
        self.calls = 0

    def __getattr__(self, name):
        return getattr(self.engine, name)

    def complete(self, system: str, user: str) -> str:
        self.calls += 1
        return self.engine.complete(system, user)


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("transcript", type=Path)
    p.add_argument("--notes", type=Path)
    p.add_argument("--template", type=Path)
    p.add_argument("--ollama", nargs="*", default=[], metavar="MODEL")
    p.add_argument("--claude", action="store_true")
    p.add_argument("--num-ctx", type=int, default=16384)
    args = p.parse_args()

    transcript = args.transcript.read_text(encoding="utf-8")
    notes = args.notes.read_text(encoding="utf-8") if args.notes else ""
    template = args.template.read_text(encoding="utf-8") if args.template else DEFAULT_SUMMARY_TEMPLATE
    settings = replace(Settings.load(), ollama_num_ctx=args.num_ctx)

    engines = [get_engine("ollama", replace(settings, ollama_model=m)) for m in args.ollama]
    if args.claude:
        engines.append(get_engine("claude", settings))

    OUT.mkdir(parents=True, exist_ok=True)
    for engine in engines:
        label = f"{engine.name}-{engine.model or 'default'}".replace(":", "_").replace("/", "_")
        started = time.perf_counter()
        counting = CountingEngine(engine)
        try:
            summary = summarize_text(counting, template, transcript, notes)
        except Exception as exc:
            print(f"{label}: failed, {type(exc).__name__}: {exc}")
            continue
        seconds = round(time.perf_counter() - started, 1)
        (OUT / f"{args.transcript.stem}__{label}.md").write_text(summary, encoding="utf-8")
        row = {
            "transcript": args.transcript.name,
            "engine": label,
            "seconds": seconds,
            "calls": counting.calls,
        }
        with open(OUT / "timings.jsonl", "a", encoding="utf-8") as f:
            f.write(json.dumps(row) + "\n")
        print(json.dumps(row))


if __name__ == "__main__":
    main()
