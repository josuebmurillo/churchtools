#!/usr/bin/env python3
"""Prueba rápida del stack en marcha: salud, inicio de sesión y una lectura por módulo.

Uso (la contraseña se lee de CHURCH_PASSWORD; nunca se imprime):

    CHURCH_PASSWORD=... python scripts/smoke_test.py --base-url http://localhost:8000/api

Sale con código 1 si algo falla. Solo hace lecturas (GET), salvo el login.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
from urllib import error, request

MODULES = [
    "security", "people", "ministries", "events", "music", "comms", "groups",
    "volunteers", "calendar", "reports", "pdfs", "consejeria", "multitracks", "vendors",
]

# Una lectura representativa por módulo (requiere sesión con permisos de admin).
READS = [
    "/people/people",
    "/events/my-agenda",
    "/groups/small-groups",
    "/comms/announcements",
    "/ministries/ministries",
    "/events/events",
    "/events/event-schedules",
    "/volunteers/shifts",
    "/calendar/reservations",
    "/reports/reports/attendance/history",
    "/consejeria/consejerias",
    "/vendors/vendors",
    "/music/songs",
    "/music/repertoires",
    "/music/repertoire-songs",
    "/multitracks/stems",
    "/pdfs/pdfs",
    "/security/invitations",
]

# Deben rechazar a quien no tiene sesión.
MUST_REQUIRE_AUTH = [
    "/people/people",
    "/events/my-agenda",
    "/events/event-invitees/1",
    "/ministries/ministries",
    "/music/songs",
    "/pdfs/pdfs",
    "/multitracks/stems",
    "/security/invitations",
]


def call(method: str, url: str, token: str | None = None, payload: dict | None = None) -> tuple[int, object]:
    headers = {"Content-Type": "application/json"} if payload is not None else {}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    data = json.dumps(payload).encode() if payload is not None else None
    req = request.Request(url, data=data, headers=headers, method=method)
    try:
        with request.urlopen(req, timeout=20) as resp:
            body = resp.read()
            return resp.status, json.loads(body) if body else None
    except error.HTTPError as exc:
        return exc.code, None
    except error.URLError as exc:
        return 0, str(exc.reason)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--base-url", default="http://localhost:8000/api")
    parser.add_argument("--identifier", default="admin")
    args = parser.parse_args()
    base = args.base_url.rstrip("/")
    password = os.environ.get("CHURCH_PASSWORD", "")

    failures: list[str] = []

    def check(ok: bool, label: str) -> None:
        print(f"{'OK  ' if ok else 'FALLA'} {label}")
        if not ok:
            failures.append(label)

    for module in MODULES:
        status, _ = call("GET", f"{base}/{module}/health")
        check(status == 200, f"salud {module} ({status})")

    for path in MUST_REQUIRE_AUTH:
        status, _ = call("GET", f"{base}{path}")
        check(status == 401, f"sin sesión {path} → 401 ({status})")

    if not password:
        check(False, "CHURCH_PASSWORD no está definida: no se prueban lecturas con sesión")
    else:
        status, body = call(
            "POST", f"{base}/security/auth/login", payload={"identifier": args.identifier, "password": password}
        )
        token = body.get("access_token") if status == 200 and isinstance(body, dict) else None
        check(bool(token), f"login como {args.identifier} ({status})")
        if token:
            status, me = call("GET", f"{base}/security/auth/me", token)
            roles = sorted(r.get("name", "") for r in (me or {}).get("roles", [])) if isinstance(me, dict) else []
            check(status == 200, f"/auth/me ({status}) roles={roles}")
            for path in READS:
                status, rows = call("GET", f"{base}{path}", token)
                count = len(rows) if isinstance(rows, list) else "-"
                check(status == 200, f"GET {path} ({status}) filas={count}")
            # Invitados del primer evento (lista que ve el admin en el calendario).
            status, events = call("GET", f"{base}/events/events", token)
            if status == 200 and isinstance(events, list) and events:
                event_id = events[0]["id"]
                status, invitees = call("GET", f"{base}/events/event-invitees/{event_id}", token)
                total = invitees.get("total", "-") if isinstance(invitees, dict) else "-"
                check(status == 200, f"GET /events/event-invitees/{event_id} ({status}) invitados={total}")

    print()
    if failures:
        print(f"{len(failures)} verificación(es) fallaron.")
        return 1
    print("Todo bien.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
