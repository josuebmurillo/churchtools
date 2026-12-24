"""Índices de las columnas por las que se busca, y limpieza de permisos de cuentas que ya no existen.

Revision ID: 0009_indices_y_huerfanos
Revises: 0008_consejeria_solicitada
Create Date: 2026-12-24
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0009_indices_y_huerfanos"
down_revision: str | None = "0008_consejeria_solicitada"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

INDEXES = (
    ("user_roles", "user_id"),
    ("user_permissions", "user_id"),
    ("role_permissions", "role_id"),
    ("repertoires", "event_id"),
    ("repertoire_songs", "repertoire_id"),
    ("repertoire_songs", "song_id"),
    ("events", "date"),
    ("event_schedules", "event_id"),
    ("event_assignments", "event_id"),
    ("event_guests", "person_id"),
    ("team_members", "team_id"),
    ("team_members", "person_id"),
    ("teams", "ministry_id"),
    ("team_roles", "ministry_id"),
    ("shifts", "event_id"),
    ("shift_assignments", "shift_id"),
    ("shift_assignments", "person_id"),
    ("reservations", "event_id"),
    ("reservations", "facility_id"),
    ("consejerias", "solicitante_person_id"),
)

# Filas que apuntan a una cuenta, rol o permiso borrado: antes no se quitaban al eliminar la cuenta.
ORPHANS = (
    ("user_roles", "user_id", "users"),
    ("user_roles", "role_id", "roles"),
    ("user_permissions", "user_id", "users"),
    ("user_permissions", "permission_id", "permissions"),
    ("role_permissions", "role_id", "roles"),
    ("role_permissions", "permission_id", "permissions"),
)


def upgrade() -> None:
    inspector = sa.inspect(op.get_bind())
    tables = set(inspector.get_table_names())
    for table, column, parent in ORPHANS:
        if table in tables and parent in tables:
            op.execute(f"DELETE FROM {table} WHERE {column} NOT IN (SELECT id FROM {parent})")
    for table, column in INDEXES:
        if table not in tables:
            continue
        name = f"ix_{table}_{column}"
        if name not in {index["name"] for index in inspector.get_indexes(table)}:
            op.create_index(name, table, [column])


def downgrade() -> None:
    for table, column in INDEXES:
        op.drop_index(f"ix_{table}_{column}", table_name=table)
