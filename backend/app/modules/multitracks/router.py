import json
import logging
import os
import re
import shutil
import subprocess
import tempfile
import threading
import unicodedata
import uuid
import wave
import zipfile
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from pathlib import Path

from fastapi import APIRouter, BackgroundTasks, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse, Response, StreamingResponse
from pydantic import BaseModel, ConfigDict
from sqlalchemy import Column, DateTime, Integer, String, Text
from sqlalchemy.orm import declarative_base

from app.core.db import SessionLocal, engine
from app.core.signed_urls import sign_path

from .guide_analyzer import analyze_guide_audio
from .guide_detector import detect_guide_audio_file, filter_stem_audio_files
from .structure_exporter import export_structure_json
from .whisper_transcriber import transcription_available
from .zip_handler import ZipTooLargeError, extract_zip_archive, list_audio_files_in_directory

router = APIRouter()

STORAGE_DIR = os.getenv("MULTITRACKS_STORAGE_DIR", "/data/multitracks")
FFMPEG_BIN = os.getenv("MULTITRACKS_FFMPEG_BIN", "ffmpeg")
FFPROBE_BIN = os.getenv("MULTITRACKS_FFPROBE_BIN", "ffprobe")
WAVEFORM_BINS_DEFAULT = int(os.getenv("MULTITRACKS_WAVEFORM_BINS", "180"))
# "base" reconoce bien las indicaciones habladas de la guía ("Verso", "Coro"...); "tiny" se equivoca más.
WHISPER_MODEL_NAME = os.getenv("MULTITRACKS_WHISPER_MODEL", "base")
STRUCTURE_RETRY_ATTEMPTS = int(os.getenv("MULTITRACKS_STRUCTURE_RETRY_ATTEMPTS", "4"))
STRUCTURE_RETRY_SLEEP_SECONDS = float(os.getenv("MULTITRACKS_STRUCTURE_RETRY_SLEEP_SECONDS", "4"))
ANALYSIS_PASS_1_SECONDS = int(os.getenv("MULTITRACKS_ANALYSIS_PASS_1_SECONDS", "180"))
ANALYSIS_PASS_2_SECONDS = int(os.getenv("MULTITRACKS_ANALYSIS_PASS_2_SECONDS", "360"))
STRUCTURE_FILENAME = "structure.json"
ANALYSIS_STATUS_FILENAME = "analysis_status.json"
GUIDE_MASTER_FILENAME = "guide_track.wav"
MIX_MASTER_FILENAME = "song_mix.wav"

Base = declarative_base()
logger = logging.getLogger(__name__)


class StemModel(Base):
    __tablename__ = "multitrack_stems"

    id = Column(Integer, primary_key=True, index=True)
    song_id = Column(Integer, index=True, nullable=False)
    stem_name = Column(String, nullable=False)
    filename = Column(String, nullable=False)
    format = Column(String, nullable=False)
    content_type = Column(String, nullable=True)
    storage_path = Column(String, nullable=False)
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow)


class WaveformModel(Base):
    __tablename__ = "multitrack_waveforms"

    id = Column(Integer, primary_key=True, index=True)
    song_id = Column(Integer, index=True, nullable=False, unique=True)
    bins_json = Column(Text, nullable=False)
    bins_count = Column(Integer, nullable=False)
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow)
    updated_at = Column(DateTime, nullable=False, default=datetime.utcnow)


def init_db():
    os.makedirs(STORAGE_DIR, exist_ok=True)
    Base.metadata.create_all(bind=engine)


class StemPublic(BaseModel):
    id: int
    song_id: int
    stem_name: str
    filename: str
    format: str
    content_type: str | None = None
    url: str
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class WaveformPublic(BaseModel):
    song_id: int
    bins: list[float]
    bins_count: int
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


class StructureEntryPublic(BaseModel):
    time: str
    section: str


class SongStructurePublic(BaseModel):
    song: str
    structure: list[StructureEntryPublic]


class MultitrackUploadResponse(BaseModel):
    song_id: int
    total_stems: int
    stems: list[StemPublic]
    waveform: WaveformPublic | None = None


class GuideAudioPublic(BaseModel):
    song_id: int
    filename: str
    content_type: str
    url: str


class MixAudioPublic(BaseModel):
    song_id: int
    filename: str
    content_type: str
    url: str


class GuideAnalysisStatusPublic(BaseModel):
    song_id: int
    status: str
    sections_found: int
    attempts: int
    updated_at: str
    detail: str | None = None


# Firmadas: <audio>, WaveSurfer y el motor de ensayo cargan el audio por URL, sin encabezado Authorization.
def build_stem_url(stem_id: int) -> str:
    return sign_path(f"/api/multitracks/stems/{stem_id}/file")


def build_guide_url(song_id: int) -> str:
    return sign_path(f"/api/multitracks/songs/{song_id}/guide/file")


def build_mix_url(song_id: int) -> str:
    return sign_path(f"/api/multitracks/songs/{song_id}/mix/file")


