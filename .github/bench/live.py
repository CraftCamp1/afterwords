"""Temporary: a public recording written in real time while live.py follows it, against the whole one."""
import json, platform, sys, threading, time
from pathlib import Path
import jiwer, numpy as np, soundfile as sf
sys.path.insert(0, "src")
from meetingnotes import store
from meetingnotes.app import build_deps
from meetingnotes.config import Settings
from meetingnotes.core import merge
from meetingnotes.live import LiveTranscript, recorded_s
from meetingnotes.recorder.core import TrackWriter
from meetingnotes.jobqueue import JobRunner
R = 16000
norm = jiwer.Compose([jiwer.ToLowerCase(), jiwer.RemovePunctuation(), jiwer.RemoveMultipleSpaces(), jiwer.Strip(), jiwer.ReduceToListOfListOfWords()])
wer = lambda ref, hyp: round(100 * jiwer.wer(ref, hyp, reference_transform=norm, hypothesis_transform=norm), 1)
say = lambda **k: print("RESULT", json.dumps(k), flush=True)
sound, _ = sf.read("no.wav", dtype="float32"); ref = open("no.txt", encoding="utf-8").read()
say(cpu=platform.processor(), seconds=len(sound) / R)
two = sys.argv[1] == "two"
folder = Path("data"); folder.mkdir()
deps = build_deps(folder, Settings(transcriber="openvino", openvino_device="CPU"), engine_for=lambda n: None)
t0 = time.time(); whole = deps.transcriber.transcribe(Path("no.wav"), "mic", language="no")
whole_text = " ".join(s.text for s in whole.segments)
say(how="whole", run_s=round(time.time() - t0, 1), wer=wer(ref, whole_text))
conn = deps.connect()
m = store.create_meeting(conn, title="x", space="personal", engine="ollama")
audio = deps.audio_dir_for(m.id); audio.mkdir(parents=True); store.update_meeting(conn, m.id, audio_dir=str(audio))
writers = {t: TrackWriter(audio / f"{t}.wav") for t in ("mic", "system")}
half = np.roll(sound, len(sound) // 2)
start = time.time(); ended = threading.Event()
def record():
    at = 0
    while at < len(sound):
        to = min(len(sound), int((time.time() - start) * R))
        writers["mic"].write(sound[at:to], R)
        writers["system"].write(half[at:to] if two else np.zeros(to - at, "float32"), R)
        at = to; time.sleep(0.05)
    ended.set()
threading.Thread(target=record).start()
live, busy, late, seen = LiveTranscript(deps.pipeline_context(conn)), 0.0, [], 0
while not ended.is_set():
    t = time.time(); worked = live.step(); busy += time.time() - t
    segs = store.get_segments(conn, m.id)
    if len(segs) > seen:
        newest = sorted(segs, key=lambda s: s.id)[seen:]
        late += [round(time.time() - start - s.end_ms / 1000, 1) for s in newest]; seen = len(segs)
    if not worked: time.sleep(5)
done = store.live_transcript(conn, m.id)
say(how="live " + sys.argv[1], state=done.state, mic_s=done.mic_ms / 1000, system_s=done.system_ms / 1000, lines=seen,
    busy_share=round(busy / (time.time() - start), 2), late_median=float(np.median(late)), late_max=max(late), language=store.get_meeting(conn, m.id).language)
for w in writers.values(): w.close()
store.update_meeting(conn, m.id, status="queued"); store.enqueue_job(conn, m.id)
t0 = time.time()
from meetingnotes import pipeline
pipeline.transcribe(deps.pipeline_context(conn), m.id, lambda p: None)
mic = " ".join(s.text for s in store.get_segments(conn, m.id, track="mic"))
say(how="after stop", run_s=round(time.time() - t0, 1), wer=wer(ref, mic), wer_against_whole=wer(whole_text, mic))
