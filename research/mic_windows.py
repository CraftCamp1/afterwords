"""Shows which program uses the microphone on Windows 11, in two ways. Needs only Python.

    python mic_windows.py            shows it now, then every change until Ctrl+C
    python mic_windows.py --once     shows it now and stops
    python mic_windows.py --cost     measures for 40 seconds what looking costs

It opens no microphone and hears nothing.

"list": Windows' own list of microphone use, the one behind Settings > Privacy & security > Microphone.
        Windows says when it changes, so waiting costs nothing. How it is stored is not documented.
"sound": the programs that have a running sound session on a microphone. Documented by Microsoft.
        "plays" are the programs with a running session on a speaker, which is how a listener shows up.
"""
import ctypes
import os
import sys
import threading
import time
import uuid
import winreg
from ctypes import POINTER, byref, c_int, c_uint32, c_void_p, wintypes

LIST = r"Software\Microsoft\Windows\CurrentVersion\CapabilityAccessManager\ConsentStore\microphone"
kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
advapi32 = ctypes.WinDLL("advapi32")
ole32 = ctypes.OleDLL("ole32")
kernel32.OpenProcess.restype = kernel32.CreateEventW.restype = c_void_p
kernel32.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
kernel32.CloseHandle.argtypes = [c_void_p]
kernel32.WaitForSingleObject.argtypes = [c_void_p, wintypes.DWORD]
kernel32.QueryFullProcessImageNameW.argtypes = [c_void_p, wintypes.DWORD, wintypes.LPWSTR, POINTER(wintypes.DWORD)]
advapi32.RegNotifyChangeKeyValue.argtypes = [c_void_p, wintypes.BOOL, wintypes.DWORD, c_void_p, wintypes.BOOL]


# The first way: Windows' list of microphone use.

def used_now(key, name=""):
    """A program uses the microphone while the time it stopped is 0."""
    try:
        started = winreg.QueryValueEx(key, "LastUsedTimeStart")[0]
        if started and winreg.QueryValueEx(key, "LastUsedTimeStop")[0] == 0:
            yield name
    except OSError:
        pass
    index = 0
    while True:
        try:
            child = winreg.EnumKey(key, index)
        except OSError:
            return
        index += 1
        with winreg.OpenKey(key, child) as inner:
            yield from used_now(inner, child)


def from_list():
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, LIST) as key:
            return sorted(name.replace("#", "\\").rsplit("\\", 1)[-1] for name in used_now(key))
    except FileNotFoundError:
        return []


def list_changes():
    """Gives a turn each time Windows changes the list. Sleeps in between."""
    names_and_values, survive_thread = 0x1 | 0x4, 0x10000000
    event = kernel32.CreateEventW(None, False, False, None)
    with winreg.OpenKey(winreg.HKEY_CURRENT_USER, LIST, 0, winreg.KEY_NOTIFY | winreg.KEY_READ) as key:
        while True:
            # Asked for before reading, so that no change is missed.
            advapi32.RegNotifyChangeKeyValue(int(key), True, names_and_values | survive_thread, event, True)
            yield
            kernel32.WaitForSingleObject(event, 0xFFFFFFFF)


# The second way: sound sessions.

def guid(text):
    return (ctypes.c_ubyte * 16).from_buffer_copy(uuid.UUID(text).bytes_le)


ENUMERATOR, I_ENUMERATOR = guid("BCDE0395-E52F-467C-8E3D-C4579291692E"), guid("A95664D2-9614-4F35-A746-DE8DB63617E6")
I_MANAGER, I_CONTROL = guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"), guid("BFB7FF88-7239-4FC9-8FA2-07C950BE9C6D")
SPEAKERS, MICROPHONES, RUNNING, ACTIVE_DEVICES, CLSCTX_ALL = 0, 1, 1, 1, 23


def call(obj, index, types, *args):
    table = ctypes.cast(obj, POINTER(POINTER(c_void_p)))[0]
    return ctypes.WINFUNCTYPE(ctypes.HRESULT, c_void_p, *types)(table[index])(obj, *args)


def get(obj, index, types, *args):
    found = c_void_p()
    call(obj, index, (*types, POINTER(c_void_p)), *args, byref(found))
    return found


