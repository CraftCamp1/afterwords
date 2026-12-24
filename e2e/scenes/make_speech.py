"""Speaks the lines of talk.json with synthetic voices and writes speech/<line>.ogg.

Only needed after a change of talk.json. The voices are Piper's, as packed by sherpa-onnx:
  curl -L https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/<voice>.tar.bz2 | tar xj
  uv run --no-project --with "sherpa-onnx<2" --with soundfile --with numpy make_speech.py <the folder with both>
sherpa-onnx 2.0 loads these voices but stays silent.
"""

import json
import sys
from pathlib import Path

import numpy as np
import sherpa_onnx
import soundfile as sf

HERE = Path(__file__).parent
ENGLISH = "vits-piper-en_US-libritts_r-medium"  # LibriTTS-R, CC BY 4.0
NORWEGIAN = "vits-piper-no_NO-talesyntese-medium"  # Språkbanken's talesyntese, CC0
VOICES = {"me": (ENGLISH, 10), "kari": (ENGLISH, 57), "ola": (ENGLISH, 200), "norsk": (NORWEGIAN, 0)}


def load(folder: Path) -> sherpa_onnx.OfflineTts:
    vits = sherpa_onnx.OfflineTtsVitsModelConfig(
        model=str(next(folder.glob("*.onnx"))),
        tokens=str(folder / "tokens.txt"),
        data_dir=str(folder / "espeak-ng-data"),
    )
    return sherpa_onnx.OfflineTts(
        sherpa_onnx.OfflineTtsConfig(model=sherpa_onnx.OfflineTtsModelConfig(vits=vits, num_threads=4))
    )


def main(voices: Path) -> None:
    models = {name: load(voices / name) for name in (ENGLISH, NORWEGIAN)}
    (HERE / "speech").mkdir(exist_ok=True)
    for line, (person, text) in json.loads((HERE / "talk.json").read_text(encoding="utf-8")).items():
        model, voice = VOICES[person]
        made = models[model].generate(text, sid=voice, speed=0.85)
        sound = np.array(made.samples, dtype=np.float32)
        loud = np.flatnonzero(np.abs(sound) > 0.01 * np.abs(sound).max())
        sound = sound[loud[0] : loud[-1] + 1]
        sf.write(HERE / "speech" / f"{line}.ogg", 0.5 * sound / np.abs(sound).max(), made.sample_rate, "VORBIS")


if __name__ == "__main__":
    main(Path(sys.argv[1]))
