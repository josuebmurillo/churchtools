import os
import shutil
import zipfile
from pathlib import Path, PurePosixPath

AUDIO_SUFFIXES = {".mp3", ".wav"}
# Topes de lo que puede salir de un ZIP: un archivo pequeño puede inflarse hasta llenar el disco.
MAX_UNZIPPED_BYTES = int(os.getenv("MULTITRACKS_MAX_UNZIPPED_MB", "6144")) * 1024 * 1024
MAX_AUDIO_FILES = 100


class ZipTooLargeError(ValueError):
    """El contenido del ZIP no cabe en los límites o en el disco."""


def extract_zip_archive(zip_path: Path, destination_dir: Path) -> None:
    """Extrae solo el audio del ZIP, después de revisar cuánto ocupa."""
    destination_dir.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(zip_path, "r") as zip_ref:
        members = [
            info
            for info in zip_ref.infolist()
            if not info.is_dir() and PurePosixPath(info.filename).suffix.lower() in AUDIO_SUFFIXES
        ]
        total = sum(info.file_size for info in members)
        if len(members) > MAX_AUDIO_FILES:
            raise ZipTooLargeError(f"El ZIP trae más de {MAX_AUDIO_FILES} pistas.")
        if total > MAX_UNZIPPED_BYTES:
            raise ZipTooLargeError(
                f"El ZIP ocupa {total // 1024**2} MB al abrirlo; "
                f"el máximo es {MAX_UNZIPPED_BYTES // 1024**2} MB."
            )
        if total > shutil.disk_usage(destination_dir).free * 0.9:
            raise ZipTooLargeError("No hay espacio suficiente en el servidor para abrir ese ZIP.")
        for info in members:
            zip_ref.extract(info, destination_dir)


def list_audio_files_in_directory(directory: Path) -> list[Path]:
    audio_files = [
        path for path in directory.rglob("*") if path.is_file() and path.suffix.lower() in AUDIO_SUFFIXES
    ]
    return sorted(audio_files, key=lambda item: item.name.lower())
