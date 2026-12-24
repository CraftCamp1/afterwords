"""Temporary: lists the microphones and opens the recorder's sources over and over at the same time."""
import subprocess, sys, threading, time

def child():
    from meetingnotes.config import Settings
    from meetingnotes.recorder.wasapi import list_devices, open_sources
    end = time.monotonic() + 12
    counts = {"listed": 0, "recorded": 0, "errors": 0}
    def listing():
        while time.monotonic() < end:
            try:
                list_devices(); counts["listed"] += 1
            except Exception as exc:
                counts["errors"] += 1; print("list", type(exc).__name__, exc, flush=True)
    thread = threading.Thread(target=listing); thread.start()
    while time.monotonic() < end:
        sources = open_sources(Settings())
        try:
            for source in sources: source.open()
            time.sleep(0.05)
            for source in sources: source.read()
            counts["recorded"] += 1
        except Exception as exc:
            counts["errors"] += 1; print("record", type(exc).__name__, exc, flush=True)
        finally:
            for source in sources: source.close()
    thread.join(); print(counts, flush=True)

if sys.argv[1:] == ["child"]:
    child()
else:
    codes = []
    for _ in range(8):
        run = subprocess.run([sys.executable, __file__, "child"], capture_output=True, text=True, timeout=120)
        codes.append(run.returncode); print(run.returncode, run.stdout[-400:].strip(), run.stderr[-300:].strip(), flush=True)
    print("ENDS", codes)
