"""A quién va dirigido un evento, invitados individuales y confirmaciones de asistencia.

Escenario: el ministerio Padre tiene el equipo A; su sub-ministerio Hijo tiene el equipo B.
- Ana está en A.
- Beto está en A y en B (una persona puede servir en varios equipos).
- Caro no está en ningún equipo.
"""

import uuid
from datetime import date, timedelta

from helpers import create_user, login_headers, user_headers

from app.modules.security.router import SessionLocal, UserModel

FUTURE = "2099-03-14T10:00:00"


def _admin(client):
    return user_headers(client, "eventos", "volunteers:eventos", "admin:ministerios", "admin:personas")


def _person(client, headers, name):
    response = client.post("/api/people/people", json={"name": name, "status": "activo"}, headers=headers)
    assert response.status_code == 200, response.text
    return response.json()["id"]


def _account_for(client, person_id):
    user = create_user("voluntario")
    with SessionLocal() as db:
        db.get(UserModel, user["id"]).person_id = person_id
        db.commit()
    return login_headers(client, user["username"])


def _event(client, headers, name, **audience):
    payload = {"name": name, "date": FUTURE, **audience}
    response = client.post("/api/events/events", json=payload, headers=headers)
    assert response.status_code == 200, response.text
    return response.json()["id"]


def _world(client):
    admin = _admin(client)
    tag = uuid.uuid4().hex[:6]
    padre = client.post("/api/ministries/ministries", json={"name": f"Padre {tag}"}, headers=admin).json()[
        "id"
    ]
    hijo = client.post(
        "/api/ministries/ministries", json={"name": f"Hijo {tag}", "parent_id": padre}, headers=admin
    ).json()["id"]
    team_a = client.post(
        "/api/ministries/teams", json={"name": f"A {tag}", "ministry_id": padre}, headers=admin
    )
    team_b = client.post(
        "/api/ministries/teams", json={"name": f"B {tag}", "ministry_id": hijo}, headers=admin
    )
    team_a, team_b = team_a.json()["id"], team_b.json()["id"]
    ana, beto, caro = (_person(client, admin, f"{n} {tag}") for n in ("Ana", "Beto", "Caro"))
    for person, team in ((ana, team_a), (beto, team_a), (beto, team_b)):
        response = client.post(
            "/api/ministries/team-members",
            json={"person_id": person, "team_id": team, "estado": "activo"},
            headers=admin,
        )
        assert response.status_code == 200, response.text
    events = {
        "equipo_b": _event(client, admin, f"Reunión B {tag}", audience="team", team_id=team_b),
        "padre": _event(client, admin, f"Retiro Padre {tag}", audience="ministry", ministry_id=padre),
        "hijo": _event(client, admin, f"Taller Hijo {tag}", audience="ministry", ministry_id=hijo),
        "general": _event(client, admin, f"Culto {tag}", audience="general"),
    }
    return {
        "admin": admin,
        "events": events,
        "people": {"ana": ana, "beto": beto, "caro": caro},
        "teams": {"a": team_a, "b": team_b},
    }


def _agenda_ids(client, headers):
    response = client.get("/api/events/my-agenda", headers=headers)
    assert response.status_code == 200, response.text
    return {item["id"]: item for item in response.json()["upcoming"]}


def test_each_person_sees_only_the_events_of_their_groups(client):
    world = _world(client)
    ev = world["events"]
    ana = _agenda_ids(client, _account_for(client, world["people"]["ana"]))
    beto = _agenda_ids(client, _account_for(client, world["people"]["beto"]))
    caro = _agenda_ids(client, _account_for(client, world["people"]["caro"]))

    # Ana (equipo A, ministerio Padre): Padre y general; no la reunión de B ni el taller de Hijo.
    assert {ev["padre"], ev["general"]} <= set(ana)
    assert ev["equipo_b"] not in ana and ev["hijo"] not in ana
    # Beto (A y B): todo, y el retiro de Padre lo incluye por estar en un sub-ministerio.
    assert {ev["padre"], ev["hijo"], ev["equipo_b"], ev["general"]} <= set(beto)
    assert beto[ev["equipo_b"]]["reasons"] == [f"Equipo B {beto[ev['equipo_b']]['name'].split()[-1]}"]
    # Caro (sin equipo): solo lo general.
    assert ev["general"] in caro
    assert not {ev["padre"], ev["hijo"], ev["equipo_b"]} & set(caro)


