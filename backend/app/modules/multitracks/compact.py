"""Libera espacio: deja solo el MP3 de ensayo de las multipistas subidas antes y borra sus WAV.

Uso (dentro del contenedor del backend):

    python -m app.modules.multitracks.compact --dry-run   # muestra qué haría, sin borrar nada
    python -m app.modules.multitracks.compact             # todas las canciones
    python -m app.modules.multitracks.compact --song 105  # una sola

Un WAV solo se borra si su MP3 existe y dura lo mismo (si falta, primero se convierte). Así nunca
queda una pista sin audio. Las cargas nuevas ya guardan solo el MP3: este comando es para las viejas.
"""

import argparse
from pathlib import Path

from fastapi import HTTPException

from app.modules.multitracks.router import (
    STORAGE_DIR,
    SessionLocal,
    StemModel,
    get_audio_duration_seconds,
    get_song_guide_master_path,
    get_song_mix_master_path,
    get_stream_path_from_master,
    get_wav_duration_seconds,
    is_spoken_stem,
    to_stream_mp3,
)

# Un MP3 puede durar unos milisegundos más que su WAV (relleno del codificador).
DURATION_TOLERANCE_SECONDS = 1.0


def mp3_matches(wav: Path, mp3: Path) -> bool:
    if not mp3.exists() or mp3.stat().st_size == 0:
        return False
    expected = get_wav_duration_seconds(wav)
    actual = get_audio_duration_seconds(mp3)
    return actual > 0 and (expected <= 0 or abs(actual - expected) <= DURATION_TOLERANCE_SECONDS)


def ensure_mp3(wav: Path, spoken: bool, dry_run: bool) -> Path | None:
    """El MP3 verificado de este WAV (convirtiéndolo si falta), o None si no se puede asegurar."""
    mp3 = get_stream_path_from_master(wav)
    if mp3_matches(wav, mp3):
        return mp3
    if dry_run:
        return mp3  # se convertiría al ejecutar sin --dry-run
    temporary = mp3.with_name(f"{mp3.stem}.tmp.mp3")
    try:
        to_stream_mp3(wav, temporary, spoken=spoken)
    except HTTPException as exc:
        print(f"  ! {wav.name}: no se pudo convertir ({exc.detail}); se conserva el WAV")
        temporary.unlink(missing_ok=True)
        return None
    temporary.replace(mp3)
    if not mp3_matches(wav, mp3):
        print(f"  ! {wav.name}: el MP3 no dura lo mismo que el WAV; se conserva el WAV")
        return None
    return mp3


def compact(song_id: int | None = None, dry_run: bool = False) -> tuple[int, int]:
    """Devuelve (WAV borrados, bytes liberados)."""
    removed = freed = 0

    def drop(wav: Path) -> None:
        nonlocal removed, freed
        size = wav.stat().st_size
        if not dry_run:
            wav.unlink()
        removed += 1
        freed += size
        action = "se borraría" if dry_run else "borrado"
        print(f"  {action} {wav.parent.name}/{wav.name}: {size / 1048576:.1f} MB")

    with SessionLocal() as db:
        query = db.query(StemModel).filter(StemModel.storage_path.like("%.wav"))
        if song_id is not None:
            query = query.filter(StemModel.song_id == song_id)
        stems = query.order_by(StemModel.song_id, StemModel.id).all()
        for item in stems:
            wav = Path(item.storage_path)
            if not wav.exists():
                mp3 = get_stream_path_from_master(wav)
                if mp3.exists() and not dry_run:  # el WAV ya no estaba: solo se corrige la ruta
                    item.storage_path, item.format, item.content_type = str(mp3), "mp3", "audio/mpeg"
                    db.commit()
                continue
            mp3 = ensure_mp3(wav, is_spoken_stem(item.stem_name), dry_run)
            if mp3 is None:
                continue
            if not dry_run:
                # Primero la pista pasa a usar el MP3; recién después se borra el WAV.
                item.storage_path, item.format, item.content_type = str(mp3), "mp3", "audio/mpeg"
                db.commit()
            drop(wav)

    # Guía y mezcla de cada canción con carpeta de multipistas (aunque sus pistas ya sean MP3).
    songs = (
        [song_id]
        if song_id is not None
        else sorted(
            int(folder.name.removeprefix("song_"))
            for folder in Path(STORAGE_DIR).glob("song_*")
            if folder.name.removeprefix("song_").isdigit()
        )
    )
    for current_song in songs:
        for wav, spoken in (
            (get_song_guide_master_path(current_song), True),
            (get_song_mix_master_path(current_song), False),
        ):
            if wav.exists() and ensure_mp3(wav, spoken, dry_run) is not None:
                drop(wav)
    return removed, freed


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--song", type=int, help="Solo esta canción (id)")
    parser.add_argument("--dry-run", action="store_true", help="Mostrar qué se borraría, sin borrar nada")
    args = parser.parse_args()
    removed, freed = compact(args.song, dry_run=args.dry_run)
    verb = "Se liberarían" if args.dry_run else "Liberados"
    print(f"{verb} {freed / 1048576:.0f} MB ({removed} WAV).")


if __name__ == "__main__":
    main()