# Nombres en español para las pistas más comunes. Va de lo más específico a lo más general
# ("synth bass" antes que "bass") y se compara por palabras completas ("eg" no calza en "pegar").
STEM_NAME_PATTERNS: list[tuple[str, str]] = [
    (r"synth bass|bajo synth", "Bajo synth"),
    (r"bass|bajo", "Bajo"),
    (r"electric guitar|guitarra electrica|eg|egtr", "Guitarra eléctrica"),
    (r"acoustic guitar|guitarra acustica|ag|agtr", "Guitarra acústica"),
    (r"guitar|guitarra|gtr", "Guitarra"),
    (r"electric piano|piano electrico|ep|rhodes|wurli", "Piano eléctrico"),
    (r"piano", "Piano"),
    (r"keys|keyboard|keyboards|teclado|teclados", "Teclado"),
    (r"pads?|pad synth", "Pad"),
    (r"synth|synths|sintetizador", "Sintetizador"),
    (r"strings|cuerdas", "Cuerdas"),
    (r"drums|drum|bateria", "Batería"),
    (r"percussion|perc|percusion", "Percusión"),
    (r"click|metronome|metronomo", "Click"),
    (r"cues?", "Cues"),
    (r"bgv|bgvs|vox|vocals|voces|coros", "Voces"),
    (r"loops?", "Loop"),
]


def normalize_stem_name(filename: str) -> str:
    base_name = Path(filename).stem
    clean = re.sub(r"[_\-.]+", " ", base_name).strip()
    plain = "".join(
        char for char in unicodedata.normalize("NFKD", clean.lower()) if not unicodedata.combining(char)
    )
    words = re.sub(r"\(.*?\)", " ", plain)  # "Drums (Live)" → "drums"

    for pattern, label in STEM_NAME_PATTERNS:
        if re.search(rf"\b(?:{pattern})\b", words):
            suffix_match = re.search(r"(\d+)\s*$", words.strip())
            if suffix_match:
                return f"{label} {suffix_match.group(1)}"
            return label

    return clean.title() if clean else "Pista"


def run_ffmpeg_command(args: list[str], detail: str) -> None:
    command = [FFMPEG_BIN, *args]
    try:
        completed = subprocess.run(
            command,
            check=True,
            capture_output=True,
            text=True,
        )
        if completed.returncode != 0:
            raise HTTPException(status_code=500, detail=detail)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=500, detail="ffmpeg no está instalado en el contenedor") from exc
    except subprocess.CalledProcessError as exc:
        raise HTTPException(
            status_code=400,
            detail=f"{detail}: {exc.stderr.strip() or 'error de ffmpeg'}",
        ) from exc


def to_master_wav(source_path: Path, target_path: Path) -> None:
    run_ffmpeg_command(
        [
            "-y",
            "-i",
            str(source_path),
            "-ar",
            "48000",
            "-ac",
            "2",
            "-c:a",
            "pcm_s16le",
            str(target_path),
        ],
        "No se pudo convertir stem a WAV master",
    )


# Calidad del audio que se descarga para ensayar (el WAV original no se toca).
# Instrumentos: estéreo a 160 kbps, la mitad que antes (320) y sin diferencia audible en un ensayo.
# Click, cues y guía solo llevan golpes o voz hablada: mono a 96 kbps.
STREAM_BITRATE_MUSIC = os.getenv("MULTITRACK_STREAM_BITRATE", "160k")
STREAM_BITRATE_SPOKEN = os.getenv("MULTITRACK_STREAM_BITRATE_SPOKEN", "96k")
SPOKEN_STEM_NAMES = {"click", "cues", "guía", "guia"}


def is_spoken_stem(stem_name: str | None) -> bool:
    first_word = (stem_name or "").strip().lower().split(" ")[0] if stem_name else ""
    return first_word in SPOKEN_STEM_NAMES


def to_stream_mp3(source_wav_path: Path, target_mp3_path: Path, *, spoken: bool = False) -> None:
    run_ffmpeg_command(
        [
            "-y",
            "-i",
            str(source_wav_path),
            "-ar",
            "44100",
            "-ac",
            "1" if spoken else "2",
            "-c:a",
            "libmp3lame",
            "-b:a",
            STREAM_BITRATE_SPOKEN if spoken else STREAM_BITRATE_MUSIC,
            str(target_mp3_path),
        ],
        "No se pudo generar MP3 de streaming",
    )


def to_preview_wav(source_wav_path: Path, target_preview_path: Path, max_seconds: int) -> None:
    limited_seconds = max(20, int(max_seconds))
    run_ffmpeg_command(
        [
            "-y",
            "-i",
            str(source_wav_path),
            "-t",
            str(limited_seconds),
            "-ar",
            "16000",
            "-ac",
            "1",
            "-c:a",
            "pcm_s16le",
            str(target_preview_path),
        ],
        "No se pudo generar preview del audio guía",
    )


