import asyncio
import json
import socket
import sys
import types
from dataclasses import dataclass, field, replace

import httpx
import pytest

from meetingnotes.config import Settings
from meetingnotes.engines import ENGINE_NAMES, EngineConfigError, EngineError, get_engine
from meetingnotes.engines.claude import ClaudeEngine
from meetingnotes.engines.ollama import OllamaEngine, check_loopback_url


@pytest.fixture(autouse=True)
def no_sockets(monkeypatch):
    def refuse(*args, **kwargs):
        raise AssertionError("a test tried to open a socket")

    # socket.socket itself stays: asyncio's loop on Windows needs a local socketpair.
    monkeypatch.setattr(socket, "create_connection", refuse)
    monkeypatch.setattr(socket, "getaddrinfo", refuse)


# Ollama


def ok_reply(content="Notes"):
    return httpx.Response(
        200,
        json={
            "model": "m",
            "message": {"role": "assistant", "content": content},
            "done": True,
            "done_reason": "stop",
        },
    )


def ollama(handler, *, model="qwen3:8b", url="http://127.0.0.1:11434", **kwargs):
    client = httpx.Client(transport=httpx.MockTransport(handler))
    return OllamaEngine(url, model, client=client, **kwargs)


def test_ollama_posts_system_and_user_messages_with_num_ctx():
    seen = []

    def handler(request):
        seen.append(request)
        return ok_reply("  The summary  ")

    engine = ollama(handler, num_ctx=16384)

    assert engine.complete("Template", "Transcript") == "The summary"
    request = seen[0]
    assert request.method == "POST"
    assert str(request.url) == "http://127.0.0.1:11434/api/chat"
    body = json.loads(request.content)
    assert body == {
        "model": "qwen3:8b",
        "messages": [
            {"role": "system", "content": "Template"},
            {"role": "user", "content": "Transcript"},
        ],
        "stream": False,
        "options": {"num_ctx": 16384},
    }


def test_ollama_engine_identifies_as_local():
    engine = ollama(lambda r: ok_reply())
    assert (engine.name, engine.is_local, engine.model) == ("ollama", True, "qwen3:8b")


def test_ollama_trailing_slash_in_url_is_ignored():
    seen = []
    engine = ollama(lambda r: seen.append(r) or ok_reply(), url="http://localhost:11434/")
    engine.complete("s", "u")
    assert str(seen[0].url) == "http://localhost:11434/api/chat"


def test_ollama_max_input_chars_follows_num_ctx():
    small = ollama(lambda r: ok_reply(), num_ctx=8192)
    large = ollama(lambda r: ok_reply(), num_ctx=32768)
    assert small.max_input_chars == (8192 - 2560) * 3
    assert large.max_input_chars > small.max_input_chars


def test_ollama_rejects_tiny_num_ctx():
    with pytest.raises(ValueError, match="num_ctx"):
        ollama(lambda r: ok_reply(), num_ctx=2048)


def test_ollama_refuses_input_over_its_limit_without_calling():
    calls = []
    engine = ollama(lambda r: calls.append(r) or ok_reply())
    with pytest.raises(EngineError, match="over this engine's limit"):
        engine.complete("s", "x" * engine.max_input_chars)
    assert calls == []


@pytest.mark.parametrize("model", ["", "   "])
def test_ollama_empty_model_is_a_clear_error(model):
    calls = []
    engine = ollama(lambda r: calls.append(r) or ok_reply(), model=model)
    with pytest.raises(EngineError, match="No Ollama model is chosen"):
        engine.complete("s", "u")
    assert calls == []


def test_ollama_not_running_is_a_clear_error():
    def handler(request):
        raise httpx.ConnectError("refused", request=request)

    with pytest.raises(EngineError, match="not running"):
        ollama(handler).complete("s", "u")


def test_ollama_model_not_pulled_says_to_download_it():
    engine = ollama(lambda r: httpx.Response(404, json={"error": "model 'qwen3:8b' not found"}))
    with pytest.raises(EngineError, match="qwen3:8b is not downloaded yet"):
        engine.complete("s", "u")


def test_ollama_timeout_is_a_clear_error():
    def handler(request):
        raise httpx.ReadTimeout("slow", request=request)

    with pytest.raises(EngineError, match="did not answer within 30 s"):
        ollama(handler, timeout_s=30).complete("s", "u")