def release(*objects):
    for obj in objects:
        table = ctypes.cast(obj, POINTER(POINTER(c_void_p)))[0]
        ctypes.WINFUNCTYPE(ctypes.c_ulong, c_void_p)(table[2])(obj)


def number(obj, index, kind=c_uint32):
    value = kind()
    call(obj, index, (POINTER(kind),), byref(value))
    return value.value


def program(pid):
    handle = kernel32.OpenProcess(0x1000, False, pid)
    if not handle:
        return f"process {pid}"
    try:
        path, size = ctypes.create_unicode_buffer(1024), wintypes.DWORD(1024)
        kernel32.QueryFullProcessImageNameW(handle, 0, path, byref(size))
        return os.path.basename(path.value) or f"process {pid}"
    finally:
        kernel32.CloseHandle(handle)


class Sessions:
    """Use from one thread, after CoInitializeEx there."""

    def __init__(self):
        self.enumerator = c_void_p()
        ole32.CoCreateInstance(ENUMERATOR, None, CLSCTX_ALL, I_ENUMERATOR, byref(self.enumerator))

    def running(self, kind):
        """(program, process) for each session that runs now on any device of the kind."""
        found = set()
        devices = get(self.enumerator, 3, (c_int, c_uint32), kind, ACTIVE_DEVICES)
        for d in range(number(devices, 3)):
            device = get(devices, 4, (c_uint32,), d)
            manager = get(device, 3, (c_void_p, c_uint32, c_void_p), I_MANAGER, CLSCTX_ALL, None)
            sessions = get(manager, 5, ())
            for s in range(number(sessions, 3, c_int)):
                session = get(sessions, 4, (c_int,), s)
                if number(session, 3, c_int) == RUNNING:
                    control = get(session, 0, (c_void_p,), I_CONTROL)
                    pid = number(control, 14)
                    found.add((program(pid) if pid else "Windows", pid))
                    release(control)
                release(session)
            release(sessions, manager, device)
        release(devices)
        return sorted(found)


def show(how, programs):
    names = ", ".join(p if isinstance(p, str) else f"{p[0]} ({p[1]})" for p in programs)
    print(time.strftime("%H:%M:%S"), f"{how:6}", names or "nobody", flush=True)


def watch_list():
    for _ in list_changes():
        show("list", from_list())


def watch_sessions():
    ole32.CoInitializeEx(None, 0)
    sessions, before = Sessions(), {}
    while True:
        for how, kind in (("sound", MICROPHONES), ("plays", SPEAKERS)):
            now = sessions.running(kind)
            if now != before.get(how):
                before[how] = now
                show(how, now)
        time.sleep(0.5)


def cost():
    ole32.CoInitializeEx(None, 0)
    sessions = Sessions()
    for name, look in (("list", from_list), ("sound", lambda: sessions.running(MICROPHONES))):
        look()
        # Processor time is counted in steps of 16 ms, so many rounds.
        cpu, clock = time.process_time(), time.perf_counter()
        for _ in range(500):
            look()
        print(f"{name}: one look takes {(time.perf_counter() - clock) * 2:.2f} ms, "
              f"{(time.process_time() - cpu) * 2:.2f} ms of it on the processor")
    threading.Thread(target=watch_list, daemon=True).start()
    time.sleep(1)
    cpu = time.process_time()
    time.sleep(15)
    print(f"waiting for the list to change, 15 s: {(time.process_time() - cpu) * 1000:.0f} ms of processor time")
    cpu, until = time.process_time(), time.monotonic() + 15
    while time.monotonic() < until:
        sessions.running(MICROPHONES)
        time.sleep(3)
    print(f"looking at the sound sessions every 3 s, 15 s: {(time.process_time() - cpu) * 1000:.0f} ms of processor time")


if __name__ == "__main__":
    if "--cost" in sys.argv:
        cost()
    elif "--once" in sys.argv:
        ole32.CoInitializeEx(None, 0)
        show("list", from_list())
        show("sound", Sessions().running(MICROPHONES))
        show("plays", Sessions().running(SPEAKERS))
    else:
        for watch in (watch_list, watch_sessions):
            threading.Thread(target=watch, daemon=True).start()
        try:
            while True:
                time.sleep(1)
        except KeyboardInterrupt:
            pass
