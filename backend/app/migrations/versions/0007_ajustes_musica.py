"""Ajustes del módulo de música: de qué ministerio salen los integrantes de la banda.

Revision ID: 0007_ajustes_musica
Revises: 0006_nombres_pistas
Create Date: 2026-12-23
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0007_ajustes_musica"
down_revision: str | None = "0006_nombres_pistas"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # Si el módulo ya la creó al arrancar (create_all), no hay nada que hacer.
    if sa.inspect(op.get_bind()).has_table("music_settings"):
        return
    op.create_table(
        "music_settings",
        sa.Column("key", sa.String(), nullable=False),
        sa.Column("value", sa.String(), nullable=True),
        sa.PrimaryKeyConstraint("key"),
    )


def downgrade() -> None:
    op.drop_table("music_settings")
