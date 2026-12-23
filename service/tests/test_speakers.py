"""The token, model status and download, the pyannote backend, and the API and CLI for speaker labels.
No model, no network: huggingface_hub, pyannote and torch are fakes where they are needed."""

import io
import logging
import os
import sys
import types

import numpy as np
import pytest

from fakes import FakeDiarizer, make_deps, write_wav
from meetingnotes import api, cli, diarize_pyannote, speakers, store
from meetingnotes.config import Settings
from meetingnotes.models import Segment
from meetingnotes.ports import SpeakerTurn
from meetingnotes.speakers import SpeakersUnavailableError
from test_api import add_meeting, client_for, client_with_worker, wait_for_status

TOKEN = "hf_" + "A1b2C3d4" * 4
REPO = "pyannote/speaker-diarization-community-1"


@pytest.fixture
def keyring_store(monkeypatch):
    saved = {}

    class PasswordDeleteError(Exception):
        pass

    def delete_password(service, name):
        if (service, name) not in saved:
            raise PasswordDeleteError(name)
        del saved[(service, name)]

    module = types.ModuleType("keyring")
    module.get_password = lambda service, name: saved.get((service, name))
    module.set_password = lambda service, name, value: saved.__setitem__((service, name), value)
    module.delete_password = delete_password
    module.errors = types.SimpleNamespace(PasswordDeleteError=PasswordDeleteError)
    monkeypatch.setitem(sys.modules, "keyring", module)
    return saved


class FakeHub:
    """huggingface_hub with a cache folder per repo; download raises `fail` when set."""

    def __init__(self, monkeypatch, tmp_path):
        self.fail: Exception | None = None
        self.downloads: list[dict] = []
        self.root = tmp_path / "hub"

        class HfHubHTTPError(OSError):
            def __init__(self, message="", status=None):
                super().__init__(message)
                self.response = types.SimpleNamespace(status_code=status)

        class RepositoryNotFoundError(HfHubHTTPError):
            pass

        class GatedRepoError(RepositoryNotFoundError):
            pass

        class LocalEntryNotFoundError(FileNotFoundError):
            pass

        self.errors = types.SimpleNamespace(
            HfHubHTTPError=HfHubHTTPError,
            RepositoryNotFoundError=RepositoryNotFoundError,
            GatedRepoError=GatedRepoError,
            LocalEntryNotFoundError=LocalEntryNotFoundError,
        )
        hub = types.ModuleType("huggingface_hub")
        hub.snapshot_download = self.snapshot_download
        hub.auth_check = self.auth_check
        errors = types.ModuleType("huggingface_hub.errors")
        for name, value in vars(self.errors).items():
            setattr(errors, name, value)
        monkeypatch.setitem(sys.modules, "huggingface_hub", hub)
        monkeypatch.setitem(sys.modules, "huggingface_hub.errors", errors)

    def folder(self, cache_dir, revision):
        return cache_dir / "snap" / (revision or "main")

    def snapshot_download(
        self,
        repo_id,
        *,
        revision=None,
        cache_dir=None,
        token=None,
        local_files_only=False,
        allow_patterns=None,
    ):
        folder = self.folder(cache_dir, revision)
        if local_files_only:
            if not folder.is_dir():
                raise self.errors.LocalEntryNotFoundError(repo_id)
            return str(folder)
        self.downloads.append(
            {"repo": repo_id, "revision": revision, "token": token, "patterns": allow_patterns}
        )
        if self.fail:
            raise self.fail
        for name in speakers.MODEL_FILES:
            (folder / name).parent.mkdir(parents=True, exist_ok=True)
            (folder / name).write_bytes(b"x")
        return str(folder)

    def auth_check(self, repo_id, token=None):
        if self.fail:
            raise self.fail


@pytest.fixture
def hub(monkeypatch, tmp_path):
    return FakeHub(monkeypatch, tmp_path)


@pytest.fixture
def installed(monkeypatch):
    monkeypatch.setattr(speakers, "installed", lambda: True)


# Token


@pytest.mark.parametrize(
    "bad", ["", "abc", "hf_short", "hf_" + "x" * 300, "hf_has space inside1", "api_" + "a" * 20]
)
def test_bad_tokens_are_refused_without_echoing_them(bad):
    with pytest.raises(ValueError) as error:
        speakers.check_token_format(bad)
    assert not bad or bad not in str(error.value)


