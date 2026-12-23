"""Vuelve a buscar las secciones (Intro, Verso, Coro...) en la pista guía de canciones ya subidas.

Uso (dentro del contenedor del backend):

    python -m app.modules.multitracks.reanalyze --song 105   # una canción
    python -m app.modules.multitracks.reanalyze              # todas las que tienen guía

Sirve para multipistas subidas cuando el servidor no tenía la detección instalada, o después de
cambiar de modelo. Reemplaza las secciones guardadas de cada canción.
"""

import argparse
import json
from pathlib import Path

from app.modules.multitracks.router import (
    STORAGE_DIR,
    get_song_guide_master_path,
    guide_analysis_available,
    playable_audio_path,
    run_priority_structure_analysis,
)


def songs_with_guide() -> list[int]:
    songs = []
    for folder in Path(STORAGE_DIR).glob("song_*"):
        try:
            song_id = int(folder.name.removeprefix("song_"))
        except ValueError:
            continue
        if playable_audio_path(get_song_guide_master_path(song_id)) is not None:
            songs.append(song_id)
    return sorted(songs)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--song", type=int, help="Solo esta canción (id)")
    args = parser.parse_args()

    if not guide_analysis_available():
        raise SystemExit(
            "La detección de secciones no está instalada: WITH_SECTION_ANALYSIS=true y reconstruir."
        )

    songs = [args.song] if args.song is not None else songs_with_guide()
    for song_id in songs:
        run_priority_structure_analysis(song_id, "guide_track.wav")
        status_path = Path(STORAGE_DIR) / f"song_{song_id}" / "analysis_status.json"
        status = json.loads(status_path.read_text(encoding="utf-8")) if status_path.exists() else {}
        print(f"Canción {song_id}: {status.get('status')} · {status.get('sections_found', 0)} secciones")


if __name__ == "__main__":
    main()