def test_ollama_server_error_includes_its_message():
    engine = ollama(lambda r: httpx.Response(500, json={"error": "out of memory"}))
    with pytest.raises(EngineError, match="HTTP 500: out of memory"):
        engine.complete("s", "u")


@pytest.mark.parametrize(
    "response",
    [
        httpx.Response(200, text="not json"),
        httpx.Response(200, json=["a list"]),
        httpx.Response(200, json={"done": True}),
        httpx.Response(200, json={"message": {"role": "assistant", "content": "   "}}),
        httpx.Response(200, json={"error": "failed to generate"}),
    ],
)
def test_ollama_bad_or_empty_responses_raise(response):
    with pytest.raises(EngineError):
        ollama(lambda r: response).complete("s", "u")


@pytest.mark.parametrize(
    "url",
    [
        "http://127.0.0.1:11434",
        "http://localhost:11434",
        "http://LOCALHOST:11434",
        "http://[::1]:11434",
        "https://127.0.0.1",
        "http://127.0.0.2:11434",
    ],
)
def test_loopback_urls_are_accepted(url):
    assert check_loopback_url(url)


@pytest.mark.parametrize(
    "url",
    [
        "http://127.0.0.1.evil.com:11434",
        "http://localhost@evil.com:11434",
        "http://evil.com@localhost:11434",
        "http://user:pw@127.0.0.1:11434",
        "http://localhost.evil.com",
        "http://evil.com/127.0.0.1",
        "http://192.168.1.10:11434",
        "http://0.0.0.0:11434",
        "http://[::ffff:8.8.8.8]:11434",
        "http://127.1:11434",
        "ftp://127.0.0.1",
        "127.0.0.1:11434",
        "",
        "http://127.0.0.1:notaport",
    ],
)
def test_non_loopback_urls_are_refused(url):
    with pytest.raises(ValueError):
        check_loopback_url(url)


def test_ollama_engine_refuses_remote_url_at_construction():
    with pytest.raises(ValueError, match="is not this PC"):
        OllamaEngine("http://ollama.example.com:11434", "m")


def test_ollama_default_client_ignores_proxy_env(monkeypatch):
    monkeypatch.setenv("HTTP_PROXY", "http://proxy.example.com:8080")
    engine = OllamaEngine("http://127.0.0.1:11434", "m")
    assert engine._client.trust_env is False
    engine._client.close()


# Claude


@dataclass
class TextBlock:
    text: str


@dataclass
class ToolUseBlock:
    name: str


@dataclass
class AssistantMessage:
    content: list
    model: str = "claude"
    parent_tool_use_id: str | None = None
    error: str | None = None


@dataclass
class ResultMessage:
    subtype: str = "success"
    is_error: bool = False
    api_error_status: int | None = None


@dataclass
class SystemMessage:
    data: dict = field(default_factory=dict)


class ClaudeSDKError(Exception):
    pass


class CLINotFoundError(ClaudeSDKError):
    pass


class ProcessError(ClaudeSDKError):
    def __init__(self, message, exit_code=None):
        super().__init__(message)
        self.exit_code = exit_code


class ResultError(ProcessError):
    def __init__(self, message, api_error_status=None):
        super().__init__(message, exit_code=1)
        self.api_error_status = api_error_status


class Options:
    def __init__(self, **kwargs):
        self.__dict__.update(kwargs)


def fake_sdk(monkeypatch, messages=(), raises=None):
    calls = []

    async def query(*, prompt, options):
        calls.append({"prompt": prompt, "options": options})
        for message in messages:
            yield message
        if raises:
            raise raises

    module = types.ModuleType("claude_agent_sdk")
    module.__dict__.update(
        query=query,
        ClaudeAgentOptions=Options,
        AssistantMessage=AssistantMessage,
        ResultMessage=ResultMessage,
        TextBlock=TextBlock,
        ClaudeSDKError=ClaudeSDKError,
        CLINotFoundError=CLINotFoundError,
        ProcessError=ProcessError,
    )
    monkeypatch.setitem(sys.modules, "claude_agent_sdk", module)
    return calls


