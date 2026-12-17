"""Control de acceso de extremo a extremo, con las mismas reglas que el antiguo gateway."""

import uuid

from app.modules.security.router import PermissionModel, SessionLocal, UserPermissionModel


def _register_and_login(client, username: str) -> str:
    password = "clave-segura-123"
    created = client.post(
        "/api/security/auth/register",
        json={"username": username, "email": f"{username}@example.org", "password": password},
    )
    assert created.status_code == 200, created.text
    login = client.post(
        "/api/security/auth/login",
        json={"identifier": username, "password": password},
    )
    assert login.status_code == 200, login.text
    return login.json()["access_token"]


def test_health_of_every_module(client):
    for module in [
        "security",
        "people",
        "ministries",
        "events",
        "music",
        "comms",
        "groups",
        "volunteers",
        "calendar",
        "reports",
        "pdfs",
        "consejeria",
        "multitracks",
        "vendors",
    ]:
        response = client.get(f"/api/{module}/health")
        assert response.status_code == 200, module


def test_open_module_needs_no_token(client):
    # pdfs y multitracks siguen públicos (el navegador carga audios y PDF por URL directa).
    assert client.get("/api/pdfs/health").status_code == 200


def test_personal_data_modules_require_session(client):
    token = _register_and_login(client, f"sesion_{uuid.uuid4().hex[:8]}")
    headers = {"Authorization": f"Bearer {token}"}
    for path in ["/api/people/people", "/api/groups/small-groups", "/api/comms/announcements"]:
        assert client.get(path).status_code == 401, path
        assert client.get(path, headers={"Authorization": "Bearer token-falso"}).status_code == 401, path
        # Basta con una sesión válida: no se exige un permiso concreto.
        assert client.get(path, headers=headers).status_code == 200, path
    for module in ["people", "groups", "comms"]:
        assert client.get(f"/api/{module}/health").status_code == 200, module


def test_protected_module_requires_token(client):
    assert client.get("/api/ministries/ministries").status_code == 401


def test_invalid_token_is_rejected(client):
    response = client.get("/api/ministries/ministries", headers={"Authorization": "Bearer token-falso"})
    assert response.status_code == 401


def test_permission_is_enforced_and_granted(client):
    token = _register_and_login(client, f"voluntario_{uuid.uuid4().hex[:8]}")
    headers = {"Authorization": f"Bearer {token}"}

    assert client.get("/api/ministries/ministries", headers=headers).status_code == 403

    with SessionLocal() as db:
        permission = PermissionModel(name="admin:ministerios", description="prueba")
        db.add(permission)
        db.commit()
        db.refresh(permission)
        user_id = int(client.get("/api/security/auth/me", headers=headers).json()["id"])
        db.add(UserPermissionModel(user_id=user_id, permission_id=permission.id))
        db.commit()

    assert client.get("/api/ministries/ministries", headers=headers).status_code == 200
