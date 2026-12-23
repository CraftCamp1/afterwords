"""The first five minutes of some AMI meetings, with who said each word and when.

  uv run python prepare_ami.py                      the default meetings
  uv run python prepare_ami.py ES2004a IS1009b      these ones

Reads <meeting>.Mix-Headset.wav and ami_public_manual_1.6.2.zip from data/ami/ (see README.md).
"""

import html
import json
import re
import sys
import zipfile
from pathlib import Path

import soundfile as sf

DATA = Path(__file__).parent / "data"
SOURCE = DATA / "ami"
ANNOTATIONS = "ami_public_manual_1.6.2.zip"
MEETINGS = ("ES2004a", "IS1009b", "TS3003c")
SECONDS = 300
RATE = 16_000


def read_words(xml: str, speaker: str) -> list[dict]:
    words = []
    for attrs, text in re.findall(r"<w ([^>]*)>([^<]*)</w>", xml):
        start = re.search(r'starttime="([\d.]+)"', attrs)
        end = re.search(r'endtime="([\d.]+)"', attrs)
        if not start or not end or 'punc="true"' in attrs:
            continue
        words.append(
            {
                "text": html.unescape(text),
                "start": float(start.group(1)),
                "end": float(end.group(1)),
                "speaker": speaker,
            }
        )
    return words


def main() -> None:
    with zipfile.ZipFile(SOURCE / ANNOTATIONS) as annotations:
        for meeting in sys.argv[1:] or MEETINGS:
            audio, rate = sf.read(SOURCE / f"{meeting}.Mix-Headset.wav", frames=SECONDS * RATE, dtype="int16")
            if rate != RATE:
                raise SystemExit(f"{meeting}: expected {RATE} Hz, got {rate}")
            words = []
            for name in annotations.namelist():
                match = re.search(rf"words/{re.escape(meeting)}\.(\w+)\.words\.xml$", name)
                if match:
                    words += read_words(annotations.read(name).decode("iso-8859-1"), match.group(1))
            words = sorted((w for w in words if w["end"] <= SECONDS), key=lambda w: w["start"])
            sf.write(DATA / f"en_{meeting}.wav", audio, RATE)
            (DATA / f"en_{meeting}.ref.json").write_text(json.dumps(words), encoding="utf-8")
            print(f"{meeting}: {len(words)} words")


if __name__ == "__main__":
    main()
