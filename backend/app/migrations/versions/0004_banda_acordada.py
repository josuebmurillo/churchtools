"""Rol de bandas: marca de "acordado" para quien toca aunque marcó el día como no disponible.

Revision ID: 0004_acordado
Revises: 0003_bandas
Create Date: 2026-12-18
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0004_acordado"
down_revision: str | None = "0003_bandas"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # Al arrancar, create_all puede haber creado ya la tabla con la columna.
    columns = {column["name"] for column in sa.inspect(op.get_bind()).get_columns("band_assignments")}
    if "agreed" not in columns:
        with op.batch_alter_table("band_assignments") as batch:
            batch.add_column(sa.Column("agreed", sa.Boolean(), nullable=False, server_default=sa.false()))


def downgrade() -> None:
    with op.batch_alter_table("band_assignments") as batch:
        batch.drop_column("agreed")
