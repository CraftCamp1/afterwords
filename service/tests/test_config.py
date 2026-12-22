import json
import logging
import os

import pytest

from meetingnotes import config
from meetingnotes.config import Settings


def write(tmp_path, **values):
    (tmp_path / "settings.json").write_text(json.dumps(values), encoding="utf-8")


def test_load_normalises_case_and_whitespace(tmp_path):
    write(
        tmp_path, default_engine=" Ollama ", default_space="WORK", transcriber="Faster-Whisper",
        default_language=" NO ", ollama_model=" qwen3 ", whisper_models_by_language={" NB ": " nb-whisper "},
    )
    s = Settings.load(tmp_path)
    assert (s.default_engine, s.default_space, s.transcriber) == ("ollama", "work", "faster-whisper")
    assert (s.default_language, s.ollama_model) == ("no", "qwen3")
    assert s.whisper_models_by_language == {"nb": "nb-whisper"}


@pytest.mark.parametrize(
    "key, value",
    [
        ("default_engine", "gpt"),
        ("default_engine", 3),
        ("default_space", None),
        ("transcriber", "whisper.cpp"),
        ("default_language", "norsk"),
        ("audio_retention_hours", -1),
        ("audio_retention_hours", "24"),
        ("audio_retention_hours", True),
        ("stop_after_silence_min", 4),
        ("stop_after_silence_min", 121),
        ("stop_after_silence_min", True),
        ("whisper_batch_size", 0),
        ("ollama_timeout_s", 0),
        ("label_speakers_default", "yes"),
        ("ollama_url", 11434),
        ("whisper_models_by_language", ["no"]),
        ("backup_dir", "Backups"),
        ("backup_dir", 3),
    ],
)
def test_load_takes_the_default_for_an_invalid_value_and_logs_only_the_key(tmp_path, caplog, key, value):
    caplog.set_level(logging.WARNING)
    write(tmp_path, **{key: value, "ollama_model": "kept"})
    loaded = Settings.load(tmp_path)
    assert getattr(loaded, key) == getattr(Settings(), key)
    assert loaded.ollama_model == "kept"
    assert caplog.messages == [f"settings.json: invalid {key}, using the default"]


def test_load_keeps_valid_numbers_and_ignores_unknown_keys(tmp_path):
    write(tmp_path, audio_retention_hours=48, ollama_timeout_s=30, unknown="x")
    loaded = Settings.load(tmp_path)
    assert loaded.audio_retention_hours == 48 and loaded.ollama_timeout_s == 30.0


def test_load_refuses_a_file_that_is_not_an_object(tmp_path):
    (tmp_path / "settings.json").write_text("[]", encoding="utf-8")
    with pytest.raises(ValueError):
        Settings.load(tmp_path)


def test_save_retries_a_briefly_locked_file_and_leaves_no_temp_file(tmp_path, monkeypatch):
    real = os.replace
    calls = []

    def flaky(source, target):
        calls.append(1)
        if len(calls) < 3:
            raise PermissionError("in use")
        real(source, target)

    monkeypatch.setattr(config.os, "replace", flaky)
    monkeypatch.setattr(config, "REPLACE_WAIT_S", 0)
    Settings(ollama_model="m").save(tmp_path)
    assert len(calls) == 3 and Settings.load(tmp_path).ollama_model == "m"
    assert [p.name for p in tmp_path.iterdir()] == ["settings.json"]


def test_save_gives_up_after_a_few_tries_and_cleans_up(tmp_path, monkeypatch):
    def locked(source, target):
        raise PermissionError("in use")

    monkeypatch.setattr(config.os, "replace", locked)
    monkeypatch.setattr(config, "REPLACE_WAIT_S", 0)
    with pytest.raises(PermissionError):
        Settings().save(tmp_path)
    assert list(tmp_path.iterdir()) == []


@pytest.mark.parametrize("value", ["relative/folder", "\\\\server\\share", "//server/share", 3])
def test_export_folders_must_be_local_and_absolute(tmp_path, value):
    write(tmp_path, export_dir=value, logseq_graph_dir=value)
    s = Settings.load(tmp_path)
    assert (s.export_dir, s.logseq_graph_dir) == ("", "")


def test_export_folders_are_kept_trimmed(tmp_path):
    folder = str(tmp_path / "Exports")
    write(tmp_path, export_dir=f" {folder} ", logseq_graph_dir="")
    s = Settings.load(tmp_path)
    assert (s.export_dir, s.logseq_graph_dir) == (folder, "")


def test_the_code_tab_is_off_also_where_an_older_version_saved_it_as_on(tmp_path):
    write(tmp_path, show_code_tab=True)
    settings = Settings.load(tmp_path)
    assert settings.code_tab is False
    settings.code_tab = True
    settings.save(tmp_path)
    assert Settings.load(tmp_path).code_tab is True
