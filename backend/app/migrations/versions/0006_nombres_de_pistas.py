"""Nombres de pistas en español para las multipistas ya subidas.

Revision ID: 0006_nombres_pistas
Revises: 0005_invitados
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0006_nombres_pistas"
down_revision: str | None = "0005_invitados"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # Misma regla que usa la subida desde ahora (Drums → Batería, EG 1 → Guitarra eléctrica 1...).
    from app.modules.multitracks.router import normalize_stem_name

    bind = op.get_bind()
    if not sa.inspect(bind).has_table("multitrack_stems"):
        return
    rows = bind.execute(sa.text("SELECT id, filename, stem_name FROM multitrack_stems")).fetchall()
    for stem_id, filename, stem_name in rows:
        new_name = normalize_stem_name(filename or "")
        if filename and new_name != stem_name:
            bind.execute(
                sa.text("UPDATE multitrack_stems SET stem_name = :name WHERE id = :id"),
                {"name": new_name, "id": stem_id},
            )


def downgrade() -> None:
    # Solo cambia nombres visibles; no hay nada que deshacer en el esquema.
    pass
