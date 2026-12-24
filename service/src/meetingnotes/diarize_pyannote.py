"""Speaker diarization with pyannote.audio, on the CPU of this PC. torch and pyannote load only when used.

The pipeline is loaded from a folder on disk by path, and loading and running it happen with the
hub's offline mode on, so after the one download nothing can reach the hub. The audio goes to the
model in memory. pyannote's usage statistics are forced off.
"""

import logging
import os
import sys
import threading
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import Any

import numpy as np

from meetingnotes.config import Settings
from meetingnotes.ports import Progress, SpeakerTurn
from meetingnotes.speakers import (
    SpeakersUnavailableError,
    download_model,
    installed,
    local_model_path,
    not_installed,
    read_token,
)
from meetingnotes.transcribe import SAMPLE_RATE, is_silent, load_track

log = logging.getLogger(__name__)

# Share of the run per pipeline step, measured roughly on a CPU: the speaker embeddings dominate.
STEP_WEIGHTS = {"segmentation": 0.3, "speaker_counting": 0.0, "embeddings": 0.6, "discrete_diarization": 0.1}
NO_TOKEN = (
    "The speaker models are not on this PC yet and no Hugging Face token is set: set one in Settings "
    "or with `meetingnotes speakers set-token`."
)
NOT_LOCAL = (
    "The speaker model needs files that are not on this PC, and the hub is only used for the "
    "download: check speaker_model, or run `meetingnotes speakers download`."
)

PipelineLoader = Callable[[Path], Any]
Downloader = Callable[[Settings, Path, str], Path]


class PyannoteDiarizer:
    def __init__(
        self,
        settings: Settings,
        cache_dir: Path,
        *,
        token: Callable[[], str | None] = read_token,
        load: PipelineLoader | None = None,
        download: Downloader = download_model,
        is_installed: Callable[[], bool] = installed,
    ) -> None:
        self._settings = settings
        self._cache_dir = cache_dir
        self._token = token
        self._load = load or load_pipeline
        self._download = download
        self._installed = is_installed
        self._lock = threading.Lock()
        self._key: tuple[str, str] | None = None
        self._pipe: Any = None

    def diarize(
        self, audio_path: Path, *, on_progress: Progress | None = None, speakers: int | None = None
    ) -> list[SpeakerTurn]:
        # First, so a missing extra never resolves or downloads a model.
        if not self._installed():
            raise SpeakersUnavailableError(not_installed())
        report = on_progress or (lambda p: None)
        audio = load_track(audio_path)
        if is_silent(audio):
            report(1.0)
            return []
        pipe = self._pipeline()
        try:
            with hub_offline():
                turns = run_pipeline(pipe, audio, progress_hook(report), speakers)
        except _hub_offline_errors() as exc:
            raise SpeakersUnavailableError(NOT_LOCAL) from exc
        report(1.0)
        log.info(
            "diarized %.0f s of audio: %d turns, %d speakers",
            len(audio) / SAMPLE_RATE,
            len(turns),
            len({t.label for t in turns}),
        )
        return turns

    def _pipeline(self) -> Any:
        # The settings object is shared and reloaded in place; a changed model means a new pipeline.
        key = (self._settings.speaker_model.strip(), self._settings.speaker_model_revision.strip())
        with self._lock:
            if self._pipe is None or self._key != key:
                path = self._model_path()
                try:
                    with hub_offline():
                        self._pipe = self._load(path)
                except _hub_offline_errors() as exc:
                    raise SpeakersUnavailableError(NOT_LOCAL) from exc
                self._key = key
            return self._pipe

    def _model_path(self) -> Path:
        path = local_model_path(self._settings, self._cache_dir)
        if path is not None:
            return path
        token = self._token()
        if not token:
            raise SpeakersUnavailableError(NO_TOKEN)
        return self._download(self._settings, self._cache_dir, token)


_offline_lock = threading.Lock()
_offline_users = 0
_offline_saved: tuple[str | None, bool | None] = (None, None)