def test_token_is_stored_in_the_credential_store_trimmed(keyring_store):
    speakers.save_token(f"  {TOKEN}\n")
    assert keyring_store == {("MeetingNotes", "huggingface_token"): TOKEN}
    assert speakers.read_token() == TOKEN
    speakers.remove_token()
    speakers.remove_token()
    assert speakers.read_token() is None


def test_token_is_never_logged(keyring_store, caplog):
    with caplog.at_level(logging.DEBUG):
        speakers.save_token(TOKEN)
        speakers.remove_token()
    assert TOKEN not in caplog.text and "saved" in caplog.text


def test_missing_credential_store_reads_as_no_token(monkeypatch):
    monkeypatch.setitem(sys.modules, "keyring", None)
    assert speakers.read_token() is None
    set_, problem = speakers.token_state()
    assert not set_ and "secrets" in problem


# Status


def test_status_without_the_extra_says_what_to_install(tmp_path, monkeypatch, keyring_store):
    monkeypatch.setattr(speakers, "installed", lambda: False)
    status = speakers.speakers_status(Settings(speaker_backend="pyannote"), tmp_path)
    assert not status.usable and "uv sync --extra speakers" in status.reason
    assert status.model_pages == [f"https://huggingface.co/{REPO}"]


def test_status_without_models_or_token_asks_for_both(tmp_path, keyring_store, hub, installed):
    status = speakers.speakers_status(Settings(speaker_backend="pyannote"), tmp_path)
    assert not status.usable and not status.token_set and not status.models_present
    assert "terms" in status.reason and "token" in status.reason
    assert hub.downloads == []


def test_status_with_a_token_is_usable_and_downloads_later(tmp_path, keyring_store, hub, installed):
    speakers.save_token(TOKEN)
    status = speakers.speakers_status(Settings(speaker_backend="pyannote"), tmp_path)
    assert status.usable and status.token_set and not status.models_present
    assert "first labelling" in status.note and hub.downloads == []
    assert TOKEN not in repr(status)


def test_status_with_models_on_this_pc_needs_no_token(tmp_path, keyring_store, hub, installed):
    speakers.download_model(Settings(), speakers.models_dir(tmp_path), TOKEN)
    status = speakers.speakers_status(Settings(speaker_backend="pyannote"), tmp_path)
    assert status.usable and status.models_present and not status.token_set
    assert "without the internet" in status.note


@pytest.mark.parametrize(
    "error, code, words",
    [
        ("GatedRepoError", "terms", "terms are not accepted"),
        ("RepositoryNotFoundError", "token", "refused the token"),
        ("HfHubHTTPError401", "token", "refused the token"),
        ("HfHubHTTPError500", "network", "Could not download"),
        ("ConnectionError", "network", "Could not download"),
    ],
)
def test_download_failures_are_explained_and_remembered_for_the_status(
    tmp_path, keyring_store, hub, installed, error, code, words
):
    hub.fail = {
        "GatedRepoError": hub.errors.GatedRepoError("403"),
        "RepositoryNotFoundError": hub.errors.RepositoryNotFoundError("401"),
        "HfHubHTTPError401": hub.errors.HfHubHTTPError("401", 401),
        "HfHubHTTPError500": hub.errors.HfHubHTTPError("500", 500),
        "ConnectionError": ConnectionError(f"to C:\\Users\\x with {TOKEN}"),
    }[error]
    cache_dir = speakers.models_dir(tmp_path)
    with pytest.raises(SpeakersUnavailableError, match=words) as raised:
        speakers.download_model(Settings(), cache_dir, TOKEN)
    assert TOKEN not in str(raised.value) and "Users" not in str(raised.value)
    assert speakers.last_download_error(cache_dir) == code
    speakers.save_token(TOKEN)
    status = speakers.speakers_status(Settings(speaker_backend="pyannote"), tmp_path)
    assert status.usable == (code == "network")
    hub.fail = None
    speakers.download_model(Settings(), cache_dir, TOKEN)
    assert speakers.last_download_error(cache_dir) is None


def test_download_is_pinned_and_takes_only_the_model_files(tmp_path, hub):
    speakers.download_model(Settings(), tmp_path, TOKEN)
    (call,) = hub.downloads
    assert call["repo"] == REPO and call["revision"] == Settings().speaker_model_revision
    assert call["token"] == TOKEN and set(call["patterns"]) == set(speakers.MODEL_FILES)


