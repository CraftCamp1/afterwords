"""Compares the speech stretches of the OpenVINO transcriber's voice detection (the model shipped with
the package, run by OpenVINO) with faster-whisper's (onnxruntime), with the options the transcriber
uses. Prints the stretches in seconds, the largest difference in ms and the time each took; never any
text.

    uv run --no-sync python scripts/vad_compare.py speech.wav [more.wav ...]

The WAVs must be 16 kHz mono. Without faster-whisper installed only the new stretches are printed.
"""

import argparse
import time
from pathlib import Path

from meetingnotes.transcribe import SAMPLE_RATE, load_audio
from meetingnotes.transcribe_openvino import MIN_SILENCE_MS, SPEECH_PAD_MS, silero_regions


def main() -> int:
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    parser.add_argument("wav", type=Path, nargs="+", help="16 kHz mono WAV")
    parser.add_argument("--repeat", type=int, default=3, help="runs per implementation, best time kept")
    args = parser.parse_args()
    old_fn = faster_whisper_regions()
    worst = 0.0
    for path in args.wav:
        audio = load_audio(path)
        print(f"{path.name}: {len(audio) / SAMPLE_RATE:.1f} s")
        new, new_s = timed(lambda a=audio: silero_regions(a), args.repeat)
        print(f"  new ({new_s:.3f} s): {fmt(new)}")
        if old_fn is None:
            print("  faster-whisper is not installed: nothing to compare with")
            continue
        old, old_s = timed(lambda a=audio, f=old_fn: f(a), args.repeat)
        print(f"  old ({old_s:.3f} s): {fmt(old)}")
        if len(old) != len(new):
            print(f"  DIFFERENT number of stretches: {len(old)} old, {len(new)} new")
            worst = float("inf")
            continue
        pairs = zip(old, new, strict=True)
        diff = max((abs(a - b) for o, n in pairs for a, b in zip(o, n, strict=True)), default=0.0) * 1000
        worst = max(worst, diff)
        print(f"  {len(new)} stretches, largest difference {diff:.1f} ms")
    print(f"largest difference over all files: {worst:.1f} ms")
    return 0


def faster_whisper_regions():
    try:
        from faster_whisper.vad import VadOptions, get_speech_timestamps
    except ImportError:
        return None
    options = VadOptions(min_silence_duration_ms=MIN_SILENCE_MS, speech_pad_ms=SPEECH_PAD_MS)

    def detect(audio):
        stretches = get_speech_timestamps(audio, options)
        return [(s["start"] / SAMPLE_RATE, s["end"] / SAMPLE_RATE) for s in stretches]

    return detect


def timed(fn, repeat: int):
    best = float("inf")
    for _ in range(max(1, repeat)):
        start = time.perf_counter()
        result = fn()
        best = min(best, time.perf_counter() - start)
    return result, best


def fmt(stretches) -> str:
    return ", ".join(f"{a:.3f}-{b:.3f}" for a, b in stretches) or "none"


if __name__ == "__main__":
    raise SystemExit(main())
