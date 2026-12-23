"""Downloads the speech model ahead of the first transcription, as a child process of the API: the
library's download threads cannot be stopped, so a download inside the service would hold up quitting."""
import json
import logging
import subprocess
import threading
from collections.abc import Callable, Iterable
from dataclasses import dataclass
from pathlib import Path

from meetingnotes.worker_process import child_command, child_environment, spawn_options

log = logging.getLogger(__name__)

STOP_TIMEOUT_S = 5.0
STOPPED = "The download stopped before the end. Try again."


@dataclass(frozen=True)
class DownloadState:
    running: bool = False
    # Between 0 and 1; None while nothing is counted yet.
    progress: float | None = None
    # Why the last download failed, in words for the person.
    error: str | None = None


def progress_line(progress: float) -> str:
    return json.dumps({"progress": round(progress, 4)})


def error_line(error: str) -> str:
    return json.dumps({"error": error})


class SpeechModelDownload:
    """Runs `meetingnotes speech-model`, whose output lines are progress_line and error_line. The child
    ends when its stdin closes, which also happens when this process dies."""

    def __init__(
        self,
        data_dir: Path,
        *,
        drop_env: Iterable[str] = (),
        popen: Callable[..., subprocess.Popen] = subprocess.Popen,
    ) -> None:
        self._data_dir = data_dir
        self._drop_env = tuple(drop_env)
        self._popen = popen
        self._lock = threading.Lock()
        self._state = DownloadState()
        self._proc: subprocess.Popen | None = None
        self._reader: threading.Thread | None = None
        self._closed = False

    def state(self) -> DownloadState:
        return self._state

    def start(self) -> None:
        """Does nothing while a download runs. Raises OSError when the child cannot be started."""
        with self._lock:
            if self._state.running or self._closed:
                return
            proc = self._popen(
                child_command("speech-model"),
                env=child_environment(self._data_dir, self._drop_env),
                stdin=subprocess.PIPE,
                stdout=subprocess.PIPE,
                **spawn_options(),
            )
            self._proc = proc
            self._state = DownloadState(running=True)
            self._reader = threading.Thread(target=self._read, args=(proc,), name="speech-model", daemon=True)
            self._reader.start()

    def stop(self) -> None:
        with self._lock:
            self._closed = True
            proc, reader = self._proc, self._reader
        if proc is not None and proc.poll() is None:
            try:
                proc.stdin.close()
                proc.wait(timeout=STOP_TIMEOUT_S)
            except (OSError, subprocess.TimeoutExpired):
                proc.kill()
                proc.wait()
        if reader is not None:
            reader.join(timeout=STOP_TIMEOUT_S)

    def _read(self, proc: subprocess.Popen) -> None:
        error: str | None = None
        for line in proc.stdout:
            try:
                message = json.loads(line)
            except ValueError:
                continue
            if not isinstance(message, dict):
                continue
            if isinstance(message.get("progress"), int | float):
                self._state = DownloadState(running=True, progress=message["progress"])
            elif isinstance(message.get("error"), str):
                error = message["error"]
        code = proc.wait()
        if code != 0 and not self._closed:
            log.warning("the speech model download ended with %s", code)
            self._state = DownloadState(error=error or STOPPED)
        else:
            self._state = DownloadState()