def test_a_local_model_folder_is_used_as_it_is(tmp_path, hub, installed):
    folder = tmp_path / "pipeline"
    for name in speakers.MODEL_FILES:
        (folder / name).parent.mkdir(parents=True, exist_ok=True)
        (folder / name).write_bytes(b"x")
    settings = Settings(speaker_model=str(folder))
    assert speakers.local_model_path(settings, tmp_path / "cache") == folder
    assert speakers.model_pages(settings) == []
    (folder / "config.yaml").unlink()
    assert speakers.local_model_path(settings, tmp_path / "cache") is None
    with pytest.raises(SpeakersUnavailableError, match="lacks files"):
        speakers.download_model(settings, tmp_path / "cache", TOKEN)


def test_online_check_reports_terms(hub):
    hub.fail = hub.errors.GatedRepoError("403")
    assert "terms are not accepted" in speakers.check_online(Settings(), TOKEN)
    hub.fail = None
    assert speakers.check_online(Settings(), TOKEN) == "The token can download the speaker model."
    assert speakers.check_online(Settings(), None) == "No token is set."


# The pyannote backend


class FakeAnnotation:
    def __init__(self, tracks):
        self.tracks = tracks

    def itertracks(self, yield_label=False):
        for start, end, label in self.tracks:
            yield types.SimpleNamespace(start=start, end=end), None, label


class FakePipeline:
    def __init__(self, exclusive=True):
        self.calls = []
        self.exclusive = exclusive

    def __call__(self, file, hook=None):
        self.calls.append(file)
        hook("segmentation", None, completed=1, total=2)
        hook("segmentation", None, completed=2, total=2)
        hook("speaker_counting", None)
        hook("embeddings", None, total=4, completed=2)
        hook("discrete_diarization", None)
        regular = FakeAnnotation([(0.5, 2.0, "SPEAKER_00"), (1.5, 3.0, "SPEAKER_01")])
        if not self.exclusive:
            return regular
        return types.SimpleNamespace(
            speaker_diarization=regular,
            exclusive_speaker_diarization=FakeAnnotation(
                [(1.5, 3.0, "SPEAKER_01"), (0.5, 1.5, "SPEAKER_00")]
            ),
        )


@pytest.fixture
def fake_torch(monkeypatch):
    module = types.ModuleType("torch")
    module.from_numpy = lambda array: types.SimpleNamespace(
        unsqueeze=lambda dim: ("waveform", array.shape, dim)
    )
    monkeypatch.setitem(sys.modules, "torch", module)


speech_wav = write_wav


def test_backend_uses_the_exclusive_diarization_and_reports_progress(tmp_path, hub, fake_torch):
    pipe = FakePipeline()
    loaded = []
    diarizer = diarize_pyannote.PyannoteDiarizer(
        Settings(),
        tmp_path / "cache",
        token=lambda: TOKEN,
        load=lambda path: loaded.append(path) or pipe,
        is_installed=lambda: True,
    )
    values = []
    turns = diarizer.diarize(speech_wav(tmp_path / "system.wav"), on_progress=values.append)
    assert turns == [SpeakerTurn(500, 1500, "SPEAKER_00"), SpeakerTurn(1500, 3000, "SPEAKER_01")]
    assert pipe.calls[0]["sample_rate"] == 16_000 and pipe.calls[0]["waveform"] == ("waveform", (16_000,), 0)
    assert values == sorted(values) and values[-1] == 1.0
    assert values[:2] == pytest.approx([0.15, 0.3])
    assert len(hub.downloads) == 1 and loaded[0].name == Settings().speaker_model_revision

    diarizer.diarize(speech_wav(tmp_path / "system.wav"))
    assert len(loaded) == 1 and len(hub.downloads) == 1


def test_backend_takes_a_plain_annotation_from_older_pipelines(fake_torch):
    turns = diarize_pyannote.run_pipeline(
        FakePipeline(exclusive=False), np.zeros(10, np.float32), lambda *a, **k: None
    )
    assert [t.label for t in turns] == ["SPEAKER_00", "SPEAKER_01"]


def test_backend_loads_from_this_pc_without_a_token_once_downloaded(tmp_path, hub, fake_torch):
    speakers.download_model(Settings(), tmp_path / "cache", TOKEN)
    hub.downloads.clear()
    diarizer = diarize_pyannote.PyannoteDiarizer(
        Settings(),
        tmp_path / "cache",
        token=lambda: None,
        load=lambda path: FakePipeline(),
        is_installed=lambda: True,
    )
    assert diarizer.diarize(speech_wav(tmp_path / "system.wav"))
    assert hub.downloads == []


