# Backend: monolito modular (FastAPI). Un solo proceso sirve todos los módulos bajo /api.
FROM python:3.11-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

WORKDIR /app

# ffmpeg es necesario para el procesamiento de audio de multitracks.
RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt .
RUN pip install -r requirements.txt

# Detección de secciones de la guía (faster-whisper, sin torch). El modelo se descarga al construir,
# así el análisis no depende de internet ni se vuelve a bajar en cada arranque.
ARG WITH_ML=false
ARG WHISPER_MODEL=base
ENV MULTITRACKS_WHISPER_MODEL=${WHISPER_MODEL} \
    MULTITRACKS_WHISPER_MODEL_DIR=/opt/whisper-models \
    HF_HUB_OFFLINE=1
COPY requirements-ml.txt .
RUN if [ "$WITH_ML" = "true" ]; then \
      pip install -r requirements-ml.txt \
      && HF_HUB_OFFLINE=0 python -c "from faster_whisper import WhisperModel; WhisperModel('${WHISPER_MODEL}', device='cpu', compute_type='int8', download_root='/opt/whisper-models')" \
      && chmod -R a+rX /opt/whisper-models; \
    fi

COPY app ./app

RUN useradd --create-home --uid 10001 appuser \
    && mkdir -p /data/pdfs /data/multitracks \
    && chown -R appuser /data
USER appuser

EXPOSE 8000
HEALTHCHECK --interval=15s --timeout=5s --retries=5 \
    CMD python -c "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://localhost:8000/api/health', timeout=4).status == 200 else 1)"

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
