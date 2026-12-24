"""Speaks the lines of talk.json with synthetic voices and writes speech/<line>.ogg.

Only needed after a change of talk.json, and then only for the lines that changed: a line sounds a little
different each time, and the speech model may get a word less. The voices are Piper's, trained on speech that
was recorded for this and may be used for anything: vctk (109 speakers, CC BY 4.0) and nvcc (ten Norwegian
voices, CC0). Get both, the .onnx and the .onnx.json, from https://huggingface.co/rhasspy/piper-voices
(en/en_GB/vctk/medium and no/no_NO/nvcc/medium), then:
  uv run --no-project --with piper-tts==1.9.2 --with soundfile --with numpy
    make_speech.py <the folder with them> [<line> ...]
"""

import json
import sys
from pathlib import Path

import numpy as np
import soundfile as sf
from piper_tts import PiperVoice, SynthesisConfig

HERE = Path(__file__).parent
ENGLISH, NORWEGIAN = "en_GB-vctk-medium", "no_NO-nvcc-medium"
# Voices that differ clearly and that the speech model writes with full stops: without them it puts the lines
# of two people together. The Norwegian ones do better when they are calm.
VOICES = {
    ENGLISH: {"me": 9, "kari": 44, "ola": 16, "how": {"length_scale": 1.15}},
    NORWEGIAN: {"me": 6, "kari": 9, "how": {"length_scale": 1.3, "noise_scale": 0.35, "noise_w_scale": 0.4}},
}


def main(folder: Path, only: list[str]) -> None:
    models = {name: PiperVoice.load(folder / f"{name}.onnx") for name in VOICES}
    (HERE / "speech").mkdir(exist_ok=True)
    for line, (person, text) in json.loads((HERE / "talk.json").read_text(encoding="utf-8")).items():
        if only and line not in only:
            continue
        name = NORWEGIAN if line.startswith("norsk") else ENGLISH
        how = SynthesisConfig(speaker_id=VOICES[name][person], **VOICES[name]["how"])
        pieces = list(models[name].synthesize(text, how))
        sound = np.concatenate([piece.audio_float_array for piece in pieces])
        loud = np.flatnonzero(np.abs(sound) > 0.01 * np.abs(sound).max())
        sound = sound[loud[0] : loud[-1] + 1]
        sf.write(
            HERE / "speech" / f"{line}.ogg",
            0.5 * sound / np.abs(sound).max(),
            pieces[0].sample_rate,
            "VORBIS",
        )


if __name__ == "__main__":
    main(Path(sys.argv[1]), sys.argv[2:])
