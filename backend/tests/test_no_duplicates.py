"""Reglas que evitan registrar dos veces lo mismo desde los formularios.

- Un culto tiene un solo reporte de asistencia (el segundo da 409; editar el mismo sí se puede).
- Un espacio no se reserva dos veces en horarios que se cruzan (409, con mensaje en español).
"""

from test_cross_module import _headers_with

END = "2026-12-20T12:00"


def test_one_attendance_report_per_worship_event(client):
    headers = _headers_with(client, "volunteers:eventos", "admin:metricas")
    culto = client.post(
        "/api/events/events",
        json={"name": "Culto dominical", "date": "2026-12-20T10:00", "is_worship": True},
        headers=headers,
    ).json()["id"]
    url = "/api/reports/reports/attendance/history"
    body = {"fecha": "2026-12-20", "event_id": culto, "total_visitantes": 5, "total_servidores": 10}

    first = client.post(url, json=body, headers=headers)
    assert first.status_code == 200, first.text

    second = client.post(url, json=body, headers=headers)
    assert second.status_code == 409
    assert "ya tiene un reporte" in second.json()["detail"]

    # Editar el mismo reporte sigue permitido.
    updated = client.put(f"{url}/{first.json()['id']}", json={**body, "total_visitantes": 7}, headers=headers)
    assert updated.status_code == 200, updated.text
    assert updated.json()["total_asistencia"] == 17

    # Otro reporte no puede pasarse a ese culto.
    loose = client.post(url, json={**body, "event_id": None}, headers=headers)
    assert loose.status_code == 200, loose.text
    moved = client.put(f"{url}/{loose.json()['id']}", json=body, headers=headers)
    assert moved.status_code == 409


def test_facility_cannot_be_double_booked(client):
    headers = _headers_with(client, "admin:calendario", "volunteers:eventos")
    facility = client.post(
        "/api/calendar/facilities", json={"name": "Salón principal"}, headers=headers
    ).json()["id"]
    culto = client.post(
        "/api/events/events", json={"name": "Culto dominical", "date": "2026-12-20T10:00"}, headers=headers
    ).json()["id"]
    url = "/api/calendar/reservations"

    first = client.post(
        url,
        json={"facility_id": facility, "event_id": culto, "inicio": "2026-12-20T09:30", "fin": END},
        headers=headers,
    )
    assert first.status_code == 200, first.text

    clash = client.post(
        url,
        json={"facility_id": facility, "inicio": "2026-12-20T11:00", "fin": "2026-12-20T13:00"},
        headers=headers,
    )
    assert clash.status_code == 409
    detail = clash.json()["detail"]
    assert "Salón principal" in detail and "09:30" in detail and "Culto dominical" in detail

    # Justo después no se cruza.
    after = client.post(
        url,
        json={"facility_id": facility, "inicio": "2026-12-20T12:00", "fin": "2026-12-20T13:00"},
        headers=headers,
    )
    assert after.status_code == 200, after.text

    # Cambiar la propia reserva dentro de su horario no choca consigo misma.
    same = client.put(
        f"{url}/{first.json()['id']}",
        json={"facility_id": facility, "event_id": culto, "inicio": "2026-12-20T09:00", "fin": END},
        headers=headers,
    )
    assert same.status_code == 200, same.text

    backwards = client.post(
        url,
        json={"facility_id": facility, "inicio": "2026-12-21T12:00", "fin": "2026-12-21T10:00"},
        headers=headers,
    )
    assert backwards.status_code == 400
