"""Five minutes of debate from the Norwegian Parliament Speech Corpus, with who said what.

  uv run python prepare_npsc.py                 the default day
  uv run python prepare_npsc.py 20170207        this one

Reads <day>.json and <day>_16K_mp3.tar.gz from data/npsc/ (see README.md). The corpus has one clip per
sentence; they are put back in order with the pause between them, but never more than MAX_PAUSE_S. It
gives times per sentence, so a word gets its share of the sentence's time.
"""

import io
import json
import sys
import tarfile
from pathlib import Path

import numpy as np
import soundfile as sf

DATA = Path(__file__).parent / "data"
SOURCE = DATA / "npsc"
DAYS = ("20170207",)
SECONDS = 300
# The first minutes are the president reading formalities.
SKIP_S = 600
MAX_PAUSE_S = 1.5
RATE = 16_000


def place(sentences: list[dict], lengths: dict[str, float]) -> list[tuple[dict, float]]:
    """Each sentence with its start in the sample, until SECONDS are filled."""
    placed: list[tuple[dict, float]] = []
    at, previous_end = 0.0, None
    for sentence in sentences:
        if previous_end is not None:
            pause = (sentence["start_time"] - previous_end) / 1000
            at += min(max(pause, 0.0), MAX_PAUSE_S)
        length = lengths[sentence["path"]]
        if at + length > SECONDS:
            break
        placed.append((sentence, at))
        at += length
        previous_end = sentence["end_time"]
    return placed


def timed_words(text: str, start: float, length: float, speaker: str) -> list[dict]:
    parts = text.split()
    step = length / len(parts) if parts else 0.0
    return [
        {"text": p, "start": start + i * step, "end": start + (i + 1) * step, "speaker": speaker}
        for i, p in enumerate(parts)
    ]


def names_in(texts: list[str]) -> list[str]:
    """Capitalized words that do not start a sentence, in order."""
    found = [w.strip(".,-") for text in texts for w in text.split()[1:] if w[:1].isupper() and len(w) > 2]
    return list(dict.fromkeys(found))


def main() -> None:
    for day in sys.argv[1:] or DAYS:
        rows = [json.loads(line) for line in (SOURCE / f"{day}.json").open(encoding="utf-8")]
        # Nynorsk sentences are left out: the model writes Bokmål, so nearly every word would differ.
        rows = [
            r for r in rows if r["start_time"] >= SKIP_S * 1000 and r["sentence_language_code"] == "nb-NO"
        ]
        rows.sort(key=lambda r: r["start_time"])
        # Far more than fits, so that only this part of the archive is decoded.
        rows = [r for r in rows if r["start_time"] < (SKIP_S + 6 * SECONDS) * 1000]
        wanted = {f"{r['path']}.mp3": r["path"] for r in rows}
        clips: dict[str, np.ndarray] = {}
        with tarfile.open(SOURCE / f"{day}_16K_mp3.tar.gz") as archive:
            for member in archive:
                if member.name in wanted:
                    clip, rate = sf.read(io.BytesIO(archive.extractfile(member).read()), dtype="float32")
                    if rate != RATE:
                        raise SystemExit(f"{member.name}: expected {RATE} Hz, got {rate}")
                    clips[wanted[member.name]] = clip
        rows = [r for r in rows if r["path"] in clips]
        placed = place(rows, {path: len(clip) / RATE for path, clip in clips.items()})
        audio = np.zeros(SECONDS * RATE, dtype="float32")
        words: list[dict] = []
        for row, at in placed:
            clip = clips[row["path"]]
            first = round(at * RATE)
            audio[first : first + len(clip)] = clip[: len(audio) - first]
            words += timed_words(row["text"], at, len(clip) / RATE, row["speaker_name"])
        sample = DATA / f"no_{day}"
        sf.write(sample.with_suffix(".wav"), audio, RATE)
        sample.with_suffix(".ref.json").write_text(json.dumps(words, ensure_ascii=False), encoding="utf-8")
        names = names_in([r["text"] for r, _ in placed])
        sample.with_suffix(".terms.txt").write_text("\n".join(names), encoding="utf-8")
        print(f"{day}: {len(words)} words, {len(names)} names, {len(placed)} sentences")


if __name__ == "__main__":
    main()
