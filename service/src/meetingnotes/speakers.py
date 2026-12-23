"""Speaker labels: whether labelling can run. Nothing here contacts the network."""
import importlib.util
import logging
from dataclasses import dataclass
from pathlib import Path

from meetingnotes import secrets
from meetingnotes.pipeline import PipelineError

log = logging.getLogger(__name__)

# Up to 0.3.0 a Hugging Face token could be saved, for pyannote speaker labels.
OLD_TOKEN_NAME = "huggingface_token"


class SpeakersUnavailableError(PipelineError):
    """Labelling cannot run; the message says what to do and holds no text or path."""


@dataclass(frozen=True)
class SpeakersStatus:
    usable: bool
    reason: str | None
    installed: bool
    models_present: bool
    model: str
    note: str | None = None
    # Bytes the first labelling downloads first.
    download_bytes: int = 0


def speakers_status(data_dir: Path) -> SpeakersStatus:
    """Whether labelling can run, and if not, why. Reads only this PC."""
    from meetingnotes import diarize_sherpa

    is_installed = importlib.util.find_spec("sherpa_onnx") is not None
    pending = diarize_sherpa.download_size(data_dir)
    reason = note = None
    if not is_installed:
        reason = f"Speaker labels are not installed: {diarize_sherpa.install_hint()}."
    elif pending:
        mb = max(1, round(pending / 1_000_000))
        note = (
            f"The first labelling downloads the speaker models once (about {mb} MB, from GitHub). "
            "The audio stays on this PC."
        )
    else:
        note = "The models are on this PC; labelling runs without the internet."
    return SpeakersStatus(
        usable=reason is None,
        reason=reason,
        installed=is_installed,
        models_present=pending == 0,
        model=diarize_sherpa.MODEL_NAME,
        note=note,
        download_bytes=pending,
    )


def download_pending(data_dir: Path) -> bool:
    """The models are not on this PC yet."""
    from meetingnotes import diarize_sherpa

    return diarize_sherpa.download_size(data_dir) > 0


def remove_old_token() -> None:
    """Nothing uses the token any more and no screen can remove it, so it does not stay behind."""
    try:
        if secrets.get_secret(OLD_TOKEN_NAME) is None:
            return
        secrets.delete_secret(OLD_TOKEN_NAME)
    except Exception as exc:
        # The class only: the store's text could hold the token.
        log.info("old speaker-model token not looked up: %s", type(exc).__name__)
        return
    log.info("old speaker-model token removed")