def test_claude_options_give_the_model_no_tools_and_the_template_as_system(monkeypatch):
    calls = fake_sdk(monkeypatch, [AssistantMessage([TextBlock("Notes")]), ResultMessage()])

    assert ClaudeEngine().complete("Template", "Transcript") == "Notes"

    options = calls[0]["options"]
    assert calls[0]["prompt"] == "Transcript"
    assert options.system_prompt == "Template"
    assert options.tools == []
    assert options.allowed_tools == []
    assert {"Bash", "Read", "Write", "Edit", "WebFetch", "WebSearch", "Task"} <= set(options.disallowed_tools)
    assert options.mcp_servers == {}
    assert options.strict_mcp_config is True
    assert options.setting_sources == []
    assert options.plugins == []
    assert options.max_turns == 1
    assert options.permission_mode == "dontAsk"
    assert options.model is None
    assert options.extra_args == {"no-session-persistence": None}


def test_claude_runs_in_an_empty_temporary_folder(monkeypatch):
    calls = fake_sdk(monkeypatch, [AssistantMessage([TextBlock("Notes")])])
    ClaudeEngine().complete("s", "u")
    cwd = calls[0]["options"].cwd
    assert "meetingnotes-claude-" in cwd


def test_claude_passes_the_chosen_model(monkeypatch):
    calls = fake_sdk(monkeypatch, [AssistantMessage([TextBlock("x")])])
    engine = ClaudeEngine(" claude-sonnet-5 ")
    engine.complete("s", "u")
    assert engine.model == "claude-sonnet-5"
    assert calls[0]["options"].model == "claude-sonnet-5"


def test_claude_engine_identifies_as_remote():
    engine = ClaudeEngine()
    assert (engine.name, engine.is_local, engine.model) == ("claude", False, "")
    assert engine.max_input_chars >= 300_000


def test_claude_joins_text_blocks_and_skips_other_blocks(monkeypatch):
    fake_sdk(
        monkeypatch,
        [
            SystemMessage(),
            AssistantMessage([TextBlock("Part one. "), ToolUseBlock("Bash"), TextBlock("Part two.")]),
            AssistantMessage([TextBlock("Sub-agent text")], parent_tool_use_id="t1"),
            AssistantMessage([TextBlock("Part three.")]),
            ResultMessage(),
        ],
    )
    assert ClaudeEngine().complete("s", "u") == "Part one.\n\nPart two.\n\nPart three."


def test_claude_empty_answer_raises(monkeypatch):
    fake_sdk(monkeypatch, [AssistantMessage([TextBlock("  ")]), ResultMessage()])
    with pytest.raises(EngineError, match="empty answer"):
        ClaudeEngine().complete("s", "u")


def test_claude_missing_sdk_is_a_clear_error(monkeypatch):
    monkeypatch.setitem(sys.modules, "claude_agent_sdk", None)
    with pytest.raises(EngineError, match="'claude' extra"):
        ClaudeEngine().complete("s", "u")


def test_claude_missing_cli_is_a_clear_error(monkeypatch):
    fake_sdk(monkeypatch, raises=CLINotFoundError("Claude Code not found"))
    with pytest.raises(EngineError, match="Claude Code was not found"):
        ClaudeEngine().complete("s", "u")


def test_claude_not_signed_in_is_a_clear_error(monkeypatch):
    fake_sdk(monkeypatch, [AssistantMessage([TextBlock("Invalid API key")], error="authentication_failed")])
    with pytest.raises(EngineError, match="not signed in"):
        ClaudeEngine().complete("s", "u")


def test_claude_401_result_error_means_not_signed_in(monkeypatch):
    fake_sdk(monkeypatch, raises=ResultError("failed", api_error_status=401))
    with pytest.raises(EngineError, match="not signed in"):
        ClaudeEngine().complete("s", "u")


def test_claude_error_result_raises_with_subtype(monkeypatch):
    fake_sdk(monkeypatch, [ResultMessage(subtype="error_during_execution", is_error=True)])
    with pytest.raises(EngineError, match="error_during_execution"):
        ClaudeEngine().complete("s", "u")


