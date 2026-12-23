"""Transcribes the samples with the app's own speech code, scores them and writes a report.

  uv run python run.py                                   every sample, as the app ships
  uv run python run.py --name cpu --set openvino_device=CPU
  uv run python run.py en_ES2004a --words                 with the sample's word list, as a user would have

Everything stays in out/ on this PC. Nothing is sent anywhere.
"""

import argparse
import json
import time
from dataclasses import asdict, dataclass, fields
from pathlib import Path

import soundfile as sf
from meetingnotes.config import Settings
from meetingnotes.transcribe_openvino import OpenVinoTranscriber

from report import write_report
from score import Line, Score, Word, compare

HERE = Path(__file__).parent
DATA = HERE / "data"
OUT = HERE / "out"


@dataclass(frozen=True)
class Result:
    sample: str
    language: str
    device: str
    audio_s: float
    run_s: float
    speech_s: float
    score: Score


class Recorder(OpenVinoTranscriber):
    """The app's transcriber, which also remembers the stretches of sound it gave the model."""

    heard: list[tuple[float, float]] = []

    def _windows(self, audio):
        self.heard = super()._windows(audio)
        return self.heard


def read_reference(sample: Path) -> list[Word]:
    timed = sample.with_suffix(".ref.json")
    if timed.is_file():
        return [Word(**w) for w in json.loads(timed.read_text(encoding="utf-8"))]
    return [Word(w) for w in sample.with_suffix(".ref.txt").read_text(encoding="utf-8").split()]


def read_terms(sample: Path) -> list[str]:
    path = sample.with_suffix(".terms.txt")
    if not path.is_file():
        return []
    return [line.strip() for line in path.read_text(encoding="utf-8").splitlines() if line.strip()]


def run_sample(transcriber: Recorder, sample: Path, use_words: bool) -> Result:
    # The start of the name is the language: en_ES2004a.wav.
    language = sample.stem.split("_")[0]
    terms = read_terms(sample)
    began = time.perf_counter()
    transcript = transcriber.transcribe(
        sample, "system", language=language, hotwords=terms if use_words else None
    )
    run_s = time.perf_counter() - began
    lines = [Line(s.start_ms / 1000, s.end_ms / 1000, s.text) for s in transcript.segments]
    windows = transcriber.heard
    score = compare(read_reference(sample), lines, windows=windows, terms=terms)
    return Result(
        sample=sample.stem,
        language=language,
        device=transcriber.device or "not used",
        audio_s=sf.info(str(sample)).duration,
        run_s=run_s,
        speech_s=sum(end - start for start, end in windows),
        score=score,
    )


def setting(text: str) -> tuple[str, object]:
    key, equals, value = text.partition("=")
    if not equals or key not in {f.name for f in fields(Settings)}:
        raise argparse.ArgumentTypeError(f"not a setting of the app: {text}")
    try:
        return key, json.loads(value)
    except json.JSONDecodeError:
        return key, value


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawTextHelpFormatter)
    parser.add_argument("samples", nargs="*", help="names without .wav; every sample when left out")
    parser.add_argument("--name", default="as-shipped", help="what to call this run")
    parser.add_argument("--set", action="append", type=setting, default=[], metavar="KEY=VALUE")
    parser.add_argument("--words", action="store_true", help="give the model each sample's word list")
    args = parser.parse_args()

    found = {p.stem: p for p in sorted(DATA.glob("*.wav"))}
    missing = [name for name in args.samples if name not in found]
    if missing or not found:
        parser.error(f"no such sample in {DATA}: {', '.join(missing) or 'it is empty, see README.md'}")
    transcriber = Recorder(Settings(**dict(args.set)), cache_dir=OUT / "model-cache")

    results = []
    for name in args.samples or found:
        result = run_sample(transcriber, found[name], args.words)
        results.append(result)
        print(
            f"{name}: {result.score.error_rate:.1%} wrong, {result.audio_s / result.run_s:.1f} x real time",
            flush=True,
        )
    folder = OUT / args.name
    folder.mkdir(parents=True, exist_ok=True)
    (folder / "results.json").write_text(
        json.dumps([asdict(r) for r in results], ensure_ascii=False, indent=1), encoding="utf-8"
    )
    print(write_report(folder / "report.html", args.name, results))


if __name__ == "__main__":
    main()
