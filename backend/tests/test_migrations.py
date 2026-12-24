"""Migraciones con Alembic: una sola cabeza, coinciden con los modelos y se aplican al arrancar."""

import os
import subprocess
import sys
import tempfile

import pytest
from alembic import command
from alembic.autogenerate import compare_metadata
from alembic.runtime.migration import MigrationContext
from alembic.script import ScriptDirectory
from sqlalchemy import MetaData, create_engine, text

from app.core.migrations import (
    BASELINE_REVISION,
    alembic_config,
    all_metadata,
    current_revision,
    head_revision,
    run_migrations,
)


def _temp_engine():
    folder = tempfile.mkdtemp(prefix="church-migrations-")
    return create_engine(f"sqlite:///{folder}/db.sqlite")


def _models_metadata() -> MetaData:
    merged = MetaData()
    for metadata in all_metadata():
        for table in metadata.tables.values():
            table.to_metadata(merged)
    return merged


def test_one_linear_history_starting_at_the_baseline():
    script = ScriptDirectory.from_config(alembic_config())
    assert len(script.get_heads()) == 1
    assert script.get_base() == BASELINE_REVISION
    assert head_revision() == script.get_current_head()


def test_migrations_build_the_same_schema_as_the_models():
    """Si un modelo cambia sin su migración, esta prueba falla: falta `alembic revision`."""
    engine = _temp_engine()
    command.upgrade(alembic_config(engine), "head")
    with engine.connect() as connection:
        context = MigrationContext.configure(connection, opts={"compare_type": False})
        differences = compare_metadata(context, _models_metadata())
    assert differences == []


def test_new_database_is_marked_at_the_latest_version():
    engine = _temp_engine()
    for metadata in all_metadata():
        metadata.create_all(engine)
    run_migrations(engine, fresh=True)
    assert current_revision(engine) == head_revision()


def test_database_from_before_alembic_is_upgraded_and_rerun_is_harmless():
    engine = _temp_engine()
    for metadata in all_metadata():
        metadata.create_all(engine)
    with engine.begin() as connection:
        assert "alembic_version" not in {
            row[0] for row in connection.execute(text("SELECT name FROM sqlite_master WHERE type='table'"))
        }
    run_migrations(engine, fresh=False)
    assert current_revision(engine) == head_revision()
    run_migrations(engine, fresh=False)
    assert current_revision(engine) == head_revision()


@pytest.mark.parametrize("revision", ["0002_alinear", "0008_consejeria_solicitada", None])
def test_app_starts_on_an_older_database_with_data(revision):
    """Actualizar un servidor en uso: la app arranca con una base de una versión anterior y con setlists."""
    engine = _temp_engine()
    command.upgrade(alembic_config(engine), revision or "0002_alinear")
    with engine.begin() as connection:
        connection.execute(
            text(
                "INSERT INTO events (id, name, date, is_worship, audience)"
                " VALUES (1, 'Culto', '2026-12-27', 1, 'general')"
            )
        )
        connection.execute(text("INSERT INTO repertoires (id, event_id) VALUES (1, 1)"))
        if revision is None:  # de antes de Alembic
            connection.execute(text("DROP TABLE alembic_version"))
    script = (
        "from fastapi.testclient import TestClient\n"
        "from app.main import app\n"
        "with TestClient(app) as client:\n"
        "    assert client.get('/api/health').status_code == 200\n"
    )
    env = {**os.environ, "CHURCH_DATABASE_URL": str(engine.url)}
    result = subprocess.run([sys.executable, "-c", script], env=env, capture_output=True, text=True)
    assert result.returncode == 0, result.stderr[-1500:]
    assert current_revision(engine) == head_revision()


def test_app_database_is_at_the_latest_version(client):
    from app.core.db import engine

    assert client.get("/api/health").status_code == 200
    assert current_revision(engine) == head_revision()


def test_old_database_is_aligned_with_the_models():
    """Una base de antes de Alembic (audience con nulos, sin índice de status) queda como los modelos."""
    engine = _temp_engine()
    for metadata in all_metadata():
        metadata.create_all(engine)
    with engine.begin() as connection:
        connection.execute(text("DROP INDEX ix_songs_status"))
    # Simular la columna que agregaba ensure_events_audience_columns: acepta nulos.
    with engine.begin() as connection:
        connection.execute(text("ALTER TABLE events RENAME TO events_old"))
        connection.execute(
            text(
                "CREATE TABLE events (id INTEGER NOT NULL PRIMARY KEY, name VARCHAR NOT NULL, date VARCHAR,"
                " ministry_id INTEGER, schedule VARCHAR, is_worship BOOLEAN NOT NULL,"
                " audience VARCHAR DEFAULT 'general', team_id INTEGER)"
            )
        )
        connection.execute(
            text("INSERT INTO events (id, name, is_worship, audience) VALUES (1, 'Culto', 0, NULL)")
        )
        connection.execute(text("DROP TABLE events_old"))
        connection.execute(text("CREATE INDEX ix_events_id ON events (id)"))

    run_migrations(engine, fresh=False)

    with engine.connect() as connection:
        assert connection.execute(text("SELECT audience FROM events WHERE id = 1")).scalar() == "general"
        context = MigrationContext.configure(connection, opts={"compare_type": False})
        assert compare_metadata(context, _models_metadata()) == []
