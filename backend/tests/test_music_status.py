"""Estado (activa, legado, ...) y etiquetas (Navidad, Follow Me, ...) de las canciones."""

import uuid

from sqlalchemy import func

from app.modules.music.router import SONG_STATUSES, SONG_TAGS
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


def _name(prefix: str) -> str:
    return f"{prefix} {uuid.uuid4().hex[:6]}"


def test_catalogs():
    assert SONG_STATUSES == ("activa", "en_implementacion", "legado", "archivada", "en_pausa")
    assert SONG_TAGS == ("navidad", "resurreccion", "follow_me")


def test_song_keeps_status_tags_and_repertoire_fields(client):
    headers = _music_headers(client)
    payload = {
        "name": _name("Cancion"),
        "author": "Intérprete original",
        "version_artist": "Intérprete versión",
        "status": "legado",
        "tags": ["follow_me", "navidad"],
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
        if field != "tags":
            assert body[field] == value, field
    # Sin duplicados y en el orden del catálogo.
    assert body["tags"] == ["navidad", "follow_me"]

    fetched = client.get(f"/api/music/songs/{body['id']}", headers=headers).json()
    assert fetched["tags"] == ["navidad", "follow_me"]

    updated = client.put(
        f"/api/music/songs/{body['id']}",
        json={**payload, "status": "activa", "tags": ["resurreccion", "resurreccion"]},
        headers=headers,
    )
    assert updated.status_code == 200, updated.text
    assert updated.json()["status"] == "activa"
    assert updated.json()["tags"] == ["resurreccion"]


def test_song_without_status_or_tags_is_allowed(client):
    headers = _music_headers(client)
    created = client.post("/api/music/songs", json={"name": _name("Sin etiqueta")}, headers=headers)
    assert created.status_code == 200, created.text
    assert created.json()["status"] is None
    assert created.json()["tags"] == []


def test_unknown_status_or_tag_is_rejected(client):
    headers = _music_headers(client)
    bad_status = client.post(
        "/api/music/songs", json={"name": _name("Rara"), "status": "navidad"}, headers=headers
    )
    assert bad_status.status_code == 422
    bad_tag = client.post(
        "/api/music/songs", json={"name": _name("Rara"), "tags": ["favorita"]}, headers=headers
    )
    assert bad_tag.status_code == 422


def test_songs_can_be_filtered_by_status_and_tag(client):
    headers = _music_headers(client)
    paused = _name("Pausada")
    easter = _name("Pascua")
    for payload in (
        {"name": paused, "status": "en_pausa"},
        {"name": easter, "status": "activa", "tags": ["resurreccion"]},
    ):
        response = client.post("/api/music/songs", json=payload, headers=headers)
        assert response.status_code == 200, response.text

    by_status = client.get("/api/music/songs", params={"status": "en_pausa"}, headers=headers).json()
    assert paused in {song["name"] for song in by_status}
    assert {song["status"] for song in by_status} == {"en_pausa"}

    by_tag = client.get("/api/music/songs", params={"tag": "resurreccion"}, headers=headers).json()
    assert easter in {song["name"] for song in by_tag}
    assert all("resurreccion" in song["tags"] for song in by_tag)

    assert client.get("/api/music/songs", params={"tag": "favorita"}, headers=headers).status_code == 422
