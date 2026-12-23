"""Temporary: does the compiled-model cache or the graphics fallback change the speed on the processor?"""
import json, os, tempfile, time
from pathlib import Path
from meetingnotes.config import Settings
from meetingnotes.transcribe_openvino import OpenVinoTranscriber
import openvino as ov
core = ov.Core()
print("RESULT cpu", core.get_property("CPU", "FULL_DEVICE_NAME"), os.cpu_count(), core.get_property("CPU", "OPTIMIZATION_CAPABILITIES"), "devices", core.available_devices, flush=True)
cache = Path(tempfile.mkdtemp())
OpenVinoTranscriber(Settings(openvino_device="CPU"))._pipeline()
for turn in (1, 2):
    for label, device, folder in (("plain", "CPU", None), ("cache", "CPU", cache), ("fallback+cache", "GPU", cache), ("fallback", "GPU", None)):
        tr = OpenVinoTranscriber(Settings(openvino_device=device), cache_dir=folder)
        t = time.perf_counter(); tr._pipeline(); load = time.perf_counter() - t
        t = time.perf_counter(); tr.detect_meeting_language([Path("en.wav")]); d = time.perf_counter() - t
        t = time.perf_counter(); res = tr.transcribe(Path("en.wav"), "system", language="en")
        print("RESULT", json.dumps({"turn": turn, "how": label, "load_s": round(load, 1), "detect_s": round(d, 1), "run_s": round(time.perf_counter() - t, 1), "lines": len(res.segments)}), flush=True)