def test_backend_without_models_or_token_says_how_to_set_one(tmp_path, hub):
    diarizer = diarize_pyannote.PyannoteDiarizer(
        Settings(), tmp_path, token=lambda: None, load=lambda p: None, is_installed=lambda: True
    )
    with pytest.raises(SpeakersUnavailableError, match="set-token"):
        diarizer.diarize(speech_wav(tmp_path / "system.wav"))
    assert hub.downloads == []


def test_backend_skips_silent_audio_without_loading_a_model(tmp_path):
    path = tmp_path / "system.wav"
    import soundfile as sf

    sf.write(str(path), np.zeros(16_000, np.float32), 16_000)
    diarizer = diarize_pyannote.PyannoteDiarizer(
        Settings(), tmp_path, load=lambda p: pytest.fail("loaded"), is_installed=lambda: True
    )
    assert diarizer.diarize(path) == []


def test_backend_reloads_when_the_model_setting_changes(tmp_path, hub, fake_torch):
    settings = Settings()
    loaded = []
    diarizer = diarize_pyannote.PyannoteDiarizer(
        settings,
        tmp_path,
        token=lambda: TOKEN,
        load=lambda path: loaded.append(path) or FakePipeline(),
        is_installed=lambda: True,
    )
    wav = speech_wav(tmp_path / "system.wav")
    diarizer.diarize(wav)
    settings.speaker_model_revision = "abc123"
    diarizer.diarize(wav)
    assert [p.name for p in loaded] == [Settings().speaker_model_revision, "abc123"]


def test_pyannote_usage_statistics_are_off_before_it_is_imported(monkeypatch):
    seen = {}
    package = types.ModuleType("pyannote")
    audio = types.ModuleType("pyannote.audio")

    class Pipeline:
        @staticmethod
        def from_pretrained(path):
            seen["path"] = path
            return "pipe"

    audio.Pipeline = Pipeline
    monkeypatch.setitem(sys.modules, "pyannote", package)
    monkeypatch.setitem(sys.modules, "pyannote.audio", audio)
    monkeypatch.setenv("PYANNOTE_METRICS_ENABLED", "1")
    from pathlib import Path

    assert diarize_pyannote.load_pipeline(Path("some/folder")) == "pipe"
    assert os.environ["PYANNOTE_METRICS_ENABLED"] == "0"
    assert seen["path"] == str(Path("some/folder"))


def test_missing_extra_is_a_clear_error(monkeypatch):
    monkeypatch.setitem(sys.modules, "pyannote.audio", None)
    with pytest.raises(SpeakersUnavailableError, match="uv sync --extra speakers"):
        diarize_pyannote.import_pyannote()


def test_missing_extra_is_found_before_the_model_is_resolved_or_downloaded(tmp_path, hub):
    diarizer = diarize_pyannote.PyannoteDiarizer(
        Settings(),
        tmp_path,
        token=lambda: TOKEN,
        load=lambda p: pytest.fail("loaded"),
        download=lambda *a: pytest.fail("downloaded"),
        is_installed=lambda: False,
    )
    with pytest.raises(SpeakersUnavailableError, match="not installed"):
        diarizer.diarize(speech_wav(tmp_path / "system.wav"))
    assert hub.downloads == []


@pytest.fixture
def no_network(monkeypatch):
    import socket

    attempts = []

    def refuse(self, address, *args, **kwargs):
        attempts.append(address)
        raise OSError("network used in a test")

    monkeypatch.setattr(socket.socket, "connect", refuse)
    monkeypatch.setattr(socket.socket, "connect_ex", refuse)
    monkeypatch.setattr(socket, "create_connection", lambda address, *a, **k: refuse(None, address))
    return attempts


def local_model_folder(tmp_path):
    folder = tmp_path / "model"
    for name in speakers.MODEL_FILES:
        (folder / name).parent.mkdir(parents=True, exist_ok=True)
        (folder / name).write_bytes(b"x")
    return Settings(speaker_model=str(folder))


