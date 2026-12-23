"""Speaker labels: whether labelling can run, and for the pyannote backend the Hugging Face token and
where its models are kept.

Nothing here contacts the network except download_model and check_online, which run only when asked
(the first labelling without local models, or `meetingnotes speakers download` / `status --online`).
"""
import importlib.util
import logging
import re
from dataclasses import dataclass, field
from pathlib import Path

from meetingnotes import runtime, secrets
from meetingnotes.config import Settings
from meetingnotes.pipeline import PipelineError

log = logging.getLogger(__name__)

TOKEN_NAME = "huggingface_token"
MODELS_DIR_NAME = "speaker-models"
TOKEN_PAGE = "https://huggingface.co/settings/tokens"
# What the community-1 pipeline needs; the repo also holds a README and an animation we skip.
MODEL_FILES = (
    "config.yaml",
    "segmentation/pytorch_model.bin",
    "embedding/pytorch_model.bin",
    "plda/plda.npz",
    "plda/xvec_transform.npz",
)
_ERROR_FILE = "last-download-error"
_TOKEN = re.compile(r"hf_[A-Za-z0-9]{8,250}")
_REPO_ID = re.compile(r"[\w-][\w.-]*/[\w.-]+")


class SpeakersUnavailableError(PipelineError):
    """Labelling cannot run; the message says what to do and holds no text, path or token."""


def not_installed() -> str:
    return runtime.hint(
        "Speaker labels are not installed: run `uv sync --extra speakers`.",
        runtime.NOT_INCLUDED.format("pyannote speaker labels")
        + " Choose the built-in speaker labels in Settings.",
    )


@dataclass(frozen=True)
class SpeakersStatus:
    usable: bool
    reason: str | None
    installed: bool
    token_set: bool
    models_present: bool
    model: str
    model_pages: list[str] = field(default_factory=list)
    token_page: str = TOKEN_PAGE
    note: str | None = None
    backend: str = "pyannote"
    # Bytes the first labelling downloads first; 0 when nothing is downloaded without a token.
    download_bytes: int = 0


# The token


def check_token_format(token: str) -> str:
    token = token.strip()
    if not _TOKEN.fullmatch(token):
        # Never echo the value: it may be a real secret pasted in the wrong place.
        raise ValueError("That is not a Hugging Face access token (they start with hf_).")
    return token


class TokenStoreError(RuntimeError):
    """The credential store failed. Names only the exception's class: its text could hold the token."""


def save_token(token: str) -> None:
    value = check_token_format(token)
    try:
        secrets.set_secret(TOKEN_NAME, value)
    except Exception as exc:
        raise _store_error("stored in", exc) from None
    log.info("speaker-model token saved")


def remove_token() -> None:
    try:
        secrets.delete_secret(TOKEN_NAME)
    except Exception as exc:
        raise _store_error("removed from", exc) from None
    log.info("speaker-model token removed")


def _store_error(what: str, exc: Exception) -> TokenStoreError:
    if isinstance(exc, secrets.StoreUnavailableError):
        return TokenStoreError(str(exc))
    name = type(exc).__name__
    log.warning("speaker-model token not %s the credential store: %s", what, name)
    return TokenStoreError(f"The token could not be {what} the credential store ({name}).")


def read_token() -> str | None:
    try:
        return secrets.get_secret(TOKEN_NAME)
    except RuntimeError:
        return None


def token_state() -> tuple[bool, str | None]:
    """Whether a token is stored, and why that cannot be known when the store is missing."""
    try:
        return secrets.get_secret(TOKEN_NAME) is not None, None
    except RuntimeError as exc:
        return False, str(exc)


# The models


def models_dir(data_dir: Path) -> Path:
    return data_dir / MODELS_DIR_NAME


def is_repo_id(name: str) -> bool:
    return bool(_REPO_ID.fullmatch(name)) and not Path(name).expanduser().is_dir()


def model_pages(settings: Settings) -> list[str]:
    name = settings.speaker_model.strip()
    return [f"https://huggingface.co/{name}"] if is_repo_id(name) else []


