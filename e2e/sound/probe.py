"""Plays one tone to the speakers and another into the microphone, and says what each end hears."""
import threading, time, sys
import numpy as np
import pyaudiowpatch as pa

p = pa.PyAudio()
wasapi = p.get_host_api_info_by_type(pa.paWASAPI)
devices = [p.get_device_info_by_index(i) for i in range(p.get_device_count())]
devices = [d for d in devices if d["hostApi"] == wasapi["index"]]
for d in devices:
    print(d["index"], d["name"], "in", d["maxInputChannels"], "out", d["maxOutputChannels"], int(d["defaultSampleRate"]), "loopback" if d.get("isLoopbackDevice") else "")
for w in ("d_in", "d_out"):
    try: print("default", w, p.get_default_wasapi_device(**{w: True})["name"])
    except Exception as e: print("default", w, type(e).__name__, e)

def one(name, out):
    return next(d for d in devices if name in d["name"] and (d["maxOutputChannels"] > 0) == out and (out or d.get("isLoopbackDevice") or True))

def play(name, hz):
    d = next(x for x in devices if name in x["name"] and x["maxOutputChannels"] > 0)
    rate, ch = int(d["defaultSampleRate"]), d["maxOutputChannels"]
    t = np.arange(rate * 6) / rate
    s = np.repeat((0.3 * np.sin(2 * np.pi * hz * t)).astype(np.float32)[:, None], ch, 1)
    st = p.open(format=pa.paFloat32, channels=ch, rate=rate, output=True, output_device_index=d["index"])
    st.write(s.tobytes()); st.close()

def hear(d, seconds=3):
    got = []
    st = p.open(format=pa.paFloat32, channels=d["maxInputChannels"], rate=int(d["defaultSampleRate"]), input=True, input_device_index=d["index"],
                stream_callback=lambda b, n, t, s: (got.append(b), (None, pa.paContinue))[1])
    time.sleep(seconds); st.close()
    a = np.frombuffer(b"".join(got), np.float32).reshape(-1, d["maxInputChannels"]).mean(1)
    if not len(a): return "nothing at all"
    f = np.abs(np.fft.rfft(a)); hz = np.fft.rfftfreq(len(a), 1 / d["defaultSampleRate"])
    level = lambda x: 2 * f[(hz > x - 5) & (hz < x + 5)].max() / len(a)
    return f"{len(a) / d['defaultSampleRate']:.1f} s, peak {np.abs(a).max():.3f}, 440 Hz {level(440):.3f}, 880 Hz {level(880):.3f}"

for speakers in ("Scream", "Speakers (VB-Audio"):
    try:
        ts = [threading.Thread(target=play, args=(speakers, 440))]
        if speakers == "Scream": ts.append(threading.Thread(target=play, args=("Speakers (VB-Audio", 880)))
        [t.start() for t in ts]; time.sleep(1.5)
        for d in devices:
            if d["maxInputChannels"] > 0:
                try: print(f"440 Hz to {speakers}: {d['name']} hears", hear(d, 1.2), flush=True)
                except Exception as e: print(d["name"], type(e).__name__, e)
        [t.join() for t in ts]
    except StopIteration: print("no", speakers)