def test_loading_and_running_happen_with_the_hub_offline(tmp_path, fake_torch, no_network, monkeypatch):
    constants = pytest.importorskip("huggingface_hub.constants")
    monkeypatch.delenv("HF_HUB_OFFLINE", raising=False)
    monkeypatch.setattr(constants, "HF_HUB_OFFLINE", False)
    seen = []
    pipe = FakePipeline()

    def load(path):
        seen.append(("load", constants.is_offline_mode(), os.environ.get("HF_HUB_OFFLINE")))
        return lambda audio, hook: seen.append(("run", constants.is_offline_mode())) or pipe(audio, hook)

    diarizer = diarize_pyannote.PyannoteDiarizer(
        local_model_folder(tmp_path), tmp_path, token=lambda: None, load=load, is_installed=lambda: True
    )
    assert diarizer.diarize(speech_wav(tmp_path / "system.wav"))
    assert seen == [("load", True, "1"), ("run", True)]
    assert constants.HF_HUB_OFFLINE is False and "HF_HUB_OFFLINE" not in os.environ
    assert no_network == []


def test_a_model_that_names_a_hub_repo_fails_clearly_without_a_hub_call(
    tmp_path, fake_torch, no_network, monkeypatch
):
    hub = pytest.importorskip("huggingface_hub")
    constants = pytest.importorskip("huggingface_hub.constants")
    monkeypatch.setattr(constants, "HF_HUB_OFFLINE", False)

    def load(path):
        # What pyannote does for a config that names a model on the hub instead of a local file.
        hub.hf_hub_download("pyannote/segmentation-3.0", "pytorch_model.bin", cache_dir=tmp_path / "hub")

    diarizer = diarize_pyannote.PyannoteDiarizer(
        local_model_folder(tmp_path), tmp_path, token=lambda: TOKEN, load=load, is_installed=lambda: True
    )
    with pytest.raises(SpeakersUnavailableError, match="not on this PC"):
        diarizer.diarize(speech_wav(tmp_path / "system.wav"))
    assert no_network == []
    assert constants.HF_HUB_OFFLINE is False


def test_hub_offline_keeps_an_offline_mode_the_user_set(monkeypatch):
    constants = pytest.importorskip("huggingface_hub.constants")
    monkeypatch.setenv("HF_HUB_OFFLINE", "1")
    monkeypatch.setattr(constants, "HF_HUB_OFFLINE", True)
    with diarize_pyannote.hub_offline(), diarize_pyannote.hub_offline():
        assert constants.HF_HUB_OFFLINE is True
    assert constants.HF_HUB_OFFLINE is True and os.environ["HF_HUB_OFFLINE"] == "1"


# API


def test_api_status_and_write_only_token(deps, keyring_store, hub, installed):
    deps.settings.speaker_backend = "pyannote"
    with client_for(deps) as client:
        status = client.get("/speakers").json()
        assert status["usable"] is False and status["token_set"] is False
        assert status["model_pages"] == [f"https://huggingface.co/{REPO}"]
        response = client.put("/speakers/token", json={"token": TOKEN})
        assert response.status_code == 200 and TOKEN not in response.text
        assert response.json()["token_set"] is True and response.json()["usable"] is True
        assert keyring_store[("MeetingNotes", "huggingface_token")] == TOKEN
        assert TOKEN not in client.get("/speakers").text
        assert client.delete("/speakers/token").json()["token_set"] is False


def test_api_refuses_a_bad_token_without_echoing_it(deps, keyring_store):
    bad = "secret-" + "x" * 30
    with client_for(deps) as client:
        response = client.put("/speakers/token", json={"token": bad})
    assert response.status_code == 422 and bad not in response.text
    assert keyring_store == {}


def test_api_token_without_credential_store_is_503(deps, monkeypatch):
    monkeypatch.setitem(sys.modules, "keyring", None)
    with client_for(deps) as client:
        response = client.put("/speakers/token", json={"token": TOKEN})
    assert response.status_code == 503 and TOKEN not in response.text


class LeakyError(Exception):
    pass


@pytest.fixture
def broken_keyring(monkeypatch):
    """A credential store whose errors carry the token in their text, of a type nobody expects."""

    def fail(*args):
        raise LeakyError(f"backend failed for {args}")

    module = types.ModuleType("keyring")
    module.get_password = lambda service, name: None
    module.set_password = fail
    module.delete_password = fail
    module.errors = types.SimpleNamespace(PasswordDeleteError=KeyError)
    monkeypatch.setitem(sys.modules, "keyring", module)


