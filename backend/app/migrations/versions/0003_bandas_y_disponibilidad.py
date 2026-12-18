"""Integrantes del equipo de alabanza, días no disponibles y rol mensual de bandas.

Revision ID: 0003_bandas
Revises: 0002_alinear
Create Date: 2026-12-18
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0003_bandas"
down_revision: str | None = "0002_alinear"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # Al arrancar, los módulos crean con create_all las tablas que falten antes de migrar; en ese
    # caso ya existen y no hay nada que hacer.
    existing = set(sa.inspect(op.get_bind()).get_table_names())
    if "musicians" not in existing:
        _create_musicians()
    if "musician_unavailability" not in existing:
        _create_unavailability()
    if "band_assignments" not in existing:
        _create_band_assignments()


def _create_musicians() -> None:
    op.create_table(
        "musicians",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("person_id", sa.Integer(), nullable=False),
        sa.Column("instruments", sa.String(), nullable=False),
        sa.Column("active", sa.Boolean(), nullable=False),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(op.f("ix_musicians_id"), "musicians", ["id"], unique=False)
    op.create_index(op.f("ix_musicians_person_id"), "musicians", ["person_id"], unique=True)


def _create_unavailability() -> None:
    op.create_table(
        "musician_unavailability",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("person_id", sa.Integer(), nullable=False),
        sa.Column("date", sa.String(), nullable=False),
        sa.Column("note", sa.String(), nullable=True),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("person_id", "date", name="uq_musician_unavailable_day"),
    )
    op.create_index(op.f("ix_musician_unavailability_id"), "musician_unavailability", ["id"], unique=False)
    op.create_index(
        op.f("ix_musician_unavailability_person_id"), "musician_unavailability", ["person_id"], unique=False
    )
    op.create_index(
        op.f("ix_musician_unavailability_date"), "musician_unavailability", ["date"], unique=False
    )


def _create_band_assignments() -> None:
    op.create_table(
        "band_assignments",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("event_id", sa.Integer(), nullable=False),
        sa.Column("person_id", sa.Integer(), nullable=False),
        sa.Column("instrument", sa.String(), nullable=False),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("event_id", "person_id", name="uq_band_assignment_person"),
    )
    op.create_index(op.f("ix_band_assignments_id"), "band_assignments", ["id"], unique=False)
    op.create_index(op.f("ix_band_assignments_event_id"), "band_assignments", ["event_id"], unique=False)


def downgrade() -> None:
    op.drop_table("band_assignments")
    op.drop_table("musician_unavailability")
    op.drop_table("musicians")
