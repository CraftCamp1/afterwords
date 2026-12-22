"""Temporary: public sherpa-onnx speech samples joined into one 16 kHz mono file. make_audio.py <out> <seconds>"""
import sys, urllib.request
import numpy as np, soundfile as sf
base = "https://github.com/k2-fsa/sherpa-onnx/releases/download/speaker-segmentation-models/"
parts = []
for n in ("1-two-speakers-en.wav", "2-two-speakers-en.wav", "3-two-speakers-en.wav"):
    urllib.request.urlretrieve(base + n, n)
    a, rate = sf.read(n, dtype="float32"); assert rate == 16000 and a.ndim == 1
    print(n, len(a) / rate); parts += [a, np.zeros(rate * 6, "float32")]
a = np.concatenate(parts); want = int(sys.argv[2]) * 16000
sf.write(sys.argv[1], np.tile(a, want // len(a) + 1)[:want], 16000, subtype="PCM_16")
