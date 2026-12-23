"""Manual check of the two-track recorder on real devices, on Windows or Linux.

    uv run --extra audio python scripts/record_smoke.py OUT_DIR [SECONDS] [--mic NAME] [--system NAME]
    uv run --extra audio python scripts/record_smoke.py --list

Play something and speak while it runs; plug or unplug a headset to test device changes.
"""
import argparse
import logging
import time
from pathlib import Path

import numpy as np
import soundfile as sf

from meetingnotes.app import system_devices, system_sources
from meetingnotes.config import Settings
from meetingnotes.recorder import Recorder


def describe(path: Path) -> str:
    data, rate = sf.read(path, dtype="float32")
    peak = float(np.max(np.abs(data))) if len(data) else 0.0
    peak_db = 20 * np.log10(peak) if peak > 0 else float("-inf")
    return f"{path}  {len(data) / rate:.2f} s  peak {peak_db:.1f} dBFS"


def main() -> None:
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    parser.add_argument("out_dir", type=Path, nargs="?", help="folder for mic.wav and system.wav")
    parser.add_argument("seconds", type=float, nargs="?", default=10.0)
    parser.add_argument("--mic", default="", help="microphone name; empty means the system default")
    parser.add_argument("--system", default="", help="output device name; empty means the system default")
    parser.add_argument("--list", action="store_true", help="list device names and exit")
    args = parser.parse_args()

    if args.list:
        devices = system_devices()
        print("Microphones:", *devices.mic, sep="\n  ")
        print("Outputs:", *devices.system, sep="\n  ")
        return
    if args.out_dir is None:
        parser.error("out_dir is required")

    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s %(message)s")
    mic, system = system_sources(Settings(mic_device=args.mic, system_device=args.system))
    recorder = Recorder(args.out_dir, mic, system)
    recorder.start()
    try:
        deadline = time.monotonic() + args.seconds
        while time.monotonic() < deadline:
            time.sleep(1)
            status = recorder.status()
            active = f"mic={status.mic_active}  system={status.system_active}"
            print(f"{status.elapsed_ms / 1000:5.1f} s  {active}")
    except KeyboardInterrupt:
        pass
    result = recorder.stop()
    print(describe(result.mic_path))
    print(describe(result.system_path))


if __name__ == "__main__":
    main()
