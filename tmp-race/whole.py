"""Temporary: a processor that refuses the speech model's newest instructions still gets a transcript (#172)."""
import logging, os, subprocess, sys, tempfile, time
from pathlib import Path

import numpy as np
import soundfile as sf

from meetingnotes import store  # first: it turns OpenVINO's telemetry off
import openvino as ov
from meetingnotes.config import Settings
from meetingnotes.db.connection import connect, migrate
from meetingnotes.transcribe_openvino import OpenVinoTranscriber
from meetingnotes.worker_process import WorkerProcess


def sound(path):
    speech, rate = sf.read(next(Path(__file__).parent.glob("*.ogg")))
    at = np.arange(int(len(speech) / rate * 16000)) * rate / 16000
    sf.write(path, np.tile(np.interp(at, np.arange(len(speech)), speech), 4), 16000, subtype="PCM_16")


def main():
    if sys.argv[1:] == ["once"]:
        wav = Path(tempfile.mkdtemp()) / "mic.wav"
        sound(wav)
        print(OpenVinoTranscriber(Settings(openvino_device="CPU")).transcribe(wav, "mic", language="en").segments[0].text)
        sys.exit(0)

    core = ov.Core()
    print("CPU", core.get_property("CPU", "FULL_DEVICE_NAME"), core.get_property("CPU", "OPTIMIZATION_CAPABILITIES"))
    OpenVinoTranscriber(Settings()).download_model()
    code = subprocess.run([sys.executable, __file__, "once"], capture_output=True).returncode
    print("the model by itself ends with", hex(code & 0xFFFFFFFF), flush=True)

    data = Path(tempfile.mkdtemp())
    folder = data / "audio" / "1"
    folder.mkdir(parents=True)
    for track in ("mic", "system"):
        sound(folder / f"{track}.wav")
    conn = connect(data / "meetingnotes.db")
    migrate(conn)
    meeting = store.create_meeting(conn, title="Trial", space="work", engine="ollama", audio_dir=str(folder))
    store.update_meeting(conn, meeting.id, status="queued", language="en", label_speakers=False)
    job = store.enqueue_job(conn, meeting.id)
    logging.basicConfig(level=logging.INFO, stream=sys.stdout, format="%(message)s")
    worker = WorkerProcess(data)
    worker.start()
    began = time.monotonic()
    while time.monotonic() - began < 240 and store.get_job(conn, job.id).state not in ("done", "failed"):
        time.sleep(1)
    worker.stop()
    end = store.get_job(conn, job.id)
    lines = store.get_segments(conn, meeting.id)
    print("job", end.state, end.step, end.error, "attempts", end.attempts, "after", round(time.monotonic() - began), "s;", len(lines), "lines:", lines[0].text if lines else None)
    for log in data.rglob("*.log"):
        print(log.name, *[l for l in log.read_text(encoding="utf-8", errors="replace").splitlines() if "openvino" in l or "WARN" in l][-12:], sep="\n  ")
    sys.exit(0 if lines else 1)


if __name__ == "__main__":
    main()
