import sys
import types

import pytest

from fakes import keyring_errors
from meetingnotes import secrets
from meetingnotes.config import Settings
from meetingnotes.engines import keys


class PasswordDeleteError(Exception):
    pass


@pytest.fixture
def store(monkeypatch):
    saved = {}

    def delete_password(service, name):
        if (service, name) not in saved:
            raise PasswordDeleteError(name)
        del saved[(service, name)]

    module = types.ModuleType("keyring")
    module.get_password = lambda service, name: saved.get((service, name))
    module.set_password = lambda service, name, value: saved.__setitem__((service, name), value)
    module.delete_password = delete_password
    module.errors = keyring_errors(PasswordDeleteError)
    monkeypatch.setitem(sys.modules, "keyring", module)
    return saved


def test_set_then_get_uses_the_app_service_name(store):
    secrets.set_secret("anthropic_api_key", "value-1")
    assert store == {("MeetingNotes", "anthropic_api_key"): "value-1"}
    assert secrets.get_secret("anthropic_api_key") == "value-1"


def test_get_missing_secret_returns_none(store):
    assert secrets.get_secret("nothing") is None


def test_set_overwrites(store):
    secrets.set_secret("k", "a")
    secrets.set_secret("k", "b")
    assert secrets.get_secret("k") == "b"


def test_delete_removes_and_is_safe_to_repeat(store):
    secrets.set_secret("k", "a")
    secrets.delete_secret("k")
    secrets.delete_secret("k")
    assert secrets.get_secret("k") is None


@pytest.mark.parametrize("name", ["", "  "])
def test_empty_name_is_refused(store, name):
    with pytest.raises(ValueError):
        secrets.get_secret(name)
    with pytest.raises(ValueError):
        secrets.set_secret(name, "v")
    with pytest.raises(ValueError):
        secrets.delete_secret(name)


def test_empty_value_is_refused(store):
    with pytest.raises(ValueError, match="delete_secret"):
        secrets.set_secret("k", "")
    assert store == {}


def test_missing_keyring_is_a_clear_error(monkeypatch):
    monkeypatch.setitem(sys.modules, "keyring", None)
    with pytest.raises(RuntimeError, match="'secrets' extra"):
        secrets.get_secret("k")


def test_nothing_is_written_to_disk(store, tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    secrets.set_secret("k", "v")
    secrets.delete_secret("k")
    assert list(tmp_path.iterdir()) == []


@pytest.mark.parametrize(
    "name, text",
    [
        ("NoKeyringError", secrets.NO_STORE),
        ("KeyringLocked", secrets.LOCKED),
        ("InitError", secrets.LOCKED),
    ],
)
def test_a_missing_or_locked_store_is_said_in_plain_words(store, monkeypatch, name, text):
    module = sys.modules["keyring"]

    def refuse(*args):
        raise getattr(module.errors, name)("see https://pypi.org/project/keyring")

    for function in ("get_password", "set_password", "delete_password"):
        monkeypatch.setattr(module, function, refuse)
    for use in (secrets.get_secret, secrets.delete_secret, lambda n: secrets.set_secret(n, "v")):
        with pytest.raises(secrets.StoreUnavailableError) as caught:
            use("k")
        assert str(caught.value) == text
    # What the engine cards and the key field show.
    assert keys.key_state("claude_api", Settings()) == (False, text)
    with pytest.raises(keys.KeyStoreError) as caught:
        keys.save_key("claude_api", Settings(), "x" * 20)
    assert str(caught.value) == text
    # A moved address has no key to forget without a store; a locked one could still hold it.
    before, after = (Settings(openai_base_url=f"http://127.0.0.1:{port}/v1") for port in (1234, 8080))
    if text == secrets.NO_STORE:
        keys.forget_moved_key(before, after)
    else:
        with pytest.raises(keys.KeyStoreError):
            keys.forget_moved_key(before, after)
