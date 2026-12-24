"""Tipos comunes para los datos que llegan a la API.

Las fechas se guardan como texto ISO y se comparan como texto, así que un valor suelto ("ayer") rompe
el orden, los choques de horario y la agenda. Aquí se rechazan antes de guardar.
"""

from datetime import date, datetime
from typing import Annotated, Any, Optional

from pydantic import BeforeValidator, StringConstraints

MIN_YEAR, MAX_YEAR = 1900, 2999


def _iso_text(value: Any) -> Any:
    if value is None or not isinstance(value, str):
        return value
    text = value.strip()
    if not text:
        return None
    if len(text) > 10 and text[10] == " ":
        text = f"{text[:10]}T{text[11:]}"
    try:
        # Se exige el formato con guiones: "20261224" es ISO, pero no se ordena junto a los demás.
        year = date.fromisoformat(text[:10]).year if text[4:5] == "-" else 0
        if len(text) > 10:
            datetime.fromisoformat(text)
    except ValueError:
        year = 0
    if not MIN_YEAR <= year <= MAX_YEAR:
        raise ValueError("Escribe una fecha válida (año-mes-día).")
    return text


# "2026-12-24", "2026-12-24T19:00" o "2026-12-24T19:00:00-06:00".
IsoDate = Annotated[str, BeforeValidator(_iso_text)]
OptionalIsoDate = Annotated[Optional[str], BeforeValidator(_iso_text)]
# Nombre obligatorio: sin espacios sobrantes y nunca vacío.
Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
