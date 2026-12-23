"""Secrets in the credential store of the system, never in a file: the Credential Manager on Windows, the
desktop's password store (Secret Service: GNOME Keyring, KWallet, KeePassXC) on Linux."""
import sys
from collections.abc import Callable
from typing import Any

SERVICE_NAME = "MeetingNotes"

STORE = "the Windows Credential Manager" if sys.platform == "win32" else "your desktop's password store"
NO_STORE = (
    "No password store is running, and keys are never kept in a file. Install or turn on GNOME Keyring,"
    " KWallet or KeePassXC, then start AfterWords again."
)
LOCKED = "The password store is locked. Unlock it, then try again."


class StoreUnavailableError(RuntimeError):
    """The text is ours and safe to show."""


class NoStoreError(StoreUnavailableError):
    def __init__(self) -> None:
        super().__init__(NO_STORE)


class StoreLockedError(StoreUnavailableError):
    def __init__(self) -> None:
        super().__init__(LOCKED)


def _keyring() -> Any:
    try:
        import keyring
    except ImportError as exc:
        raise RuntimeError("Storing secrets needs the keyring package: install the 'secrets' extra.") from exc
    return keyring


def _call(use: Callable[[Any], Any]) -> Any:
    keyring = _keyring()
    try:
        return use(keyring)
    except keyring.errors.NoKeyringError:
        raise NoStoreError from None
    except (keyring.errors.KeyringLocked, keyring.errors.InitError):
        # InitError: the desktop asked to unlock or create the store, and that was dismissed.
        raise StoreLockedError from None


def _check_name(name: str) -> None:
    if not name or not name.strip():
        raise ValueError("Secret name must not be empty")


def get_secret(name: str) -> str | None:
    _check_name(name)
    return _call(lambda keyring: keyring.get_password(SERVICE_NAME, name))


def set_secret(name: str, value: str) -> None:
    _check_name(name)
    if not value:
        raise ValueError("Secret value must not be empty; use delete_secret to remove it")
    _call(lambda keyring: keyring.set_password(SERVICE_NAME, name, value))


def delete_secret(name: str) -> None:
    _check_name(name)

    def delete(keyring: Any) -> None:
        try:
            keyring.delete_password(SERVICE_NAME, name)
        except keyring.errors.PasswordDeleteError:
            pass

    _call(delete)