def test_invited_person_confirms_and_admin_sees_it(client):
    world = _world(client)
    event_id = world["events"]["equipo_b"]
    beto = _account_for(client, world["people"]["beto"])
    ana = _account_for(client, world["people"]["ana"])

    confirmed = client.put(
        f"/api/events/my-agenda/{event_id}/rsvp",
        json={"status": "confirmado", "note": "Llego tarde"},
        headers=beto,
    )
    assert confirmed.status_code == 200, confirmed.text
    # Ana no está en el equipo B: no puede responder.
    assert (
        client.put(
            f"/api/events/my-agenda/{event_id}/rsvp", json={"status": "confirmado"}, headers=ana
        ).status_code
        == 403
    )
    assert (
        client.put(
            f"/api/events/my-agenda/{event_id}/rsvp", json={"status": "quizas"}, headers=beto
        ).status_code
        == 422
    )

    listing = client.get(f"/api/events/event-invitees/{event_id}", headers=world["admin"]).json()
    assert [i["person_id"] for i in listing["invitees"]] == [world["people"]["beto"]]
    assert listing["counts"]["confirmado"] == 1
    assert listing["invitees"][0]["rsvp_note"] == "Llego tarde"
    assert listing["audience_label"].startswith("Equipo B")


def test_admin_invites_someone_outside_the_group(client):
    world = _world(client)
    event_id = world["events"]["equipo_b"]
    admin = world["admin"]
    caro_id = world["people"]["caro"]
    caro = _account_for(client, caro_id)

    added = client.post(
        f"/api/events/event-invitees/{event_id}/guests", json={"person_id": caro_id}, headers=admin
    )
    assert added.status_code == 200, added.text
    caro_row = next(i for i in added.json()["invitees"] if i["person_id"] == caro_id)
    assert caro_row["only_individual"] is True

    # Ya aparece en su agenda y puede confirmar.
    assert _agenda_ids(client, caro)[event_id]["reasons"] == ["Invitación individual"]
    rsvp = client.put(f"/api/events/my-agenda/{event_id}/rsvp", json={"status": "tal_vez"}, headers=caro)
    assert rsvp.status_code == 200

    # No se duplica: ni dos veces la misma invitación ni a quien ya está por su equipo.
    again = client.post(
        f"/api/events/event-invitees/{event_id}/guests", json={"person_id": caro_id}, headers=admin
    )
    assert again.status_code == 409
    beto_id = world["people"]["beto"]
    by_team = client.post(
        f"/api/events/event-invitees/{event_id}/guests", json={"person_id": beto_id}, headers=admin
    )
    assert by_team.status_code == 409
    assert "equipo b" in by_team.json()["detail"].lower()

    # Al quitarla, desaparece de su agenda y su respuesta deja de contar.
    removed = client.delete(f"/api/events/event-invitees/{event_id}/guests/{caro_id}", headers=admin)
    assert removed.status_code == 200
    assert removed.json()["counts"]["tal_vez"] == 0
    assert event_id not in _agenda_ids(client, caro)


def test_agenda_rules(client):
    world = _world(client)
    admin = world["admin"]
    # Sin persona vinculada: agenda vacía y no puede responder.
    unlinked = login_headers(client, create_user("sin_persona")["username"])
    body = client.get("/api/events/my-agenda", headers=unlinked).json()
    assert body["linked"] is False
    event_id = world["events"]["general"]
    assert (
        client.put(
            f"/api/events/my-agenda/{event_id}/rsvp", json={"status": "confirmado"}, headers=unlinked
        ).status_code
        == 400
    )
    # Sin sesión: 401. Mi agenda no pide permisos de administración.
    assert client.get("/api/events/my-agenda").status_code == 401
    # La lista de invitados sí: un voluntario no la ve.
    ana = _account_for(client, world["people"]["ana"])
    assert client.get(f"/api/events/event-invitees/{event_id}", headers=ana).status_code == 403
    # Evento pasado: ya no se responde.
    yesterday = (date.today() - timedelta(days=2)).isoformat() + "T10:00:00"
    past = client.post(
        "/api/events/events", json={"name": "Pasado", "date": yesterday, "audience": "general"}, headers=admin
    ).json()["id"]
    assert (
        client.put(
            f"/api/events/my-agenda/{past}/rsvp", json={"status": "confirmado"}, headers=ana
        ).status_code
        == 400
    )
    # Un evento de equipo necesita el equipo.
    bad = client.post("/api/events/events", json={"name": "X", "audience": "team"}, headers=admin)
    assert bad.status_code == 400


def test_account_links_to_person_only_by_exact_email(client):
    headers = _admin(client)
    suffix = uuid.uuid4().hex[:8]

    def person_with_email(email):
        response = client.post(
            "/api/people/people", json={"name": f"Persona {email}", "status": "activo", "email": email},
            headers=headers,
        )
        assert response.status_code == 200, response.text
        return response.json()["id"]

    def agenda_for_email(email):
        user = create_user("correo")
        with SessionLocal() as db:
            db.get(UserModel, user["id"]).email = email
            db.commit()
        return client.get("/api/events/my-agenda", headers=login_headers(client, user["username"])).json()

    person_with_email(f"anaXperez{suffix}@example.org")
    # "_" no es comodín: no toma la ficha de otra persona.
    assert agenda_for_email(f"ana_perez{suffix}@example.org")["linked"] is False
    # Mismo correo con otras mayúsculas: sí es la misma persona.
    caro = person_with_email(f"Caro{suffix}@Example.org")
    linked = agenda_for_email(f"caro{suffix}@example.org")
    assert linked["linked"] is True and linked["person"]["id"] == caro