@contextmanager
def hub_offline() -> Iterator[None]:
    """Turns huggingface_hub's offline mode on: every hub request fails instead of going out.

    The hub reads HF_HUB_OFFLINE once, at import, into constants.HF_HUB_OFFLINE, and each request
    checks that attribute; so the variable covers a first import here and the attribute covers an
    earlier one.
    """
    global _offline_users, _offline_saved
    with _offline_lock:
        if _offline_users == 0:
            env = os.environ.get("HF_HUB_OFFLINE")
            was_imported = "huggingface_hub.constants" in sys.modules
            os.environ["HF_HUB_OFFLINE"] = "1"
            constants = _hub_constants()
            attr = None
            if constants is not None:
                attr = constants.HF_HUB_OFFLINE if was_imported else _env_true(env)
                constants.HF_HUB_OFFLINE = True
            _offline_saved = (env, attr)
        _offline_users += 1
    try:
        yield
    finally:
        with _offline_lock:
            _offline_users -= 1
            if _offline_users == 0:
                env, attr = _offline_saved
                if env is None:
                    os.environ.pop("HF_HUB_OFFLINE", None)
                else:
                    os.environ["HF_HUB_OFFLINE"] = env
                constants = _hub_constants()
                if constants is not None and attr is not None:
                    constants.HF_HUB_OFFLINE = attr


def _env_true(value: str | None) -> bool:
    return value is not None and value.upper() in {"1", "ON", "YES", "TRUE"}


def _hub_constants() -> Any:
    try:
        import huggingface_hub.constants as constants
    except ImportError:
        return None
    return constants


def _hub_offline_errors() -> tuple[type[BaseException], ...]:
    try:
        from huggingface_hub.errors import LocalEntryNotFoundError, OfflineModeIsEnabled
    except ImportError:
        return ()
    return (LocalEntryNotFoundError, OfflineModeIsEnabled)


def progress_hook(on_progress: Progress) -> Callable[..., None]:
    """A pyannote hook that turns its per-step progress into one 0-to-1 value."""
    order = list(STEP_WEIGHTS)

    def hook(
        step_name: str,
        step_artifact: Any = None,
        file: Any = None,
        total: int | None = None,
        completed: int | None = None,
    ) -> None:
        if step_name not in STEP_WEIGHTS:
            return
        before = sum(STEP_WEIGHTS[s] for s in order[: order.index(step_name)])
        part = 1.0 if not total else min(max(completed or 0, 0) / total, 1.0)
        on_progress(before + STEP_WEIGHTS[step_name] * part)

    return hook


def import_pyannote() -> Any:
    # Set before the import: pyannote reads it at import time and sends usage statistics by default.
    os.environ["PYANNOTE_METRICS_ENABLED"] = "0"
    try:
        from pyannote.audio import Pipeline
    except ImportError as exc:
        raise SpeakersUnavailableError(not_installed()) from exc
    return Pipeline


def load_pipeline(path: Path) -> Any:
    pipeline_class = import_pyannote()
    pipe = pipeline_class.from_pretrained(str(path))
    if pipe is None:
        raise SpeakersUnavailableError("The speaker model could not be loaded.")
    log.info("speaker model loaded on the CPU")
    return pipe


def _waveform(audio: np.ndarray) -> Any:
    try:
        import torch
    except ImportError as exc:
        raise SpeakersUnavailableError(not_installed()) from exc
    return torch.from_numpy(np.ascontiguousarray(audio, dtype=np.float32)).unsqueeze(0)


def run_pipeline(
    pipe: Any, audio: np.ndarray, hook: Callable[..., None], speakers: int | None = None
) -> list[SpeakerTurn]:
    known = {} if speakers is None else {"num_speakers": speakers}
    # In memory as {"waveform", "sample_rate"}: no file decoding (torchcodec, ffmpeg) is involved.
    output = pipe({"waveform": _waveform(audio), "sample_rate": SAMPLE_RATE}, hook=hook, **known)
    # Community-1 also gives an exclusive diarization (one speaker at a time), which suits a
    # transcript; older pipelines return a single annotation.
    annotation = getattr(output, "exclusive_speaker_diarization", None)
    if annotation is None:
        annotation = getattr(output, "speaker_diarization", output)
    return turns_from_annotation(annotation)


def turns_from_annotation(annotation: Any) -> list[SpeakerTurn]:
    turns = [
        SpeakerTurn(round(segment.start * 1000), round(segment.end * 1000), str(label))
        for segment, _, label in annotation.itertracks(yield_label=True)
    ]
    return sorted(turns, key=lambda t: (t.start_ms, t.end_ms, t.label))
