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

# Whisper (y torch) pesan varios GB: solo se instalan si se pide explícitamente.
ARG WITH_ML=false
COPY requirements-ml.txt .
RUN if [ "$WITH_ML" = "true" ]; then \
      pip install "setuptools<81" wheel \
      && pip install --index-url https://download.pytorch.org/whl/cpu torch==2.3.1 \
      && pip install --no-build-isolation -r requirements-ml.txt; \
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
