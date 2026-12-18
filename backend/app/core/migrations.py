"""Migraciones de la base de datos con Alembic.

Cómo se aplican al arrancar (``run_migrations``):

- Base nueva (sin tablas): los módulos crean las tablas con ``create_all`` y la base se marca en la
  última versión (``stamp head``); no hay nada que migrar.
- Base existente sin ``alembic_version`` (creada antes de Alembic): se marca en la versión base
  ``0001_base``, que describe el esquema de ese momento, y se aplican las migraciones posteriores.
- Base existente con ``alembic_version``: se aplican las migraciones pendientes (``upgrade head``).

A partir de ``0001_base``, todo cambio de esquema va en una migración nueva
(ver docs/migraciones.md); no se agregan más funciones ``ensure_*`` en los módulos.
"""

from pathlib import Path

from alembic import command
from alembic.config import Config
from alembic.runtime.migration import MigrationContext
from alembic.script import ScriptDirectory
from sqlalchemy import MetaData, inspect
from sqlalchemy.engine import Engine

BASELINE_REVISION = "0001_base"
MIGRATIONS_DIR = Path(__file__).resolve().parent.parent / "migrations"


def all_metadata() -> list[MetaData]:
    """Metadatos de todos los módulos (cada uno tiene su propio ``Base``)."""
    from app.main import MODULES

    return [module.Base.metadata for module in MODULES.values() if hasattr(module, "Base")]


def alembic_config(engine: Engine | None = None) -> Config:
    config = Config()
    config.set_main_option("script_location", str(MIGRATIONS_DIR))
    if engine is not None:
        config.attributes["engine"] = engine
    return config


def head_revision() -> str:
    heads = ScriptDirectory.from_config(alembic_config()).get_heads()
    if len(heads) != 1:
        raise RuntimeError(f"Las migraciones deben tener una sola cabeza; hay {heads}")
    return heads[0]


def current_revision(engine: Engine) -> str | None:
    with engine.connect() as connection:
        return MigrationContext.configure(connection).get_current_revision()


def has_tables(engine: Engine) -> bool:
    return bool(inspect(engine).get_table_names())


def run_migrations(engine: Engine, fresh: bool) -> None:
    """Deja la base en la última versión. ``fresh``: no tenía tablas antes de arrancar."""
    config = alembic_config(engine)
    if fresh:
        command.stamp(config, "head")
        return
    if current_revision(engine) is None:
        command.stamp(config, BASELINE_REVISION)
    command.upgrade(config, "head")
