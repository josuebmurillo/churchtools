"""Flujos entre módulos que antes eran llamadas HTTP entre microservicios.

- events → music: un cronograma de alabanza crea el setlist del evento; al quitarlo se elimina.
- music → events: los setlists de eventos borrados se limpian al listar.
- reports → events: la asistencia de un culto toma la fecha del evento.
"""

from helpers import user_headers


def _headers_with(client, *permission_names: str) -> dict[str, str]:
    return user_headers(client, "flujo", *permission_names)


def _event_repertoires(client, headers, event_id: int) -> list[dict]:
    response = client.get("/api/music/repertoires", headers=headers)
    assert response.status_code == 200, response.text
    return [rep for rep in response.json() if rep["event_id"] == event_id]


def test_worship_schedule_creates_and_removes_setlist(client):
    headers = _headers_with(client, "volunteers:eventos", "music:setlist")
    event = client.post(
        "/api/events/events", json={"name": "Culto dominical", "date": "2026-12-20"}, headers=headers
    )
    assert event.status_code == 200, event.text
    event_id = event.json()["id"]

    other = client.post(
        "/api/events/event-schedules",
        json={
            "event_id": event_id,
            "inicio": "2026-06-07T09:00",
            "fin": "2026-06-07T09:15",
            "tipo": "Bienvenida",
        },
        headers=headers,
    )
    assert other.status_code == 200, other.text
    assert _event_repertoires(client, headers, event_id) == []

    worship = client.post(
        "/api/events/event-schedules",
        json={
            "event_id": event_id,
            "inicio": "2026-06-07T09:15",
            "fin": "2026-06-07T10:00",
            "tipo": "Alabanza y Adoración",
        },
        headers=headers,
    )
    assert worship.status_code == 200, worship.text
    assert len(_event_repertoires(client, headers, event_id)) == 1

    # Un segundo cronograma de alabanza no duplica el setlist.
    again = client.post(
        "/api/events/event-schedules",
        json={
            "event_id": event_id,
            "inicio": "2026-06-07T11:00",
            "fin": "2026-06-07T11:30",
            "tipo": "worship",
        },
        headers=headers,
    )
    assert again.status_code == 200, again.text
    assert len(_event_repertoires(client, headers, event_id)) == 1

    for schedule_id in (worship.json()["id"], again.json()["id"]):
        assert client.delete(f"/api/events/event-schedules/{schedule_id}", headers=headers).status_code == 200
    assert _event_repertoires(client, headers, event_id) == []


def test_deleting_event_removes_its_setlist(client):
    headers = _headers_with(client, "volunteers:eventos", "music:setlist")
    event_id = client.post("/api/events/events", json={"name": "Vigilia"}, headers=headers).json()["id"]
    client.post(
        "/api/events/event-schedules",
        json={
            "event_id": event_id,
            "inicio": "2026-06-07T20:00",
            "fin": "2026-06-07T21:00",
            "tipo": "Alabanza",
        },
        headers=headers,
    )
    assert len(_event_repertoires(client, headers, event_id)) == 1

    assert client.delete(f"/api/events/events/{event_id}", headers=headers).status_code == 200
    assert _event_repertoires(client, headers, event_id) == []


def test_attendance_report_uses_worship_event_date(client):
    headers = _headers_with(client, "volunteers:eventos", "admin:metricas")
    culto = client.post(
        "/api/events/events",
        json={"name": "Culto de jóvenes", "date": "2026-12-19T19:00", "is_worship": True},
        headers=headers,
    )
    assert culto.status_code == 200, culto.text
    report = client.post(
        "/api/reports/reports/attendance/history",
        json={
            "fecha": "2000-01-01",
            "event_id": culto.json()["id"],
            "total_visitantes": 4,
            "total_servidores": 9,
        },
        headers=headers,
    )
    assert report.status_code == 200, report.text
    assert report.json()["fecha"] == "2026-12-19"

    not_worship = client.post("/api/events/events", json={"name": "Reunión"}, headers=headers).json()["id"]
    rejected = client.post(
        "/api/reports/reports/attendance/history",
        json={"fecha": "2026-12-19", "event_id": not_worship},
        headers=headers,
    )
    assert rejected.status_code == 400

    missing = client.post(
        "/api/reports/reports/attendance/history",
        json={"fecha": "2026-12-19", "event_id": 999_999},
        headers=headers,
    )
    assert missing.status_code == 404
