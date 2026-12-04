"""Summaries through the Claude Agent SDK, using the Claude Code sign-in on this PC. No API key is read."""
import asyncio
import concurrent.futures
import contextlib
import logging
import tempfile
import time
from typing import Any

from meetingnotes import runtime
from meetingnotes.engines import EngineError

log = logging.getLogger(__name__)

# 200k-token context at ~3 chars per token, minus room for the answer and the CLI's own overhead.
MAX_INPUT_CHARS = 450_000
OTHER_ENGINES = "Use your own Claude API key, an OpenAI-compatible service or Ollama instead."

# tools=[] already removes every built-in tool; this list is a second lock in case a CLI update
# changes how an empty tool list is read.
DISALLOWED_TOOLS = [
    "Agent", "Bash", "BashOutput", "Edit", "ExitPlanMode", "Glob", "Grep", "KillShell", "MultiEdit",
    "NotebookEdit", "Read", "Skill", "SlashCommand", "Task", "TodoWrite", "WebFetch", "WebSearch", "Write",
]

SIGN_IN_HINT = (
    "Claude Code is not signed in on this PC. Run `claude` in a terminal and sign in, then try again."
)


class ClaudeEngine:
    name = "claude"
    is_local = False
    max_input_chars = MAX_INPUT_CHARS

    def __init__(self, model: str = "") -> None:
        self.model = model.strip()

    def input_limit(self, max_output_tokens: int | None = None) -> int:
        return self.max_input_chars

    # Claude Code sets its own answer length, which is far above what a comparison needs.
    def complete(self, system: str, user: str, *, max_output_tokens: int | None = None) -> str:
        size = len(system) + len(user)
        if size > self.max_input_chars:
            raise EngineError(f"Input is {size} chars, over this engine's limit of {self.max_input_chars}")
        sdk = _load_sdk()
        started = time.monotonic()
        text = _run_sync(self._complete(sdk, system, user))
        elapsed = time.monotonic() - started
        log.info("claude call done: %d chars in, %d chars out, %.1f s", size, len(text), elapsed)
        return text

    def options(self, sdk: Any, system: str, cwd: str) -> Any:
        # Transcripts are untrusted text: one turn, no tools, no MCP, no settings, hooks or CLAUDE.md.
        return sdk.ClaudeAgentOptions(
            system_prompt=system,
            model=self.model or None,
            max_turns=1,
            tools=[],
            allowed_tools=[],
            disallowed_tools=list(DISALLOWED_TOOLS),
            mcp_servers={},
            strict_mcp_config=True,
            setting_sources=[],
            plugins=[],
            permission_mode="dontAsk",
            cwd=cwd,
            env={"CLAUDE_CODE_DISABLE_AUTO_MEMORY": "1", "CLAUDE_CODE_DISABLE_CLAUDE_MDS": "1"},
            # Keep the transcript out of Claude Code's own session history on disk.
            extra_args={"no-session-persistence": None},
        )

    async def _complete(self, sdk: Any, system: str, user: str) -> str:
        parts: list[str] = []
        result = None
        # An empty folder as cwd, so nothing project-specific is discovered. On Windows the CLI
        # process can still hold the folder when the query ends, so a failed removal is ignored.
        with tempfile.TemporaryDirectory(prefix="meetingnotes-claude-", ignore_cleanup_errors=True) as cwd:
            try:
                # Closed explicitly: raising out of the loop otherwise leaves the SDK's generator
                # to be finalized later, which fails noisily.
                async with contextlib.aclosing(
                    sdk.query(prompt=user, options=self.options(sdk, system, cwd))
                ) as messages:
                    async for message in messages:
                        if isinstance(message, sdk.AssistantMessage):
                            _check_assistant_error(message)
                            if getattr(message, "parent_tool_use_id", None) is None:
                                parts.extend(
                                    b.text for b in message.content if isinstance(b, sdk.TextBlock)
                                )
                        elif isinstance(message, sdk.ResultMessage):
                            result = message
            except EngineError:
                raise
            except sdk.CLINotFoundError as exc:
                raise EngineError(
                    "Claude Code was not found. Install Claude Code and sign in, "
                    "or reinstall the app's 'claude' extra."
                ) from exc
            except sdk.ProcessError as exc:
                if getattr(exc, "api_error_status", None) == 401:
                    raise EngineError(SIGN_IN_HINT) from exc
                raise EngineError(f"Claude Code failed (exit code {exc.exit_code})") from exc
            except Exception as exc:
                # The SDK also raises plain Exceptions carrying CLI output; keep that text out of jobs.error.
                raise EngineError(f"Claude call failed: {type(exc).__name__}") from exc
        if result is not None and result.is_error:
            if getattr(result, "api_error_status", None) == 401:
                raise EngineError(SIGN_IN_HINT)
            raise EngineError(f"Claude call failed: {result.subtype}")
        text = "\n\n".join(p.strip() for p in parts if p.strip())
        if not text:
            raise EngineError("Claude returned an empty answer")
        return text


def _load_sdk() -> Any:
    try:
        import claude_agent_sdk
    except ImportError as exc:
        raise EngineError(
            runtime.hint(
                "The Claude engine needs the claude-agent-sdk package: install the 'claude' extra "
                "(uv sync --extra claude).",
                runtime.NOT_INCLUDED.format("the Claude sign-in engine") + " " + OTHER_ENGINES,
            )
        ) from exc
    return claude_agent_sdk


def _check_assistant_error(message: Any) -> None:
    error = getattr(message, "error", None)
    if error == "authentication_failed":
        raise EngineError(SIGN_IN_HINT)
    if error == "billing_error":
        raise EngineError("Claude refused the call because of the plan or billing on this sign-in.")
    if error == "rate_limit":
        raise EngineError("Claude usage limit reached. Try again later or use the local engine.")
    if error:
        raise EngineError(f"Claude call failed: {error}")


def _run_sync(coro: Any) -> str:
    try:
        asyncio.get_running_loop()
    except RuntimeError:
        return asyncio.run(coro)
    # Called from inside an event loop (e.g. an async route): run on a fresh loop in a worker thread.
    with concurrent.futures.ThreadPoolExecutor(max_workers=1) as pool:
        return pool.submit(asyncio.run, coro).result()
