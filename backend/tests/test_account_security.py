"""Cuentas: suplantación, escalada, último administrador, lectura de datos personales y freno de acceso."""

import uuid

import pytest
from helpers import PASSWORD, create_user, login_headers, user_headers

import app.modules.security.router as security
from app.modules.security.login_throttle import FREE_ATTEMPTS, WAIT_SECONDS, LoginThrottle


def _tag() -> str:
    return uuid.uuid4().hex[:8]


def _admin(client) -> dict[str, str]:
    return login_headers(client, create_user("admin", ("admin:personas",), roles=("admin",))["username"])


def _person(client, headers, email: str) -> int:
    response = client.post("/api/people/people", json={"name": "Persona", "email": email}, headers=headers)
    assert response.status_code == 200, response.text
    return response.json()["id"]


def _register(client, headers, invitation: dict, email: str, username: str | None = None):
    code = client.post("/api/security/invitations", json=invitation, headers=headers).json()["code"]
    return client.post(
        "/api/security/auth/register",
        json={
            "username": username or f"u_{_tag()}",
            "email": email,
            "password": PASSWORD,
            "invitation_code": code,
        },
    )


def test_typing_someone_elses_email_does_not_open_their_agenda(client):
    admin = _admin(client)
    email = f"pastor_{_tag()}@example.org"
    _person(client, admin, email)
    account = _register(client, admin, {}, email)
    assert account.status_code == 200, account.text
    assert account.json()["person_id"] is None
    agenda = client.get("/api/events/my-agenda", headers=login_headers(client, email)).json()
    assert agenda["linked"] is False


def test_email_written_by_an_admin_links_the_person(client):
    admin = _admin(client)
    invited = f"Ana_{_tag()}@example.org"
    person = _person(client, admin, invited)
    account = _register(client, admin, {"email": invited}, invited.lower())
    assert account.json()["person_id"] == person

    created_email = f"beto_{_tag()}@example.org"
    other = _person(client, admin, created_email)
    body = {"username": f"b_{_tag()}", "email": created_email, "password": PASSWORD}
    created = client.post("/api/security/users", json=body, headers=admin)
    assert created.json()["person_id"] == other
    # Una ficha no puede abrirse desde dos cuentas.
    again = {"username": f"b_{_tag()}", "email": f"x_{_tag()}@example.org", "password": PASSWORD}
    response = client.post("/api/security/users", json={**again, "person_id": other}, headers=admin)
    assert response.status_code == 409


@pytest.mark.parametrize("username", ["admin", "ADMIN", " Admin ", "otra@example.org"])
def test_invited_people_cannot_take_reserved_or_foreign_names(client, username):
    admin = _admin(client)
    response = _register(client, admin, {}, f"u_{_tag()}@example.org", username=username)
    assert response.status_code == 400


def test_being_called_admin_gives_nothing_on_restart(client):
    user = create_user("impostor")
    with security.SessionLocal() as db:
        if security.get_user_by_username(db, "admin"):
            pytest.skip("la base de pruebas ya tiene una cuenta admin")
        db.get(security.UserModel, user["id"]).username = "ADMIN"
        db.commit()
    try:
        security.init_db()
        with security.SessionLocal() as db:
            assert not security.is_admin_user(db, user["id"])
            assert db.query(security.UserPermissionModel).filter_by(user_id=user["id"]).count() == 0
    finally:
        with security.SessionLocal() as db:
            db.get(security.UserModel, user["id"]).username = user["username"]
            db.commit()


def test_usernames_ignore_case(client):
    admin = _admin(client)
    user = create_user("Maria")
    assert login_headers(client, user["username"].upper())
    body = {"username": user["username"].upper(), "email": f"m_{_tag()}@example.org", "password": PASSWORD}
    assert client.post("/api/security/users", json=body, headers=admin).status_code == 400


def test_deleting_accounts_cleans_up_and_keeps_an_admin(client):
    admin = create_user("admin", roles=("admin",))
    headers = login_headers(client, admin["username"])
    assert client.delete(f"/api/security/users/{admin['id']}", headers=headers).status_code == 409
    user = create_user("temporal", ("music:general",), roles=("music",))
    assert client.delete(f"/api/security/users/{user['id']}", headers=headers).status_code == 200
    with security.SessionLocal() as db:
        assert db.query(security.UserRoleModel).filter_by(user_id=user["id"]).count() == 0
        assert db.query(security.UserPermissionModel).filter_by(user_id=user["id"]).count() == 0


