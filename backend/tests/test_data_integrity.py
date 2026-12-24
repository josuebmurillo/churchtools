"""Borrar no deja datos sueltos y las fechas y nombres inválidos se rechazan."""

import uuid
import zipfile

import pytest
from helpers import create_user, user_headers

from app.core.db import SessionLocal
from app.modules.multitracks import zip_handler

DAY = "2099-05-10"


def _admin(client) -> dict[str, str]:
    return user_headers(
        client,
        "datos",
        "volunteers:eventos",
        "volunteers:turnos",
        "volunteers:asignaciones",
        "admin:calendario",
        "admin:ministerios",
        "admin:personas",
        "admin:metricas",
        "music:canciones",
    )


def _ok(response):
    assert response.status_code == 200, response.text
    return response.json()


def _post(client, headers, path, **body):
    return _ok(client.post(path, json=body, headers=headers))["id"]


def _event(client, headers) -> int:
    return _post(client, headers, "/api/events/events", name="Retiro", date=f"{DAY}T10:00:00")


def _shift(client, headers, event_id, start, end) -> int:
    role = _post(client, headers, "/api/volunteers/volunteer-roles", name=f"Rol {uuid.uuid4().hex[:6]}")
    return _post(
        client,
        headers,
        "/api/volunteers/shifts",
        event_id=event_id,
        role_id=role,
        inicio=f"{DAY}T{start}",
        fin=f"{DAY}T{end}",
    )


def test_deleting_an_event_frees_its_space_and_shifts(client):
    headers = _admin(client)
    event = _event(client, headers)
    space = _post(client, headers, "/api/calendar/facilities", name=f"Salón {uuid.uuid4().hex[:6]}")
    booking = {"facility_id": space, "inicio": f"{DAY}T10:00", "fin": f"{DAY}T12:00"}
    _post(client, headers, "/api/calendar/reservations", event_id=event, **booking)
    person = _post(client, headers, "/api/people/people", name="Voluntaria")
    shift = _shift(client, headers, event, "10:00", "11:00")
    _post(client, headers, "/api/volunteers/shift-assignments", shift_id=shift, person_id=person)
    report = _ok(
        client.post(
            "/api/reports/reports/participation/history",
            json={"fecha": DAY, "event_id": event, "total_activos": 5, "total_voluntarios": 1},
            headers=headers,
        )
    )
    assert report

    _ok(client.delete(f"/api/events/events/{event}", headers=headers))
    assert client.get(f"/api/volunteers/shifts/{shift}", headers=headers).status_code == 404
    assignments = _ok(client.get("/api/volunteers/shift-assignments", headers=headers))
    assert not [item for item in assignments if item["shift_id"] == shift]
    # El espacio queda libre a la misma hora.
    _post(client, headers, "/api/calendar/reservations", **booking)
    # Sin turnos ni equipos, la ficha ya se puede borrar.
    _ok(client.delete(f"/api/people/people/{person}", headers=headers))


def test_an_event_with_attendance_is_kept(client):
    headers = _admin(client)
    event = _event(client, headers)
    person = _post(client, headers, "/api/people/people", name="Asistente")
    _post(client, headers, "/api/people/attendance", event_id=event, person_id=person, estado="asistio")
    response = client.delete(f"/api/events/events/{event}", headers=headers)
    assert response.status_code == 409
    assert client.get(f"/api/events/events/{event}", headers=headers).status_code == 200


