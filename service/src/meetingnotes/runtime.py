"""Whether this copy runs on the installer's bundled Python, where no package can be added."""

import sys
from pathlib import Path

# Written next to python.exe by packaging/build.ps1.
MARKER = "meetingnotes-installed"


def installed_build() -> bool:
    return (Path(sys.base_prefix) / MARKER).is_file()


def hint(development: str, installed: str) -> str:
    """The development wording names a uv command; an installed build says what is true there."""
    return installed if installed_build() else development


NOT_INCLUDED = "This build does not include {}."
REINSTALL = "install the app again"
