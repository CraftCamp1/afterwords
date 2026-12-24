"""Temporary: does the speech model run on this processor?"""
import os, subprocess, sys, tempfile, time
from pathlib import Path

VARIANTS = {
    "default": ({}, {}),
    "f32": ({}, {"INFERENCE_PRECISION_HINT": "f32"}),
    "isa avx2": ({"ONEDNN_MAX_CPU_ISA": "AVX2", "DNNL_MAX_CPU_ISA": "AVX2"}, {}),
    "isa avx512_core": ({"ONEDNN_MAX_CPU_ISA": "AVX512_CORE", "DNNL_MAX_CPU_ISA": "AVX512_CORE"}, {}),
}

def child(name):
    import faulthandler; faulthandler.enable()
    import soundfile as sf
    from meetingnotes.config import Settings
    from meetingnotes.transcribe_openvino import OpenVinoTranscriber
    speech = next(Path(sys.argv[0]).parent.glob("*.ogg"))
    wav = Path(tempfile.mkdtemp()) / "mic.wav"
    import numpy as np
    sound, rate = sf.read(speech)
    at = np.arange(int(len(sound) / rate * 16000)) * rate / 16000
    sf.write(wav, np.tile(np.interp(at, np.arange(len(sound)), sound), 4), 16000, subtype='PCM_16')
    t = OpenVinoTranscriber(Settings(openvino_device="CPU"))
    extra = VARIANTS[name][1]
    t._properties = lambda: dict(extra)
    began = time.monotonic()
    done = t.transcribe(wav, "mic", language="en")
    print(round(time.monotonic() - began, 1), "s", [s.text for s in done.segments])

if sys.argv[1:]:
    child(sys.argv[1])
else:
    import openvino as ov
    core = ov.Core()
    print("CPU", core.get_property("CPU", "FULL_DEVICE_NAME"), core.get_property("CPU", "OPTIMIZATION_CAPABILITIES"), "openvino", ov.__version__)
    from meetingnotes.config import Settings
    from meetingnotes.transcribe_openvino import OpenVinoTranscriber
    OpenVinoTranscriber(Settings()).download_model()
    for name, (env, _) in VARIANTS.items():
        run = subprocess.run([sys.executable, __file__, name], capture_output=True, text=True, timeout=600, env={**os.environ, **env})
        print("==", name, "code", run.returncode, run.stdout[-300:].strip(), "\n".join(run.stderr.splitlines()[-25:]) if run.returncode else "", flush=True)
