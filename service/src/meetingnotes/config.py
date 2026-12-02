"""Settings. Nothing here may assume one machine or one account: every path and model is a setting."""
import json
import os
from dataclasses import asdict, dataclass, field
from pathlib import Path

from platformdirs import user_data_dir

APP_NAME = "MeetingNotes"
ENV_DATA_DIR = "MEETINGNOTES_DATA_DIR"


def data_dir() -> Path:
    path = Path(os.environ.get(ENV_DATA_DIR) or user_data_dir(APP_NAME, appauthor=False))
    path.mkdir(parents=True, exist_ok=True)
    return path


@dataclass
class Settings:
    default_space: str = "personal"
    default_engine: str = "claude"
    label_speakers_default: bool = False
    audio_retention_hours: int = 24
    # Meeting language when no speech is found to detect it from.
    default_language: str = "en"

    # "openvino" or "faster-whisper".
    transcriber: str = "openvino"
    # Hugging Face repo id or a local folder with an OpenVINO Whisper model.
    openvino_model: str = "OpenVINO/whisper-large-v3-turbo-int8-ov"
    # Commit of a Hugging Face model; empty takes the latest. Change it together with openvino_model.
    openvino_model_revision: str = "b568445dd5dc8c695bde596f8acbb4694fd6ba64"
    # OpenVINO device name; CPU is used when the model cannot be loaded on it.
    openvino_device: str = "GPU"

    whisper_model: str = "large-v3-turbo"
    # Model for language detection; empty uses whisper_model. Must be multilingual.
    whisper_detect_model: str = ""
    whisper_models_by_language: dict[str, str] = field(default_factory=dict)
    whisper_compute_type: str = "int8"
    whisper_batch_size: int = 8

    ollama_url: str = "http://127.0.0.1:11434"
    ollama_model: str = ""
    ollama_num_ctx: int = 8192
    ollama_timeout_s: float = 900.0
    claude_model: str = ""

    mic_device: str = ""
    system_device: str = ""

    @classmethod
    def load(cls, directory: Path | None = None) -> "Settings":
        path = (directory or data_dir()) / "settings.json"
        if not path.exists():
            return cls()
        raw = json.loads(path.read_text(encoding="utf-8"))
        return cls(**{k: v for k, v in raw.items() if k in cls.__dataclass_fields__})

    def save(self, directory: Path | None = None) -> None:
        path = (directory or data_dir()) / "settings.json"
        path.write_text(json.dumps(asdict(self), indent=2), encoding="utf-8")
