"""Consejerías pedidas desde Voluntarios: el consejero queda vacío hasta que se asigna.

Revision ID: 0008_consejeria_solicitada
Revises: 0007_ajustes_musica
Create Date: 2026-12-23
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0008_consejeria_solicitada"
down_revision: str | None = "0007_ajustes_musica"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    inspector = sa.inspect(op.get_bind())
    if not inspector.has_table("consejerias"):
        return
    columns = {column["name"]: column for column in inspector.get_columns("consejerias")}
    if not columns["consejero_person_id"]["nullable"]:
        with op.batch_alter_table("consejerias") as batch:
            batch.alter_column("consejero_person_id", existing_type=sa.Integer(), nullable=True)


def downgrade() -> None:
    op.execute("DELETE FROM consejerias WHERE consejero_person_id IS NULL")
    with op.batch_alter_table("consejerias") as batch:
        batch.alter_column("consejero_person_id", existing_type=sa.Integer(), nullable=False)
