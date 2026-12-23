"""Los integrantes de la banda salen de los equipos del ministerio de alabanza (Ministerios)."""

import uuid

from helpers import create_user, login_headers, user_headers


def _ok(response):
    assert response.status_code == 200, response.text
    return response.json()


def _setup(client):
    staff = user_headers(client, "staff", "admin:personas")
    jefe = user_headers(client, "ministerios", "admin:ministerios")
    admin = login_headers(client, create_user("music_admin", roles=("music_admin",))["username"])

    def person(label):
        body = {"name": f"{label} {uuid.uuid4().hex[:5]}"}
        return _ok(client.post("/api/people/people", json=body, headers=staff))

    def ministry(name):
        return _ok(client.post("/api/ministries/ministries", json={"name": name}, headers=jefe))

    def team(ministry_id, name):
        body = {"name": name, "ministry_id": ministry_id}
        return _ok(client.post("/api/ministries/teams", json=body, headers=jefe))

    def join(person_id, team_id, estado=None):
        body = {"person_id": person_id, "team_id": team_id, "estado": estado}
        return _ok(client.post("/api/ministries/team-members", json=body, headers=jefe))

    return admin, jefe, person, ministry, team, join


def _names(client, admin):
    return {item["person_id"]: item for item in _ok(client.get("/api/music/musicians", headers=admin))}


def test_integrantes_salen_del_ministerio_y_siguen_sus_cambios(client):
    admin, jefe, person, ministry, team, join = _setup(client)
    banda = ministry(f"Banda {uuid.uuid4().hex[:6]}")
    otro = ministry(f"Jóvenes {uuid.uuid4().hex[:6]}")
    base, operativo = team(banda["id"], "Base"), team(banda["id"], "Operativo")
    jovenes = team(otro["id"], "Jóvenes")
    ana, beto, caro, dani = person("Ana"), person("Beto"), person("Caro"), person("Dani")
    join(ana["id"], base["id"])
    beto_member = join(beto["id"], operativo["id"])
    join(caro["id"], jovenes["id"])  # de otro ministerio: no entra
    join(dani["id"], base["id"], estado="Inactivo")  # dado de baja: no entra

    source = _ok(client.put("/api/music/musicians/source", json={"ministry_id": banda["id"]}, headers=admin))
    assert source["ministry_name"] == banda["name"] and source["automatic"] is False
    assert source["teams"] == ["Base", "Operativo"]

    # Los dos equipos del ministerio, sin instrumentos todavía y activos.
    members = _names(client, admin)
    assert set(members) == {ana["id"], beto["id"]}
    assert members[ana["id"]]["instruments"] == [] and members[ana["id"]]["active"] is True

    # Se guardan sus instrumentos; a quien no está en el ministerio, no.
    saved = _ok(
        client.put(f"/api/music/musicians/{beto['id']}", json={"instruments": ["Bajo"]}, headers=admin)
    )
    assert saved["instruments"] == ["Bajo"]
    outsider = client.put(f"/api/music/musicians/{caro['id']}", json={"instruments": ["Bajo"]}, headers=admin)
    assert outsider.status_code == 404 and "Ministerios" in outsider.json()["detail"]

    # Si sale del equipo en Ministerios, sale de la banda; si vuelve, conserva sus instrumentos.
    assert client.delete(f"/api/ministries/team-members/{beto_member['id']}", headers=jefe).status_code == 200
    assert beto["id"] not in _names(client, admin)
    join(beto["id"], base["id"])
    assert _names(client, admin)[beto["id"]]["instruments"] == ["Bajo"]

    # Ministerio que no existe: 404.
    missing = client.put("/api/music/musicians/source", json={"ministry_id": 999999}, headers=admin)
    assert missing.status_code == 404


def test_sin_elegir_se_detecta_el_ministerio_de_alabanza(client):
    from app.core.db import SessionLocal
    from app.modules.music.bands import BAND_MINISTRY_KEY, MusicSettingModel

    admin, _, _, ministry, _, _ = _setup(client)
    ministry(f"Ministerio de ALABANZA y adoración {uuid.uuid4().hex[:4]}")
    with SessionLocal() as db:
        setting = db.get(MusicSettingModel, BAND_MINISTRY_KEY)
        if setting:
            db.delete(setting)
            db.commit()

    source = _ok(client.get("/api/music/musicians/source", headers=admin))
    assert source["automatic"] is True
    plain = source["ministry_name"].lower().replace("ó", "o")
    assert "alabanza" in plain or "adoracion" in plain
