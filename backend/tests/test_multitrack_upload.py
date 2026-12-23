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
    assert response.status_code == 202, response.text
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
    assert response.status_code == 202, response.text
    assert calls == [(song_id, "Guide.wav")]


def _status(client, headers, song_id: int) -> dict:
    response = client.get(f"/api/multitracks/songs/{song_id}/upload-status", headers=headers)
    assert response.status_code == 200, response.text
    return response.json()


def _stem_files(client, headers, song_id: int) -> list[str]:
    stems = client.get(f"/api/multitracks/songs/{song_id}/stems", headers=headers).json()
    return sorted(stem["filename"] for stem in stems)


def test_upload_reports_progress_until_done(client, no_ffmpeg, monkeypatch):
    headers = user_headers(client, "multipista3", "music:canciones")
    song_id = _song(client, headers)
    monkeypatch.setattr(multitracks, "guide_analysis_available", lambda: False)
    seen: list[tuple[str, int, int]] = []
    original = multitracks.write_upload_status

    def spy(song, status, **fields):
        seen.append((status, fields.get("done", 0), fields.get("total", 0)))
        return original(song, status, **fields)

    monkeypatch.setattr(multitracks, "write_upload_status", spy)

    assert _status(client, headers, song_id)["status"] == "idle"
    response = _upload(client, headers, song_id, "Guide.wav", "Bass.wav", "Keys 1.wav", "Click.wav")
    assert response.status_code == 202, response.text
    body = response.json()
    assert body["total_stems"] == 3 and body["has_guide"] is True
    assert body["status"]["status"] == "queued" and body["status"]["total"] == 4

    statuses = [status for status, _, _ in seen]
    assert statuses[0] == "queued" and statuses[-1] == "done"
    assert {"extracting", "converting", "finishing"} <= set(statuses)
    converting = sorted(done for status, done, _ in seen if status == "converting")
    assert converting == [0, 1, 2, 3, 4]  # una vez por pista y la guía, sin saltos

    final = _status(client, headers, song_id)
    assert final["status"] == "done" and final["total_stems"] == 3
    assert _stem_files(client, headers, song_id) == ["Bass.wav", "Click.wav", "Keys 1.wav"]
    assert not any(multitracks.get_upload_staging_root().glob(f"song_{song_id}_*"))  # sin restos


def test_zip_without_stems_is_rejected_and_keeps_previous_tracks(client, no_ffmpeg, monkeypatch):
    headers = user_headers(client, "multipista4", "music:canciones")
    song_id = _song(client, headers)
    monkeypatch.setattr(multitracks, "guide_analysis_available", lambda: False)
    assert _upload(client, headers, song_id, "Bass.wav").status_code == 202

    only_guide = _upload(client, headers, song_id, "Guide.wav")
    assert only_guide.status_code == 400
    assert "guía" in only_guide.json()["detail"]

    not_audio = _upload(client, headers, song_id, "notas.txt")
    assert not_audio.status_code == 400

    broken = client.post(
        "/api/multitracks/upload",
        data={"song_id": str(song_id)},
        files={"archive": ("pistas.zip", b"esto no es un zip", "application/zip")},
        headers=headers,
    )
    assert broken.status_code == 400
    assert _stem_files(client, headers, song_id) == ["Bass.wav"]


def test_failed_conversion_keeps_previous_tracks(client, no_ffmpeg, monkeypatch):
    headers = user_headers(client, "multipista5", "music:canciones")
    song_id = _song(client, headers)
    monkeypatch.setattr(multitracks, "guide_analysis_available", lambda: False)
    assert _upload(client, headers, song_id, "Bass.wav").status_code == 202
    song_dir = multitracks.get_song_dir(song_id)
    files_before = sorted(path.name for path in song_dir.glob("*.wav"))

    def broken(source, target, *args, **kwargs):
        if "Drums" in Path(source).name:
            raise multitracks.HTTPException(status_code=500, detail="No se pudo convertir stem a WAV master")
        Path(target).parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(source, target)

    monkeypatch.setattr(multitracks, "to_master_wav", broken)
    response = _upload(client, headers, song_id, "Keys.wav", "Drums.wav", "Pad.wav")
    assert response.status_code == 202  # el problema aparece al convertir, después de responder

    status = _status(client, headers, song_id)
    assert status["status"] == "failed"
    assert "convertir" in status["detail"]
    assert _stem_files(client, headers, song_id) == ["Bass.wav"]
    assert sorted(path.name for path in song_dir.glob("*.wav")) == files_before  # sin archivos sueltos


def test_second_upload_while_processing_is_rejected(client, no_ffmpeg, monkeypatch):
    headers = user_headers(client, "multipista6", "music:canciones")
    song_id = _song(client, headers)
    multitracks.write_upload_status(song_id, "converting", done=1, total=5)
    response = _upload(client, headers, song_id, "Bass.wav")
    assert response.status_code == 409


def test_interrupted_upload_is_reported_as_failed(client, no_ffmpeg, monkeypatch):
    headers = user_headers(client, "multipista7", "music:canciones")
    song_id = _song(client, headers)
    multitracks.write_upload_status(song_id, "converting", done=1, total=5)
    monkeypatch.setattr(multitracks, "UPLOAD_STALE_SECONDS", -1)
    status = _status(client, headers, song_id)
    assert status["status"] == "failed" and "interrumpió" in status["detail"]
    assert _upload(client, headers, song_id, "Bass.wav").status_code == 202  # se puede volver a subir


def test_upload_status_requires_session(client):
    assert client.get("/api/multitracks/songs/1/upload-status").status_code == 401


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


@pytest.mark.parametrize(
    ("stem_name", "spoken"),
    [
        ("Click", True),
        ("Cues", True),
        ("Guía", True),
        ("Bajo", False),
        ("Piano eléctrico", False),
        ("", False),
    ],
)
def test_click_cues_y_guia_se_convierten_livianos(stem_name, spoken):
    from app.modules.multitracks.router import is_spoken_stem

    assert is_spoken_stem(stem_name) is spoken


def test_reencode_replaces_stream_and_keeps_master(tmp_path, monkeypatch):
    from app.modules.multitracks import reencode
    from app.modules.multitracks.router import SessionLocal as StemSession
    from app.modules.multitracks.router import StemModel

    master = tmp_path / "abc.wav"
    master.write_bytes(b"RIFF-original")
    (tmp_path / "abc.stream.mp3").write_bytes(b"x" * 1000)
    with StemSession() as db:
        db.add(
            StemModel(
                song_id=4242,
                stem_name="Click",
                filename="Click.wav",
                format="wav",
                content_type="audio/wav",
                storage_path=str(master),
            )
        )
        db.commit()

    calls = []

    def fake_mp3(source, target, *, spoken=False):
        calls.append((source.name, spoken))
        target.write_bytes(b"y" * 300)

    monkeypatch.setattr(reencode, "to_stream_mp3", fake_mp3)
    monkeypatch.setattr(reencode, "get_song_guide_master_path", lambda song: tmp_path / "no-guide.wav")
    monkeypatch.setattr(reencode, "get_song_mix_master_path", lambda song: tmp_path / "no-mix.wav")

    converted, before, after = reencode.reencode(4242)

    assert (converted, before, after) == (1, 1000, 300)
    assert calls == [("abc.wav", True)]  # el click se convierte liviano
    assert master.read_bytes() == b"RIFF-original"
    assert (tmp_path / "abc.stream.mp3").read_bytes() == b"y" * 300
    assert not list(tmp_path.glob("*.tmp.mp3"))
