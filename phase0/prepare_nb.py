"""Join FLEURS Norwegian (nb_no) test clips into one 10-minute sample with its reference text."""
import csv
from pathlib import Path

import numpy as np
import soundfile as sf

DATA = Path(__file__).parent / "data"
SRC = DATA / "fleurs_nb"
SECONDS = 600

chunks, refs, total = [], [], 0.0
pause = np.zeros(8000, dtype="float32")
with open(SRC / "test.tsv", encoding="utf-8") as f:
    for row in csv.reader(f, delimiter="\t", quoting=csv.QUOTE_NONE):
        wav = SRC / "test" / row[1]
        if not wav.exists():
            continue
        audio, rate = sf.read(wav, dtype="float32")
        assert rate == 16000
        chunks += [audio, pause]
        refs.append(row[2])
        total += len(audio) / rate + 0.5
        if total >= SECONDS:
            break

sf.write(DATA / "nb_10min.wav", np.concatenate(chunks), 16000)
(DATA / "nb_10min.ref.txt").write_text(" ".join(refs), encoding="utf-8")
print(f"{total:.0f} s, {len(refs)} clips")
