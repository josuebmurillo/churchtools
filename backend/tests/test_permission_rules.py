"""Cada regla de docs/permisos.md: sin token → 401, sin el permiso → 403, con el permiso → 200.

Si se agrega una regla en app/core/permissions.py sin caso aquí, test_every_rule_is_covered falla.
"""

import pytest
from helpers import create_user, login_headers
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
    ("music", "/availability/me", "/api/music/availability/me?month=2300-01", "music:disponibilidad"),
    ("music", "/availability", "/api/music/availability?month=2300-01", "music:rol"),
    ("music", "/band-schedule/me", "/api/music/band-schedule/me?month=2300-01", "music:disponibilidad"),
    ("music", "/band-schedule", "/api/music/band-schedule?month=2300-01", "music:rol"),
    ("music", "/musicians", "/api/music/musicians", "music:rol"),
    ("music", "/band-positions", "/api/music/band-positions", "music:rol"),
]


def _new_user(client) -> tuple[dict[str, str], int]:
    user = create_user("permisos")
    return login_headers(client, user["username"]), user["id"]


def test_musicians_can_read_but_not_edit_events(client):
    from helpers import user_headers

    headers = user_headers(client, "musico", "music:general", "music:setlist")
    for path in ["/api/events/events", "/api/events/event-schedules"]:
        assert client.get(path, headers=headers).status_code == 200, path
    created = client.post("/api/events/events", json={"name": "No debería crearse"}, headers=headers)
    assert created.status_code == 403
    # Las demás partes del módulo de eventos siguen cerradas.
    only_songs = user_headers(client, "musico", "music:canciones")
    assert client.get("/api/events/events", headers=only_songs).status_code == 403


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


@pytest.mark.parametrize(
    ("path", "body", "permission"),
    [
        ("/api/people/people", {"name": "Ficha de prueba", "status": "activo"}, "admin:personas"),
        (
            "/api/groups/small-groups",
            {"name": "Grupo de prueba", "leader_person_id": "LEADER"},
            "admin:personas",
        ),
        (
            "/api/comms/announcements",
            {"title": "Aviso", "content": "Texto", "audience": "all"},
            "admin:comunicados",
        ),
    ],
)
def test_writing_people_groups_and_comms_needs_permission(client, path, body, permission):
    """Leer solo pide sesión; crear, editar o borrar pide el permiso de escritura."""
    if body.get("leader_person_id") == "LEADER":
        from helpers import user_headers

        admin = user_headers(client, "admin", "admin:personas")
        leader = client.post("/api/people/people", json={"name": "Líder", "status": "activo"}, headers=admin)
        body = {**body, "leader_person_id": leader.json()["id"]}
    headers, user_id = _new_user(client)
    assert client.get(path, headers=headers).status_code == 200
    assert client.post(path, json=body, headers=headers).status_code == 403

    _grant(user_id, permission)
    created = client.post(path, json=body, headers=headers)
    assert created.status_code == 200, created.text
    item_id = created.json()["id"]
    assert client.delete(f"{path}/{item_id}", headers=headers).status_code == 200