def test_claude_process_error_does_not_leak_its_output(monkeypatch):
    fake_sdk(monkeypatch, raises=ProcessError("stderr with transcript text", exit_code=2))
    with pytest.raises(EngineError) as info:
        ClaudeEngine().complete("s", "u")
    assert "exit code 2" in str(info.value)
    assert "transcript text" not in str(info.value)


def test_claude_plain_exception_from_the_sdk_does_not_leak_its_text(monkeypatch):
    fake_sdk(monkeypatch, raises=Exception("transcript text from the CLI"))
    with pytest.raises(EngineError) as info:
        ClaudeEngine().complete("s", "u")
    assert "transcript text" not in str(info.value)


def test_claude_options_build_a_cli_command_without_tools_or_settings():
    sdk = pytest.importorskip("claude_agent_sdk")
    from claude_agent_sdk._internal.transport.subprocess_cli import SubprocessCLITransport

    # The real options class and command builder: catches option names the pinned SDK does not know.
    options = replace(ClaudeEngine().options(sdk, "Template", "cwd"), cli_path="claude")
    command = SubprocessCLITransport(prompt="", options=options)._build_command()

    assert command[command.index("--tools") + 1] == ""
    assert command[command.index("--max-turns") + 1] == "1"
    assert "Bash" in command[command.index("--disallowedTools") + 1].split(",")
    assert {"--strict-mcp-config", "--setting-sources=", "--no-session-persistence"} <= set(command)
    assert "--allowedTools" not in command
    assert "--mcp-config" not in command


def test_claude_rate_limit_is_a_clear_error(monkeypatch):
    fake_sdk(monkeypatch, [AssistantMessage([], error="rate_limit")])
    with pytest.raises(EngineError, match="usage limit"):
        ClaudeEngine().complete("s", "u")


def test_claude_refuses_input_over_its_limit_without_calling(monkeypatch):
    calls = fake_sdk(monkeypatch, [AssistantMessage([TextBlock("x")])])
    engine = ClaudeEngine()
    with pytest.raises(EngineError, match="over this engine's limit"):
        engine.complete("", "x" * (engine.max_input_chars + 1))
    assert calls == []


def test_claude_complete_works_inside_a_running_event_loop(monkeypatch):
    fake_sdk(monkeypatch, [AssistantMessage([TextBlock("Notes")])])

    async def call_from_async():
        return ClaudeEngine().complete("s", "u")

    assert asyncio.run(call_from_async()) == "Notes"


# Registry


def test_get_engine_builds_each_engine_from_settings():
    settings = Settings(ollama_url="http://localhost:11434", ollama_model="llama3", claude_model="opus")
    ollama_engine = get_engine("ollama", settings)
    claude_engine = get_engine("claude", settings)
    assert (ollama_engine.name, ollama_engine.model) == ("ollama", "llama3")
    assert (claude_engine.name, claude_engine.model) == ("claude", "opus")
    assert set(ENGINE_NAMES) == {"ollama", "claude", "claude_api", "openai"}


def test_get_engine_unknown_name_lists_valid_names():
    with pytest.raises(ValueError, match="ollama, claude"):
        get_engine("gpt", Settings())


def test_get_engine_refuses_remote_ollama_url():
    with pytest.raises(ValueError, match="is not this PC"):
        get_engine("ollama", Settings(ollama_url="http://10.0.0.5:11434"))


def test_a_bad_ollama_url_does_not_echo_the_url():
    with pytest.raises(EngineConfigError) as info:
        check_loopback_url("ftp://user:secret@127.0.0.1")
    assert "secret" not in str(info.value)
    assert isinstance(info.value, ValueError)


def test_ollama_keeps_room_for_a_long_answer_when_asked():
    seen = []
    engine = ollama(lambda r: seen.append(json.loads(r.content)) or ok_reply(), num_ctx=8192)
    limit = engine.input_limit(4096)
    assert limit == (8192 - 512 - 4096) * 3 < engine.max_input_chars
    engine.complete("s", "x" * (limit - 1), max_output_tokens=4096)
    assert seen[-1]["options"] == {"num_ctx": 8192, "num_predict": 4096}
    with pytest.raises(EngineError, match="over this engine's limit"):
        engine.complete("s", "x" * limit, max_output_tokens=4096)
    assert len(seen) == 1
    assert ollama(lambda r: ok_reply(), num_ctx=4096).input_limit(4096) == 0
