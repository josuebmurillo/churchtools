"""Desde Voluntarios: líderes de equipo crean eventos y comunicados para sus equipos y ajustan roles;
cualquier persona pide una consejería."""

import uuid

from helpers import create_user, login_headers, user_headers

from app.modules.security.router import SessionLocal, UserModel


def _ok(response):
    assert response.status_code == 200, response.text
    return response.json()


def _setup(client):
    staff = user_headers(client, "staff", "admin:personas", "admin:ministerios")
    ministry = _ok(
        client.post("/api/ministries/ministries", json={"name": f"Min {uuid.uuid4().hex[:6]}"}, headers=staff)
    )
    roles = {
        name: _ok(
            client.post(
                "/api/ministries/team-roles",
                json={"name": name, "level": level, "ministry_id": ministry["id"]},
                headers=staff,
            )
        )
        for name, level in (("Líder", 1), ("Servidor", 3))
    }

    def team(name):
        body = {"name": f"{name} {uuid.uuid4().hex[:4]}", "ministry_id": ministry["id"]}
        return _ok(client.post("/api/ministries/teams", json=body, headers=staff))

    def person(label):
        return _ok(
            client.post("/api/people/people", json={"name": f"{label} {uuid.uuid4().hex[:5]}"}, headers=staff)
        )

    def join(person_id, team_id, role):
        body = {"person_id": person_id, "team_id": team_id, "role_id": roles[role]["id"]}
        return _ok(client.post("/api/ministries/team-members", json=body, headers=staff))

    def account(person_id):
        user = create_user("voluntario", roles=("volunteers",))
        with SessionLocal() as db:
            db.get(UserModel, user["id"]).person_id = person_id
            db.commit()
        return login_headers(client, user["username"])

    return roles, team, person, join, account


def test_lider_de_un_equipo_y_voluntario_en_otro(client):
    roles, team, person, join, account = _setup(client)
    alabanza, ujieres = team("Alabanza"), team("Ujieres")
    lider, otro = person("Líder"), person("Otro")
    join(lider["id"], alabanza["id"], "Líder")
    join(lider["id"], ujieres["id"], "Servidor")
    otro_member = join(otro["id"], alabanza["id"], "Servidor")
    headers = account(lider["id"])

    mine = _ok(client.get("/api/events/my-agenda/teams", headers=headers))
    assert mine["leads_any"] is True
    leads = {t["team_id"]: t["leads"] for t in mine["teams"]}
    assert leads == {alabanza["id"]: True, ujieres["id"]: False}

    # Evento para el equipo que lidera: sí. Para el otro: no.
    body = {"team_id": alabanza["id"], "name": "Ensayo", "date": "2999-01-10", "time": "19:00"}
    created = _ok(client.post("/api/events/my-agenda/team-events", json=body, headers=headers))
    assert created["counts"]["invitados"] == 2
    denied = client.post(
        "/api/events/my-agenda/team-events", json=body | {"team_id": ujieres["id"]}, headers=headers
    )
    assert denied.status_code == 403
    past = client.post(
        "/api/events/my-agenda/team-events", json=body | {"date": "2000-01-01"}, headers=headers
    )
    assert past.status_code == 400

    # El integrante lo ve en su agenda.
    otro_headers = account(otro["id"])
    agenda = _ok(client.get("/api/events/my-agenda", headers=otro_headers))
    assert created["id"] in [e["id"] for e in agenda["upcoming"]]
    assert (
        client.post("/api/events/my-agenda/team-events", json=body, headers=otro_headers).status_code == 403
    )

    # Comunicado para su equipo: lo ve el integrante; no se puede publicar para el otro equipo.
    note = {"team_id": alabanza["id"], "title": "Ensayo", "content": "Traer partituras"}
    posted = _ok(client.post("/api/comms/my-teams/announcements", json=note, headers=headers))
    assert posted["can_delete"] is True
    assert posted["id"] in [
        a["id"] for a in _ok(client.get("/api/comms/my-announcements", headers=otro_headers))
    ]
    other_team = client.post(
        "/api/comms/my-teams/announcements", json=note | {"team_id": ujieres["id"]}, headers=headers
    )
    assert other_team.status_code == 403
    assert (
        client.delete(f"/api/comms/my-teams/announcements/{posted['id']}", headers=otro_headers).status_code
        == 403
    )
    _ok(client.delete(f"/api/comms/my-teams/announcements/{posted['id']}", headers=headers))

    # Roles: cambia el del integrante, no el suyo; y no ve equipos que no lidera.
    roster = _ok(client.get(f"/api/events/my-agenda/teams/{alabanza['id']}/members", headers=headers))
    assert {r["name"] for r in roster["roles"]} == {"Líder", "Servidor"}
    url = f"/api/events/my-agenda/teams/{alabanza['id']}/members/{otro_member['id']}"
    updated = _ok(client.put(url, json={"role_id": roles["Líder"]["id"]}, headers=headers))
    assert next(m for m in updated["members"] if m["person_id"] == otro["id"])["role"] == "Líder"
    own = next(m for m in roster["members"] if m["person_id"] == lider["id"])
    own_url = f"/api/events/my-agenda/teams/{alabanza['id']}/members/{own['member_id']}"
    assert client.put(own_url, json={"role_id": roles["Servidor"]["id"]}, headers=headers).status_code == 400
    assert (
        client.get(f"/api/events/my-agenda/teams/{ujieres['id']}/members", headers=headers).status_code == 403
    )

    # Borrar el evento del equipo.
    assert (
        client.delete(f"/api/events/my-agenda/team-events/{created['id']}", headers=otro_headers).status_code
        == 200
    )
    # (otro ahora es líder del equipo, así que también puede)


def test_voluntario_pide_consejeria(client):
    _, _, person, _, account = _setup(client)
    ana = person("Ana")
    headers = account(ana["id"])
    created = _ok(
        client.post(
            "/api/consejeria/my-requests", json={"motivo": "Quiero hablar con alguien"}, headers=headers
        )
    )
    assert created["estado"] == "solicitada" and created["consejero"] is None
    again = client.post("/api/consejeria/my-requests", json={"motivo": "Otra vez"}, headers=headers)
    assert again.status_code == 409
    assert [r["id"] for r in _ok(client.get("/api/consejeria/my-requests", headers=headers))] == [
        created["id"]
    ]
    # La lista completa sigue siendo solo de Administración.
    assert client.get("/api/consejeria/consejerias", headers=headers).status_code == 403
    # Sin sesión, nada.
    assert client.post("/api/consejeria/my-requests", json={"motivo": "Hola hola"}).status_code == 401
