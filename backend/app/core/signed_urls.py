"""URL firmadas para archivos (PDF y audio de multipistas).

El navegador carga estos archivos con <audio src>, <iframe> o WaveSurfer, que no pueden enviar el
encabezado Authorization. Por eso la API entrega la dirección del archivo con una firma que vence:
quien tiene sesión obtiene la URL firmada, y la URL sola sirve unas horas y solo para ese archivo.
"""

import base64
import hashlib
import hmac
import os
import re
import time
from urllib.parse import parse_qs, urlsplit

DEFAULT_TTL_SECONDS = int(os.getenv("SIGNED_URL_TTL_SECONDS", str(12 * 60 * 60)))

# Rutas de archivo que aceptan firma en lugar de sesión (relativas al módulo).
SIGNED_FILE_ROUTES: dict[str, re.Pattern[str]] = {
    "pdfs": re.compile(r"^/pdfs/\d+/file$"),
    "multitracks": re.compile(r"^/(stems/\d+|songs/\d+/(guide|mix))/file$"),
}

# Enlaces a PDF propios guardados en una canción: "/api/pdfs/pdfs/3/file" (o formas antiguas).
_INTERNAL_PDF = re.compile(r"^(?:/api)?(?:/pdfs)?/pdfs/(\d+)/file(?:\?.*)?$")


def _secret() -> bytes:
    return os.getenv("SECURITY_SECRET_KEY", "change-me").encode()


def _signature(path: str, expires: int) -> str:
    digest = hmac.new(_secret(), f"{path}\n{expires}".encode(), hashlib.sha256).digest()
    return base64.urlsafe_b64encode(digest).decode().rstrip("=")[:43]


# El vencimiento se redondea a tramos: la misma URL sirve durante un tramo y el navegador puede
# reutilizar lo que ya descargó (con un vencimiento al segundo, cada pedido era una URL nueva).
EXPIRY_BUCKET_SECONDS = 6 * 60 * 60


def sign_path(path: str, ttl_seconds: int | None = None) -> str:
    """Devuelve ``path?exp=...&sig=...``; ``path`` es la ruta completa (``/api/...``).

    La firma vale al menos ``ttl_seconds`` y como mucho un tramo más.
    """
    ttl = DEFAULT_TTL_SECONDS if ttl_seconds is None else ttl_seconds
    expires = int(time.time()) + ttl
    if ttl > 0:
        bucket = min(EXPIRY_BUCKET_SECONDS, ttl)
        expires = -(-expires // bucket) * bucket  # redondeo hacia arriba
    return f"{path}?exp={expires}&sig={_signature(path, expires)}"


def has_valid_signature(path: str, query: str) -> bool:
    params = parse_qs(query)
    try:
        expires = int(params.get("exp", [""])[0])
    except ValueError:
        return False
    signature = params.get("sig", [""])[0]
    if not signature or expires < int(time.time()):
        return False
    return hmac.compare_digest(signature, _signature(path, expires))


def accepts_signature(module: str, relative_path: str) -> bool:
    pattern = SIGNED_FILE_ROUTES.get(module)
    return bool(pattern and pattern.match(relative_path))


def canonical_pdf_path(url: str | None) -> str | None:
    """Si ``url`` apunta a un PDF propio, su ruta sin firma; si es externo o vacío, None."""
    if not url:
        return None
    # También un enlace absoluto al PDF propio (copiado del navegador): se guarda solo la ruta.
    path = urlsplit(url.strip()).path
    if "://" in url and not path.startswith("/api/pdfs/pdfs/"):
        return None
    match = _INTERNAL_PDF.match(path)
    return f"/api/pdfs/pdfs/{match.group(1)}/file" if match else None


def strip_pdf_signature(url: str | None) -> str | None:
    """Al guardar una canción: nunca se guarda una firma (vence), solo la ruta."""
    return canonical_pdf_path(url) or url


def signed_pdf_url(url: str | None) -> str | None:
    """Al mostrar una canción: los PDF propios salen firmados; los enlaces externos, igual."""
    path = canonical_pdf_path(url)
    return sign_path(path) if path else url
