"""Shows which program uses the microphone on Linux, with PulseAudio or PipeWire. Needs only Python.

    python3 mic_linux.py            shows it now, then every change until Ctrl+C
    python3 mic_linux.py --once     shows it now and stops

It asks the sound server for its lists of recording and playing programs. It opens no microphone and hears
nothing. "plays" is how somebody who only listens shows up.
"""
import ctypes
import sys
import time
from ctypes import CFUNCTYPE, POINTER, c_char_p, c_int, c_uint8, c_uint32, c_uint64, c_void_p

READY, FAILED, TERMINATED = 4, 5, 6
NO_AUTOSPAWN = 0x0001
WATCH_PLAYING, WATCH_RECORDING = 0x0004, 0x0008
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


class SinkInputInfo(ctypes.Structure):
    _fields_ = [
        ("index", c_uint32), ("name", c_char_p), ("owner_module", c_uint32), ("client", c_uint32),
        ("sink", c_uint32), ("spec", SampleSpec), ("map", ChannelMap), ("volume", Volume),
        ("buffer_usec", c_uint64), ("sink_usec", c_uint64), ("resample_method", c_char_p),
        ("driver", c_char_p), ("mute", c_int), ("proplist", c_void_p), ("corked", c_int),
    ]


OnSource = CFUNCTYPE(None, c_void_p, POINTER(SourceInfo), c_int, c_void_p)
OnOutput = CFUNCTYPE(None, c_void_p, POINTER(SourceOutputInfo), c_int, c_void_p)
OnInput = CFUNCTYPE(None, c_void_p, POINTER(SinkInputInfo), c_int, c_void_p)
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
    ("pa_context_get_sink_input_info_list", c_void_p, [c_void_p, OnInput, c_void_p]),
    ("pa_context_set_subscribe_callback", None, [c_void_p, OnEvent, c_void_p]),
    ("pa_context_subscribe", c_void_p, [c_void_p, c_int, c_void_p, c_void_p]),
    ("pa_operation_unref", None, [c_void_p]),
    ("pa_proplist_gets", c_char_p, [c_void_p, c_char_p]),
]:
    function = getattr(lib, name)
    function.restype, function.argtypes = result, arguments


class Watcher:
    def __init__(self):
        self.pending, self.changed = 0, False
        self.on = OnSource(self.on_source), OnOutput(self.on_output), OnInput(self.on_input), OnEvent(self.on_event)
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
        elif info.contents.monitor_of_sink != NO_NUMBER:
            self.computer_sound.add(info.contents.index)

    def on_output(self, _context, info, end, _data):
        if end or not info:
            self.pending -= 1
        elif info.contents.client != NO_NUMBER:  # Without a client: a part of the sound server, such as echo removal.
            self.recording.append((info.contents.source, self.describe(info.contents)))

    def on_input(self, _context, info, end, _data):
        if end or not info:
            self.pending -= 1
        elif info.contents.client != NO_NUMBER:
            self.playing.append(self.describe(info.contents))

    def on_event(self, _context, _event, _index, _data):
        self.changed = True

    @staticmethod
    def describe(stream):
        def prop(key):
            return (lib.pa_proplist_gets(stream.proplist, key) or b"").decode("utf-8", "replace")

        program = prop(b"application.process.binary") or prop(b"application.name") or "unknown"
        details = [prop(b"application.name"), "process " + (prop(b"application.process.id") or "?"),
                   prop(b"pipewire.access.portal.app_id"), (stream.name or b"").decode("utf-8", "replace")]
        return f"{program} ({', '.join(d for d in details if d)}){' paused' if stream.corked else ''}"

    def ask(self):
        """The programs on a microphone, and the programs that play sound."""
        # Before asking: a change that comes while the answer is on its way must be asked about again.
        self.changed = False
        self.computer_sound, self.recording, self.playing, self.pending = set(), [], [], 3
        for question, answer in (("source", self.on[0]), ("source_output", self.on[1]), ("sink_input", self.on[2])):
            lib.pa_operation_unref(getattr(lib, f"pa_context_get_{question}_info_list")(self.context, answer, None))
        while self.pending > 0:
            self.sleep_until_news()
        return [text for source, text in self.recording if source not in self.computer_sound], self.playing

    def sleep_until_news(self):
        if lib.pa_mainloop_iterate(self.loop, 1, None) < 0:
            sys.exit("The sound server stopped.")

    def watch(self):
        lib.pa_context_set_subscribe_callback(self.context, self.on[3], None)
        lib.pa_operation_unref(
            lib.pa_context_subscribe(self.context, WATCH_PLAYING | WATCH_RECORDING, None, None))
        while True:
            yield self.ask()
            while not self.changed:
                self.sleep_until_news()


def show(how, programs):
    print(time.strftime("%H:%M:%S"), f"{how:10}", "; ".join(programs) or "nobody", flush=True)


if __name__ == "__main__":
    watcher = Watcher()
    if "--once" in sys.argv:
        for how, programs in zip(("microphone", "plays"), watcher.ask()):
            show(how, programs)
        sys.exit()
    before = {}
    try:
        for answer in watcher.watch():
            for how, programs in zip(("microphone", "plays"), answer):
                if before.get(how) != programs:
                    before[how] = programs
                    show(how, programs)
    except KeyboardInterrupt:
        pass
