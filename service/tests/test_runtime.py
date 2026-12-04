import sys
from types import SimpleNamespace

import pytest

from meetingnotes import app, diarize_sherpa, pipeline, runtime, speakers, transcribe, worker_process
from meetingnotes.config import Settings
from meetingnotes.engines import EngineError
from meetingnotes.engines import claude as claude_engine
from meetingnotes.engines import status as engine_status


@pytest.fixture
def installed(monkeypatch):
    monkeypatch.setattr(runtime, "installed_build", lambda: True)


def test_the_marker_next_to_the_interpreter_makes_an_installed_build(tmp_path, monkeypatch):
    monkeypatch.setattr(sys, "base_prefix", str(tmp_path))
    assert not runtime.installed_build()
    (tmp_path / runtime.MARKER).write_text("Python 3.13")
    assert runtime.installed_build()


def test_development_wording_is_unchanged_without_the_marker(tmp_path, monkeypatch):
    monkeypatch.setattr(sys, "base_prefix", str(tmp_path))
    assert "uv sync --extra speakers" in speakers.not_installed()
    assert "uv sync" in diarize_sherpa.install_hint()
    assert "uv sync --extra transcribe" in transcribe.missing_extra("faster-whisper", "transcribe")


def test_an_installed_build_never_names_a_uv_command(installed, monkeypatch):
    texts = [
        speakers.not_installed(),
        diarize_sherpa.install_hint(),
        transcribe.missing_extra("faster-whisper", "transcribe"),
        transcribe.missing_extra("openvino", "openvino"),
    ]
    monkeypatch.setattr(engine_status, "claude_sdk_installed", lambda: False)
    monkeypatch.setattr(engine_status, "anthropic_sdk_installed", lambda: False)
    for status in (engine_status.claude_status(Settings()), engine_status.claude_api_status(Settings())):
        texts.append(status.reason)
        assert status.hint is None and status.included is False
    monkeypatch.setitem(sys.modules, "claude_agent_sdk", None)
    with pytest.raises(EngineError) as sdk_error:
        claude_engine._load_sdk()
    texts.append(str(sdk_error.value))
    monkeypatch.setattr(sys, "platform", "win32")
    monkeypatch.setitem(sys.modules, "pyaudiowpatch", None)
    with pytest.raises(app.AudioUnavailableError) as audio_error:
        app._require_audio()
    texts.append(str(audio_error.value))
    for text in texts:
        assert "uv" not in text.split() and "uv sync" not in text, text


def test_an_installed_build_says_what_it_leaves_out_and_what_to_use(installed, monkeypatch):
    monkeypatch.setattr(engine_status, "claude_sdk_installed", lambda: False)
    reason = engine_status.claude_status(Settings()).reason
    assert reason == (
        "This build does not include the Claude sign-in engine. Use your own Claude API key, an "
        "OpenAI-compatible service or Ollama instead."
    )
    assert speakers.not_installed().startswith("This build does not include pyannote speaker labels.")
    assert "Choose OpenVINO" in transcribe.missing_extra("faster-whisper", "transcribe")


def test_included_engines_say_so(monkeypatch):
    monkeypatch.setattr(engine_status, "claude_sdk_installed", lambda: True)
    assert engine_status.claude_status(Settings()).included is True
    assert engine_status.openai_status(Settings(), probe=False).included is True


def test_the_worker_keeps_isolated_mode_and_no_bytecode_writes(monkeypatch):
    class Flags:
        isolated = 1
        dont_write_bytecode = 1

    monkeypatch.setattr(sys, "flags", Flags())
    assert worker_process.worker_command()[:5] == [sys.executable, "-I", "-B", "-m", "meetingnotes.cli"]
    Flags.isolated = Flags.dont_write_bytecode = 0
    assert worker_process.worker_command()[:3] == [sys.executable, "-m", "meetingnotes.cli"]


def test_a_meeting_left_with_an_engine_the_build_lacks_waits_for_a_choice(installed, monkeypatch):
    monkeypatch.setattr(engine_status, "claude_sdk_installed", lambda: False)
    asked = []
    ctx = SimpleNamespace(settings=Settings(), engine_for=lambda name: asked.append(name) or name)
    meeting = SimpleNamespace(engine="claude")
    with pytest.raises(pipeline.PipelineError) as error:
        pipeline.engine_for_job(ctx, None, meeting)
    assert str(error.value) == pipeline.NO_ENGINE and asked == []
    # Once the person picks an engine for the meeting, Retry runs with it.
    meeting.engine = "ollama"
    assert pipeline.engine_for_job(ctx, None, meeting) == "ollama"


def test_development_keeps_the_engines_own_error(tmp_path, monkeypatch):
    monkeypatch.setattr(sys, "base_prefix", str(tmp_path))
    monkeypatch.setattr(engine_status, "claude_sdk_installed", lambda: False)
    ctx = SimpleNamespace(settings=Settings(), engine_for=lambda name: name)
    assert pipeline.engine_for_job(ctx, None, SimpleNamespace(engine="claude")) == "claude"
