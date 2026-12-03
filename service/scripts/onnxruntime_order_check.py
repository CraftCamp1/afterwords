"""Checks that the built-in speaker labels (sherpa-onnx) and the voice detection of the faster-whisper
transcriber (Silero through onnxruntime) work in one process in either load order. The default
OpenVINO transcriber runs its voice detection with OpenVINO and loads no onnxruntime.

Both bring a file named onnxruntime.dll, and Windows serves a second load of the same base name with
the first one. Each order runs in its own fresh process, and a third process runs voice detection
without sherpa-onnx; the voice detection results must be the same. Prints the two DLLs' versions,
sizes and hashes, which DLL each process loaded, and counts only.

    MEETINGNOTES_DATA_DIR=<scratch folder> uv run python scripts/onnxruntime_order_check.py speech.wav

MEETINGNOTES_DATA_DIR must be set; the speaker models are downloaded there once if missing. The WAV
must be 16 kHz mono. Needs the `transcribe` extra.
"""

import argparse
import ctypes
import hashlib
import importlib.util
import json
import os
import subprocess
import sys
from ctypes import wintypes
from pathlib import Path

from meetingnotes.config import ENV_DATA_DIR

ORDERS = ("sherpa-then-vad", "vad-then-sherpa", "vad-only")
RUNTIME_FILES = ("onnxruntime.dll", "onnxruntime_pybind11_state.pyd")


def main() -> int:
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    parser.add_argument("wav", type=Path, help="a short 16 kHz mono WAV with speech")
    parser.add_argument("--order", choices=ORDERS, help=argparse.SUPPRESS)
    args = parser.parse_args()
    if not os.environ.get(ENV_DATA_DIR):
        parser.error(f"set {ENV_DATA_DIR} to a scratch folder first")
    if sys.platform != "win32":
        parser.error("this check is about Windows DLL loading")
    if args.order:
        print(json.dumps(run_order(args.order, args.wav)))
        return 0

    for name, path in dll_paths().items():
        print(f"{name}: {describe(path)}")
    results = {}
    for order in ORDERS:
        child = subprocess.run(
            [sys.executable, __file__, str(args.wav), "--order", order],
            capture_output=True,
            text=True,
            check=False,
        )
        if child.returncode != 0:
            print(f"{order}: the process ended with code {child.returncode}")
            return 1
        results[order] = json.loads(child.stdout.strip().splitlines()[-1])
        r = results[order]
        speakers = "-" if r["speakers"] is None else r["speakers"]
        print(
            f"{order}: speakers {speakers}, speech regions {len(r['regions'])}, "
            f"runtimes loaded: {r['loaded']}"
        )
    same = all(results[o]["regions"] == results["vad-only"]["regions"] for o in ORDERS)
    print("Voice detection identical in all orders:", "yes" if same else "NO")
    return 0 if same else 2


def dll_paths() -> dict[str, Path]:
    found = {}
    for package in ("sherpa_onnx", "onnxruntime"):
        spec = importlib.util.find_spec(package)
        root = Path(spec.origin).parent
        found[package] = next(root.rglob("onnxruntime.dll"))
    return found


def describe(path: Path) -> str:
    data = path.read_bytes()
    return f"version {file_version(path)}, {len(data)} bytes, sha256 {hashlib.sha256(data).hexdigest()[:16]}"


def file_version(path: Path) -> str:
    version = ctypes.windll.version
    size = version.GetFileVersionInfoSizeW(str(path), None)
    if not size:
        return "unknown"
    buffer = ctypes.create_string_buffer(size)
    version.GetFileVersionInfoW(str(path), 0, size, buffer)
    pointer = ctypes.c_void_p()
    length = wintypes.UINT()
    version.VerQueryValueW(buffer, "\\", ctypes.byref(pointer), ctypes.byref(length))
    # VS_FIXEDFILEINFO: dwFileVersionMS and dwFileVersionLS follow two DWORDs.
    fixed = ctypes.cast(pointer, ctypes.POINTER(wintypes.DWORD * 4)).contents
    ms, ls = fixed[2], fixed[3]
    return f"{ms >> 16}.{ms & 0xFFFF}.{ls >> 16}.{ls & 0xFFFF}"


def loaded_onnxruntime() -> list[str]:
    """Every ONNX Runtime in this process, as package/file. The onnxruntime package's Python module
    has the runtime built in, so its own onnxruntime.dll may never load."""
    psapi = ctypes.WinDLL("psapi")
    kernel32 = ctypes.WinDLL("kernel32")
    kernel32.GetCurrentProcess.restype = wintypes.HANDLE
    psapi.EnumProcessModules.argtypes = (
        wintypes.HANDLE,
        ctypes.POINTER(wintypes.HMODULE),
        wintypes.DWORD,
        ctypes.POINTER(wintypes.DWORD),
    )
    psapi.GetModuleFileNameExW.argtypes = (wintypes.HANDLE, wintypes.HMODULE, wintypes.LPWSTR, wintypes.DWORD)
    process = kernel32.GetCurrentProcess()
    modules = (wintypes.HMODULE * 1024)()
    needed = wintypes.DWORD()
    psapi.EnumProcessModules(process, modules, ctypes.sizeof(modules), ctypes.byref(needed))
    names = []
    for module in modules[: needed.value // ctypes.sizeof(wintypes.HMODULE)]:
        buffer = ctypes.create_unicode_buffer(32768)
        psapi.GetModuleFileNameExW(process, module, buffer, len(buffer))
        path = Path(buffer.value)
        if path.name.lower() in RUNTIME_FILES:
            names.append(f"{path.parent.parent.name}/{path.name}")
    return names


def run_order(order: str, wav: Path) -> dict:
    from faster_whisper.vad import VadOptions, get_speech_timestamps

    from meetingnotes.config import data_dir
    from meetingnotes.transcribe import SAMPLE_RATE, load_audio

    audio = load_audio(wav)
    speakers = None
    regions: list = []

    def label() -> int:
        from meetingnotes.diarize_sherpa import SherpaDiarizer

        return len({t.label for t in SherpaDiarizer(data_dir()).diarize(wav)})

    def detect() -> list:
        stretches = get_speech_timestamps(audio, VadOptions())
        return [[round(s["start"] / SAMPLE_RATE, 3), round(s["end"] / SAMPLE_RATE, 3)] for s in stretches]

    if order == "sherpa-then-vad":
        speakers = label()
        regions = detect()
    elif order == "vad-then-sherpa":
        regions = detect()
        speakers = label()
    else:
        regions = detect()
    return {"speakers": speakers, "regions": regions, "loaded": ", ".join(loaded_onnxruntime()) or "none"}


if __name__ == "__main__":
    raise SystemExit(main())
