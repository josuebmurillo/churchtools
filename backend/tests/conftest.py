"""Configuración de pruebas: base SQLite temporal y cliente HTTP sobre la aplicación real."""

import os
import tempfile

_TMP = tempfile.mkdtemp(prefix="church-tests-")
os.environ.setdefault("CHURCH_DATABASE_URL", f"sqlite:///{_TMP}/test.db")  # p. ej. PostgreSQL en CI
os.environ.setdefault("SECURITY_SECRET_KEY", "clave-solo-para-las-pruebas-del-backend")
os.environ["MULTITRACKS_STORAGE_DIR"] = f"{_TMP}/multitracks"
os.environ["PDFS_STORAGE_DIR"] = f"{_TMP}/pdfs"

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402


@pytest.fixture(scope="session")
def client():
    with TestClient(app) as test_client:
        yield test_client
