import importlib.util
import os
import subprocess
import sys

import pytest

PROBE = """
import socket, sys
attempts = []
def refuse(*args, **kwargs):
    attempts.append(repr(args)[:120])
    raise OSError("network blocked by the test")
socket.socket.connect = refuse
socket.socket.connect_ex = refuse
socket.getaddrinfo = refuse
socket.create_connection = refuse

import meetingnotes.transcribe_openvino
from meetingnotes import silero
silero._compiled_model()
import openvino, openvino_genai, openvino_tokenizers, huggingface_hub, sherpa_onnx
import time
time.sleep(3)  # the usage event is sent from a thread
print("attempts:", attempts)
"""


@pytest.mark.skipif(
    importlib.util.find_spec("openvino_genai") is None, reason="the openvino extra is not installed"
)
def test_importing_the_transcription_modules_contacts_nobody_and_writes_no_intel_folder(tmp_path):
    env = {k: v for k, v in os.environ.items() if "TELEMETRY" not in k}
    for name in ("LOCALAPPDATA", "APPDATA", "USERPROFILE", "HOME", "TEMP", "TMP"):
        env[name] = str(tmp_path)
    result = subprocess.run(
        [sys.executable, "-c", PROBE], env=env, capture_output=True, text=True, timeout=300, check=False
    )
    assert result.returncode == 0, result.stderr[-2000:]
    assert "attempts: []" in result.stdout
    written = [p.relative_to(tmp_path).as_posix() for p in tmp_path.rglob("*")]
    assert not any("Intel Corporation" in p or "openvino_telemetry" in p.lower() for p in written), written
