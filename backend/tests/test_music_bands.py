"""Disponibilidad de los músicos y rol mensual: permisos por rol, sugerencia y validaciones al guardar."""

import random
import uuid

from helpers import create_user, login_headers, user_headers

from app.modules.security.router import SessionLocal, UserModel


def _ok(response):
    assert response.status_code == 200, response.text
    return response.json()


def _month() -> str:
    """Un mes lejano y propio de cada prueba, para no cruzarse con otros datos."""
    return f"{random.randint(2200, 2900)}-{random.randint(1, 12):02d}"


def _staff(client):
    return user_headers(client, "staff", "volunteers:eventos", "admin:personas")


def _person(client, staff, label: str) -> dict:
    return _ok(
        client.post("/api/people/people", json={"name": f"{label} {uuid.uuid4().hex[:5]}"}, headers=staff)
    )


def _culto(client, staff, day: str) -> dict:
    return _ok(
        client.post(
            "/api/events/events",
            json={"name": "Culto", "date": f"{day}T10:00:00", "is_worship": True, "audience": "general"},
            headers=staff,
        )
    )


def _account(client, role: str, person_id: int | None = None) -> dict[str, str]:
    user = create_user(role, roles=(role,))
    if person_id is not None:
        with SessionLocal() as db:
            db.get(UserModel, user["id"]).person_id = person_id
            db.commit()
    return login_headers(client, user["username"])


def test_roles_de_musicos_y_sus_permisos(client):
    staff = _staff(client)
    month = _month()
    person = _person(client, staff, "Músico")
    musico = _account(client, "music", person["id"])
    admin = _account(client, "music_admin")

    me = _ok(client.get(f"/api/music/availability/me?month={month}", headers=musico))
    assert me["person_id"] == person["id"] and me["unavailable"] == []
    _ok(
        client.put(
            "/api/music/availability/me", json={"date": f"{month}-05", "available": False}, headers=musico
        )
    )
    _ok(client.get(f"/api/music/band-schedule?month={month}", headers=musico))
    _ok(client.get("/api/music/musicians", headers=musico))

    # Un músico no arma el rol, no edita integrantes ni ve los días de los demás.
    assert (
        client.post("/api/music/band-schedule/suggest", json={"month": month}, headers=musico).status_code
        == 403
    )
    assert (
        client.put("/api/music/band-schedule/1", json={"assignments": []}, headers=musico).status_code == 403
    )
    body = {"person_id": person["id"], "instruments": ["Bajo"]}
    assert client.post("/api/music/musicians", json=body, headers=musico).status_code == 403
    assert client.get(f"/api/music/availability?month={month}", headers=musico).status_code == 403

    # El músico con permisos de administración sí.
    team = _ok(client.get(f"/api/music/availability?month={month}", headers=admin))
    assert {"person_id": person["id"], "date": f"{month}-05"}.items() <= team[0].items()
    _ok(client.post("/api/music/band-schedule/suggest", json={"month": month}, headers=admin))

    # Sin sesión o sin rol de música, nada.
    assert client.get(f"/api/music/availability/me?month={month}").status_code == 401
    otro = _account(client, "volunteers", person["id"])
    assert client.get(f"/api/music/availability/me?month={month}", headers=otro).status_code == 403

    # Marcar el día como disponible de nuevo lo quita.
    _ok(
        client.put(
            "/api/music/availability/me", json={"date": f"{month}-05", "available": True}, headers=musico
        )
    )
    assert _ok(client.get(f"/api/music/availability/me?month={month}", headers=musico))["unavailable"] == []


def test_cuenta_sin_ficha_no_marca_disponibilidad(client):
    musico = _account(client, "music")
    month = _month()
    assert _ok(client.get(f"/api/music/availability/me?month={month}", headers=musico))["person_id"] is None
    assert _ok(client.get(f"/api/music/band-schedule/me?month={month}", headers=musico)) == []
    response = client.put(
        "/api/music/availability/me", json={"date": f"{month}-03", "available": False}, headers=musico
    )
    assert response.status_code == 409
    assert "ficha" in response.json()["detail"]


def test_sugerencia_respeta_disponibilidad_y_reparte(client):
    staff = _staff(client)
    admin = _account(client, "music_admin")
    month = _month()
    day1, day2 = f"{month}-07", f"{month}-14"
    culto1, culto2 = _culto(client, staff, day1), _culto(client, staff, day2)

    ana, beto, caro = (_person(client, staff, name) for name in ("Ana", "Beto", "Caro"))
    created = [
        _ok(
            client.post(
                "/api/music/musicians",
                json={"person_id": ana["id"], "instruments": ["Voz principal", "Teclado"]},
                headers=admin,
            )
        ),
        _ok(
            client.post(
                "/api/music/musicians",
                json={"person_id": beto["id"], "instruments": ["Voz principal"]},
                headers=admin,
            )
        ),
        _ok(
            client.post(
                "/api/music/musicians", json={"person_id": caro["id"], "instruments": ["Bajo"]}, headers=admin
            )
        ),
    ]
    try:
        unavailable = {"date": day1, "available": False, "person_id": ana["id"]}
        _ok(client.put("/api/music/availability", json=unavailable, headers=admin))

        plan = _ok(client.post("/api/music/band-schedule/suggest", json={"month": month}, headers=admin))
        events = {entry["event_id"]: entry for entry in plan["events"]}
        first, second = events[culto1["id"]], events[culto2["id"]]

        def players(entry):
            return {item["person_id"]: item["instrument"] for item in entry["assignments"]}

        # Ana no está el día 1: canta Beto y falta teclado.
        assert ana["id"] not in players(first)
        assert players(first)[beto["id"]] == "Voz principal"
        assert {"instrument": "Teclado", "count": 1} in first["missing"]
        # Día 2: Ana es la única que toca teclado, así que va al teclado y Beto canta de nuevo.
        assert players(second)[ana["id"]] == "Teclado"
        assert players(second)[beto["id"]] == "Voz principal"
        for entry in (first, second):
            ids = [item["person_id"] for item in entry["assignments"]]
            assert len(ids) == len(set(ids)), "nadie tiene dos puestos en el mismo culto"
        assert not first["saved"]
    finally:
        for musician in created:
            client.delete(f"/api/music/musicians/{musician['id']}", headers=admin)


