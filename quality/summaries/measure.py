"""Writes a summary of each test meeting with a model on this computer, through the app's own steps.

  uv run python summaries/measure.py --name new                   every meeting that is not kept apart
  uv run python summaries/measure.py --name new no-booking        only this one
  uv run python summaries/measure.py --name redo --seed 2         again, as Redo summary does

Needs Ollama, running and with the model. Each answer is saved in summaries/out/<name>/ as soon as it is
there, and is not asked for again: use a new name after a change. Nothing is sent to another computer."""

import argparse
import json
import logging
import tempfile
import time
from pathlib import Path

import httpx
from meetingnotes import pipeline, store
from meetingnotes.config import Settings
from meetingnotes.core.summarize import SummarizeError
from meetingnotes.engines import AnswerCutOff, EngineError
from meetingnotes.engines.catalog import RECOMMENDED_OLLAMA
from meetingnotes.engines.ollama import OllamaEngine

from meetings import AMI, APART, HERE, INVENTED, Meeting, add_to_app, all_in

OUT = HERE / "out"
MEASURED = "afterwords-measure"


def prepare_model(client: httpx.Client, model: str, seed: int) -> str:
    """Makes the model known under a name of its own, with a fixed seed, so that a run can be repeated. The
    rest stays as the model comes, as in the app: at temperature 0, qwen3:14b wrote far too much in long
    meetings. Gives the fingerprint of the model."""
    # Ollama passes these on to a service on the internet, and the name of our own would hide it.
    if model.lower().endswith((":cloud", "-cloud")):
        raise SystemExit(f"{model} does not run on this computer.")
    models = client.get("/api/tags").raise_for_status().json()["models"]
    digest = next((m["digest"] for m in models if m["name"] == model), None)
    if digest is None:
        raise SystemExit(f"Ollama does not have {model}. Run: ollama pull {model}")
    client.post(
        "/api/create", json={"model": MEASURED, "from": model, "parameters": {"seed": seed}, "stream": False}
    ).raise_for_status()
    return digest


def summarize(meeting: Meeting, engine: OllamaEngine, settings: Settings) -> tuple[str, dict]:
    """The summary as the app would store it, and what it took."""
    with tempfile.TemporaryDirectory() as scratch:
        conn, meeting_id = add_to_app(meeting, Path(scratch) / "meetingnotes.db")
        try:
            context = pipeline.PipelineContext(
                conn=conn, settings=settings, transcriber=None, engine_for=lambda name: engine
            )
            began = time.monotonic()
            pipeline.summarize(context, meeting_id, lambda share: None)
            seconds = round(time.monotonic() - began)
            used = conn.execute(
                "SELECT COUNT(*), SUM(input_tokens), SUM(output_tokens) FROM engine_usage"
            ).fetchone()
            body = store.latest_summary(conn, meeting_id).body_markdown
        finally:
            conn.close()
    return body, {"seconds": seconds, "answers": used[0], "tokens_in": used[1], "tokens_out": used[2]}


def is_the_models_fault(exc: Exception) -> bool:
    """Whether there is no summary because of what the model wrote: far too much, or nothing."""
    return isinstance(exc, SummarizeError | AnswerCutOff) or "empty answer" in str(exc)


def is_there(out: Path, name: str, how: dict) -> bool:
    """Whether the answer was written before, in the same way."""
    if not (out / f"{name}.md").is_file():
        return False
    before = json.loads((out / f"{name}.json").read_text(encoding="utf-8"))
    if any(before.get(key) != value for key, value in how.items()):
        raise SystemExit(f"{out} has answers from another model or seed. Choose another --name.")
    return True


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawTextHelpFormatter)
    parser.add_argument("meetings", nargs="*", help="names; without any, all that are not kept apart")
    parser.add_argument("--name", required=True, help="what to call this run")
    parser.add_argument("--apart", action="store_true", help="the meetings kept apart, before a release")
    parser.add_argument("--model", default=RECOMMENDED_OLLAMA, help="a model in Ollama")
    parser.add_argument("--seed", type=int, default=1)
    args = parser.parse_args()

    found = {m.name: m for folder in (INVENTED, AMI, APART) for m in all_in(folder)}
    names = args.meetings or [
        m.name for f in ((APART,) if args.apart else (INVENTED, AMI)) for m in all_in(f)
    ]
    if unknown := [name for name in names if name not in found]:
        parser.error(f"no such meeting: {', '.join(unknown)}")

    # A processor alone can take longer than the app would wait for a graphics card.
    settings = Settings(ollama_model=MEASURED, ollama_timeout_s=3 * 3600)
    engine = OllamaEngine(
        settings.ollama_url, MEASURED, num_ctx=settings.ollama_num_ctx, timeout_s=settings.ollama_timeout_s
    )
    with httpx.Client(base_url=engine.base_url, timeout=600, trust_env=False) as client:
        digest = prepare_model(client, args.model, args.seed)
        version = client.get("/api/version").raise_for_status().json()["version"]

    logging.basicConfig(level=logging.WARNING)
    out = OUT / args.name
    out.mkdir(parents=True, exist_ok=True)
    how = {
        "model": args.model, "digest": digest, "ollama": version, "seed": args.seed,
        "context": settings.ollama_num_ctx,
    }  # fmt: skip
    stopped = []
    for name in names:
        if is_there(out, name, how):
            print(f"{name}: kept the answer that is there", flush=True)
            continue
        try:
            body, spent = summarize(found[name], engine, settings)
            facts = how | {"spent": spent}
        except (EngineError, SummarizeError) as exc:
            if not is_the_models_fault(exc):
                # Ollama itself stopped. That says nothing about the summary, so nothing is kept.
                (out / f"{name}.json").unlink(missing_ok=True)
                stopped.append(f"{name}: {exc}")
                print(stopped[-1], flush=True)
                continue
            # The app would have no summary either, so it counts as one that misses everything.
            body, facts = "", how | {"error": str(exc)}
        (out / f"{name}.json").write_text(json.dumps(facts, indent=1) + "\n", encoding="utf-8")
        if body:
            (out / f"{name}.md").write_text(body + "\n", encoding="utf-8")
        print(f"{name}: {facts.get('spent', facts.get('error'))}", flush=True)
    if stopped:
        raise SystemExit("Not measured:\n" + "\n".join(stopped))


if __name__ == "__main__":
    main()
