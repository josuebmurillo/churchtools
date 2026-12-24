"""Notas de ensayo compartidas: viven en el setlist, ya no en el navegador de cada músico.

Revision ID: 0010_notas_de_ensayo
Revises: 0009_indices_y_huerfanos
Create Date: 2026-12-24
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0010_notas_de_ensayo"
down_revision: str | None = "0009_indices_y_huerfanos"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    inspector = sa.inspect(op.get_bind())
    if not inspector.has_table("repertoires"):
        return
    if "notes" not in {column["name"] for column in inspector.get_columns("repertoires")}:
        op.add_column("repertoires", sa.Column("notes", sa.Text(), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table("repertoires") as batch:
        batch.drop_column("notes")