def test_api_any_credential_store_failure_is_a_clean_503(deps, broken_keyring, caplog):
    with client_for(deps) as client:
        saved = client.put("/speakers/token", json={"token": TOKEN})
        removed = client.delete("/speakers/token")
    for response in (saved, removed):
        assert response.status_code == 503 and "LeakyError" in response.json()["detail"]
        assert TOKEN not in response.text and "backend failed" not in response.text
    assert TOKEN not in caplog.text and "Traceback" not in caplog.text and "backend failed" not in caplog.text


def test_cli_any_credential_store_failure_is_a_message(deps, broken_keyring, capsys, caplog):
    code, out = run(deps, "speakers", "set-token", stdin=TOKEN + "\n")
    removed, out_removed = run(deps, "speakers", "remove-token")
    captured = capsys.readouterr()
    text = out + out_removed + captured.out + captured.err + caplog.text
    assert code == 1 and removed == 1 and "LeakyError" in text
    assert TOKEN not in text and "Traceback" not in text and "backend failed" not in text


def test_api_settings_carry_the_speaker_defaults(deps):
    with client_for(deps) as client:
        body = client.patch(
            "/settings", json={"label_speakers_default": True, "speaker_labels_max_minutes": 90}
        )
        assert body.status_code == 200
        assert (
            body.json()["label_speakers_default"] is True and body.json()["speaker_labels_max_minutes"] == 90
        )
        assert client.patch("/settings", json={"speaker_labels_max_minutes": 601}).status_code == 422


def test_api_meeting_switch_is_editable_until_processing_labels(deps):
    meeting_id = add_meeting(deps, processed=False)
    with client_for(deps) as client:
        meeting = client.get(f"/meetings/{meeting_id}").json()["meeting"]
        assert meeting["label_speakers_editable"] is True and meeting["labels_state"] is None
        patched = client.patch(f"/meetings/{meeting_id}", json={"label_speakers": True})
        assert patched.status_code == 200 and patched.json()["label_speakers"] is True
    conn = deps.connect()
    deps.job_runner(conn).run_next()
    conn.close()
    with client_for(deps) as client:
        meeting = client.get(f"/meetings/{meeting_id}").json()["meeting"]
        assert meeting["label_speakers_editable"] is False
        response = client.patch(f"/meetings/{meeting_id}", json={"label_speakers": False})
        assert response.status_code == 409 and "addSpeakerLabels" in response.json()["detail"]
        # A refused switch refuses the whole change.
        response = client.patch(f"/meetings/{meeting_id}", json={"label_speakers": False, "title": "New"})
        assert response.status_code == 409
        meeting = client.get(f"/meetings/{meeting_id}").json()["meeting"]
        assert meeting["title"] != "New" and meeting["label_speakers"] is True


def test_api_add_labels_afterwards_runs_a_label_job(tmp_path, monkeypatch):
    diarizer = FakeDiarizer([SpeakerTurn(0, 2000, "SPEAKER_00")])
    deps = make_deps(tmp_path, monkeypatch, diarizer=diarizer)
    meeting_id = system_meeting(deps)
    with client_with_worker(deps) as client:
        response = client.post(f"/meetings/{meeting_id}/speaker-labels", json={"with_summary": True})
        assert response.status_code == 202
        job = response.json()
        assert (job["kind"], job["step"], job["with_summary"], job["step_index"], job["step_count"]) == (
            "label",
            "label",
            True,
            0,
            3,
        )
        body = wait_for_status(client, meeting_id, "done")
        assert body["meeting"]["job"]["state"] == "done"
        assert body["meeting"]["labels_state"] == "done" and body["meeting"]["label_speakers"] is True
        speakers_ = client.get(f"/meetings/{meeting_id}/speakers").json()
        assert [s["label"] for s in speakers_] == ["Speaker 1"]
        removed = client.delete(f"/meetings/{meeting_id}/speaker-labels")
        assert removed.status_code == 200 and removed.json()["labels_state"] is None
        assert [s["label"] for s in client.get(f"/meetings/{meeting_id}/speakers").json()] == ["others"]


def test_api_labels_again_looks_for_the_number_of_voices_the_person_gave(tmp_path, monkeypatch):
    diarizer = FakeDiarizer([SpeakerTurn(0, 2000, "SPEAKER_00")])
    deps = make_deps(tmp_path, monkeypatch, diarizer=diarizer)
    meeting_id = system_meeting(deps)
    with client_with_worker(deps) as client:
        for bad in (0, 31):
            refused = client.post(f"/meetings/{meeting_id}/speaker-labels", json={"other_voices": bad})
            assert refused.status_code == 422
        url = f"/meetings/{meeting_id}/speaker-labels"
        assert client.post(url, json={"other_voices": 3}).status_code == 202
        assert wait_for_status(client, meeting_id, "done")["meeting"]["other_voices"] == 3
        assert diarizer.speakers == 3
        # Without a number the labelling finds out again.
        assert client.post(f"/meetings/{meeting_id}/speaker-labels", json={}).status_code == 202
        assert wait_for_status(client, meeting_id, "done")["meeting"]["other_voices"] is None
        assert diarizer.speakers is None


