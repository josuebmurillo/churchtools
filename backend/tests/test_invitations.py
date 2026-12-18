"""Registro solo por invitación (o cuenta creada por un admin); registro libre solo en la primera cuenta."""

import uuid

from helpers import create_user, login_headers

import app.modules.security.router as security


def _admin_headers(client) -> dict[str, str]:
    admin = create_user("admin", roles=("admin",))
    return login_headers(client, admin["username"])


def _role_id(client, headers, name: str) -> int:
    roles = client.get("/api/security/roles", headers=headers).json()
    return next(role["id"] for role in roles if role["name"] == name)


def _signup(client, code: str | None, email: str | None = None, username: str | None = None):
    username = username or f"nuevo_{uuid.uuid4().hex[:8]}"
    body = {"username": username, "email": email or f"{username}@example.org", "password": "clave-segura-123"}
    if code is not None:
        body["invitation_code"] = code
    return client.post("/api/security/auth/register", json=body)


def test_register_without_invitation_is_rejected(client):
    create_user("existente")  # la instalación ya tiene cuentas
    response = _signup(client, None)
    assert response.status_code == 403
    assert "invitación" in response.json()["detail"]
    assert _signup(client, "codigo-inventado").status_code == 404


def test_invitation_creates_account_with_its_roles_once(client):
    headers = _admin_headers(client)
    music_role = _role_id(client, headers, "music")
    created = client.post(
        "/api/security/invitations", json={"role_ids": [music_role], "expires_in_days": 3}, headers=headers
    )
    assert created.status_code == 200, created.text
    code = created.json()["code"]
    assert created.json()["status"] == "pendiente"

    checked = client.get(f"/api/security/auth/invitations/{code}")
    assert checked.status_code == 200
    assert checked.json()["roles"] == ["music"]

    account = _signup(client, code)
    assert account.status_code == 200, account.text
    assert [role["name"] for role in account.json()["roles"]] == ["music"]

    # Un solo uso.
    again = _signup(client, code)
    assert again.status_code == 410
    listed = client.get("/api/security/invitations", headers=headers).json()
    used = next(item for item in listed if item["id"] == created.json()["id"])
    assert used["status"] == "usada" and used["used_by"] == account.json()["username"]
    assert "code" not in used  # el código no se vuelve a mostrar


def test_invitation_for_an_email_only_works_for_that_email(client):
    headers = _admin_headers(client)
    email = f"invitada_{uuid.uuid4().hex[:6]}@example.org"
    code = client.post("/api/security/invitations", json={"email": email}, headers=headers).json()["code"]
    assert _signup(client, code, email="otra@example.org").status_code == 400
    assert _signup(client, code, email=email.upper()).status_code == 200


def test_revoked_and_expired_invitations_are_rejected(client):
    headers = _admin_headers(client)
    revoked = client.post("/api/security/invitations", json={}, headers=headers).json()
    assert client.delete(f"/api/security/invitations/{revoked['id']}", headers=headers).status_code == 200
    assert _signup(client, revoked["code"]).status_code == 410

    expired = client.post("/api/security/invitations", json={}, headers=headers).json()
    with security.SessionLocal() as db:
        db.get(security.InvitationModel, expired["id"]).expires_at = "2000-01-01T00:00:00"
        db.commit()
    assert _signup(client, expired["code"]).status_code == 410


def test_only_admins_manage_invitations(client):
    user = create_user("sin_admin")
    headers = login_headers(client, user["username"])
    assert client.post("/api/security/invitations", json={}, headers=headers).status_code == 403
    assert client.get("/api/security/invitations", headers=headers).status_code == 403
    assert client.post("/api/security/invitations", json={}).status_code == 401


def test_first_account_of_a_new_installation_becomes_admin(client, monkeypatch):
    monkeypatch.setattr(security, "has_any_user", lambda db: False)
    assert client.get("/api/security/auth/setup-status").json() == {"needs_setup": True}
    account = _signup(client, None)
    assert account.status_code == 200, account.text
    assert {role["name"] for role in account.json()["roles"]} == {"admin", "music"}
    assert len(account.json()["permissions"]) >= 17


def test_signup_cannot_pick_a_person_record_and_needs_a_valid_email(client):
    headers = _admin_headers(client)
    created = client.post("/api/security/invitations", json={}, headers=headers).json()
    # El correo debe tener forma de correo (también evita comodines como "%").
    assert _signup(client, created["code"], email="%").status_code == 400
    # person_id lo asigna un administrador: el que manda quien se registra se ignora.
    username = f"nuevo_{uuid.uuid4().hex[:8]}"
    account = client.post(
        "/api/security/auth/register",
        json={
            "username": username,
            "email": f"{username}@example.org",
            "password": "clave-segura-123",
            "invitation_code": created["code"],
            "person_id": 1,
        },
    )
    assert account.status_code == 200, account.text
    assert account.json()["person_id"] is None
