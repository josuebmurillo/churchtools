"""Cada regla de docs/permisos.md: sin token → 401, sin el permiso → 403, con el permiso → 200.

Si se agrega una regla en app/core/permissions.py sin caso aquí, test_every_rule_is_covered falla.
"""

import uuid

import pytest
from sqlalchemy import func

from app.core.permissions import PROTECTED_MODULE_PERMISSIONS
from app.modules.security.router import PermissionModel, SessionLocal, UserPermissionModel

# (módulo, prefijo de la regla, ruta GET de listado, permiso)
CASES = [
    ("ministries", "*", "/api/ministries/ministries", "admin:ministerios"),
    ("calendar", "*", "/api/calendar/facilities", "admin:calendario"),
    ("consejeria", "*", "/api/consejeria/consejerias", "admin:consejerias"),
    ("reports", "*", "/api/reports/reports/attendance/history", "admin:metricas"),
    ("vendors", "*", "/api/vendors/vendors", "admin:proveedores"),
    ("events", "*", "/api/events/events", "volunteers:eventos"),
    ("volunteers", "/volunteer-roles", "/api/volunteers/volunteer-roles", "volunteers:eventos"),
    ("volunteers", "/shifts", "/api/volunteers/shifts", "volunteers:turnos"),
    ("volunteers", "/shift-assignments", "/api/volunteers/shift-assignments", "volunteers:asignaciones"),
    ("music", "/songs", "/api/music/songs", "music:canciones"),
    ("music", "/repertoires", "/api/music/repertoires", "music:setlist"),
    ("music", "/repertoire-songs", "/api/music/repertoire-songs", "music:setlist"),
]


def _new_user(client) -> tuple[dict[str, str], int]:
    username = f"permisos_{uuid.uuid4().hex[:8]}"
    password = "clave-segura-123"
    created = client.post(
        "/api/security/auth/register",
        json={"username": username, "email": f"{username}@example.org", "password": password},
    )
    assert created.status_code == 200, created.text
    token = client.post(
        "/api/security/auth/login", json={"identifier": username, "password": password}
    ).json()["access_token"]
    return {"Authorization": f"Bearer {token}"}, int(created.json()["id"])


def _grant(user_id: int, permission_name: str) -> None:
    with SessionLocal() as db:
        permission = (
            db.query(PermissionModel).filter(func.lower(PermissionModel.name) == permission_name).first()
        )
        if permission is None:
            permission = PermissionModel(name=permission_name, description="prueba")
            db.add(permission)
            db.flush()
        db.add(UserPermissionModel(user_id=user_id, permission_id=permission.id))
        db.commit()


def test_every_rule_is_covered():
    configured = {
        (module, prefix, permission)
        for module, rules in PROTECTED_MODULE_PERMISSIONS.items()
        for prefix, permission in rules.items()
    }
    covered = {(module, prefix, permission) for module, prefix, _, permission in CASES}
    assert configured == covered


@pytest.mark.parametrize(("module", "prefix", "path", "permission"), CASES, ids=[c[2] for c in CASES])
def test_rule_is_enforced(client, module, prefix, path, permission):
    assert client.get(path).status_code == 401

    headers, user_id = _new_user(client)
    assert client.get(path, headers=headers).status_code == 403

    _grant(user_id, permission)
    response = client.get(path, headers=headers)
    assert response.status_code == 200, response.text


def test_permission_does_not_open_sibling_rules(client):
    """volunteers:turnos abre /shifts, pero no /shift-assignments ni /volunteer-roles."""
    headers, user_id = _new_user(client)
    _grant(user_id, "volunteers:turnos")
    assert client.get("/api/volunteers/shifts", headers=headers).status_code == 200
    assert client.get("/api/volunteers/shift-assignments", headers=headers).status_code == 403
    assert client.get("/api/volunteers/volunteer-roles", headers=headers).status_code == 403


def test_health_is_always_public(client):
    for module in PROTECTED_MODULE_PERMISSIONS:
        assert client.get(f"/api/{module}/health").status_code == 200, module
