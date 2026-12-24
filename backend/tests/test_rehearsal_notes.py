"""Notas de ensayo compartidas entre los músicos."""

from helpers import user_headers


def test_notes_are_shared_and_never_overwritten_blindly(client):
    staff = user_headers(client, "staff", "volunteers:eventos")
    ana = user_headers(client, "ana", "music:setlist")
    luis = user_headers(client, "luis", "music:setlist")
    event = client.post(
        "/api/events/events", json={"name": "Culto", "date": "2099-01-04T10:00"}, headers=staff
    ).json()
    setlist = client.post("/api/music/repertoires", json={"event_id": event["id"]}, headers=ana).json()
    url = f"/api/music/repertoires/{setlist['id']}/notes"

    saved = client.put(url, json={"notes": " Entrar suave ", "previous": ""}, headers=ana)
    assert saved.status_code == 200 and saved.json()["notes"] == "Entrar suave"
    listed = client.get("/api/music/repertoires", headers=luis).json()
    assert next(r for r in listed if r["id"] == setlist["id"])["notes"] == "Entrar suave"

    # Luis abrió antes de que Ana guardara: su texto no borra el de ella.
    assert client.put(url, json={"notes": "Subir tono", "previous": ""}, headers=luis).status_code == 409
    both = {"notes": "Entrar suave. Subir tono", "previous": "Entrar suave"}
    assert client.put(url, json=both, headers=luis).status_code == 200
    # Cambiar el evento del setlist no toca las notas.
    client.put(f"/api/music/repertoires/{setlist['id']}", json={"event_id": event["id"]}, headers=ana)
    assert client.get(f"/api/music/repertoires/{setlist['id']}", headers=ana).json()["notes"] == both["notes"]


def test_notes_need_music_permission(client):
    outsider = user_headers(client, "fuera", "volunteers:turnos")
    body = {"notes": "x", "previous": ""}
    assert client.put("/api/music/repertoires/1/notes", json=body, headers=outsider).status_code == 403


def test_setlist_needs_a_real_event(client):
    headers = user_headers(client, "ana", "music:setlist")
    body = {"event_id": 99999999}
    assert client.post("/api/music/repertoires", json=body, headers=headers).status_code == 404
