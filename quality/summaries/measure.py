"""Writes a summary of each test meeting with a model on this computer, through the app's own steps.

  uv run python summaries/measure.py --name new                   every meeting that is not kept apart
  uv run python summaries/measure.py --name new no-booking        only this one
  uv run python summaries/measure.py --name redo --temperature 0.6 --seed 2

Needs Ollama, running and with the model. Each answer is saved in summaries/out/<name>/ as soon as it is
there, and is not asked for again. Nothing is sent to another computer."""

import argparse
import json
import logging
import tempfile
import time
from pathlib import Path

import httpx
from meetingnotes import pipeline, store
from meetingnotes.config import Settings
from meetingnotes.engines import EngineError
from meetingnotes.engines.catalog import RECOMMENDED_OLLAMA
from meetingnotes.engines.ollama import OllamaEngine

from meetings import AMI, APART, HERE, INVENTED, Meeting, add_to_app, all_in

OUT = HERE / "out"
MEASURED = "afterwords-measure"


def prepare_model(client: httpx.Client, model: str, temperature: float, seed: int) -> str:
    """Makes the model known under a name of its own, with a fixed temperature and seed, so that a run can be
    repeated. The app itself sends neither. Gives the fingerprint of the model."""
    models = client.get("/api/tags").raise_for_status().json()["models"]
    digest = next((m["digest"] for m in models if m["name"] == model), None)
    if digest is None:
        raise SystemExit(f"Ollama does not have {model}. Run: ollama pull {model}")
    settings = {"temperature": temperature, "seed": seed}
    client.post(
        "/api/create", json={"model": MEASURED, "from": model, "parameters": settings, "stream": False}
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


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawTextHelpFormatter)
    parser.add_argument("meetings", nargs="*", help="names; without any, all that are not kept apart")
    parser.add_argument("--name", required=True, help="what to call this run")
    parser.add_argument("--apart", action="store_true", help="the meetings kept apart, before a release")
    parser.add_argument("--model", default=RECOMMENDED_OLLAMA, help="a model in Ollama")
    parser.add_argument("--temperature", type=float, default=0)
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
        digest = prepare_model(client, args.model, args.temperature, args.seed)
        version = client.get("/api/version").raise_for_status().json()["version"]

    logging.basicConfig(level=logging.WARNING)
    out = OUT / args.name
    out.mkdir(parents=True, exist_ok=True)
    how = {
        "model": args.model, "digest": digest, "ollama": version, "temperature": args.temperature,
        "seed": args.seed, "context": settings.ollama_num_ctx,
    }  # fmt: skip
    for name in names:
        if (out / f"{name}.md").is_file():
            continue
        try:
            body, spent = summarize(found[name], engine, settings)
            (out / f"{name}.md").write_text(body + "\n", encoding="utf-8")
            facts = how | {"spent": spent}
        except EngineError as exc:
            facts = how | {"error": str(exc)}
        (out / f"{name}.json").write_text(json.dumps(facts, indent=1) + "\n", encoding="utf-8")
        print(f"{name}: {facts.get('spent', facts.get('error'))}", flush=True)


if __name__ == "__main__":
    main()
