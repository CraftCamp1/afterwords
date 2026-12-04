import subprocess
import sys

import numpy as np
import pytest

pytest.importorskip("openvino")

from meetingnotes import silero  # noqa: E402
from meetingnotes.transcribe_openvino import silero_regions  # noqa: E402

RATE = 16_000


def silence_then_noise():
    rng = np.random.default_rng(0)
    audio = np.concatenate([np.zeros(2 * RATE), rng.normal(0, 0.1, 2 * RATE), np.zeros(RATE)])
    return audio.astype(np.float32)


def test_the_shipped_model_gives_one_probability_per_frame():
    audio = silence_then_noise()
    probs = silero.speech_probabilities(audio)

    assert probs.shape == (len(audio) // 512 + 1,)
    assert ((probs >= 0) & (probs <= 1)).all()
    assert probs[:50].max() < 0.5
    assert np.array_equal(probs, silero.speech_probabilities(audio))


def test_silence_has_no_speech():
    assert silero_regions(np.zeros(3 * RATE, dtype=np.float32)) == []


def test_the_state_carries_over_between_model_calls(monkeypatch):
    audio = silence_then_noise()
    whole = silero.speech_probabilities(audio)
    monkeypatch.setattr(silero, "BATCH_FRAMES", 7)

    assert np.allclose(silero.speech_probabilities(audio), whole, atol=1e-5)


def test_openvino_telemetry_is_opted_out_before_openvino_is_imported(monkeypatch):
    environ = {}
    monkeypatch.setattr("meetingnotes.silero.os.environ", environ)
    seen = {}

    class Core:
        def __init__(self):
            seen["optout"] = environ.get("OPENVINO_TELEMETRY_OPTOUT")

        def read_model(self, path):
            return path

        def compile_model(self, model, device, config):
            return "compiled"

    monkeypatch.setitem(sys.modules, "openvino", type(sys)("openvino"))
    sys.modules["openvino"].Core = Core
    assert silero._compiled_model.__wrapped__() == "compiled"
    assert seen["optout"] == "1"


BLOCKED = """
import sys
for name in ("faster_whisper", "av", "ctranslate2", "onnxruntime"):
    sys.modules[name] = None
import numpy as np
from meetingnotes.transcribe_openvino import silero_regions
print(silero_regions(np.zeros(16000, dtype=np.float32)))
"""


def test_voice_detection_runs_without_faster_whisper():
    result = subprocess.run([sys.executable, "-c", BLOCKED], capture_output=True, text=True, check=False)

    assert result.returncode == 0, result.stderr[-2000:]
    assert result.stdout.strip() == "[]"
