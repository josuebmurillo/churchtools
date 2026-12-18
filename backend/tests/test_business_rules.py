"""Reglas de negocio que la versión de microservicios ya validaba (archive/legacy-tests).

El setlist automático del culto está en test_cross_module.py y el choque de reservas en
test_no_duplicates.py; aquí van las demás.
"""

from uuid import uuid4

from helpers import user_headers


def _tag() -> str:
    return uuid4().hex[:8]


def _admin(client):
    return user_headers(
        client,
        "reglas",
        "admin:ministerios",
        "music:canciones",
        "music:setlist",
        "volunteers:eventos",
        "volunteers:turnos",
        "volunteers:asignaciones",
        "admin:personas",
        "admin:comunicados",
    )


def _person(client, headers):
    response = client.post("/api/people/people", json={"name": f"Persona {_tag()}"}, headers=headers)
    assert response.status_code == 200, response.text
    return response.json()["id"]


def test_ministries_no_duplicate_role_or_member(client):
    admin = _admin(client)
    person = _person(client, admin)
    ministry = client.post("/api/ministries/ministries", json={"name": f"Min {_tag()}"}, headers=admin).json()
    team = client.post(
        "/api/ministries/teams", json={"name": f"Team {_tag()}", "ministry_id": ministry["id"]}, headers=admin
    ).json()
    role_payload = {"name": f"Líder {_tag()}", "ministry_id": ministry["id"]}
    role = client.post("/api/ministries/team-roles", json=role_payload, headers=admin)
    assert role.status_code == 200, role.text
    # Mismo nombre con otras mayúsculas: también es duplicado.
    dup_role = client.post(
        "/api/ministries/team-roles",
        json={**role_payload, "name": role_payload["name"].upper()},
        headers=admin,
    )
    assert dup_role.status_code == 400
    assert "ya existe" in dup_role.json()["detail"].lower()

    member_payload = {"person_id": person, "team_id": team["id"], "role_id": role.json()["id"]}
    assert client.post("/api/ministries/team-members", json=member_payload, headers=admin).status_code == 200
    dup_member = client.post("/api/ministries/team-members", json=member_payload, headers=admin)
    assert dup_member.status_code == 400
    assert dup_member.json()["detail"] == "Esa persona ya está en el equipo."

    # No se puede sumar a alguien que no está registrado.
    ghost = client.post(
        "/api/ministries/team-members", json={"person_id": 999_999, "team_id": team["id"]}, headers=admin
    )
    assert ghost.status_code == 404
    assert ghost.json()["detail"] == "Esa persona no existe."

    # Quitar a alguien del equipo deja libre su lugar para volver a sumarlo.
    members = client.get("/api/ministries/team-members", headers=admin).json()
    member_id = next(m["id"] for m in members if m["person_id"] == person and m["team_id"] == team["id"])
    assert client.delete(f"/api/ministries/team-members/{member_id}", headers=admin).status_code == 200
    assert client.post("/api/ministries/team-members", json=member_payload, headers=admin).status_code == 200


def test_music_no_duplicate_song_or_setlist_item(client):
    admin = _admin(client)
    name = f"Canción {_tag()}"
    song = client.post("/api/music/songs", json={"name": name}, headers=admin)
    assert song.status_code == 200, song.text
    assert client.post("/api/music/songs", json={"name": name.lower()}, headers=admin).status_code == 400

    event = client.post("/api/events/events", json={"name": f"Culto {_tag()}"}, headers=admin).json()
    repertoire = client.post("/api/music/repertoires", json={"event_id": event["id"]}, headers=admin)
    assert repertoire.status_code == 200, repertoire.text
    item = {"repertoire_id": repertoire.json()["id"], "song_id": song.json()["id"]}
    assert client.post("/api/music/repertoire-songs", json=item, headers=admin).status_code == 200
    dup_item = client.post("/api/music/repertoire-songs", json=item, headers=admin)
    assert dup_item.status_code == 400
    assert dup_item.json()["detail"] == "Esa canción ya está en el setlist."


