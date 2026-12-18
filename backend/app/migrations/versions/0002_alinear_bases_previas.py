"""Alinea las bases creadas antes de Alembic con los modelos.

Las funciones ``ensure_*`` agregaban columnas sin todas sus reglas: ``events.audience`` quedaba
aceptando nulos y ``songs.status`` sin índice. Esta migración lo corrige solo si hace falta; en una
base creada con ``0001_base`` no cambia nada.

Revision ID: 0002_alinear
Revises: 0001_base
Create Date: 2026-12-18
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0002_alinear"
down_revision: str | None = "0001_base"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    inspector = sa.inspect(op.get_bind())
    tables = set(inspector.get_table_names())

    if "events" in tables:
        audience = next((c for c in inspector.get_columns("events") if c["name"] == "audience"), None)
        if audience is not None and audience["nullable"]:
            op.execute("UPDATE events SET audience = 'general' WHERE audience IS NULL")
            with op.batch_alter_table("events") as batch_op:
                batch_op.alter_column("audience", existing_type=sa.String(), nullable=False)

    if "songs" in tables:
        indexes = {index["name"] for index in inspector.get_indexes("songs")}
        if "ix_songs_status" not in indexes:
            op.create_index("ix_songs_status", "songs", ["status"], unique=False)


def downgrade() -> None:
    # No se deshace: volver a aceptar nulos o quitar el índice no sirve a ninguna versión.
    pass
