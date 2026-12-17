"""Etiqueta de estado de las canciones de la biblioteca (activa, legado, navidad, ...)."""

import uuid

from sqlalchemy import func

from app.modules.music.router import SONG_STATUSES
from app.modules.security.router import PermissionModel, SessionLocal, UserPermissionModel


def _music_headers(client) -> dict[str, str]:
    username = f"musico_{uuid.uuid4().hex[:8]}"
    password = "clave-segura-123"
    created = client.post(
        "/api/security/auth/register",
        json={"username": username, "email": f"{username}@example.org", "password": password},
    )
    assert created.status_code == 200, created.text
    token = client.post(
        "/api/security/auth/login", json={"identifier": username, "password": password}
    ).json()["access_token"]
    with SessionLocal() as db:
        permission = (
            db.query(PermissionModel).filter(func.lower(PermissionModel.name) == "music:canciones").one()
        )
        db.add(UserPermissionModel(user_id=int(created.json()["id"]), permission_id=permission.id))
        db.commit()
    return {"Authorization": f"Bearer {token}"}


def test_status_catalog():
    assert SONG_STATUSES == (
        "activa",
        "en_implementacion",
        "legado",
        "archivada",
        "en_pausa",
        "navidad",
        "resurreccion",
        "follow_me",
    )


def test_song_keeps_status_and_repertoire_fields(client):
    headers = _music_headers(client)
    name = f"Cancion {uuid.uuid4().hex[:6]}"
    payload = {
        "name": name,
        "author": "Intérprete original",
        "version_artist": "Intérprete versión",
        "status": "legado",
        "category": "Exaltación",
        "genre": "Worship latino; Balada",
        "service_section": "Alabanza (Primera sección)",
        "original_year": "alrededor de 2000",
        "version_year": "2014",
        "notes": "Solo en medleys",
    }
    created = client.post("/api/music/songs", json=payload, headers=headers)
    assert created.status_code == 200, created.text
    body = created.json()
    for field, value in payload.items():
        assert body[field] == value, field

    updated = client.put(
        f"/api/music/songs/{body['id']}", json={**payload, "status": "navidad"}, headers=headers
    )
    assert updated.status_code == 200, updated.text
    assert updated.json()["status"] == "navidad"


def test_song_without_status_is_allowed(client):
    headers = _music_headers(client)
    created = client.post(
        "/api/music/songs", json={"name": f"Sin etiqueta {uuid.uuid4().hex[:6]}"}, headers=headers
    )
    assert created.status_code == 200, created.text
    assert created.json()["status"] is None


def test_unknown_status_is_rejected(client):
    headers = _music_headers(client)
    response = client.post(
        "/api/music/songs",
        json={"name": f"Etiqueta rara {uuid.uuid4().hex[:6]}", "status": "favorita"},
        headers=headers,
    )
    assert response.status_code == 422


def test_songs_can_be_filtered_by_status(client):
    headers = _music_headers(client)
    suffix = uuid.uuid4().hex[:6]
    for status in ("en_pausa", "resurreccion"):
        response = client.post(
            "/api/music/songs", json={"name": f"{status} {suffix}", "status": status}, headers=headers
        )
        assert response.status_code == 200, response.text

    paused = client.get("/api/music/songs", params={"status": "en_pausa"}, headers=headers)
    assert paused.status_code == 200
    assert paused.json(), "debe devolver al menos la canción en pausa"
    assert {song["status"] for song in paused.json()} == {"en_pausa"}

    assert client.get("/api/music/songs", params={"status": "favorita"}, headers=headers).status_code == 422