def test_comms_audience_and_required_fields(client):
    admin = _admin(client)
    base = {"title": "Ensayo", "content": "Sábado 9:00", "sent_at": "2026-12-20T09:00:00"}
    # Sin fecha de envío (regla original) y con audiencia inventada: se rechazan.
    no_date = client.post(
        "/api/comms/notifications", json={"title": "Hi", "content": "Body", "audience": "all"}, headers=admin
    )
    assert no_date.status_code == 400
    assert (
        client.post("/api/comms/notifications", json={**base, "audience": "todos"}, headers=admin).status_code
        == 400
    )
    # Ministerio o equipo sin indicar cuál: se rechaza.
    assert (
        client.post("/api/comms/notifications", json={**base, "audience": "team"}, headers=admin).status_code
        == 400
    )
    assert (
        client.post(
            "/api/comms/announcements", json={**base, "audience": "ministry"}, headers=admin
        ).status_code
        == 400
    )
    # Título vacío: se rechaza.
    assert (
        client.post(
            "/api/comms/announcements", json={**base, "title": "  ", "audience": "all"}, headers=admin
        ).status_code
        == 400
    )

    ministry = client.post("/api/ministries/ministries", json={"name": f"Min {_tag()}"}, headers=admin).json()
    ok = client.post(
        "/api/comms/announcements",
        json={**base, "audience": "ministry", "ministry_id": ministry["id"]},
        headers=admin,
    )
    assert ok.status_code == 200, ok.text
    assert (
        client.post(
            "/api/comms/notifications", json={**base, "audience": "volunteers"}, headers=admin
        ).status_code
        == 200
    )


def test_groups_no_duplicate_member(client):
    admin = _admin(client)
    person = _person(client, admin)
    group = client.post(
        "/api/groups/small-groups",
        json={"name": f"Grupo {_tag()}", "leader_person_id": person},
        headers=admin,
    )
    assert group.status_code == 200, group.text
    member = {"group_id": group.json()["id"], "person_id": person}
    assert client.post("/api/groups/small-group-members", json=member, headers=admin).status_code == 200
    dup = client.post("/api/groups/small-group-members", json=member, headers=admin)
    assert dup.status_code == 400
    assert dup.json()["detail"] == "Esa persona ya está en el grupo."


def test_volunteers_shift_times_and_no_duplicate_assignment(client):
    admin = _admin(client)
    person = _person(client, admin)
    event = client.post("/api/events/events", json={"name": f"Evento {_tag()}"}, headers=admin).json()
    role = client.post(
        "/api/volunteers/volunteer-roles", json={"name": f"Ujier {_tag()}"}, headers=admin
    ).json()
    shift = {
        "event_id": event["id"],
        "role_id": role["id"],
        "inicio": "2026-01-01T10:00",
        "fin": "2026-01-01T09:00",
    }
    backwards = client.post("/api/volunteers/shifts", json=shift, headers=admin)
    assert backwards.status_code == 400
    assert backwards.json()["detail"] == "El turno debe empezar antes de terminar."
    same_time = client.post("/api/volunteers/shifts", json={**shift, "fin": shift["inicio"]}, headers=admin)
    assert same_time.status_code == 400

    created = client.post("/api/volunteers/shifts", json={**shift, "fin": "2026-01-01T11:00"}, headers=admin)
    assert created.status_code == 200, created.text
    assignment = {"shift_id": created.json()["id"], "person_id": person, "estado": "confirmado"}
    assert client.post("/api/volunteers/shift-assignments", json=assignment, headers=admin).status_code == 200
    dup = client.post("/api/volunteers/shift-assignments", json=assignment, headers=admin)
    assert dup.status_code == 400
    bad_state = client.post(
        "/api/volunteers/shift-assignments",
        json={**assignment, "person_id": _person(client, admin), "estado": "x"},
        headers=admin,
    )
    assert bad_state.status_code == 400
