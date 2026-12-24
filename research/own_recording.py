"""Records the microphone or the computer's own sound the way AfterWords does, for a number of seconds."""
import sys
import time

import pyaudiowpatch as pyaudio

what, seconds = sys.argv[1], float(sys.argv[2])
pa = pyaudio.PyAudio()
device = pa.get_default_wasapi_loopback() if what == "computer" else pa.get_default_wasapi_device(d_in=True)
stream = pa.open(format=pyaudio.paFloat32, channels=device["maxInputChannels"], rate=int(device["defaultSampleRate"]),
                 input=True, input_device_index=device["index"], stream_callback=lambda *_: (None, pyaudio.paContinue))
print("   recording", device["name"], flush=True)
time.sleep(seconds)
stream.close()
pa.terminate()