def missing_files(folder: Path) -> list[str]:
    return [name for name in MODEL_FILES if not (folder / name).is_file()]


def installed() -> bool:
    try:
        return all(importlib.util.find_spec(name) is not None for name in ("pyannote.audio", "torch"))
    except ModuleNotFoundError:
        return False


def local_model_path(settings: Settings, cache_dir: Path) -> Path | None:
    """The pipeline folder on this PC, or None when it must be downloaded. Never uses the network."""
    name = settings.speaker_model.strip()
    if not is_repo_id(name):
        folder = Path(name).expanduser()
        return folder if name and folder.is_dir() and not missing_files(folder) else None
    try:
        from huggingface_hub import snapshot_download
        from huggingface_hub.errors import LocalEntryNotFoundError
    except ImportError:
        return None
    try:
        path = Path(
            snapshot_download(
                name,
                revision=settings.speaker_model_revision.strip() or None,
                cache_dir=cache_dir,
                local_files_only=True,
            )
        )
    except (LocalEntryNotFoundError, OSError, ValueError):
        return None
    return None if missing_files(path) else path


def download_model(settings: Settings, cache_dir: Path, token: str) -> Path:
    """Download the pinned pipeline into cache_dir, from Hugging Face only. Remembers why it failed."""
    name = settings.speaker_model.strip()
    if not is_repo_id(name):
        raise SpeakersUnavailableError(
            "The speaker_model folder lacks files the pipeline needs (config.yaml and the model weights)."
        )
    try:
        from huggingface_hub import snapshot_download
    except ImportError as exc:
        raise SpeakersUnavailableError(not_installed()) from exc
    revision = settings.speaker_model_revision.strip() or None
    log.info("downloading speaker model %s", name)
    try:
        path = Path(
            snapshot_download(
                name,
                revision=revision,
                cache_dir=cache_dir,
                token=token,
                allow_patterns=list(MODEL_FILES),
            )
        )
    except Exception as exc:
        code = download_error_code(exc)
        _remember_error(cache_dir, code)
        raise SpeakersUnavailableError(error_message(code, settings, exc)) from None
    missing = missing_files(path)
    if missing:
        raise SpeakersUnavailableError(
            f"The speaker model lacks {', '.join(missing[:2])}: wrong speaker_model?"
        )
    _forget_error(cache_dir)
    log.info("speaker model %s downloaded", name)
    return path


def download_error_code(exc: Exception) -> str:
    """"terms" (not accepted), "token" (refused or no such model) or "network" (anything else)."""
    try:
        from huggingface_hub.errors import GatedRepoError, HfHubHTTPError, RepositoryNotFoundError
    except ImportError:
        return "network"
    if isinstance(exc, GatedRepoError):
        return "terms"
    status = getattr(getattr(exc, "response", None), "status_code", None)
    if isinstance(exc, RepositoryNotFoundError) or (isinstance(exc, HfHubHTTPError) and status in (401, 403)):
        return "token"
    return "network"


def error_message(code: str, settings: Settings, exc: Exception) -> str:
    if code == "terms":
        return terms_message(settings)
    if code == "token":
        return token_refused_message(settings)
    return network_message(type(exc).__name__)


def terms_message(settings: Settings) -> str:
    pages = " and ".join(model_pages(settings)) or "the model page"
    return (
        f"The speaker model's terms are not accepted for this Hugging Face account: accept them at {pages} "
        "while signed in, then try again."
    )


def token_refused_message(settings: Settings) -> str:
    return (
        "Hugging Face refused the token, or the speaker_model setting names no model: check the token "
        f"(it needs read access) at {TOKEN_PAGE}."
    )


def network_message(cause: str) -> str:
    return f"Could not download the speaker model ({cause}). Check the internet connection and try again."


def _remember_error(cache_dir: Path, code: str) -> None:
    try:
        cache_dir.mkdir(parents=True, exist_ok=True)
        (cache_dir / _ERROR_FILE).write_text(code, encoding="utf-8")
    except OSError:
        pass


