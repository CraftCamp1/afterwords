"""Temporary: speed and word error rate of one OpenVINO speech model through the service. models.py <repo id>"""
import json, re, sys, time
import jiwer, soundfile as sf
from pathlib import Path
from huggingface_hub import HfApi
from meetingnotes.config import Settings
from meetingnotes.transcribe_openvino import OpenVinoTranscriber
def norm(t): return re.sub(r"\s+", " ", re.sub(r"[^\w\s']", " ", t.lower().replace("-", " "))).strip()
name = sys.argv[1]; info = HfApi().model_info(name, files_metadata=True)
print("RESULT " + json.dumps({"model": name, "sha": info.sha, "bytes": sum(f.size or 0 for f in info.siblings), "license": info.card_data and info.card_data.get("license")}), flush=True)
tr = OpenVinoTranscriber(Settings(openvino_model=name, openvino_model_revision=info.sha, openvino_device="CPU"))
t = time.perf_counter(); tr._pipeline(); print("RESULT load", round(time.perf_counter() - t, 1), flush=True)
for lang in ("en", "no"):
    wav = Path(f"{lang}.wav"); t = time.perf_counter(); found = tr.detect_meeting_language([wav]); d = time.perf_counter() - t
    t = time.perf_counter(); res = tr.transcribe(wav, "system", language=lang); s = time.perf_counter() - t
    text = " ".join(x.text for x in res.segments)
    print("RESULT " + json.dumps({"lang": lang, "found": found, "detect_s": round(d, 1), "run_s": round(s, 1), "speed_x": round(sf.info(str(wav)).duration / s, 2),
          "wer": round(jiwer.wer(norm(Path(f"{lang}.txt").read_text(encoding="utf-8")), norm(text)), 3)}), flush=True)
