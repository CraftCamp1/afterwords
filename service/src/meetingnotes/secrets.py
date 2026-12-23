"""Secrets in the OS credential store (Windows Credential Manager), never in a file."""
from typing import Any

SERVICE_NAME = "MeetingNotes"


def _keyring() -> Any:
    try:
        import keyring
    except ImportError as exc:
        raise RuntimeError("Storing secrets needs the keyring package: install the 'secrets' extra.") from exc
    return keyring


def _check_name(name: str) -> None:
    if not name or not name.strip():
        raise ValueError("Secret name must not be empty")


def get_secret(name: str) -> str | None:
    _check_name(name)
    return _keyring().get_password(SERVICE_NAME, name)


def set_secret(name: str, value: str) -> None:
    _check_name(name)
    if not value:
        raise ValueError("Secret value must not be empty; use delete_secret to remove it")
    _keyring().set_password(SERVICE_NAME, name, value)


def delete_secret(name: str) -> None:
    _check_name(name)
    keyring = _keyring()
    try:
        keyring.delete_password(SERVICE_NAME, name)
    except keyring.errors.PasswordDeleteError:
        pass
