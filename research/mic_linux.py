"""Shows which program uses the microphone on Linux, with PulseAudio or PipeWire. Needs only Python.

    python3 mic_linux.py            shows it now, then every change until Ctrl+C
    python3 mic_linux.py --once     shows it now and stops

It asks the sound server for its list of recording programs. It opens no microphone and hears nothing.
"""
import ctypes
import sys
import time
from ctypes import CFUNCTYPE, POINTER, c_char_p, c_int, c_uint8, c_uint32, c_uint64, c_void_p

READY, FAILED, TERMINATED = 4, 5, 6
NO_AUTOSPAWN = 0x0001
WATCH_SOURCE_OUTPUTS = 0x0020
NO_NUMBER = 0xFFFFFFFF


class SampleSpec(ctypes.Structure):
    _fields_ = [("format", c_int), ("rate", c_uint32), ("channels", c_uint8)]


class ChannelMap(ctypes.Structure):
    _fields_ = [("channels", c_uint8), ("map", c_int * 32)]


class Volume(ctypes.Structure):
    _fields_ = [("channels", c_uint8), ("values", c_uint32 * 32)]


class SourceInfo(ctypes.Structure):
    _fields_ = [
        ("name", c_char_p), ("index", c_uint32), ("description", c_char_p), ("spec", SampleSpec),
        ("map", ChannelMap), ("owner_module", c_uint32), ("volume", Volume), ("mute", c_int),
        ("monitor_of_sink", c_uint32),
    ]


class SourceOutputInfo(ctypes.Structure):
    _fields_ = [
        ("index", c_uint32), ("name", c_char_p), ("owner_module", c_uint32), ("client", c_uint32),
        ("source", c_uint32), ("spec", SampleSpec), ("map", ChannelMap), ("buffer_usec", c_uint64),
        ("source_usec", c_uint64), ("resample_method", c_char_p), ("driver", c_char_p),
        ("proplist", c_void_p), ("corked", c_int), ("volume", Volume), ("mute", c_int),
    ]


OnSource = CFUNCTYPE(None, c_void_p, POINTER(SourceInfo), c_int, c_void_p)
OnOutput = CFUNCTYPE(None, c_void_p, POINTER(SourceOutputInfo), c_int, c_void_p)
OnEvent = CFUNCTYPE(None, c_void_p, c_int, c_uint32, c_void_p)

lib = ctypes.CDLL("libpulse.so.0")
for name, result, arguments in [
    ("pa_mainloop_new", c_void_p, []),
    ("pa_mainloop_get_api", c_void_p, [c_void_p]),
    ("pa_mainloop_iterate", c_int, [c_void_p, c_int, c_void_p]),
    ("pa_context_new", c_void_p, [c_void_p, c_char_p]),
    ("pa_context_connect", c_int, [c_void_p, c_char_p, c_int, c_void_p]),
    ("pa_context_get_state", c_int, [c_void_p]),
    ("pa_context_get_source_info_list", c_void_p, [c_void_p, OnSource, c_void_p]),
    ("pa_context_get_source_output_info_list", c_void_p, [c_void_p, OnOutput, c_void_p]),
    ("pa_context_set_subscribe_callback", None, [c_void_p, OnEvent, c_void_p]),
    ("pa_context_subscribe", c_void_p, [c_void_p, c_int, c_void_p, c_void_p]),
    ("pa_operation_unref", None, [c_void_p]),
    ("pa_proplist_gets", c_char_p, [c_void_p, c_char_p]),
]:
    function = getattr(lib, name)
    function.restype, function.argtypes = result, arguments


class Watcher:
    def __init__(self):
        self.sources, self.outputs, self.pending, self.changed = {}, [], 0, False
        self.keep = OnSource(self.on_source), OnOutput(self.on_output), OnEvent(self.on_event)
        self.loop = lib.pa_mainloop_new()
        self.context = lib.pa_context_new(lib.pa_mainloop_get_api(self.loop), b"Who uses the microphone")
        if lib.pa_context_connect(self.context, None, NO_AUTOSPAWN, None) < 0:
            sys.exit("No sound server is running.")
        while (state := lib.pa_context_get_state(self.context)) != READY:
            if state in (FAILED, TERMINATED) or lib.pa_mainloop_iterate(self.loop, 1, None) < 0:
                sys.exit("The sound server does not answer.")

    def on_source(self, _context, info, end, _data):
        if end or not info:
            self.pending -= 1
            return
        self.sources[info.contents.index] = info.contents.monitor_of_sink != NO_NUMBER

    def on_output(self, _context, info, end, _data):
        if end or not info:
            self.pending -= 1
            return
        found = info.contents

        def prop(key):
            return (lib.pa_proplist_gets(found.proplist, key) or b"").decode("utf-8", "replace")

        self.outputs.append({
            "program": prop(b"application.process.binary") or prop(b"application.name") or "unknown",
            "name": prop(b"application.name"),
            "pid": prop(b"application.process.id"),
            "sandbox": prop(b"pipewire.access.portal.app_id"),
            "stream": (found.name or b"").decode("utf-8", "replace"),
            "source": found.source,
            "part": found.client == NO_NUMBER,
            "paused": bool(found.corked),
            "muted": bool(found.mute),
        })

    def on_event(self, _context, _event, _index, _data):
        self.changed = True

    def ask(self):
        # Before asking: a change that comes while the answer is on its way must be asked about again.
        self.changed = False
        self.sources, self.outputs, self.pending = {}, [], 2
        lib.pa_operation_unref(lib.pa_context_get_source_info_list(self.context, self.keep[0], None))
        lib.pa_operation_unref(lib.pa_context_get_source_output_info_list(self.context, self.keep[1], None))
        while self.pending > 0:
            if lib.pa_mainloop_iterate(self.loop, 1, None) < 0:
                sys.exit("The sound server stopped.")
        # Left out: recording the computer's own sound, and the sound server's own parts, such as echo removal.
        return [o for o in self.outputs if not self.sources.get(o["source"], False) and not o["part"]]

    def watch(self):
        lib.pa_context_set_subscribe_callback(self.context, self.keep[2], None)
        lib.pa_operation_unref(lib.pa_context_subscribe(self.context, WATCH_SOURCE_OUTPUTS, None, None))
        while True:
            while not self.changed:
                if lib.pa_mainloop_iterate(self.loop, 1, None) < 0:
                    sys.exit("The sound server stopped.")
            yield self.ask()


def show(programs):
    print(time.strftime("%H:%M:%S"), "nobody uses the microphone" if not programs else "in use:", flush=True)
    for p in programs:
        state = ", ".join(word for word in ("paused", "muted") if p[word]) or "recording"
        print(f"   {p['program']} (\"{p['name']}\", process {p['pid'] or '?'}"
              f"{', ' + p['sandbox'] if p['sandbox'] else ''}): {state}, stream \"{p['stream']}\"", flush=True)


if __name__ == "__main__":
    watcher = Watcher()
    show(watcher.ask())
    if "--once" not in sys.argv:
        try:
            for programs in watcher.watch():
                show(programs)
        except KeyboardInterrupt:
            pass