def test_guardar_banda_valida_y_marca_cambios(client):
    staff = _staff(client)
    admin = _account(client, "music_admin")
    month = _month()
    day = f"{month}-21"
    culto = _culto(client, staff, day)
    dani, eli, fer = (_person(client, staff, name) for name in ("Dani", "Eli", "Fer"))
    musico = _account(client, "music", dani["id"])
    created = [
        _ok(
            client.post(
                "/api/music/musicians",
                json={"person_id": dani["id"], "instruments": ["Batería"]},
                headers=admin,
            )
        ),
        _ok(
            client.post(
                "/api/music/musicians", json={"person_id": eli["id"], "instruments": ["Bajo"]}, headers=admin
            )
        ),
    ]
    url = f"/api/music/band-schedule/{culto['id']}"
    try:
        not_musician = {"assignments": [{"person_id": fer["id"], "instrument": "Bajo"}]}
        assert client.put(url, json=not_musician, headers=admin).status_code == 409
        wrong_instrument = {"assignments": [{"person_id": eli["id"], "instrument": "Batería"}]}
        assert client.put(url, json=wrong_instrument, headers=admin).status_code == 409
        twice = {"assignments": [{"person_id": eli["id"], "instrument": "Bajo"}] * 2}
        assert client.put(url, json=twice, headers=admin).status_code == 409
        unknown = {"assignments": [{"person_id": eli["id"], "instrument": "Arpa"}]}
        assert client.put(url, json=unknown, headers=admin).status_code == 422

        _ok(
            client.put(
                "/api/music/availability",
                json={"date": day, "available": False, "person_id": eli["id"]},
                headers=admin,
            )
        )
        blocked = client.put(
            url, json={"assignments": [{"person_id": eli["id"], "instrument": "Bajo"}]}, headers=admin
        )
        assert blocked.status_code == 409 and "no disponible" in blocked.json()["detail"]

        # Si lo acordaron por fuera de la app, sí se puede: queda marcado como acordado.
        agreed = {"assignments": [{"person_id": eli["id"], "instrument": "Bajo", "agreed": True}]}
        saved_agreed = _ok(client.put(url, json=agreed, headers=admin))
        assert saved_agreed["assignments"][0] | {"name": ""} == {
            "person_id": eli["id"],
            "name": "",
            "instrument": "Bajo",
            "unavailable": True,
            "agreed": True,
        }

        band = {"assignments": [{"person_id": dani["id"], "instrument": "Batería"}]}
        saved = _ok(client.put(url, json=band, headers=admin))
        assert saved["saved"] and saved["assignments"][0]["person_id"] == dani["id"]
        assert saved["assignments"][0]["agreed"] is False

        # Dani lo ve en su rol; si después marca el día como no disponible, el rol lo avisa.
        mine = _ok(client.get(f"/api/music/band-schedule/me?month={month}", headers=musico))
        assert [(item["event_id"], item["my_instrument"]) for item in mine] == [(culto["id"], "Batería")]
        _ok(client.put("/api/music/availability/me", json={"date": day, "available": False}, headers=musico))
        schedule = _ok(client.get(f"/api/music/band-schedule?month={month}", headers=musico))
        entry = next(e for e in schedule["events"] if e["event_id"] == culto["id"])
        assert entry["assignments"][0]["unavailable"] is True

        # Una sugerencia nueva conserva los cultos ya guardados, salvo que se pida rehacerlos.
        kept = _ok(client.post("/api/music/band-schedule/suggest", json={"month": month}, headers=admin))
        assert next(e for e in kept["events"] if e["event_id"] == culto["id"])["saved"] is True
    finally:
        for musician in created:
            client.delete(f"/api/music/musicians/{musician['id']}", headers=admin)


def test_sugerencia_no_toca_cultos_pasados(client):
    staff = _staff(client)
    admin = _account(client, "music_admin")
    month = f"{random.randint(1900, 1990)}-{random.randint(1, 12):02d}"
    culto = _culto(client, staff, f"{month}-10")
    person = _person(client, staff, "Gil")
    body = {"person_id": person["id"], "instruments": ["Teclado"]}
    musician = _ok(client.post("/api/music/musicians", json=body, headers=admin))
    try:
        plan = _ok(client.post("/api/music/band-schedule/suggest", json={"month": month}, headers=admin))
        entry = next(e for e in plan["events"] if e["event_id"] == culto["id"])
        assert entry["assignments"] == [] and entry["saved"] is False
    finally:
        client.delete(f"/api/music/musicians/{musician['id']}", headers=admin)
