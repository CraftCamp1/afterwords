"""Temporary: times transcription and speaker labels with the installed packages. bench.py <wav> <label>"""
import json, logging, sys, tempfile, time
from importlib.metadata import version
from pathlib import Path
import numpy as np, soundfile as sf
logging.basicConfig(level=logging.INFO, format="%(relativeCreated)d %(name)s %(message)s")
from meetingnotes.config import Settings
from meetingnotes.transcribe_openvino import OpenVinoTranscriber
import meetingnotes.app as app
wav, label = Path(sys.argv[1]), sys.argv[2]
out = {"label": label, "openvino": version("openvino"), "sherpa": version("sherpa-onnx"),
       "audio_s": round(sf.info(str(wav)).duration)}
cache = Path(tempfile.gettempdir()) / f"cache-{out['openvino']}"
out["cache"] = cache.exists()
tr = OpenVinoTranscriber(Settings(), cache_dir=cache)
t0 = time.perf_counter(); at = lambda: round(time.perf_counter() - t0, 1)
tr.prepare(lambda p: None)
language = tr.detect_meeting_language([wav]); out["detect_s"], out["language"] = at(), language
seen = []
result = tr.transcribe(wav, "system", language=language, on_progress=lambda p: seen.append((at(), round(p, 3))))
out |= {"done_s": at(), "device": tr.device, "first_progress": seen[:3], "steps": len(seen),
        "segments": len(result.segments), "chars": sum(len(s.text) for s in result.segments)}
data = Path(tempfile.gettempdir()) / "models"; data.mkdir(exist_ok=True)
d = app.make_diarizer(Settings(), data); d.diarize(wav)
t1 = time.perf_counter(); turns = d.diarize(wav)
out |= {"label_s": round(time.perf_counter() - t1, 1), "voices": len({t.label for t in turns})}
print("RESULT " + json.dumps(out), flush=True)