def test_last_admin_cannot_be_disabled(client):
    admin = create_user("admin", roles=("admin",))
    headers = login_headers(client, admin["username"])
    with security.SessionLocal() as db:
        others = [
            row.id
            for row in db.query(security.UserModel).filter(security.UserModel.active.is_(True))
            if row.id != admin["id"] and security.is_admin_user(db, row.id)
        ]
        for user_id in others:
            db.get(security.UserModel, user_id).active = False
        db.commit()
    try:
        path = f"/api/security/users/{admin['id']}"
        body = {"username": admin["username"], "email": admin["email"]}
        assert (
            client.put(path, json={**body, "active": True, "role_ids": []}, headers=headers).status_code
            == 409
        )
        with security.SessionLocal() as db:
            role = db.query(security.RoleModel).filter_by(name="admin").one().id
        assert client.delete(f"{path}/roles/{role}", headers=headers).status_code == 409
    finally:
        with security.SessionLocal() as db:
            for user_id in others:
                db.get(security.UserModel, user_id).active = True
            db.commit()


def test_platform_roles_cannot_be_deleted(client):
    headers = _admin(client)
    roles = client.get("/api/security/roles", headers=headers).json()
    role = next(item for item in roles if item["name"] == "admin")
    assert client.delete(f"/api/security/roles/{role['id']}", headers=headers).status_code == 409


PRIVATE_LISTS = [
    "/api/people/people",
    "/api/people/visitors",
    "/api/people/visitor-followups",
    "/api/people/discipulado",
    "/api/people/attendance",
    "/api/groups/small-groups",
    "/api/comms/announcements",
    "/api/comms/notifications",
]


@pytest.mark.parametrize("path", PRIVATE_LISTS)
def test_volunteers_and_musicians_cannot_read_other_peoples_data(client, path):
    headers = user_headers(client, "vol", "music:general", "volunteers:eventos", roles=("volunteers",))
    assert client.get(path, headers=headers).status_code == 403


def test_whoever_works_with_people_can_read_them(client):
    assert (
        client.get("/api/people/people", headers=user_headers(client, "a", "volunteers:turnos")).status_code
        == 200
    )
    tracking = user_headers(client, "b", "admin:seguimiento")
    assert client.get("/api/people/visitors", headers=tracking).status_code == 200
    # Asignar turnos necesita el directorio, no el discipulado ni los visitantes.
    shifts = user_headers(client, "c", "volunteers:turnos")
    assert client.get("/api/people/visitors", headers=shifts).status_code == 403
    comms = user_headers(client, "d", "admin:comunicados")
    assert client.get("/api/comms/announcements", headers=comms).status_code == 200


def test_repeated_failures_make_the_account_wait(client):
    user = create_user("freno")

    def attempt(identifier, password):
        body = {"identifier": identifier, "password": password}
        return client.post("/api/security/auth/login", json=body)

    # Alternar usuario y correo no da más intentos.
    for number in range(FREE_ATTEMPTS):
        assert attempt(user["email"] if number % 2 else user["username"], "mala").status_code == 401
    blocked = attempt(user["username"], PASSWORD)
    assert blocked.status_code == 429
    assert int(blocked.headers["Retry-After"]) > 0
    # Las demás cuentas entran con normalidad.
    assert login_headers(client, create_user("libre")["username"])


def test_throttle_opens_after_waiting_and_resets_on_success():
    now = [0.0]
    throttle = LoginThrottle(clock=lambda: now[0])
    for _ in range(FREE_ATTEMPTS):
        assert throttle.seconds_to_wait("x") == 0
        throttle.failed("x")
    assert throttle.seconds_to_wait("x") == WAIT_SECONDS
    now[0] += WAIT_SECONDS
    assert throttle.seconds_to_wait("x") == 0
    throttle.failed("x")
    assert throttle.seconds_to_wait("x") == WAIT_SECONDS
    throttle.succeeded("x")
    assert throttle.seconds_to_wait("x") == 0


def test_short_passwords_are_rejected(client):
    body = {"username": f"c_{_tag()}", "email": f"c_{_tag()}@example.org", "password": "1234567"}
    assert client.post("/api/security/users", json=body, headers=_admin(client)).status_code == 400


def test_user_list_matches_each_user(client):
    """El listado arma los permisos en bloque: debe decir lo mismo que la ficha de cada cuenta."""
    from app.modules.security.router import UserModel, build_user_public, build_users_public

    create_user("lista-a", ("admin:mapa",), roles=("music",))
    create_user("lista-b", ("music:setlist", "music:ensayo"))
    with security.SessionLocal() as db:
        users = db.query(UserModel).all()
        listed = build_users_public(db, users)
        for user, item in zip(users, listed, strict=True):
            single = build_user_public(db, user)
            assert [r.id for r in item["roles"]] == sorted_ids(single["roles"], item["roles"])
            assert {p.name for p in item["permissions"]} == {p.name for p in single["permissions"]}


def sorted_ids(expected, listed) -> list[int]:
    assert {role.id for role in expected} == {role.id for role in listed}
    return [role.id for role in listed]