def get_audio_duration_seconds(path: Path) -> float:
    if path.suffix.lower() != ".wav":
        try:
            result = subprocess.run(
                [FFPROBE_BIN, "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(path)],
                check=True,
                capture_output=True,
                text=True,
            )
            return float(result.stdout.strip() or 0)
        except (OSError, subprocess.CalledProcessError, ValueError):
            return 0.0
    return get_wav_duration_seconds(path)


def get_wav_duration_seconds(wav_path: Path) -> float:
    try:
        with wave.open(str(wav_path), "rb") as wav_file:
            frame_rate = wav_file.getframerate()
            frame_count = wav_file.getnframes()
            if frame_rate <= 0:
                return 0.0
            return float(frame_count) / float(frame_rate)
    except Exception:
        return 0.0


def get_stream_path_from_master(master_path: Path) -> Path:
    return master_path.with_name(f"{master_path.stem}.stream.mp3")


def get_song_dir(song_id: int) -> Path:
    return Path(STORAGE_DIR) / f"song_{song_id}"


def get_song_guide_master_path(song_id: int) -> Path:
    return get_song_dir(song_id) / GUIDE_MASTER_FILENAME


def get_song_mix_master_path(song_id: int) -> Path:
    return get_song_dir(song_id) / MIX_MASTER_FILENAME


def get_song_analysis_status_path(song_id: int) -> Path:
    return get_song_dir(song_id) / ANALYSIS_STATUS_FILENAME


def write_analysis_status(
    song_id: int,
    *,
    status: str,
    sections_found: int = 0,
    attempts: int = 0,
    detail: str | None = None,
) -> None:
    status_path = get_song_analysis_status_path(song_id)
    status_path.parent.mkdir(parents=True, exist_ok=True)
    payload = {
        "song_id": song_id,
        "status": status,
        "sections_found": max(0, int(sections_found)),
        "attempts": max(0, int(attempts)),
        "updated_at": datetime.utcnow().isoformat(),
        "detail": detail,
    }
    status_path.write_text(json.dumps(payload, ensure_ascii=True), encoding="utf-8")


def load_analysis_status(song_id: int) -> GuideAnalysisStatusPublic:
    status_path = get_song_analysis_status_path(song_id)
    if not status_path.exists():
        raise HTTPException(status_code=404, detail="No hay estado de análisis para esta canción")

    try:
        payload = json.loads(status_path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        raise HTTPException(status_code=500, detail="El archivo analysis_status.json es inválido") from exc

    return GuideAnalysisStatusPublic(
        song_id=int(payload.get("song_id") or song_id),
        status=str(payload.get("status") or "unknown"),
        sections_found=int(payload.get("sections_found") or 0),
        attempts=int(payload.get("attempts") or 0),
        updated_at=str(payload.get("updated_at") or ""),
        detail=(str(payload.get("detail")) if payload.get("detail") is not None else None),
    )


def playable_audio_path(path: Path) -> Path | None:
    """El MP3 de ensayo de un archivo guardado. Las cargas nuevas guardan solo el MP3; las anteriores
    pueden tener además el WAV original (y si les falta el MP3, se entrega ese WAV)."""
    if path.suffix.lower() == ".mp3":
        return path if path.exists() else None
    stream = get_stream_path_from_master(path)
    if stream.exists():
        return stream
    return path if path.exists() else None


def audio_media_type(path: Path) -> str:
    return "audio/mpeg" if path.suffix.lower() == ".mp3" else "audio/wav"


def get_song_guide_selected_path(song_id: int) -> tuple[Path, str, str] | None:
    selected = playable_audio_path(get_song_guide_master_path(song_id))
    if selected is None:
        return None
    return (
        selected,
        audio_media_type(selected),
        f"guide_track{'.mp3' if selected.suffix == '.mp3' else '.wav'}",
    )


def get_song_mix_selected_path(song_id: int) -> tuple[Path, str, str] | None:
    selected = playable_audio_path(get_song_mix_master_path(song_id))
    if selected is None:
        return None
    return selected, audio_media_type(selected), f"song_mix{'.mp3' if selected.suffix == '.mp3' else '.wav'}"


def get_song_stem_master_paths(song_id: int) -> list[Path]:
    """Audio de cada pista (MP3, o WAV en cargas anteriores) para la forma de onda y la mezcla."""
    with SessionLocal() as db:
        items = db.query(StemModel).filter(StemModel.song_id == song_id).order_by(StemModel.id.asc()).all()
    paths = [playable_audio_path(Path(item.storage_path)) for item in items]
    return [path for path in paths if path is not None]


def build_mixdown_wav(stem_paths: list[Path], output_path: Path) -> None:
    if not stem_paths:
        raise HTTPException(status_code=404, detail="No hay stems para generar waveform")

    args: list[str] = ["-y"]
    for path in stem_paths:
        args.extend(["-i", str(path)])

    args.extend(
        [
            "-filter_complex",
            f"amix=inputs={len(stem_paths)}:duration=longest:dropout_transition=0,aresample=12000,aformat=sample_fmts=s16:channel_layouts=mono",
            "-c:a",
            "pcm_s16le",
            str(output_path),
        ]
    )
    run_ffmpeg_command(args, "No se pudo generar mix para waveform")


def compute_waveform_bins_from_wav(wav_path: Path, bins_count: int) -> list[float]:
    safe_bins = max(24, min(1024, bins_count))
    with wave.open(str(wav_path), "rb") as wav_file:
        if wav_file.getsampwidth() != 2:
            raise HTTPException(status_code=500, detail="Formato WAV no soportado para waveform")

        frame_count = wav_file.getnframes()
        raw = wav_file.readframes(frame_count)
        if not raw:
            return [0.1] * safe_bins

    sample_count = len(raw) // 2
    if sample_count == 0:
        return [0.1] * safe_bins

    bucket_peaks: list[int] = []
    bucket_size = max(1, sample_count // safe_bins)

    for bucket in range(safe_bins):
        start_sample = bucket * bucket_size
        end_sample = min(sample_count, start_sample + bucket_size)
        if start_sample >= end_sample:
            bucket_peaks.append(0)
            continue

        sample_stride = max(1, (end_sample - start_sample) // 400)
        peak = 0
        for sample_index in range(start_sample, end_sample, sample_stride):
            offset = sample_index * 2
            value = int.from_bytes(raw[offset : offset + 2], byteorder="little", signed=True)
            absolute = abs(value)
            if absolute > peak:
                peak = absolute
        bucket_peaks.append(peak)

    max_peak = max(bucket_peaks) if bucket_peaks else 0
    if max_peak <= 0:
        return [0.1] * safe_bins

    sorted_peaks = sorted(bucket_peaks)
    percentile_index = int((len(sorted_peaks) - 1) * 0.95)
    percentile_peak = sorted_peaks[percentile_index]
    reference_peak = max(percentile_peak, int(max_peak * 0.35), 1)

    amplitudes: list[float] = []
    for peak in bucket_peaks:
        normalized = min(1.0, peak / reference_peak)
        emphasized = normalized**0.75
        amplitudes.append(0.08 + emphasized * 0.92)

    return amplitudes


def waveform_to_public(item: WaveformModel) -> WaveformPublic:
    try:
        bins_raw = json.loads(item.bins_json)
    except json.JSONDecodeError:
        bins_raw = []

    bins = [float(value) for value in bins_raw if isinstance(value, int | float)]
    return WaveformPublic(
        song_id=item.song_id,
        bins=bins,
        bins_count=item.bins_count,
        created_at=item.created_at,
        updated_at=item.updated_at,
    )


def load_song_structure(song_id: int) -> SongStructurePublic:
    structure_path = Path(STORAGE_DIR) / f"song_{song_id}" / STRUCTURE_FILENAME
    if not structure_path.exists():
        raise HTTPException(status_code=404, detail="No hay estructura disponible para esta canción")

    try:
        payload = json.loads(structure_path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        raise HTTPException(status_code=500, detail="El archivo structure.json es inválido") from exc

    song = str(payload.get("song") or "")
    raw_structure = payload.get("structure")
    if not isinstance(raw_structure, list):
        raw_structure = []

    structure: list[StructureEntryPublic] = []
    for item in raw_structure:
        if not isinstance(item, dict):
            continue
        time_value = item.get("time")
        section_value = item.get("section")
        if not isinstance(time_value, str) or not isinstance(section_value, str):
            continue
        structure.append(StructureEntryPublic(time=time_value, section=section_value))

    return SongStructurePublic(song=song, structure=structure)


def generate_and_store_song_waveform(song_id: int, bins_count: int = WAVEFORM_BINS_DEFAULT) -> WaveformPublic:
    stem_paths = get_song_stem_master_paths(song_id)
    if not stem_paths:
        raise HTTPException(status_code=404, detail="No hay stems para generar waveform")

    with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as temp_mix:
        temp_mix_path = Path(temp_mix.name)

    try:
        build_mixdown_wav(stem_paths, temp_mix_path)
        bins = compute_waveform_bins_from_wav(temp_mix_path, bins_count)
    finally:
        if temp_mix_path.exists():
            temp_mix_path.unlink()

    now = datetime.utcnow()
    with SessionLocal() as db:
        existing = db.query(WaveformModel).filter(WaveformModel.song_id == song_id).first()
        payload = json.dumps(bins, separators=(",", ":"))

        if existing:
            existing.bins_json = payload
            existing.bins_count = len(bins)
            existing.updated_at = now
            db.add(existing)
            db.commit()
            db.refresh(existing)
            return waveform_to_public(existing)

        created = WaveformModel(
            song_id=song_id,
            bins_json=payload,
            bins_count=len(bins),
            created_at=now,
            updated_at=now,
        )
        db.add(created)
        db.commit()
        db.refresh(created)
        return waveform_to_public(created)


def generate_and_store_song_mix(song_id: int) -> None:
    stem_paths = get_song_stem_master_paths(song_id)
    if not stem_paths:
        raise HTTPException(status_code=404, detail="No hay stems para generar mix")

    mix_master = get_song_mix_master_path(song_id)
    mix_stream = get_stream_path_from_master(mix_master)
    mix_master.parent.mkdir(parents=True, exist_ok=True)

    build_mixdown_wav(stem_paths, mix_master)
    try:
        to_stream_mp3(mix_master, mix_stream)
    except HTTPException:
        if mix_stream.exists():
            mix_stream.unlink()
        return  # sin MP3 se conserva el WAV para poder escucharla igual
    mix_master.unlink(missing_ok=True)  # con el MP3 listo, el WAV ya no hace falta


def guide_analysis_available() -> bool:
    """La detección de secciones necesita un motor de transcripción (requirements-ml.txt)."""
    return transcription_available()


def run_priority_structure_analysis(song_id: int, guide_filename: str) -> None:
    guide_master = playable_audio_path(get_song_guide_master_path(song_id))
    if guide_master is None:
        write_analysis_status(
            song_id,
            status="failed",
            sections_found=0,
            attempts=0,
            detail="No hay audio guía para analizar",
        )
        return

    best_structure: list[dict[str, str]] = []
    guide_duration_seconds = get_audio_duration_seconds(guide_master)
    dynamic_pass_2_seconds = max(ANALYSIS_PASS_2_SECONDS, int(guide_duration_seconds) + 2)
    pass_specs = [
        (WHISPER_MODEL_NAME, ANALYSIS_PASS_1_SECONDS),
        (WHISPER_MODEL_NAME, dynamic_pass_2_seconds),
    ]
    write_analysis_status(
        song_id, status="running", sections_found=0, attempts=0, detail="Iniciando analisis"
    )

    for attempt, (model_name, max_seconds) in enumerate(pass_specs, start=1):
        try:
            with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as temp_preview:
                preview_path = Path(temp_preview.name)

            try:
                to_preview_wav(guide_master, preview_path, max_seconds)
                structure = analyze_guide_audio(preview_path, model_name=model_name, song_id=song_id)
            finally:
                if preview_path.exists():
                    preview_path.unlink()

            if len(structure) > len(best_structure):
                best_structure = structure
                export_structure_json(
                    song_filename=guide_filename,
                    structure=best_structure,
                    output_path=get_song_dir(song_id) / STRUCTURE_FILENAME,
                )
            write_analysis_status(
                song_id,
                status="running",
                sections_found=len(best_structure),
                attempts=attempt,
                detail=f"Intento {attempt}/2 ({max_seconds}s)",
            )
        except Exception as exc:
            logger.warning(
                "No se pudo analizar audio guía para song_id=%s (attempt=%s/2): %s",
                song_id,
                attempt,
                exc,
            )
            write_analysis_status(
                song_id,
                status="running",
                sections_found=len(best_structure),
                attempts=attempt,
                detail=f"Intento {attempt}/2 fallo",
            )

    final_status = "done" if best_structure else "failed"
    final_detail = (
        "Analisis finalizado (2 pasadas)" if best_structure else "No se detectaron secciones en 2 pasadas"
    )
    write_analysis_status(
        song_id,
        status=final_status,
        sections_found=len(best_structure),
        attempts=2,
        detail=final_detail,
    )


def run_post_upload_tasks(song_id: int) -> None:
    try:
        generate_and_store_song_waveform(song_id, WAVEFORM_BINS_DEFAULT)
    except Exception as exc:
        logger.warning("No se pudo generar waveform en background para song_id=%s: %s", song_id, exc)

    try:
        generate_and_store_song_mix(song_id)
    except Exception as exc:
        logger.warning("No se pudo generar mix en background para song_id=%s: %s", song_id, exc)


def iter_file_range(path: Path, start: int, end: int, chunk_size: int = 1024 * 1024):
    with open(path, "rb") as handle:
        handle.seek(start)
        remaining = end - start + 1
        while remaining > 0:
            read_size = min(chunk_size, remaining)
            data = handle.read(read_size)
            if not data:
                break
            remaining -= len(data)
            yield data


def parse_range_header(range_header: str, file_size: int) -> tuple[int, int] | None:
    match = re.match(r"bytes=(\d*)-(\d*)", range_header.strip())
    if not match:
        return None

    start_raw, end_raw = match.groups()
    if start_raw == "" and end_raw == "":
        return None

    if start_raw == "":
        suffix_length = int(end_raw)
        if suffix_length <= 0:
            return None
        start = max(0, file_size - suffix_length)
        end = file_size - 1
        return start, end

    start = int(start_raw)
    end = int(end_raw) if end_raw else file_size - 1
    if start >= file_size:
        return None
    end = min(end, file_size - 1)
    if end < start:
        return None
    return start, end


# El navegador puede guardar el audio de ensayo: al volver a abrir la canción no lo descarga de nuevo.
# Es privado (solo ese navegador) y el ETag cambia si la pista se reemplaza o se reconvierte.
AUDIO_CACHE_SECONDS = int(os.getenv("MULTITRACK_AUDIO_CACHE_SECONDS", str(6 * 60 * 60)))


def audio_file_response(path: Path, media_type: str, filename: str, request: Request):
    stat = path.stat()
    file_size = stat.st_size
    etag = f'"{stat.st_mtime_ns:x}-{file_size:x}"'
    base_headers = {
        "Accept-Ranges": "bytes",
        "Content-Disposition": f'inline; filename="{filename}"',
        "Cache-Control": f"private, max-age={AUDIO_CACHE_SECONDS}",
        "ETag": etag,
    }

    if_none_match = request.headers.get("if-none-match")
    if if_none_match and etag in [tag.strip() for tag in if_none_match.split(",")]:
        return Response(status_code=304, headers=base_headers)

    range_header = request.headers.get("range")
    if range_header:
        parsed_range = parse_range_header(range_header, file_size)
        if not parsed_range:
            raise HTTPException(status_code=416, detail="Rango de bytes no válido.")

        start, end = parsed_range
        headers = {
            **base_headers,
            "Content-Range": f"bytes {start}-{end}/{file_size}",
            "Content-Length": str(end - start + 1),
        }
        return StreamingResponse(
            iter_file_range(path, start, end),
            status_code=206,
            media_type=media_type,
            headers=headers,
        )

    return FileResponse(
        path=str(path),
        media_type=media_type,
        headers={**base_headers, "Content-Length": str(file_size)},
    )


def remove_song_stems(song_id: int) -> None:
    with SessionLocal() as db:
        items = db.query(StemModel).filter(StemModel.song_id == song_id).all()
        for item in items:
            path = Path(item.storage_path)
            if path.exists():
                path.unlink()
            stream_path = get_stream_path_from_master(path)
            if stream_path.exists():
                stream_path.unlink()
            db.delete(item)

        waveform = db.query(WaveformModel).filter(WaveformModel.song_id == song_id).first()
        if waveform:
            db.delete(waveform)
        db.commit()

    structure_path = Path(STORAGE_DIR) / f"song_{song_id}" / STRUCTURE_FILENAME
    if structure_path.exists():
        structure_path.unlink()

    guide_master = get_song_guide_master_path(song_id)
    if guide_master.exists():
        guide_master.unlink()
    guide_stream = get_stream_path_from_master(guide_master)
    if guide_stream.exists():
        guide_stream.unlink()

    mix_master = get_song_mix_master_path(song_id)
    if mix_master.exists():
        mix_master.unlink()
    mix_stream = get_stream_path_from_master(mix_master)
    if mix_stream.exists():
        mix_stream.unlink()

    analysis_status_path = get_song_analysis_status_path(song_id)
    if analysis_status_path.exists():
        analysis_status_path.unlink()


def stem_to_public(item: StemModel) -> StemPublic:
    return StemPublic(
        id=item.id,
        song_id=item.song_id,
        stem_name=item.stem_name,
        filename=item.filename,
        format=item.format,
        content_type=item.content_type,
        url=build_stem_url(item.id),
        created_at=item.created_at,
    )


@router.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok", "service": "multitracks"}


@router.get("/stems", response_model=list[StemPublic])
def list_stems(song_id: int | None = None) -> list[StemPublic]:
    with SessionLocal() as db:
        query = db.query(StemModel)
        if song_id is not None:
            query = query.filter(StemModel.song_id == song_id)
        items = query.order_by(StemModel.song_id.asc(), StemModel.stem_name.asc()).all()
        return [stem_to_public(item) for item in items]


@router.get("/songs/{song_id}/stems", response_model=list[StemPublic])
def list_song_stems(song_id: int) -> list[StemPublic]:
    with SessionLocal() as db:
        items = (
            db.query(StemModel).filter(StemModel.song_id == song_id).order_by(StemModel.stem_name.asc()).all()
        )
        return [stem_to_public(item) for item in items]


@router.get("/songs/{song_id}/waveform", response_model=WaveformPublic)
def get_song_waveform(song_id: int, bins: int | None = None) -> WaveformPublic:
    requested_bins = bins if bins is not None else WAVEFORM_BINS_DEFAULT
    safe_bins = max(24, min(1024, requested_bins))

    with SessionLocal() as db:
        waveform = db.query(WaveformModel).filter(WaveformModel.song_id == song_id).first()
        if waveform and waveform.bins_count == safe_bins:
            return waveform_to_public(waveform)

    return generate_and_store_song_waveform(song_id, safe_bins)


@router.get("/songs/{song_id}/structure", response_model=SongStructurePublic)
def get_song_structure(song_id: int) -> SongStructurePublic:
    return load_song_structure(song_id)


@router.get("/songs/{song_id}/analysis-status", response_model=GuideAnalysisStatusPublic)
def get_song_analysis_status(song_id: int) -> GuideAnalysisStatusPublic:
    return load_analysis_status(song_id)


@router.get("/songs/{song_id}/guide", response_model=GuideAudioPublic)
def get_song_guide(song_id: int) -> GuideAudioPublic:
    selected = get_song_guide_selected_path(song_id)
    if not selected:
        raise HTTPException(status_code=404, detail="No hay audio guía disponible para esta canción")

    selected_path, media_type, selected_filename = selected
    return GuideAudioPublic(
        song_id=song_id,
        filename=selected_filename,
        content_type=media_type,
        url=build_guide_url(song_id),
    )


@router.get("/songs/{song_id}/mix", response_model=MixAudioPublic)
def get_song_mix(song_id: int) -> MixAudioPublic:
    selected = get_song_mix_selected_path(song_id)
    if not selected:
        raise HTTPException(status_code=404, detail="No hay mix disponible para esta canción")

    _selected_path, media_type, selected_filename = selected
    return MixAudioPublic(
        song_id=song_id,
        filename=selected_filename,
        content_type=media_type,
        url=build_mix_url(song_id),
    )


# ---------------------------------------------------------------------------
# Subida de multipistas
#
# El POST guarda el ZIP, revisa que traiga pistas y responde enseguida (202). La conversión corre en
# segundo plano, varias pistas a la vez, y deja el avance en upload_status.json para que la app lo
# muestre ("Preparando pistas: 3 de 9"). Las pistas anteriores se reemplazan solo si la nueva carga
# termina bien: si algo falla, la canción conserva lo que tenía.
# ---------------------------------------------------------------------------

UPLOAD_STATUS_FILENAME = "upload_status.json"
UPLOAD_WORKERS = max(1, min(int(os.getenv("MULTITRACK_UPLOAD_WORKERS", "4")), os.cpu_count() or 1))
# Si el backend se reinicia a mitad de una carga, el estado quedaría "procesando" para siempre.
UPLOAD_STALE_SECONDS = int(os.getenv("MULTITRACK_UPLOAD_STALE_SECONDS", "1800"))
UPLOAD_ACTIVE_STATUSES = {"queued", "extracting", "converting", "finishing"}
AUDIO_SUFFIXES = {".mp3", ".wav"}


class UploadStatusPublic(BaseModel):
    song_id: int
    status: str  # idle | queued | extracting | converting | finishing | done | failed
    done: int = 0
    total: int = 0
    total_stems: int = 0
    detail: str | None = None
    updated_at: str = ""


class MultitrackUploadAccepted(BaseModel):
    song_id: int
    total_stems: int
    has_guide: bool
    status: UploadStatusPublic


def get_upload_status_path(song_id: int) -> Path:
    return get_song_dir(song_id) / UPLOAD_STATUS_FILENAME


def get_upload_staging_root() -> Path:
    return Path(STORAGE_DIR) / ".uploads"


def write_upload_status(song_id: int, status: str, **fields) -> UploadStatusPublic:
    payload = UploadStatusPublic(
        song_id=song_id, status=status, updated_at=datetime.utcnow().isoformat(), **fields
    )
    path = get_upload_status_path(song_id)
    path.parent.mkdir(parents=True, exist_ok=True)
    temp_path = path.with_suffix(".tmp")
    temp_path.write_text(payload.model_dump_json(), encoding="utf-8")
    temp_path.replace(path)  # la app lo lee cada segundo: nunca debe ver un archivo a medio escribir
    return payload


def read_upload_status(song_id: int) -> UploadStatusPublic:
    path = get_upload_status_path(song_id)
    if not path.exists():
        return UploadStatusPublic(song_id=song_id, status="idle")
    try:
        status = UploadStatusPublic.model_validate_json(path.read_text(encoding="utf-8"))
    except ValueError:
        return UploadStatusPublic(song_id=song_id, status="idle")

    if status.status in UPLOAD_ACTIVE_STATUSES and status.updated_at:
        try:
            age = (datetime.utcnow() - datetime.fromisoformat(status.updated_at)).total_seconds()
        except ValueError:
            age = 0
        if age > UPLOAD_STALE_SECONDS:
            return status.model_copy(
                update={"status": "failed", "detail": "La carga se interrumpió. Vuelve a subir el ZIP."}
            )
    return status


def is_audio_entry(name: str) -> bool:
    path = Path(name)
    if any(part.startswith(".") or part == "__MACOSX" for part in path.parts):
        return False  # basura que agregan macOS y algunos compresores
    return path.suffix.lower() in AUDIO_SUFFIXES


def plan_zip_contents(zip_path: Path) -> tuple[Path | None, list[Path]]:
    """Guía y pistas que trae el ZIP, leyendo solo el índice (sin descomprimir)."""
    try:
        with zipfile.ZipFile(zip_path) as archive:
            names = [info.filename for info in archive.infolist() if not info.is_dir()]
    except zipfile.BadZipFile as exc:
        raise HTTPException(
            status_code=400, detail="El archivo no es un ZIP válido o llegó incompleto."
        ) from exc

    audio = [Path(name) for name in names if is_audio_entry(name)]
    if not audio:
        raise HTTPException(status_code=400, detail="El ZIP no trae archivos .mp3 ni .wav.")
    guide = detect_guide_audio_file(audio)
    stems = [path for path in audio if path != guide]
    if not stems:
        raise HTTPException(status_code=400, detail="El ZIP solo trae la guía: faltan las pistas de audio.")
    return guide, stems


def convert_stem(source: Path, song_dir: Path) -> tuple[Path, str]:
    """Convierte la pista del ZIP directo al MP3 de ensayo. El WAV del ZIP no se guarda: se borra
    apenas su MP3 está listo, así una carga grande no ocupa el doble de disco mientras se procesa."""
    safe_name = Path(source.name).name
    mp3_path = song_dir / f"{uuid.uuid4().hex}.mp3"
    try:
        to_stream_mp3(source, mp3_path, spoken=is_spoken_stem(normalize_stem_name(safe_name)))
    except BaseException:
        mp3_path.unlink(missing_ok=True)
        raise
    source.unlink(missing_ok=True)
    return mp3_path, safe_name


def delete_master_and_stream(master_path: Path) -> None:
    for path in (master_path, get_stream_path_from_master(master_path)):
        if path.exists():
            path.unlink()


def process_multitrack_upload(song_id: int, staging_dir: Path) -> None:
    zip_path = staging_dir / "upload.zip"
    extracted_dir = staging_dir / "extracted"
    song_dir = get_song_dir(song_id)
    new_masters: list[Path] = []
    try:
        write_upload_status(song_id, "extracting", detail="Descomprimiendo el ZIP…")
        extract_zip_archive(zip_path, extracted_dir)
        zip_path.unlink()  # libera espacio antes de convertir
        audio_files = [
            path
            for path in list_audio_files_in_directory(extracted_dir)
            if is_audio_entry(str(path.relative_to(extracted_dir)))
        ]
        guide_file = detect_guide_audio_file(audio_files)
        stem_files = sorted(
            filter_stem_audio_files(audio_files, guide_file), key=lambda item: item.name.lower()
        )
        total = len(stem_files) + (1 if guide_file else 0)
        song_dir.mkdir(parents=True, exist_ok=True)

        done = 0
        lock = threading.Lock()

        def report_one() -> None:
            nonlocal done
            with lock:
                done += 1
                write_upload_status(
                    song_id,
                    "converting",
                    done=done,
                    total=total,
                    total_stems=len(stem_files),
                    detail=f"Preparando pistas: {done} de {total}",
                )

        write_upload_status(
            song_id,
            "converting",
            done=0,
            total=total,
            total_stems=len(stem_files),
            detail=f"Preparando pistas: 0 de {total}",
        )

        guide_stream_tmp = staging_dir / "guide_track.stream.mp3"

        def convert_guide() -> bool:
            try:
                to_stream_mp3(guide_file, guide_stream_tmp, spoken=True)
                return True
            except Exception as exc:  # una guía rota no impide ensayar con las pistas
                logger.warning("No se pudo preparar la guía de song_id=%s: %s", song_id, exc)
                return False
            finally:
                report_one()

        def convert_and_report(source: Path) -> tuple[Path, str]:
            try:
                return convert_stem(source, song_dir)
            finally:
                report_one()

        with ThreadPoolExecutor(max_workers=UPLOAD_WORKERS) as pool:
            guide_future = pool.submit(convert_guide) if guide_file else None
            futures = [pool.submit(convert_and_report, source) for source in stem_files]
        # Al salir del bloque terminaron todas: si una falló, se borra lo que escribieron las demás.
        new_masters = [future.result()[0] for future in futures if future.exception() is None]
        failure = next((future.exception() for future in futures if future.exception() is not None), None)
        if failure is not None:
            raise failure
        results = [future.result() for future in futures]
        guide_ok = guide_future.result() if guide_future is not None else False

        write_upload_status(
            song_id,
            "finishing",
            done=total,
            total=total,
            total_stems=len(stem_files),
            detail="Guardando las pistas…",
        )
        # Recién ahora se reemplaza lo anterior: la carga nueva ya está completa.
        remove_song_stems(song_id)

        guide_filename: str | None = None
        if guide_ok:
            shutil.move(
                str(guide_stream_tmp), get_stream_path_from_master(get_song_guide_master_path(song_id))
            )
            guide_filename = guide_file.name

        with SessionLocal() as db:
            for master_path, safe_name in results:
                db.add(
                    StemModel(
                        song_id=song_id,
                        stem_name=normalize_stem_name(safe_name),
                        filename=safe_name,
                        format="mp3",
                        content_type="audio/mpeg",
                        storage_path=str(master_path),
                    )
                )
            db.commit()
        new_masters = []  # ya son de la canción: no se borran si algo falla después

        analyze_guide = bool(guide_filename) and guide_analysis_available()
        if analyze_guide:
            write_analysis_status(song_id, status="queued", sections_found=0, attempts=0, detail="En cola")
        elif guide_filename:
            write_analysis_status(
                song_id,
                status="unavailable",
                sections_found=0,
                attempts=0,
                detail="La detección automática de secciones no está instalada en este servidor",
            )
        else:
            write_analysis_status(
                song_id,
                status="not_applicable",
                sections_found=0,
                attempts=0,
                detail="No se detecto audio guia en el ZIP",
            )

        write_upload_status(
            song_id,
            "done",
            done=total,
            total=total,
            total_stems=len(results),
            detail=f"Multipista lista: {len(results)} {'pista' if len(results) == 1 else 'pistas'}",
        )
    except Exception as exc:
        logger.exception("Falló la carga de multipistas de song_id=%s", song_id)
        for master_path in new_masters:
            delete_master_and_stream(master_path)
        detail = (
            exc.detail
            if isinstance(exc, HTTPException)
            else str(exc)
            if isinstance(exc, ZipTooLargeError)
            else "No se pudieron preparar las pistas del ZIP."
        )
        write_upload_status(song_id, "failed", detail=str(detail))
        return
    finally:
        shutil.rmtree(staging_dir, ignore_errors=True)

    # Con las pistas ya disponibles: forma de onda, mezcla y secciones (pueden tardar).
    run_post_upload_tasks(song_id)
    if analyze_guide and guide_filename:
        run_priority_structure_analysis(song_id, guide_filename)


@router.post("/upload", response_model=MultitrackUploadAccepted, status_code=202)
def upload_multitracks(
    background_tasks: BackgroundTasks,
    song_id: int = Form(...),
    archive: UploadFile = File(...),
) -> MultitrackUploadAccepted:
    filename = archive.filename or ""
    if not filename.lower().endswith(".zip"):
        raise HTTPException(status_code=400, detail="Solo se aceptan archivos ZIP.")
    if read_upload_status(song_id).status in UPLOAD_ACTIVE_STATUSES:
        raise HTTPException(
            status_code=409, detail="Ya se están preparando pistas para esta canción. Espera a que termine."
        )

    staging_root = get_upload_staging_root()
    for leftover in staging_root.glob(f"song_{song_id}_*"):
        shutil.rmtree(leftover, ignore_errors=True)  # restos de una carga interrumpida
    staging_dir = staging_root / f"song_{song_id}_{uuid.uuid4().hex}"
    staging_dir.mkdir(parents=True)
    try:
        with open(staging_dir / "upload.zip", "wb") as buffer:
            shutil.copyfileobj(archive.file, buffer, length=1024 * 1024)
        guide, stems = plan_zip_contents(staging_dir / "upload.zip")
    except BaseException:
        shutil.rmtree(staging_dir, ignore_errors=True)
        raise

    total = len(stems) + (1 if guide else 0)
    status = write_upload_status(
        song_id,
        "queued",
        done=0,
        total=total,
        total_stems=len(stems),
        detail="En cola para preparar las pistas",
    )
    background_tasks.add_task(process_multitrack_upload, song_id, staging_dir)
    return MultitrackUploadAccepted(
        song_id=song_id, total_stems=len(stems), has_guide=guide is not None, status=status
    )


@router.get("/songs/{song_id}/upload-status", response_model=UploadStatusPublic)
def get_song_upload_status(song_id: int) -> UploadStatusPublic:
    return read_upload_status(song_id)


@router.get("/stems/{stem_id}/file")
def stream_stem(stem_id: int, request: Request):
    with SessionLocal() as db:
        item = db.get(StemModel, stem_id)
        if not item:
            raise HTTPException(status_code=404, detail="Esa pista no existe.")

        audio_path = playable_audio_path(Path(item.storage_path))
        if audio_path is None:
            raise HTTPException(status_code=404, detail="No se encontró el archivo de la pista.")
        extension = audio_path.suffix.lower()
        filename = f"{Path(item.filename).stem}{extension}"
        return audio_file_response(audio_path, audio_media_type(audio_path), filename, request)


@router.get("/songs/{song_id}/guide/file")
def stream_song_guide(song_id: int, request: Request):
    selected = get_song_guide_selected_path(song_id)
    if not selected:
        raise HTTPException(status_code=404, detail="No se encontró la pista guía.")
    selected_path, selected_media_type, selected_filename = selected
    return audio_file_response(selected_path, selected_media_type, selected_filename, request)


@router.get("/songs/{song_id}/mix/file")
def stream_song_mix(song_id: int, request: Request):
    selected = get_song_mix_selected_path(song_id)
    if not selected:
        raise HTTPException(status_code=404, detail="No se encontró el archivo de la mezcla.")
    selected_path, selected_media_type, selected_filename = selected
    return audio_file_response(selected_path, selected_media_type, selected_filename, request)


@router.delete("/songs/{song_id}/stems")
def delete_song_stems(song_id: int):
    remove_song_stems(song_id)
    return {"deleted": True, "song_id": song_id}