def _forget_error(cache_dir: Path) -> None:
    try:
        (cache_dir / _ERROR_FILE).unlink(missing_ok=True)
    except OSError:
        pass


def last_download_error(cache_dir: Path) -> str | None:
    try:
        code = (cache_dir / _ERROR_FILE).read_text(encoding="utf-8").strip()
    except OSError:
        return None
    return code if code in ("terms", "token", "network") else None


# Status


def speakers_status(settings: Settings, data_dir: Path) -> SpeakersStatus:
    """Whether labelling can run with the chosen backend, and if not, why. Reads only this PC: no network."""
    if settings.speaker_backend == "pyannote":
        return pyannote_status(settings, data_dir)
    return open_status(data_dir)


def open_status(data_dir: Path) -> SpeakersStatus:
    from meetingnotes import diarize_sherpa

    is_installed = importlib.util.find_spec("sherpa_onnx") is not None
    token_set, _ = token_state()
    pending = diarize_sherpa.download_size(data_dir)

    def status(reason: str | None, note: str | None) -> SpeakersStatus:
        return SpeakersStatus(
            usable=reason is None,
            reason=reason,
            installed=is_installed,
            token_set=token_set,
            models_present=pending == 0,
            model=diarize_sherpa.MODEL_NAME,
            note=note,
            backend="sherpa-onnx",
            download_bytes=pending,
        )

    if not is_installed:
        return status(f"Speaker labels are not installed: {diarize_sherpa.install_hint()}.", None)
    if pending:
        mb = max(1, round(pending / 1_000_000))
        return status(
            None,
            f"The first labelling downloads the speaker models once (about {mb} MB, from GitHub). "
            "The audio stays on this PC.",
        )
    return status(None, "The models are on this PC; labelling runs without the internet.")


def download_pending(settings: Settings, data_dir: Path) -> bool:
    """The built-in backend is chosen and its models are not on this PC yet."""
    if settings.speaker_backend == "pyannote":
        return False
    from meetingnotes import diarize_sherpa

    return diarize_sherpa.download_size(data_dir) > 0


def pyannote_status(settings: Settings, data_dir: Path) -> SpeakersStatus:
    cache_dir = models_dir(data_dir)
    is_installed = installed()
    token_set, store_problem = token_state()
    present = is_installed and local_model_path(settings, cache_dir) is not None
    pages = model_pages(settings)

    def status(reason: str | None, note: str | None = None) -> SpeakersStatus:
        return SpeakersStatus(
            usable=reason is None,
            reason=reason,
            installed=is_installed,
            token_set=token_set,
            models_present=present,
            model=settings.speaker_model.strip(),
            model_pages=pages,
            note=note,
        )

    if not is_installed:
        return status(not_installed())
    if present:
        return status(None, "The models are on this PC; labelling runs without the internet.")
    if not pages:
        return status("The speaker_model folder lacks files the pipeline needs.")
    if not token_set:
        if store_problem:
            return status(f"The token cannot be stored: {store_problem}")
        return status(
            "The speaker models are not downloaded yet and no Hugging Face token is set. Accept the "
            "model terms, then set a read token."
        )
    error = last_download_error(cache_dir)
    if error == "terms":
        return status(terms_message(settings))
    if error == "token":
        return status(token_refused_message(settings))
    note = "The models (about 35 MB) are downloaded at the first labelling, then used offline."
    if error == "network":
        note = (
            "The last model download failed for lack of a connection; it is tried again at the next "
            "labelling."
        )
    return status(None, note)


def check_online(settings: Settings, token: str | None) -> str:
    """Asks Hugging Face whether this token may download the model. Sends the token, nothing else."""
    name = settings.speaker_model.strip()
    if not is_repo_id(name):
        return "The speaker_model setting is a local folder; nothing to check online."
    if not token:
        return "No token is set."
    try:
        from huggingface_hub import auth_check
    except ImportError:
        return not_installed()
    try:
        auth_check(name, token=token)
    except Exception as exc:
        return error_message(download_error_code(exc), settings, exc)
    return "The token can download the speaker model."
