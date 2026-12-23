"""Subida de multipistas: las pistas quedan listas aunque no esté instalado el análisis de secciones."""

import io
import shutil
import zipfile
from pathlib import Path

import pytest
from helpers import user_headers

from app.modules.multitracks import router as multitracks


@pytest.fixture
def no_ffmpeg(monkeypatch):
    """En CI no hay ffmpeg: las conversiones copian el archivo tal cual."""

    def copy(source: Path, target: Path, *args, **kwargs):
        Path(target).parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(source, target)
        return Path(target)

    monkeypatch.setattr(multitracks, "to_master_wav", copy)
    monkeypatch.setattr(multitracks, "to_stream_mp3", copy)
    monkeypatch.setattr(multitracks, "extract_guide_master_wav", copy)
    monkeypatch.setattr(multitracks, "run_post_upload_tasks", lambda song_id: None)


def _zip(*names: str) -> bytes:
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        for name in names:
            archive.writestr(name, b"RIFF0000WAVEfmt ")
    return buffer.getvalue()


def _song(client, headers) -> int:
    response = client.post("/api/music/songs", json={"name": f"Ensayo {id(headers)}"}, headers=headers)
    assert response.status_code == 200, response.text
    return response.json()["id"]


def _upload(client, headers, song_id: int, *names: str):
    return client.post(
        "/api/multitracks/upload",
        data={"song_id": str(song_id)},
        files={"archive": ("pistas.zip", _zip(*names), "application/zip")},
        headers=headers,
    )


def test_upload_without_analysis_package_leaves_stems_ready(client, no_ffmpeg, monkeypatch):
    headers = user_headers(client, "multipista", "music:canciones")
    song_id = _song(client, headers)
    monkeypatch.setattr(multitracks, "guide_analysis_available", lambda: False)

    def must_not_run(*args, **kwargs):
        raise AssertionError("sin whisper no se intenta el análisis")

    monkeypatch.setattr(multitracks, "run_priority_structure_analysis", must_not_run)

    response = _upload(client, headers, song_id, "Guide.wav", "Bass.wav", "Keys 1.wav")
    assert response.status_code == 200, response.text
    assert response.json()["total_stems"] == 2  # la guía no cuenta como pista

    stems = client.get(f"/api/multitracks/songs/{song_id}/stems", headers=headers).json()
    assert sorted(stem["filename"] for stem in stems) == ["Bass.wav", "Keys 1.wav"]

    status = client.get(f"/api/multitracks/songs/{song_id}/analysis-status", headers=headers).json()
    assert status["status"] == "unavailable"


def test_upload_runs_analysis_after_responding(client, no_ffmpeg, monkeypatch):
    headers = user_headers(client, "multipista2", "music:canciones")
    song_id = _song(client, headers)
    monkeypatch.setattr(multitracks, "guide_analysis_available", lambda: True)
    calls: list[tuple[int, str]] = []
    monkeypatch.setattr(
        multitracks, "run_priority_structure_analysis", lambda song, guide: calls.append((song, guide))
    )

    response = _upload(client, headers, song_id, "Guide.wav", "Bass.wav")
    assert response.status_code == 200, response.text
    assert calls == [(song_id, "Guide.wav")]


@pytest.mark.parametrize(
    ("filename", "expected"),
    [
        ("Bass.wav", "Bajo"),
        ("Synth Bass.wav", "Bajo synth"),
        ("Eg 1.wav", "Guitarra eléctrica 1"),
        ("AG.wav", "Guitarra acústica"),
        ("Electric Piano.wav", "Piano eléctrico"),
        ("Keys 2.wav", "Teclado 2"),
        ("Teclado_1.wav", "Teclado 1"),
        ("Drums (Live).wav", "Batería"),
        ("Batería.wav", "Batería"),
        ("Click.wav", "Click"),
        ("BGV.wav", "Voces"),
        ("Loop.wav", "Loop"),
        ("Pegar aqui.wav", "Pegar Aqui"),
    ],
)
def test_nombres_de_pista_en_espanol(filename, expected):
    from app.modules.multitracks.router import normalize_stem_name

    assert normalize_stem_name(filename) == expected
