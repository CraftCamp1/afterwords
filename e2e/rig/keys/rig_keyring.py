"""A password store in one file of the test's own folder. The app's keys are never read or written in the
real one, so the tests can run on a PC where AfterWords is in use."""

import json
import os
from pathlib import Path

from keyring.backend import KeyringBackend


class FileKeyring(KeyringBackend):
    priority = 1

    @property
    def _file(self) -> Path:
        return Path(os.environ["AFTERWORDS_TEST_KEYS"])

    def _read(self) -> dict[str, str]:
        return json.loads(self._file.read_text("utf-8")) if self._file.exists() else {}

    def get_password(self, service: str, username: str) -> str | None:
        return self._read().get(username)

    def set_password(self, service: str, username: str, password: str) -> None:
        self._file.write_text(json.dumps(self._read() | {username: password}), "utf-8")

    def delete_password(self, service: str, username: str) -> None:
        kept = self._read()
        kept.pop(username, None)
        self._file.write_text(json.dumps(kept), "utf-8")
