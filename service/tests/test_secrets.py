import sys
import types

import pytest

from meetingnotes import secrets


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
    module.errors = types.SimpleNamespace(PasswordDeleteError=PasswordDeleteError)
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
