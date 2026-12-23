"""Transcripción de la pista guía para encontrar las secciones (Intro, Verso, Coro...).

Usa faster-whisper (CTranslate2, sin torch): unos 2-6 s por canción en CPU con el modelo ``base``.
Si en su lugar está instalado openai-whisper, se usa ese. Los dos devuelven el mismo formato:
``{"language": ..., "segments": [{"start", "end", "text", "words": [{"word", "start", "end",
"probability"}]}]}``.
"""

import importlib.util
import os
from functools import lru_cache
from pathlib import Path

# Hilos de CPU para la transcripción: deja libre el resto para la API mientras analiza.
CPU_THREADS = int(os.getenv("MULTITRACKS_WHISPER_THREADS", "2"))
# Carpeta donde la imagen trae el modelo descargado (ver backend/Dockerfile).
MODEL_DIR = os.getenv("MULTITRACKS_WHISPER_MODEL_DIR") or None


def has_faster_whisper() -> bool:
    return importlib.util.find_spec("faster_whisper") is not None


def has_openai_whisper() -> bool:
    return importlib.util.find_spec("whisper") is not None


def transcription_available() -> bool:
    return has_faster_whisper() or has_openai_whisper()


def detect_default_device() -> str:
    forced = os.getenv("MULTITRACKS_WHISPER_DEVICE", "").strip().lower()
    if forced in {"cpu", "cuda"}:
        return forced
    return "cpu"


@lru_cache(maxsize=2)
def get_faster_whisper_model(model_name: str, device: str):
    from faster_whisper import WhisperModel

    return WhisperModel(
        model_name,
        device=device,
        compute_type="int8" if device == "cpu" else "float16",
        cpu_threads=CPU_THREADS,
        download_root=MODEL_DIR,
    )


@lru_cache(maxsize=2)
def get_openai_whisper_model(model_name: str, device: str):
    import whisper

    return whisper.load_model(model_name, device=device)


def transcribe_with_whisper(guide_audio_path: Path, model_name: str = "base") -> dict:
    device = detect_default_device()

    if has_faster_whisper():
        model = get_faster_whisper_model(model_name, device)
        segments, info = model.transcribe(
            str(guide_audio_path),
            word_timestamps=True,
            # Sin filtro de voz, sobre el silencio final inventa palabras ("no, no, no...").
            vad_filter=True,
            condition_on_previous_text=False,
            temperature=0,
        )
        return {
            "language": info.language,
            "segments": [
                {
                    "start": segment.start,
                    "end": segment.end,
                    "text": segment.text,
                    "words": [
                        {
                            "word": word.word,
                            "start": word.start,
                            "end": word.end,
                            "probability": word.probability,
                        }
                        for word in (segment.words or [])
                    ],
                }
                for segment in segments
            ],
        }

    model = get_openai_whisper_model(model_name, device)
    return model.transcribe(
        str(guide_audio_path),
        word_timestamps=True,
        fp16=False,
        task="transcribe",
        condition_on_previous_text=False,
        temperature=0,
    )