def test_a_person_in_a_team_or_with_an_account_is_not_deleted(client):
    headers = _admin(client)
    person = _post(client, headers, "/api/people/people", name="Integrante")
    ministry = _post(client, headers, "/api/ministries/ministries", name=f"Min {uuid.uuid4().hex[:6]}")
    team = _post(client, headers, "/api/ministries/teams", name="Equipo", ministry_id=ministry)
    member = _post(client, headers, "/api/ministries/team-members", person_id=person, team_id=team)
    response = client.delete(f"/api/people/people/{person}", headers=headers)
    assert response.status_code == 400 and "un equipo" in response.json()["detail"]
    _ok(client.delete(f"/api/ministries/team-members/{member}", headers=headers))

    from app.modules.security.router import UserModel

    user = create_user("vinculada")
    with SessionLocal() as db:
        db.get(UserModel, user["id"]).person_id = person
        db.commit()
    assert client.delete(f"/api/people/people/{person}", headers=headers).status_code == 400


def test_moving_a_shift_cannot_double_book_someone(client):
    headers = _admin(client)
    event = _event(client, headers)
    person = _post(client, headers, "/api/people/people", name="Ocupada")
    first = _shift(client, headers, event, "08:00", "09:00")
    second = _shift(client, headers, event, "10:00", "11:00")
    for shift in (first, second):
        _post(client, headers, "/api/volunteers/shift-assignments", shift_id=shift, person_id=person)
    current = _ok(client.get(f"/api/volunteers/shifts/{second}", headers=headers))
    moved = {**current, "inicio": f"{DAY}T08:30", "fin": f"{DAY}T09:30"}
    assert client.put(f"/api/volunteers/shifts/{second}", json=moved, headers=headers).status_code == 409
    assert _ok(client.get(f"/api/volunteers/shifts/{second}", headers=headers))["inicio"] == f"{DAY}T10:00"
    ghost = {"event_id": 99999999, "role_id": current["role_id"]}
    assert client.post("/api/volunteers/shifts", json=ghost, headers=headers).status_code == 404


@pytest.mark.parametrize(
    "body",
    [
        {"name": "Culto", "date": "ayer"},
        {"name": "Culto", "date": "2026-13-40"},
        {"name": "Culto", "date": "20261224"},
        {"name": "Culto", "date": "0026-01-01"},
        {"name": "   ", "date": DAY},
        {"date": DAY},
    ],
)
def test_events_need_a_name_and_a_real_date(client, body):
    response = client.post("/api/events/events", json=body, headers=_admin(client))
    assert response.status_code == 422
    assert isinstance(response.json()["detail"], str)  # una frase que la app puede mostrar


def test_dates_are_stored_in_a_comparable_format(client):
    headers = _admin(client)
    created = _ok(
        client.post("/api/events/events", json={"name": " Culto ", "date": f"{DAY} 10:00"}, headers=headers)
    )
    assert (created["name"], created["date"]) == ("Culto", f"{DAY}T10:00")
    person = _ok(client.post("/api/people/people", json={"name": "Ana", "birth_date": ""}, headers=headers))
    assert person["birth_date"] is None


def test_deleting_a_song_removes_its_tracks(client, monkeypatch):
    from app.modules.multitracks import router as multitracks

    removed = []
    monkeypatch.setattr(multitracks, "remove_song_stems", removed.append)
    headers = _admin(client)
    song = _post(client, headers, "/api/music/songs", name=f"Canción {uuid.uuid4().hex}")
    _ok(client.delete(f"/api/music/songs/{song}", headers=headers))
    assert removed == [song]


def test_zip_limits_and_only_audio_is_extracted(tmp_path, monkeypatch):
    archive = tmp_path / "pistas.zip"
    with zipfile.ZipFile(archive, "w") as handle:
        handle.writestr("Bajo.wav", b"0" * 2000)
        handle.writestr("notas.txt", "no es audio")
    zip_handler.extract_zip_archive(archive, tmp_path / "ok")
    assert [path.name for path in (tmp_path / "ok").iterdir()] == ["Bajo.wav"]
    monkeypatch.setattr(zip_handler, "MAX_UNZIPPED_BYTES", 1000)
    with pytest.raises(zip_handler.ZipTooLargeError):
        zip_handler.extract_zip_archive(archive, tmp_path / "grande")
    assert not list((tmp_path / "grande").iterdir())
