"""Reconvierte el audio de ensayo de las multipistas ya subidas a la calidad actual.

Uso (dentro del contenedor del backend):

    python -m app.modules.multitracks.reencode            # todas las canciones
    python -m app.modules.multitracks.reencode --song 105 # una sola

Lee el WAV original de cada pista (no se modifica) y reemplaza su ``.stream.mp3``. El MP3 nuevo se
escribe aparte y recién al final reemplaza al anterior, así un ensayo en curso no queda sin audio.
"""

import argparse
import logging
from pathlib import Path

from fastapi import HTTPException

from app.modules.multitracks.router import (
    SessionLocal,
    StemModel,
    get_song_guide_master_path,
    get_song_mix_master_path,
    get_stream_path_from_master,
    is_spoken_stem,
    to_stream_mp3,
)

logger = logging.getLogger(__name__)


def reencode_file(master: Path, spoken: bool) -> tuple[int, int] | None:
    """Devuelve (bytes antes, bytes después), o None si no había original."""
    if not master.exists():
        return None
    stream = get_stream_path_from_master(master)
    before = stream.stat().st_size if stream.exists() else 0
    temporary = stream.with_name(f"{stream.stem}.tmp.mp3")
    try:
        to_stream_mp3(master, temporary, spoken=spoken)
    except HTTPException as exc:
        logger.warning("No se pudo convertir %s: %s", master, exc.detail)
        temporary.unlink(missing_ok=True)
        return None
    temporary.replace(stream)
    return before, stream.stat().st_size


def reencode(song_id: int | None = None) -> tuple[int, int, int]:
    """Devuelve (archivos convertidos, bytes antes, bytes después)."""
    with SessionLocal() as db:
        query = db.query(StemModel)
        if song_id is not None:
            query = query.filter(StemModel.song_id == song_id)
        stems = [(Path(item.storage_path), item.stem_name, item.song_id) for item in query.all()]

    jobs: list[tuple[Path, bool]] = [(path, is_spoken_stem(name)) for path, name, _ in stems]
    for current_song in sorted({song for _, _, song in stems}):
        jobs.append((get_song_guide_master_path(current_song), True))
        jobs.append((get_song_mix_master_path(current_song), False))

    converted = total_before = total_after = 0
    for master, spoken in jobs:
        result = reencode_file(master, spoken)
        if result is None:
            continue
        before, after = result
        converted += 1
        total_before += before
        total_after += after
        print(f"{master.parent.name}/{master.name}: {before / 1048576:.1f} MB → {after / 1048576:.1f} MB")
    return converted, total_before, total_after


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--song", type=int, help="Solo esta canción (id)")
    args = parser.parse_args()
    converted, before, after = reencode(args.song)
    print(f"Listo: {converted} archivos, {before / 1048576:.1f} MB → {after / 1048576:.1f} MB")


if __name__ == "__main__":
    main()
