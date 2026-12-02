"""Real check of speaker labelling: downloads the pyannote models once (needs the token set with
`meetingnotes speakers set-token` and the model terms accepted), runs them on one WAV file on the CPU,
and prints the number of speakers, the time taken and the real-time factor. Never any text.

    uv run --extra speakers --extra secrets python scripts/speakers_check.py ../phase0/data/en_10min.wav

The models go to the speaker-models folder of the data folder (MEETINGNOTES_DATA_DIR, or the
default one), where the app finds them later; --cache-dir puts them elsewhere.
"""

import argparse
import logging
import time
from collections import Counter
from pathlib import Path

import soundfile as sf

from meetingnotes.config import Settings, data_dir
from meetingnotes.diarize_pyannote import PyannoteDiarizer
from meetingnotes.speakers import SpeakersUnavailableError, models_dir


def main() -> int:
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    parser.add_argument("wav", type=Path, help="16 kHz mono WAV, such as phase0/data/en_10min.wav")
    parser.add_argument(
        "--cache-dir", type=Path, help="model folder; default: the data folder's speaker-models"
    )
    parser.add_argument("--expect", type=int, default=4, help="speakers in the recording (default 4)")
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")

    folder = data_dir()
    settings = Settings.load(folder)
    cache_dir = args.cache_dir or models_dir(folder)
    seconds = sf.info(str(args.wav)).duration
    diarizer = PyannoteDiarizer(settings, cache_dir)

    last = -1

    def progress(p: float) -> None:
        nonlocal last
        if int(p * 10) != last:
            last = int(p * 10)
            print(f"  {p:4.0%}", flush=True)

    started = time.perf_counter()
    try:
        turns = diarizer.diarize(args.wav, on_progress=progress)
    except SpeakersUnavailableError as exc:
        print(f"Not run: {exc}")
        return 1
    taken = time.perf_counter() - started

    talk = Counter()
    for turn in turns:
        talk[turn.label] += (turn.end_ms - turn.start_ms) / 1000
    print(f"Audio:        {seconds / 60:.1f} min")
    print(f"Speakers:     {len(talk)} found, {args.expect} expected")
    for label, spoken in talk.most_common():
        print(f"  {label}: {spoken:.0f} s in turns")
    print(f"Turns:        {len(turns)}")
    print(f"Time taken:   {taken:.1f} s (includes loading, and the download on the first run)")
    factor = taken / seconds
    print(f"Real-time factor: {factor:.3f} (a 60-minute meeting takes about {factor * 60:.0f} min)")
    return 0 if len(talk) == args.expect else 2


if __name__ == "__main__":
    raise SystemExit(main())
