"""Run by the installed app's Python: whole meetings, microphone only, through the app's own command line."""

import json
import re
import subprocess
import sys
import time
from pathlib import Path

VOICES = Path(sys.argv[1])
samples = json.loads((VOICES / "voices.json").read_text(encoding="utf-8"))
pick = [s for s in samples if "far away" in s["kind"]][:4] + [s for s in samples if "one person" in s["kind"]][:1]


def app(*args):
    run = subprocess.run(
        [sys.executable, "-I", "-B", "-X", "utf8", "-m", "meetingnotes.cli", *args],
        capture_output=True, text=True, encoding="utf-8", errors="replace",
    )
    return run.returncode, run.stdout + run.stderr


print(app("speakers", "status")[1])
wrong = 0
for s in pick:
    began = time.perf_counter()
    code, out = app("import", str(VOICES / f"{s['name']}.wav"), "--title", s["name"], "--label-speakers", "--no-process")
    number = re.search(r"\b(\d+)\b", out).group(1)
    code, out = app("worker", "--once")
    code, shown = app("show", number, "--transcript")
    labels = sorted(set(re.findall(r"(?:^|\W)(Speaker \d+|me)(?=\W)", shown, re.M)))
    good = len(labels) == s["people"]
    wrong += not good
    print("ok  " if good else "FAIL", s["name"], s["kind"], "people", s["people"], "found", labels,
          f"{time.perf_counter() - began:.0f} s", flush=True)
    if not good:
        print("\n".join(line[:160] for line in (out + shown).splitlines()[:40]))
print(app("speakers", "status")[1])
raise SystemExit(wrong)
