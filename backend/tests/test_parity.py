"""Verifica que el monolito expone todas las rutas de los servicios anteriores.

El manifiesto ``fixtures/legacy_routes.json`` se generó a partir de los 14 microservicios
originales (sin su documentación automática). Cada ruta debe existir bajo ``/api/<modulo>``.
"""

import json
from pathlib import Path

from app.main import app

FIXTURE = Path(__file__).parent / "fixtures" / "legacy_routes.json"


def _current_routes() -> set[tuple[str, str]]:
    return {(m, r.path) for r in app.routes for m in getattr(r, "methods", []) if m != "HEAD"}


def test_every_legacy_route_is_mounted_under_api_prefix():
    legacy = json.loads(FIXTURE.read_text(encoding="utf-8"))
    expected = {
        (method, f"/api/{service['svc']}{path}")
        for service in legacy
        for methods, path in service["routes"]
        for method in methods
    }
    missing = sorted(expected - _current_routes())
    assert not missing, f"Rutas heredadas no montadas: {missing[:10]}"


def test_no_unexpected_business_routes():
    legacy = json.loads(FIXTURE.read_text(encoding="utf-8"))
    expected = {
        (method, f"/api/{service['svc']}{path}")
        for service in legacy
        for methods, path in service["routes"]
        for method in methods
    }
    system_routes = {("GET", "/api/health")}
    # Rutas nuevas desde el monolito (no existían en los microservicios).
    added_routes = {
        ("GET", "/api/security/auth/setup-status"),
        ("POST", "/api/security/auth/refresh"),
        ("GET", "/api/events/my-agenda"),
        ("PUT", "/api/events/my-agenda/{event_id}/rsvp"),
        ("GET", "/api/events/event-invitees/{event_id}"),
        ("POST", "/api/events/event-invitees/{event_id}/guests"),
        ("DELETE", "/api/events/event-invitees/{event_id}/guests/{person_id}"),
        ("GET", "/api/security/auth/invitations/{code}"),
        ("GET", "/api/security/invitations"),
        ("POST", "/api/security/invitations"),
        ("DELETE", "/api/security/invitations/{invitation_id}"),
        # Disponibilidad de músicos y rol mensual de bandas.
        ("GET", "/api/music/band-positions"),
        ("GET", "/api/music/musicians"),
        ("POST", "/api/music/musicians"),
        ("PUT", "/api/music/musicians/{musician_id}"),
        ("DELETE", "/api/music/musicians/{musician_id}"),
        ("GET", "/api/music/availability/me"),
        ("PUT", "/api/music/availability/me"),
        ("GET", "/api/music/availability"),
        ("PUT", "/api/music/availability"),
        ("GET", "/api/music/band-schedule"),
        ("GET", "/api/music/band-schedule/me"),
        ("POST", "/api/music/band-schedule/suggest"),
        ("PUT", "/api/music/band-schedule/{event_id}"),
        # Avance de la carga de un ZIP de multipistas.
        ("GET", "/api/multitracks/songs/{song_id}/upload-status"),
    }
    extra = sorted(
        route
        for route in _current_routes() - expected - system_routes - added_routes
        if not route[1].startswith(("/openapi", "/docs", "/redoc"))
    )
    assert not extra, f"Rutas nuevas sin registrar en el manifiesto: {extra[:10]}"
