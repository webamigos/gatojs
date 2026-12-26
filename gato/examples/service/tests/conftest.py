import os
import tempfile

import pytest
from service_world import SECRET, FileServer

# main.py reads its settings when it is imported.
os.environ["REPORTS_SERVICE_SECRET"] = SECRET
os.environ["REPORTS_DATABASE"] = os.path.join(tempfile.mkdtemp(), "test.db")


@pytest.fixture
def files():
    server = FileServer()
    yield server
    server.close()


@pytest.fixture
def temporary_files(tmp_path, monkeypatch):
    monkeypatch.setattr(tempfile, "tempdir", str(tmp_path))
    return lambda: list(tmp_path.iterdir())
