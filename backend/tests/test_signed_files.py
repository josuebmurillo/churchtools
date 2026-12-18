"""PDF y multipistas: la API pide sesión; los archivos se abren con una URL firmada que vence."""

import time

from helpers import user_headers

from app.core.signed_urls import sign_path
from app.modules.music.router import SessionLocal, SongModel

PDF_BYTES = b"%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n"


def _upload_pdf(client, headers):
    return client.post(
        "/api/pdfs/pdfs",
        files={"file": ("acordes.pdf", PDF_BYTES, "application/pdf")},
        headers=headers,
    )


def test_pdf_api_requires_session_and_editing_requires_permission(client):
    assert client.get("/api/pdfs/pdfs").status_code == 401
    assert client.get("/api/pdfs/health").status_code == 200

    reader = user_headers(client, "lector")
    assert client.get("/api/pdfs/pdfs", headers=reader).status_code == 200
    assert _upload_pdf(client, reader).status_code == 403

    editor = user_headers(client, "editor", "music:canciones")
    uploaded = _upload_pdf(client, editor)
    assert uploaded.status_code == 200, uploaded.text
    assert client.delete(f"/api/pdfs/pdfs/{uploaded.json()['id']}", headers=reader).status_code == 403


def test_pdf_file_opens_with_signed_url_only(client):
    editor = user_headers(client, "editor", "music:canciones")
    pdf = _upload_pdf(client, editor).json()
    url = pdf["url"]
    path = url.split("?")[0]
    assert path == f"/api/pdfs/pdfs/{pdf['id']}/file" and "sig=" in url

    # Sin token, la URL firmada abre el archivo (iframe / pestaña nueva).
    opened = client.get(url)
    assert opened.status_code == 200 and opened.content == PDF_BYTES

    # Sin firma y sin token, no; con token, sí.
    assert client.get(path).status_code == 401
    assert client.get(path, headers=editor).status_code == 200

    # Firma alterada, de otro archivo o vencida: no.
    assert client.get(url[:-2] + "xx").status_code == 401
    other = sign_path(f"/api/pdfs/pdfs/{pdf['id'] + 999}/file")
    assert client.get(path + "?" + other.split("?")[1]).status_code == 401
    expired = sign_path(path, ttl_seconds=-10)
    assert client.get(expired).status_code == 401

    # La firma solo abre archivos, no el resto de la API.
    signed_list = sign_path("/api/pdfs/pdfs")
    assert client.get(signed_list).status_code == 401


def test_song_keeps_pdf_path_and_returns_it_signed(client):
    editor = user_headers(client, "editor", "music:canciones")
    pdf = _upload_pdf(client, editor).json()
    song = client.post(
        "/api/music/songs",
        json={"name": f"Con PDF {time.time_ns()}", "chord_chart_pdf_url": pdf["url"]},
        headers=editor,
    )
    assert song.status_code == 200, song.text
    with SessionLocal() as db:
        stored = db.get(SongModel, song.json()["id"]).chord_chart_pdf_url
    assert stored == f"/api/pdfs/pdfs/{pdf['id']}/file"  # sin firma: no vence en la base
    shown = song.json()["chord_chart_pdf_url"]
    assert shown.startswith(stored + "?") and client.get(shown).status_code == 200

    external = client.post(
        "/api/music/songs",
        json={"name": f"Externo {time.time_ns()}", "chord_chart_pdf_url": "https://example.org/a.pdf"},
        headers=editor,
    )
    assert external.json()["chord_chart_pdf_url"] == "https://example.org/a.pdf"


def test_multitracks_api_requires_session(client):
    assert client.get("/api/multitracks/stems").status_code == 401
    assert client.get("/api/multitracks/health").status_code == 200
    reader = user_headers(client, "lector")
    assert client.get("/api/multitracks/stems", headers=reader).status_code == 200
    assert client.delete("/api/multitracks/songs/1/stems", headers=reader).status_code == 403

    # Con firma válida el guardia deja pasar; el archivo no existe → 404 (no 401).
    signed = sign_path("/api/multitracks/stems/999999/file")
    assert client.get(signed).status_code == 404
    assert client.get("/api/multitracks/stems/999999/file").status_code == 401


def test_pdf_link_is_stored_without_signature_even_if_absolute():
    from app.core.signed_urls import canonical_pdf_path, strip_pdf_signature

    signed = sign_path("/api/pdfs/pdfs/3/file")
    assert strip_pdf_signature(signed) == "/api/pdfs/pdfs/3/file"
    assert strip_pdf_signature(f"https://localhost:8443{signed}") == "/api/pdfs/pdfs/3/file"
    # Enlaces externos quedan como están.
    external = "https://example.com/pdfs/pdfs/3/file"
    assert canonical_pdf_path(external) is None
    assert strip_pdf_signature(external) == external
