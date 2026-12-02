import pytest

from fakes import make_deps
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