def test_api_takes_the_number_of_people_in_the_room_until_labelling(deps):
    with client_for(deps) as client:
        client.post("/recording/start")
        meeting_id = client.get("/meetings").json()[0]["id"]
        url = f"/meetings/{meeting_id}"
        for bad in (-1, 31):
            assert client.patch(url, json={"room_voices": bad}).status_code == 422
        assert client.patch(url, json={"room_voices": 1}).json()["room_voices"] == 1
        assert client.patch(url, json={"room_voices": None}).json()["room_voices"] is None
        client.post("/recording/stop")
        conn = deps.connect()
        store.update_meeting(conn, meeting_id, status="done")
        conn.execute("UPDATE jobs SET state = 'done'")
        conn.close()
        assert client.patch(url, json={"room_voices": 2}).status_code == 409


def test_api_says_which_voice_is_the_user(deps):
    conn = deps.connect()
    meeting = store.create_meeting(conn, title="Room", space="work", engine="ollama")
    store.update_meeting(conn, meeting.id, status="done")
    lines = [Segment(0, 900, "hi", "mic", "me"), Segment(1000, 1900, "hello", "mic", "Speaker 1")]
    store.replace_segments(conn, meeting.id, lines)
    conn.close()
    with client_for(deps) as client:
        url = f"/meetings/{meeting.id}/speakers"
        assert client.post(f"{url}/Speaker 7/own").status_code == 404
        assert client.post(f"{url}/me/own").status_code == 409
        speakers_ = client.post(f"{url}/Speaker 1/own").json()
        assert [(s["label"], s["is_me"], s["on_mic"]) for s in speakers_] == [
            ("me", True, True),
            ("Speaker 2", False, True),
        ]


def test_api_plays_a_clip_of_a_speaker_while_the_audio_is_kept(tmp_path, monkeypatch):
    import base64
    import io

    import soundfile as sf

    deps = make_deps(tmp_path, monkeypatch, diarizer=FakeDiarizer([SpeakerTurn(0, 2000, "SPEAKER_00")]))
    meeting_id = system_meeting(deps)
    write_wav(deps.audio_dir_for(meeting_id) / "system.wav", 5.0)
    with client_for(deps) as client:
        label = client.get(f"/meetings/{meeting_id}/speakers").json()[0]["label"]
        clip = client.get(f"/meetings/{meeting_id}/speakers/{label}/clip")
        assert clip.status_code == 200
        audio, rate = sf.read(io.BytesIO(base64.b64decode(clip.json()["wav_base64"])))
        assert rate == 16000 and len(audio) == 24000
        assert client.get(f"/meetings/{meeting_id}/speakers/nobody/clip").status_code == 404
        added = client.post(f"/meetings/{meeting_id}/speakers", json={"name": "Kari"}).json()
        silent = next(s["label"] for s in added if s["added"])
        assert client.get(f"/meetings/{meeting_id}/speakers/{silent}/clip").status_code == 409
        client.post("/recording/start")
        recording = client.get(f"/meetings/{meeting_id}/speakers/{label}/clip")
        client.post("/recording/stop")
        assert recording.status_code == 409 and "recording" in recording.json()["detail"]
        conn = deps.connect()
        store.update_meeting(conn, meeting_id, audio_deleted_at=store.now_iso())
        conn.close()
        gone = client.get(f"/meetings/{meeting_id}/speakers/{label}/clip")
        assert gone.status_code == 409 and "deleted" in gone.json()["detail"]


def test_api_add_labels_is_409_once_audio_is_gone(deps):
    meeting_id = system_meeting(deps)
    conn = deps.connect()
    store.update_meeting(conn, meeting_id, audio_deleted_at="2026-03-03T09:00:00+00:00")
    conn.close()
    with client_for(deps) as client:
        response = client.post(f"/meetings/{meeting_id}/speaker-labels")
        assert response.status_code == 409 and "audio was deleted" in response.json()["detail"]
        assert client.post("/meetings/999/speaker-labels").status_code == 404


