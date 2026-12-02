import pytest

from fakes import make_deps
from meetingnotes import exporter
from meetingnotes.db.connection import connect


@pytest.fixture
def conn(tmp_path):
    connection = connect(tmp_path / "test.db")
    yield connection
    connection.close()


@pytest.fixture
def deps(tmp_path, monkeypatch):
    """App dependencies with fakes, on a data folder in tmp_path (also set as MEETINGNOTES_DATA_DIR)."""
    return make_deps(tmp_path, monkeypatch)


@pytest.fixture(autouse=True)
def documents(tmp_path, monkeypatch):
    """The default export folder lands here, never in the real Documents folder."""
    folder = tmp_path / "Documents"
    monkeypatch.setattr(exporter, "documents_dir", lambda: folder)
    return folder
