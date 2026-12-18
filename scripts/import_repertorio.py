#!/usr/bin/env python3
"""Importa el repertorio desde el Excel "CDD Central Repertorio" a la biblioteca de canciones.

Las hojas de estado crean canciones con ese estado (uno por canción):

    Activas → activa             En Implementación → en_implementacion
    Legado → legado              ArchivadasRetro → archivada
    En Pausa → en_pausa

Las hojas de etiqueta agregan la etiqueta a la canción del mismo título (si hay varias, a la del
mismo intérprete); si no existe, la crean sin estado:

    Navidad → navidad   Resurrección → resurreccion   Repertorio FOLLOW ME → follow_me

Es idempotente: si una canción ya existe (mismo título, sin distinguir mayúsculas) se actualiza
con los datos del Excel, se suman sus etiquetas y se conservan los campos que el Excel no trae
(BPM, PDF, letra). Si un título se repite en las hojas de estado, a las repeticiones se les
agrega "(intérprete)".

Usa la API, así que se aplican los permisos: el usuario necesita `music:canciones`.

Uso:
    pip install openpyxl
    CHURCH_PASSWORD=... python scripts/import_repertorio.py repertorio.xlsx --dry-run
    CHURCH_PASSWORD=... python scripts/import_repertorio.py repertorio.xlsx \
        --api http://localhost:8000/api --user admin
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
import unicodedata
from collections import Counter
from dataclasses import dataclass, field
from urllib import error, request

from openpyxl import load_workbook

SHEET_STATUS = {
    "activas": "activa",
    "enimplementacion": "en_implementacion",
    "legado": "legado",
    "archivadasretro": "archivada",
    "enpausa": "en_pausa",
}
SHEET_TAG = {
    "navidad": "navidad",
    "resurreccion": "resurreccion",
    "repertoriofollowme": "follow_me",
}

# Encabezado normalizado → campo de la canción.
COLUMN_FIELDS = {
    "cancion": "name",
    "titulo": "name",
    "interpreteoriginal": "author",
    "interpreteversion": "version_artist",
    "fechadelanzamientooriginal": "original_year",
    "fechalanzamientoversion": "version_year",
    "categoriatematicaespiritual": "category",
    "influenciasmusicalesgenero": "genre",
    "linkversion": "link",
    "tonodeversion": "key",
    "utilizaren": "service_section",
    "usorecomendado": "service_section",
}
# En la hoja Follow Me, "Categoria" es la sección del servicio (Adoración, Alabanza, Transición).
FOLLOW_ME_COLUMN_FIELDS = {"categoria": "service_section", "linkversion": "link"}
# Columnas de texto libre que van a las notas, con su etiqueta.
NOTE_COLUMNS = {
    "tomarencuentalosdirectores": "Directores",
    "retroalimentacioncomentarios": "Comentarios",
    "criterioparaarchivar": "Criterio para archivar",
    "criterioparapausar": "Criterio para pausar",
}
PLACEHOLDER_VALUES = {"busqueda ia fallida"}
URL_RE = re.compile(r"https?://\S+")
EXCEL_FIELDS = (
    "author",
    "version_artist",
    "key",
    "youtube_url",
    "status",
    "tags",
    "category",
    "genre",
    "service_section",
    "original_year",
    "version_year",
    "notes",
)


def normalize(text: str) -> str:
    text = unicodedata.normalize("NFKD", str(text)).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]", "", text.lower())


def clean(value) -> str | None:
    if value is None:
        return None
    if isinstance(value, float) and value.is_integer():
        value = int(value)
    text = str(value).strip()
    if not text or normalize(text) in {normalize(p) for p in PLACEHOLDER_VALUES}:
        return None
    return text


@dataclass
class SongRow:
    sheet: str
    row_number: int
    status: str | None
    tag: str | None
    data: dict = field(default_factory=dict)
    renamed_from: str | None = None


def read_workbook(path: str) -> tuple[list[SongRow], list[str]]:
    workbook = load_workbook(path, read_only=True, data_only=True)
    rows: list[SongRow] = []
    skipped_sheets: list[str] = []
    for sheet in workbook.worksheets:
        status = SHEET_STATUS.get(normalize(sheet.title))
        tag = SHEET_TAG.get(normalize(sheet.title))
        if not status and not tag:
            skipped_sheets.append(sheet.title)
            continue
        values = list(sheet.iter_rows(values_only=True))
        if not values:
            continue
        mapping = {**COLUMN_FIELDS, **(FOLLOW_ME_COLUMN_FIELDS if tag == "follow_me" else {})}
        headers = [normalize(h) if h is not None else "" for h in values[0]]
        for offset, raw in enumerate(values[1:], start=2):
            data: dict[str, str | None] = {}
            notes: list[str] = []
            for header, cell in zip(headers, raw, strict=False):
                value = clean(cell)
                if value is None:
                    continue
                if header in NOTE_COLUMNS:
                    notes.append(f"{NOTE_COLUMNS[header]}: {value}")
                elif header in mapping and mapping[header] not in data:
                    data[mapping[header]] = value
            if not data.get("name"):
                continue
            link = data.pop("link", None)
            if link:
                urls = URL_RE.findall(link)
                data["youtube_url"] = urls[0] if urls else None
                if len(urls) != 1:
                    notes.append(f"Enlaces: {link}")
            data["notes"] = "\n".join(notes) or None
            data["status"] = status
            data["tags"] = [tag] if tag else []
            rows.append(SongRow(sheet=sheet.title, row_number=offset, status=status, tag=tag, data=data))
    return rows, skipped_sheets


def _artists(data: dict) -> set[str]:
    return {normalize(a) for a in (data.get("version_artist"), data.get("author")) if a}


def build_songs(rows: list[SongRow]) -> tuple[list[dict], list[str]]:
    """Combina las filas en canciones: las hojas de estado crean y las de etiqueta suman etiquetas."""
    songs: list[dict] = []
    by_base_name: dict[str, list[dict]] = {}
    used: set[str] = set()
    log: list[str] = []

    def add(row: SongRow) -> dict:
        name = row.data["name"]
        if name.casefold() in used:
            artist = row.data.get("version_artist") or row.data.get("author") or row.sheet
            candidate = f"{name} ({artist})"
            counter = 2
            while candidate.casefold() in used:
                candidate = f"{name} ({artist} {counter})"
                counter += 1
            log.append(f"Renombrada ({row.sheet} fila {row.row_number}): {name!r} → {candidate!r}")
            song = {**row.data, "name": candidate}
        else:
            song = dict(row.data)
        used.add(song["name"].casefold())
        by_base_name.setdefault(name.casefold(), []).append(song)
        songs.append(song)
        return song

    for row in rows:
        if row.status:
            add(row)
    for row in rows:
        if not row.tag:
            continue
        candidates = by_base_name.get(row.data["name"].casefold(), [])
        target = next((c for c in candidates if _artists(c) & _artists(row.data)), None)
        target = target or (candidates[0] if candidates else None)
        if target is None:
            add(row)
            continue
        if row.tag not in target["tags"]:
            target["tags"] = [*target["tags"], row.tag]
        for key in ("author", "version_artist", "youtube_url", "service_section", "version_year"):
            if not target.get(key) and row.data.get(key):
                target[key] = row.data[key]
        if row.data.get("notes"):
            target["notes"] = "\n".join(filter(None, [target.get("notes"), row.data["notes"]]))
        log.append(f"Etiqueta {row.tag} ({row.sheet} fila {row.row_number}) → {target['name']!r}")
    return songs, log


class Api:
    def __init__(self, base: str, token: str | None = None):
        self.base = base.rstrip("/")
        self.token = token

    def call(self, method: str, path: str, body: dict | None = None):
        headers = {"Content-Type": "application/json"}
        if self.token:
            headers["Authorization"] = f"Bearer {self.token}"
        data = json.dumps(body).encode() if body is not None else None
        req = request.Request(f"{self.base}{path}", data=data, headers=headers, method=method)
        try:
            with request.urlopen(req, timeout=30) as response:
                return json.loads(response.read().decode() or "null")
        except error.HTTPError as exc:
            raise RuntimeError(f"{method} {path} → {exc.code}: {exc.read().decode()[:300]}") from exc


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("xlsx")
    parser.add_argument("--api", default="http://localhost:8000/api")
    parser.add_argument("--user", default="admin")
    parser.add_argument("--dry-run", action="store_true", help="Solo muestra lo que haría")
    args = parser.parse_args()

    rows, skipped_sheets = read_workbook(args.xlsx)
    songs, log = build_songs(rows)
    print(f"Filas leídas: {len(rows)}  ·  canciones resultantes: {len(songs)}")
    print(f"  por estado: {dict(Counter(s['status'] or 'sin estado' for s in songs))}")
    print(f"  por etiqueta: {dict(Counter(t for s in songs for t in s['tags']))}")
    if skipped_sheets:
        print(f"Hojas omitidas (no son estado ni etiqueta): {', '.join(skipped_sheets)}")
    for line in log:
        print(f"  {line}")

    if args.dry_run:
        return 0

    password = os.environ.get("CHURCH_PASSWORD")
    if not password:
        print("Falta la variable de entorno CHURCH_PASSWORD", file=sys.stderr)
        return 2
    api = Api(args.api)
    api.token = api.call("POST", "/security/auth/login", {"identifier": args.user, "password": password})[
        "access_token"
    ]

    existing = {song["name"].casefold(): song for song in api.call("GET", "/music/songs")}
    created = updated = 0
    failures: list[str] = []
    for song in songs:
        current = existing.get(song["name"].casefold())
        try:
            if current:
                payload = {k: v for k, v in current.items() if k != "id"}
                payload.update({k: song.get(k) for k in EXCEL_FIELDS})
                payload["name"] = current["name"]
                # Las etiquetas se suman: no se quitan las que se pusieron a mano en la app.
                payload["tags"] = sorted(set(current.get("tags") or []) | set(song["tags"]))
                api.call("PUT", f"/music/songs/{current['id']}", payload)
                updated += 1
            else:
                payload = {"name": song["name"], **{k: song.get(k) for k in EXCEL_FIELDS}}
                created_song = api.call("POST", "/music/songs", payload)
                existing[created_song["name"].casefold()] = created_song
                created += 1
        except RuntimeError as exc:
            failures.append(f"{song['name']}: {exc}")

    print(f"Creadas: {created}  ·  actualizadas: {updated}  ·  con error: {len(failures)}")
    for failure in failures:
        print(f"  ERROR {failure}")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
