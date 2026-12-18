"""Rol de bandas: invitados sin ficha en la app y cantidad de puestos por culto.

Revision ID: 0005_invitados
Revises: 0004_acordado
Create Date: 2026-12-18
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0005_invitados"
down_revision: str | None = "0004_acordado"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # Al arrancar, create_all puede haber creado ya la tabla nueva; las columnas se revisan igual.
    inspector = sa.inspect(op.get_bind())
    columns = {column["name"]: column for column in inspector.get_columns("band_assignments")}
    if "guest_name" not in columns or not columns["person_id"]["nullable"]:
        with op.batch_alter_table("band_assignments") as batch:
            if "guest_name" not in columns:
                batch.add_column(sa.Column("guest_name", sa.String(), nullable=True))
            if not columns["person_id"]["nullable"]:
                batch.alter_column("person_id", existing_type=sa.Integer(), nullable=True)

    if "band_event_positions" not in inspector.get_table_names():
        op.create_table(
            "band_event_positions",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column("event_id", sa.Integer(), nullable=False),
            sa.Column("instrument", sa.String(), nullable=False),
            sa.Column("count", sa.Integer(), nullable=False),
            sa.UniqueConstraint("event_id", "instrument", name="uq_band_event_position"),
        )
        op.create_index("ix_band_event_positions_id", "band_event_positions", ["id"])
        op.create_index("ix_band_event_positions_event_id", "band_event_positions", ["event_id"])


def downgrade() -> None:
    op.drop_table("band_event_positions")
    op.execute("DELETE FROM band_assignments WHERE person_id IS NULL")
    with op.batch_alter_table("band_assignments") as batch:
        batch.drop_column("guest_name")
        batch.alter_column("person_id", existing_type=sa.Integer(), nullable=False)
