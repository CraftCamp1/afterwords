"""The speech model download that runs ahead of the first transcription. No network, no real model."""
import io
import json
import os
import subprocess
import sys
import threading
import time

import pytest

from meetingnotes import cli, speech_download
from meetingnotes.speech_download import DownloadState, SpeechModelDownload
from meetingnotes.transcribe import TranscriberUnavailableError
from test_api import client_for


class OpenStdin:
    """A pipe that nobody writes to or closes."""

    def readline(self):
        threading.Event().wait()


def run_command(deps, download_model):
    deps.transcriber.download_model = download_model
    out = io.StringIO()
    code = cli.cmd_speech_model(None, cli.Io(deps, out, io.StringIO(), OpenStdin()))
    return code, [json.loads(line) for line in out.getvalue().splitlines()]


def test_the_command_says_how_far_it_is_but_not_for_every_chunk(deps):
    def download(on_progress):
        for step in range(1000):
            on_progress(step / 1000)

    code, lines = run_command(deps, download)
    assert code == 0 and lines[0] == {"progress": 0.0} and len(lines) < 10


def test_the_command_passes_the_reason_on(deps):
    def download(on_progress):
        raise TranscriberUnavailableError("No network.")

    assert run_command(deps, download) == (1, [{"error": "No network."}])


def child(script):
    """Popen that runs a script in place of the command."""

    def popen(command, **kwargs):
        assert command[-1] == "speech-model"
        return subprocess.Popen([sys.executable, "-c", script], **{**kwargs, "env": dict(os.environ)})

    return popen


def wait_for(download, done):
    deadline = time.monotonic() + 10
    while not done(download.state()):
        assert time.monotonic() < deadline, download.state()
        time.sleep(0.01)
    return download.state()


def test_progress_is_read_while_it_runs_and_stop_ends_the_child(tmp_path):
    script = 'import sys; print("noise"); print(\'{"progress": 0.25}\', flush=True); sys.stdin.read()'
    started = []

    def popen(*args, **kwargs):
        started.append(child(script)(*args, **kwargs))
        return started[-1]

    download = SpeechModelDownload(tmp_path, popen=popen)
    download.start()
    download.start()
    assert wait_for(download, lambda s: s.progress) == DownloadState(running=True, progress=0.25)
    assert len(started) == 1
    download.stop()
    assert started[0].returncode == 0 and not download.state().running
    download.start()
    assert len(started) == 1


@pytest.mark.parametrize(
    ("script", "error"),
    [
        ('print(\'{"error": "No network."}\'); raise SystemExit(1)', "No network."),
        ("raise SystemExit(3)", speech_download.STOPPED),
        ("", None),
    ],
)
def test_how_it_ended(tmp_path, script, error):
    download = SpeechModelDownload(tmp_path, popen=child(script))
    download.start()
    assert wait_for(download, lambda s: not s.running) == DownloadState(error=error)
    download.stop()


def test_the_real_command_ends_when_its_stdin_closes(tmp_path):
    """The child is told to quit by closing stdin, also in the middle of a download."""
    script = (
        "import io, sys, time\n"
        "from types import SimpleNamespace as N\n"
        "from meetingnotes import cli\n"
        "def download(on_progress):\n"
        "    on_progress(0.5)\n"
        "    time.sleep(60)\n"
        "deps = N(transcriber=N(download_model=download))\n"
        "sys.exit(cli.cmd_speech_model(None, cli.Io(deps, sys.stdout, sys.stderr, sys.stdin)))\n"
    )
    download = SpeechModelDownload(tmp_path, popen=child(script))
    download.start()
    wait_for(download, lambda s: s.progress == 0.5)
    before = time.monotonic()
    download.stop()
    assert time.monotonic() - before < speech_download.STOP_TIMEOUT_S


class FakeDownload:
    def __init__(self):
        self.now = DownloadState()
        self.stopped = False
        self.fails = False

    def state(self):
        return self.now

    def start(self):
        if self.fails:
            raise OSError
        self.now = DownloadState(running=True)

    def stop(self):
        self.stopped = True


def test_the_endpoints(deps):
    download = FakeDownload()
    deps.transcriber.model_present = False
    missing = {"present": False, "download_bytes": 1000}
    missing |= {"downloading": False, "progress": None, "error": None}
    with client_for(deps, speech_download=download) as client:
        assert client.get("/speech-model").json() == missing
        started = client.post("/speech-model/download").json()
        assert started == missing | {"downloading": True}
        download.now = DownloadState(running=True, progress=0.3)
        assert client.get("/setup").json()["speech_model"]["progress"] == 0.3
        download.now = DownloadState(error="No network.")
        assert client.get("/speech-model").json()["error"] == "No network."
        download.fails = True
        assert client.post("/speech-model/download").status_code == 503
        deps.transcriber.model_present = True
        assert client.post("/speech-model/download").json()["present"] is True
    assert download.stopped


def test_a_waiting_transcription_shows_the_download_it_waits_for(deps):
    from meetingnotes import store

    conn = deps.connect()
    try:
        meeting = store.create_meeting(conn, title="Sync", space="work", engine="ollama")
        job = store.enqueue_job(conn, meeting.id)
        store.update_job(conn, job.id, state="running", step="transcribe", progress=0.0)
    finally:
        conn.close()
    deps.transcriber.model_present = False
    download = FakeDownload()
    download.now = DownloadState(running=True, progress=0.6)
    with client_for(deps, speech_download=download) as client:
        (live,) = client.get("/events/state").json()["jobs"]
        assert live["progress"] == 0.6 and live["progress_known"] is True
