"""Summary engines. Each provider is one small module; add a new one to get_engine."""
from meetingnotes.config import Settings
from meetingnotes.models import ENGINE_NAMES
from meetingnotes.ports import SummaryEngine

__all__ = ["ENGINE_NAMES", "EngineConfigError", "EngineError", "get_engine"]


class EngineError(RuntimeError):
    """A summary call failed for a reason the user can act on. The message never holds prompt text."""


class EngineConfigError(EngineError, ValueError):
    """A summary engine setting is invalid."""


def get_engine(name: str, settings: Settings) -> SummaryEngine:
    # Imported here so a provider's module (and its optional SDK) loads only when chosen.
    if name == "ollama":
        from meetingnotes.engines.ollama import OllamaEngine

        return OllamaEngine(
            settings.ollama_url,
            settings.ollama_model,
            num_ctx=settings.ollama_num_ctx,
            timeout_s=settings.ollama_timeout_s,
        )
    if name == "claude":
        from meetingnotes.engines.claude import ClaudeEngine

        return ClaudeEngine(settings.claude_model)
    raise EngineConfigError(f"Unknown summary engine {name!r}; valid names: {', '.join(ENGINE_NAMES)}")
