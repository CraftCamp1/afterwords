"""Whether each summary engine can run right now. Only the loopback Ollama server is contacted."""
import importlib.util
from dataclasses import dataclass

import httpx

from meetingnotes.config import Settings
from meetingnotes.engines import EngineConfigError
from meetingnotes.engines.ollama import check_loopback_url
from meetingnotes.engines.ollama import input_chars as ollama_input_chars

# The interface's names for the engines.
ENGINE_LABELS = {"ollama": "free", "claude": "fast"}
# Whether an engine keeps the text on this PC; the cloud one sends it to the provider.
ENGINE_IS_LOCAL = {"ollama": True, "claude": False}
OLLAMA_PROBE_TIMEOUT_S = 2.0


@dataclass(frozen=True)
class EngineStatus:
    name: str
    label: str
    is_local: bool
    model: str
    usable: bool
    reason: str | None = None
    note: str | None = None


class OllamaUnreachable(Exception):
    pass


def input_limit(settings: Settings, name: str, max_output_tokens: int | None = None) -> int:
    """What the engine would accept, from the settings alone, as its input_limit says."""
    if name == "ollama":
        return ollama_input_chars(settings.ollama_num_ctx, max_output_tokens)
    from meetingnotes.engines.claude import MAX_INPUT_CHARS

    return MAX_INPUT_CHARS


def ollama_models(base_url: str) -> list[str]:
    try:
        # trust_env=False: never through a proxy.
        with httpx.Client(timeout=OLLAMA_PROBE_TIMEOUT_S, trust_env=False) as client:
            response = client.get(f"{base_url}/api/tags")
            response.raise_for_status()
            return [m.get("name", "") for m in response.json().get("models", [])]
    except (httpx.HTTPError, ValueError) as exc:
        raise OllamaUnreachable(type(exc).__name__) from None


def claude_sdk_installed() -> bool:
    return importlib.util.find_spec("claude_agent_sdk") is not None


def ollama_status(settings: Settings) -> EngineStatus:
    model = settings.ollama_model.strip()

    def status(reason: str | None) -> EngineStatus:
        return EngineStatus("ollama", ENGINE_LABELS["ollama"], True, model, reason is None, reason)

    try:
        url = check_loopback_url(settings.ollama_url)
    except EngineConfigError as exc:
        return status(str(exc))
    if not model:
        return status("No Ollama model is set (ollama_model).")
    try:
        names = ollama_models(url)
    except OllamaUnreachable:
        return status(f"Ollama is not running at {url}.")
    if model not in names and f"{model}:latest" not in names:
        return status(f"The model {model!r} is not pulled in Ollama: run `ollama pull {model}`.")
    return status(None)


def claude_status(settings: Settings) -> EngineStatus:
    model = settings.claude_model.strip()
    if not claude_sdk_installed():
        reason = "The claude-agent-sdk package is missing: run uv sync --extra claude."
        return EngineStatus("claude", ENGINE_LABELS["claude"], False, model, False, reason)
    note = "The Claude Code sign-in is checked at the first summary."
    return EngineStatus("claude", ENGINE_LABELS["claude"], False, model, True, None, note)


def engine_model(settings: Settings, name: str) -> str:
    return (settings.ollama_model if name == "ollama" else settings.claude_model).strip()


def engine_statuses(settings: Settings) -> list[EngineStatus]:
    return [ollama_status(settings), claude_status(settings)]