def test_api_start_recording_takes_the_switch(deps):
    with client_for(deps) as client:
        client.post("/recording/start", json={"label_speakers": True})
        meeting_id = client.get("/recording/status").json()["meeting_id"]
        client.post("/recording/stop")
        assert client.get(f"/meetings/{meeting_id}").json()["meeting"]["label_speakers"] is True


def system_meeting(deps):
    """A processed meeting with only computer audio, labelling off."""
    conn = deps.connect()
    try:
        meeting = store.create_meeting(conn, title="Sync", space="work", engine="ollama")
        folder = deps.audio_dir_for(meeting.id)
        folder.mkdir(parents=True)
        write_wav(folder / "system.wav", 1.0)
        store.update_meeting(conn, meeting.id, audio_dir=str(folder), status="queued")
        store.enqueue_job(conn, meeting.id)
        deps.job_runner(conn).run_next()
    finally:
        conn.close()
    return meeting.id


# CLI


def run(deps, *argv, stdin=""):
    out = io.StringIO()
    code = cli.main(list(argv), deps=deps, stdin=io.StringIO(stdin), out=out)
    return code, out.getvalue()


def test_cli_set_token_reads_stdin_and_never_prints_it(deps, keyring_store, capsys, caplog):
    with caplog.at_level(logging.DEBUG):
        code, out = run(deps, "speakers", "set-token", stdin=TOKEN + "\n")
    assert code == 0 and TOKEN not in out + capsys.readouterr().err + caplog.text
    assert keyring_store[("MeetingNotes", "huggingface_token")] == TOKEN


def test_cli_set_token_refuses_garbage(deps, keyring_store, capsys):
    code, _ = run(deps, "speakers", "set-token", stdin="not-a-token\n")
    assert code == 1 and "not a Hugging Face access token" in capsys.readouterr().err
    assert keyring_store == {}


def test_cli_takes_no_token_argument(deps, keyring_store):
    code, _ = run(deps, "speakers", "set-token", TOKEN)
    assert code == 2 and keyring_store == {}


def test_cli_status_and_remove(deps, keyring_store, hub, installed):
    deps.settings.speaker_backend = "pyannote"
    run(deps, "speakers", "set-token", stdin=TOKEN)
    code, out = run(deps, "speakers", "status")
    assert code == 0 and "Token set:      yes" in out and f"https://huggingface.co/{REPO}" in out
    assert hub.downloads == [] and TOKEN not in out
    code, out = run(deps, "speakers", "remove-token")
    assert code == 0 and speakers.read_token() is None
    code, out = run(deps, "speakers", "status")
    assert code == 1 and "Usable:         no" in out


def test_cli_download(deps, keyring_store, hub, installed, capsys):
    deps.settings.speaker_backend = "pyannote"
    code, _ = run(deps, "speakers", "download")
    assert code == 1 and "set-token" in capsys.readouterr().err
    run(deps, "speakers", "set-token", stdin=TOKEN)
    assert run(deps, "speakers", "download")[0] == 0
    code, out = run(deps, "speakers", "download")
    assert code == 0 and "already on this PC" in out and len(hub.downloads) == 1


def test_cli_label_a_processed_meeting(tmp_path, monkeypatch):
    deps = make_deps(tmp_path, monkeypatch, diarizer=FakeDiarizer([SpeakerTurn(0, 2000, "SPEAKER_00")]))
    meeting_id = system_meeting(deps)
    code, out = run(deps, "speakers", "label", str(meeting_id))
    assert code == 0 and "Done" in out
    conn = deps.connect()
    assert store.get_meeting(conn, meeting_id).labels_state == "done"
    conn.close()
    assert run(deps, "speakers", "label", "999")[0] == 1


def test_cli_import_takes_the_switch(deps, tmp_path):
    (tmp_path / "in").mkdir()
    mic = write_wav(tmp_path / "in" / "mic.wav", 1.0)
    code, _ = run(deps, "import", str(mic), "--label-speakers", "--no-process")
    assert code == 0
    conn = deps.connect()
    assert store.list_meetings(conn)[0].label_speakers is True
    conn.close()


def test_api_module_exposes_the_speaker_routes():
    paths = api.openapi_schema()["paths"]
    assert {"/speakers", "/speakers/token", "/meetings/{meeting_id}/speaker-labels"} <= set(paths)
