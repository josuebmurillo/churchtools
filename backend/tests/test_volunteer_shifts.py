"""Turnos de voluntarios: sin choques de horario, borrado en cascada y visibles en "Mi agenda"."""

import uuid

from helpers import create_user, login_headers, user_headers

from app.modules.security.router import SessionLocal, UserModel

FUTURE_DAY = "2099-05-10"


def _admin(client):
    return user_headers(
        client,
        "turnos",
        "volunteers:eventos",
        "volunteers:turnos",
        "volunteers:asignaciones",
        "admin:personas",
        "admin:ministerios",
    )


def _ok(response):
    assert response.status_code == 200, response.text
    return response.json()


def _setup(client):
    headers = _admin(client)
    tag = uuid.uuid4().hex[:6]
    person = _ok(client.post("/api/people/people", json={"name": f"Servidor {tag}"}, headers=headers))
    event = _ok(
        client.post(
            "/api/events/events",
            json={"name": f"Culto {tag}", "date": f"{FUTURE_DAY}T10:00:00", "audience": "general"},
            headers=headers,
        )
    )
    roles_url = "/api/volunteers/volunteer-roles"
    ujier = _ok(client.post(roles_url, json={"name": f"Ujier {tag}"}, headers=headers))
    sonido = _ok(client.post(roles_url, json={"name": f"Sonido {tag}"}, headers=headers))

    def shift(role, start, end):
        return _ok(
            client.post(
                "/api/volunteers/shifts",
                json={
                    "event_id": event["id"],
                    "role_id": role["id"],
                    "inicio": f"{FUTURE_DAY}T{start}",
                    "fin": f"{FUTURE_DAY}T{end}",
                },
                headers=headers,
            )
        )

    return headers, person, event, ujier, sonido, shift


def _assign(client, headers, shift_id, person_id, estado="pendiente"):
    return client.post(
        "/api/volunteers/shift-assignments",
        json={"shift_id": shift_id, "person_id": person_id, "estado": estado},
        headers=headers,
    )


def test_a_person_cannot_serve_two_shifts_at_the_same_time(client):
    headers, person, _event, ujier, sonido, shift = _setup(client)
    morning = shift(ujier, "09:00", "11:00")
    overlapping = shift(sonido, "10:00", "12:00")
    later = shift(sonido, "12:00", "13:00")

    first = _ok(_assign(client, headers, morning["id"], person["id"]))
    clash = _assign(client, headers, overlapping["id"], person["id"])
    assert clash.status_code == 409
    assert "Ujier" in clash.json()["detail"]
    # Más tarde, sin cruce: sí puede.
    _ok(_assign(client, headers, later["id"], person["id"]))

    # Si cancela el primero, ya puede tomar el que se cruzaba. Ese termina a las 12 y el de
    # la tarde empieza a las 12: tocarse en el borde no es cruzarse.
    cancelled = {"shift_id": morning["id"], "person_id": person["id"], "estado": "cancelado"}
    _ok(client.put(f"/api/volunteers/shift-assignments/{first['id']}", json=cancelled, headers=headers))
    _ok(_assign(client, headers, overlapping["id"], person["id"]))

    # Y no puede volver a activarlo mientras tenga el otro.
    back = {**cancelled, "estado": "confirmado"}
    again = client.put(f"/api/volunteers/shift-assignments/{first['id']}", json=back, headers=headers)
    assert again.status_code == 409


def test_deleting_a_shift_removes_its_assignments(client):
    headers, person, _event, ujier, _sonido, shift = _setup(client)
    only = shift(ujier, "09:00", "11:00")
    assignment = _ok(_assign(client, headers, only["id"], person["id"]))
    _ok(client.delete(f"/api/volunteers/shifts/{only['id']}", headers=headers))
    missing = client.get(f"/api/volunteers/shift-assignments/{assignment['id']}", headers=headers)
    assert missing.status_code == 404


def test_my_agenda_shows_the_person_shifts(client):
    headers, person, event, ujier, _sonido, shift = _setup(client)
    morning = shift(ujier, "09:00", "11:00")
    _ok(_assign(client, headers, morning["id"], person["id"], estado="confirmado"))

    user = create_user("turno")
    with SessionLocal() as db:
        db.get(UserModel, user["id"]).person_id = person["id"]
        db.commit()
    agenda = _ok(client.get("/api/events/my-agenda", headers=login_headers(client, user["username"])))
    item = next(entry for entry in agenda["upcoming"] if entry["id"] == event["id"])
    assert item["shifts"] == [
        {
            "role": ujier["name"],
            "inicio": f"{FUTURE_DAY}T09:00",
            "fin": f"{FUTURE_DAY}T11:00",
            "estado": "confirmado",
        }
    ]
    assert f"Turno: {ujier['name']}" in item["reasons"]
