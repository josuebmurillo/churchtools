"""Disponibilidad de los músicos y rol mensual de bandas.

- Integrantes (``/musicians``): las personas de los equipos del ministerio de alabanza (Ministerios)
  y qué instrumentos toca cada una. Quién está en la banda se decide en Ministerios; aquí solo se
  guardan los instrumentos y si está activo. El ministerio se detecta por nombre ("Adoración",
  "Alabanza") o se elige en ``/musicians/source``.
- Disponibilidad (``/availability``): días que cada músico marca como no disponibles.
- Rol (``/band-schedule``): quién toca qué en cada culto del mes. La sugerencia reparte los
  puestos entre quienes están disponibles, de forma pareja; quien tiene ``music:rol`` la ajusta
  y la guarda culto por culto. Cada culto puede llevar su propia cantidad de puestos (voces,
  dirección, instrumentos) y puestos con invitados: gente que no tiene ficha en la app.

Permisos (ver app/core/permissions.py): marcar la propia disponibilidad pide
``music:disponibilidad``; ver integrantes y el rol basta con cualquier permiso de música; crear el
rol, editar integrantes y ver la disponibilidad de todos pide ``music:rol``.
"""

import unicodedata
from datetime import date as date_type
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, field_validator, model_validator
from sqlalchemy import Boolean, Column, Integer, String, UniqueConstraint, false

from app.core.db import SessionLocal
from app.modules.events.router import EventModel
from app.modules.ministries.router import MinistryModel, TeamMemberModel, TeamModel
from app.modules.music.router import Base
from app.modules.people.router import PersonModel
from app.modules.security.router import UserModel, get_current_user

router = APIRouter()

# Puestos de una banda y cuántas personas lleva cada uno en un culto, si el culto no define los
# suyos. Cada culto puede cambiar la cantidad (de 0 a MAX_PER_POSITION).
MAX_PER_POSITION = 12
BAND_POSITIONS: dict[str, int] = {
    "Dirección": 1,
    "Voz principal": 1,
    "Coros": 2,
    "Teclado": 1,
    "Guitarra eléctrica": 1,
    "Guitarra acústica": 1,
    "Bajo": 1,
    "Batería": 1,
}
INSTRUMENTS: tuple[str, ...] = tuple(BAND_POSITIONS)


class MusicianModel(Base):
    __tablename__ = "musicians"
    id = Column(Integer, primary_key=True, index=True)
    person_id = Column(Integer, nullable=False, unique=True, index=True)
    # Instrumentos que toca, separados por coma (ver INSTRUMENTS).
    instruments_csv = Column("instruments", String, nullable=False, default="")
    active = Column(Boolean, nullable=False, default=True)


class MusicSettingModel(Base):
    __tablename__ = "music_settings"
    key = Column(String, primary_key=True)
    value = Column(String, nullable=True)


BAND_MINISTRY_KEY = "band_ministry_id"
# Si no se eligió, el ministerio de alabanza es el primero cuyo nombre lleve una de estas palabras.
WORSHIP_MINISTRY_WORDS = ("adoracion", "alabanza")
INACTIVE_MEMBER_STATES = frozenset({"inactivo", "inactiva", "baja"})


class MusicianUnavailabilityModel(Base):
    __tablename__ = "musician_unavailability"
    __table_args__ = (UniqueConstraint("person_id", "date", name="uq_musician_unavailable_day"),)
    id = Column(Integer, primary_key=True, index=True)
    person_id = Column(Integer, nullable=False, index=True)
    date = Column(String, nullable=False, index=True)  # YYYY-MM-DD
    note = Column(String, nullable=True)


class BandAssignmentModel(Base):
    __tablename__ = "band_assignments"
    __table_args__ = (UniqueConstraint("event_id", "person_id", name="uq_band_assignment_person"),)
    id = Column(Integer, primary_key=True, index=True)
    event_id = Column(Integer, nullable=False, index=True)
    # Vacío si es un invitado (guest_name): alguien que no tiene ficha en la app.
    person_id = Column(Integer, nullable=True)
    guest_name = Column(String, nullable=True)
    instrument = Column(String, nullable=False)
    # Toca aunque marcó el día como no disponible: quien arma el rol lo acordó con la persona.
    agreed = Column(Boolean, nullable=False, default=False, server_default=false())


class BandEventPositionModel(Base):
    """Cuántas personas lleva cada puesto en un culto. Sin filas, el culto usa BAND_POSITIONS."""

    __tablename__ = "band_event_positions"
    __table_args__ = (UniqueConstraint("event_id", "instrument", name="uq_band_event_position"),)
    id = Column(Integer, primary_key=True, index=True)
    event_id = Column(Integer, nullable=False, index=True)
    instrument = Column(String, nullable=False)
    count = Column(Integer, nullable=False)


# ---------------------------------------------------------------------------
# Esquemas
# ---------------------------------------------------------------------------


def _check_instruments(values: list[str]) -> list[str]:
    cleaned: list[str] = []
    for value in values:
        if value not in INSTRUMENTS:
            raise ValueError(f"Instrumento desconocido: {value}. Opciones: {', '.join(INSTRUMENTS)}.")
        if value not in cleaned:
            cleaned.append(value)
    return cleaned


def _check_day(value: str) -> str:
    try:
        return date_type.fromisoformat(value).isoformat()
    except ValueError as exc:
        raise ValueError("La fecha debe tener el formato AAAA-MM-DD.") from exc


def _check_month(value: str) -> str:
    try:
        date_type.fromisoformat(f"{value}-01")
    except ValueError as exc:
        raise ValueError("El mes debe tener el formato AAAA-MM.") from exc
    return value


class MusicianPayload(BaseModel):
    person_id: Optional[int] = None  # se ignora: la persona va en la ruta
    instruments: list[str]
    active: bool = True

    _instruments = field_validator("instruments")(_check_instruments)


class BandSourcePayload(BaseModel):
    ministry_id: int


class DayPayload(BaseModel):
    date: str
    available: bool
    note: Optional[str] = None
    # Solo quien arma el rol puede marcar el día de otra persona.
    person_id: Optional[int] = None

    _date = field_validator("date")(_check_day)


class SuggestPayload(BaseModel):
    month: str
    # Rehacer también los cultos que ya tienen banda guardada.
    replace_saved: bool = False

    _month = field_validator("month")(_check_month)


class AssignmentPayload(BaseModel):
    # Un integrante del equipo (person_id) o un invitado sin ficha en la app (guest_name).
    person_id: Optional[int] = None
    guest_name: Optional[str] = None
    instrument: str
    # Quien arma el rol confirma que lo habló con la persona: va a tocar aunque marcó el día
    # como no disponible.
    agreed: bool = False

    @field_validator("instrument")
    @classmethod
    def _instrument(cls, value: str) -> str:
        return _check_instruments([value])[0]

    @field_validator("guest_name")
    @classmethod
    def _guest_name(cls, value: Optional[str]) -> Optional[str]:
        if value is None:
            return None
        value = " ".join(value.split())
        if len(value) > 80:
            raise ValueError("El nombre del invitado es demasiado largo (máximo 80 caracteres).")
        return value or None

    @model_validator(mode="after")
    def _who(self):
        if (self.person_id is None) == (self.guest_name is None):
            raise ValueError("Cada puesto lleva un integrante (person_id) o un invitado (guest_name).")
        if self.guest_name is not None:
            self.agreed = False
        return self


class PositionPayload(BaseModel):
    instrument: str
    count: int

    @field_validator("instrument")
    @classmethod
    def _instrument(cls, value: str) -> str:
        return _check_instruments([value])[0]

    @field_validator("count")
    @classmethod
    def _count(cls, value: int) -> int:
        if not 0 <= value <= MAX_PER_POSITION:
            raise ValueError(f"Cada puesto lleva entre 0 y {MAX_PER_POSITION} personas.")
        return value


class BandPayload(BaseModel):
    assignments: list[AssignmentPayload]
    # Cuántas personas lleva cada puesto en este culto. Sin enviar, se conservan las que tenga.
    positions: Optional[list[PositionPayload]] = None


# ---------------------------------------------------------------------------
# Ayudas
# ---------------------------------------------------------------------------


def _plain(text: Optional[str]) -> str:
    """Minúsculas y sin tildes, para comparar nombres."""
    decomposed = unicodedata.normalize("NFD", text or "")
    return "".join(char for char in decomposed if unicodedata.category(char) != "Mn").lower().strip()


def band_ministry(db) -> tuple[Optional[MinistryModel], bool]:
    """El ministerio de alabanza y si se detectó solo (True) o lo eligió alguien (False)."""
    setting = db.get(MusicSettingModel, BAND_MINISTRY_KEY)
    if setting and (setting.value or "").isdigit():
        chosen = db.get(MinistryModel, int(setting.value))
        if chosen:
            return chosen, False
    for ministry in db.query(MinistryModel).order_by(MinistryModel.id).all():
        if any(word in _plain(ministry.name) for word in WORSHIP_MINISTRY_WORDS):
            return ministry, True
    return None, True


def band_person_ids(db) -> set[int]:
    """Personas de cualquier equipo del ministerio de alabanza (sin las dadas de baja)."""
    ministry, _ = band_ministry(db)
    if not ministry:
        return set()
    rows = (
        db.query(TeamMemberModel.person_id, TeamMemberModel.estado)
        .join(TeamModel, TeamModel.id == TeamMemberModel.team_id)
        .filter(TeamModel.ministry_id == ministry.id)
        .all()
    )
    return {person_id for person_id, estado in rows if _plain(estado) not in INACTIVE_MEMBER_STATES}


def band_members(db) -> dict[int, MusicianModel]:
    """Integrantes de la banda por persona. Si alguien todavía no tiene instrumentos guardados,
    aparece sin instrumentos y activo. Quien sale del ministerio deja de aparecer; sus instrumentos
    se conservan por si vuelve."""
    ids = band_person_ids(db)
    if not ids:
        return {}
    saved = {m.person_id: m for m in db.query(MusicianModel).filter(MusicianModel.person_id.in_(ids)).all()}
    return {
        person_id: saved.get(person_id) or MusicianModel(person_id=person_id, instruments_csv="", active=True)
        for person_id in ids
    }


def instruments_of(musician: MusicianModel) -> list[str]:
    return [item for item in (musician.instruments_csv or "").split(",") if item]


def person_names(db, person_ids) -> dict[int, str]:
    ids = {pid for pid in person_ids if pid is not None}
    if not ids:
        return {}
    return {p.id: p.name for p in db.query(PersonModel).filter(PersonModel.id.in_(ids)).all()}


def month_range(month: str) -> tuple[str, str]:
    """Primer día del mes y primer día del mes siguiente (texto ISO, para comparar fechas)."""
    year, number = (int(part) for part in month.split("-"))
    start = date_type(year, number, 1)
    end = date_type(year + (number == 12), number % 12 + 1, 1)
    return start.isoformat(), end.isoformat()


def worship_events(db, month: str) -> list[EventModel]:
    start, end = month_range(month)
    events = (
        db.query(EventModel)
        .filter(EventModel.is_worship.is_(True), EventModel.date >= start, EventModel.date < end)
        .all()
    )
    return sorted(events, key=lambda event: event.date or "")


def event_day(event: EventModel) -> str:
    return (event.date or "")[:10]


def unavailable_days(db, start: str, end: str) -> dict[int, set[str]]:
    rows = (
        db.query(MusicianUnavailabilityModel)
        .filter(MusicianUnavailabilityModel.date >= start, MusicianUnavailabilityModel.date < end)
        .all()
    )
    days: dict[int, set[str]] = {}
    for row in rows:
        days.setdefault(row.person_id, set()).add(row.date)
    return days


def own_person_id(user: UserModel) -> int:
    if not user.person_id:
        raise HTTPException(
            status_code=409,
            detail=(
                "Tu cuenta no está vinculada a una ficha de persona. Pide a un administrador que la vincule."
            ),
        )
    return user.person_id


def serialize_musician(musician: MusicianModel, names: dict[int, str]) -> dict:
    return {
        "id": musician.person_id,  # los integrantes se identifican por persona
        "person_id": musician.person_id,
        "name": names.get(musician.person_id, f"Persona {musician.person_id}"),
        "instruments": instruments_of(musician),
        "active": musician.active,
    }


# ---------------------------------------------------------------------------
# Integrantes
# ---------------------------------------------------------------------------


@router.get("/band-positions")
def list_band_positions():
    return [{"instrument": name, "count": count} for name, count in BAND_POSITIONS.items()]


@router.get("/musicians")
def list_musicians():
    with SessionLocal() as db:
        members = band_members(db)
        names = person_names(db, members)
        items = [serialize_musician(m, names) for m in members.values()]
    return sorted(items, key=lambda item: item["name"].lower())


def _band_source(db) -> dict:
    ministry, automatic = band_ministry(db)
    teams = (
        db.query(TeamModel).filter(TeamModel.ministry_id == ministry.id).order_by(TeamModel.name).all()
        if ministry
        else []
    )
    return {
        "ministry_id": ministry.id if ministry else None,
        "ministry_name": ministry.name if ministry else None,
        "automatic": automatic,
        "teams": [team.name for team in teams],
        "ministries": [
            {"id": item.id, "name": item.name}
            for item in db.query(MinistryModel).order_by(MinistryModel.name).all()
        ],
    }


@router.get("/musicians/source")
def get_band_source():
    with SessionLocal() as db:
        return _band_source(db)


@router.put("/musicians/source")
def set_band_source(payload: BandSourcePayload):
    with SessionLocal() as db:
        if not db.get(MinistryModel, payload.ministry_id):
            raise HTTPException(status_code=404, detail="No existe ese ministerio.")
        setting = db.get(MusicSettingModel, BAND_MINISTRY_KEY) or MusicSettingModel(key=BAND_MINISTRY_KEY)
        setting.value = str(payload.ministry_id)
        db.add(setting)
        db.commit()
        return _band_source(db)


@router.put("/musicians/{person_id}")
def update_musician(person_id: int, payload: MusicianPayload):
    with SessionLocal() as db:
        if person_id not in band_person_ids(db):
            raise HTTPException(
                status_code=404,
                detail=(
                    "Esa persona no está en el ministerio de alabanza. Súmala a uno de sus equipos en "
                    "Administración → Ministerios."
                ),
            )
        musician = db.query(MusicianModel).filter_by(person_id=person_id).first()
        if not musician:
            musician = MusicianModel(person_id=person_id)
            db.add(musician)
        musician.instruments_csv = ",".join(payload.instruments)
        musician.active = payload.active
        db.commit()
        db.refresh(musician)
        return serialize_musician(musician, person_names(db, [person_id]))


# ---------------------------------------------------------------------------
# Disponibilidad
# ---------------------------------------------------------------------------


@router.get("/availability/me")
def my_availability(month: str, current_user: UserModel = Depends(get_current_user)):
    month = _check_month_or_422(month)
    person_id = current_user.person_id
    if not person_id:
        # La pantalla explica que falta vincular la cuenta a una ficha; marcar un día sí da 409.
        return {"person_id": None, "is_musician": False, "unavailable": []}
    start, end = month_range(month)
    with SessionLocal() as db:
        rows = (
            db.query(MusicianUnavailabilityModel)
            .filter(
                MusicianUnavailabilityModel.person_id == person_id,
                MusicianUnavailabilityModel.date >= start,
                MusicianUnavailabilityModel.date < end,
            )
            .order_by(MusicianUnavailabilityModel.date)
            .all()
        )
        is_musician = person_id in band_person_ids(db)
        days = [{"date": row.date, "note": row.note} for row in rows]
    return {"person_id": person_id, "is_musician": is_musician, "unavailable": days}


@router.put("/availability/me")
def set_my_day(payload: DayPayload, current_user: UserModel = Depends(get_current_user)):
    return set_day(own_person_id(current_user), payload)


@router.get("/availability")
def team_availability(month: str):
    month = _check_month_or_422(month)
    start, end = month_range(month)
    with SessionLocal() as db:
        rows = (
            db.query(MusicianUnavailabilityModel)
            .filter(MusicianUnavailabilityModel.date >= start, MusicianUnavailabilityModel.date < end)
            .order_by(MusicianUnavailabilityModel.date)
            .all()
        )
        names = person_names(db, (row.person_id for row in rows))
        return [
            {
                "person_id": row.person_id,
                "name": names.get(row.person_id, ""),
                "date": row.date,
                "note": row.note,
            }
            for row in rows
        ]


@router.put("/availability")
def set_someones_day(payload: DayPayload):
    if payload.person_id is None:
        raise HTTPException(status_code=422, detail="Indica de quién es el día (person_id).")
    return set_day(payload.person_id, payload)


def set_day(person_id: int, payload: DayPayload) -> dict:
    with SessionLocal() as db:
        row = db.query(MusicianUnavailabilityModel).filter_by(person_id=person_id, date=payload.date).first()
        if payload.available:
            if row:
                db.delete(row)
        elif row:
            row.note = payload.note
        else:
            db.add(MusicianUnavailabilityModel(person_id=person_id, date=payload.date, note=payload.note))
        db.commit()
    return {"person_id": person_id, "date": payload.date, "available": payload.available}


def _check_month_or_422(month: str) -> str:
    try:
        return _check_month(month)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


# ---------------------------------------------------------------------------
# Rol mensual
# ---------------------------------------------------------------------------


def positions_by_event(db, event_ids: list[int]) -> dict[int, dict[str, int]]:
    """Puestos propios de cada culto (solo los cultos que los definieron)."""
    if not event_ids:
        return {}
    rows = db.query(BandEventPositionModel).filter(BandEventPositionModel.event_id.in_(event_ids)).all()
    result: dict[int, dict[str, int]] = {}
    for row in rows:
        result.setdefault(row.event_id, {})[row.instrument] = row.count
    return result


def positions_list(counts: Optional[dict[str, int]]) -> list[dict]:
    """Puestos de un culto en el orden de INSTRUMENTS (los que no definió cuentan 0)."""
    if counts is None:
        counts = BAND_POSITIONS
    return [{"instrument": name, "count": counts.get(name, 0)} for name in INSTRUMENTS]


def serialize_assignment(item: BandAssignmentModel, names: dict[int, str], off_that_day: dict) -> dict:
    guest = item.person_id is None
    return {
        "person_id": item.person_id,
        "guest_name": item.guest_name,
        "guest": guest,
        "name": item.guest_name if guest else names.get(item.person_id, ""),
        "instrument": item.instrument,
        # Marcó el día como no disponible (después de armarse el rol, o antes si se acordó).
        "unavailable": (not guest) and item.person_id in off_that_day,
        "agreed": bool(item.agreed),
    }


def schedule_for_month(db, month: str) -> dict:
    events = worship_events(db, month)
    event_ids = [event.id for event in events]
    start, end = month_range(month)
    saved = (
        db.query(BandAssignmentModel).filter(BandAssignmentModel.event_id.in_(event_ids)).all()
        if event_ids
        else []
    )
    own_positions = positions_by_event(db, event_ids)
    off = unavailable_days(db, start, end)
    names = person_names(db, (item.person_id for item in saved))
    by_event: dict[int, list[BandAssignmentModel]] = {}
    for item in saved:
        by_event.setdefault(item.event_id, []).append(item)
    result = []
    for event in events:
        day = event_day(event)
        off_that_day = {pid for pid, days in off.items() if day in days}
        assignments = [serialize_assignment(item, names, off_that_day) for item in by_event.get(event.id, [])]
        positions = positions_list(own_positions.get(event.id))
        result.append(event_entry(event, assignments, positions, saved=bool(assignments)))
    return {"month": month, "positions": list_band_positions(), "events": result}


def event_entry(event: EventModel, assignments: list[dict], positions: list[dict], saved: bool) -> dict:
    order = {name: index for index, name in enumerate(INSTRUMENTS)}
    assignments = sorted(assignments, key=lambda item: (order.get(item["instrument"], 99), item["name"]))
    filled: dict[str, int] = {}
    for item in assignments:
        filled[item["instrument"]] = filled.get(item["instrument"], 0) + 1
    missing = [
        {"instrument": pos["instrument"], "count": pos["count"] - filled.get(pos["instrument"], 0)}
        for pos in positions
        if filled.get(pos["instrument"], 0) < pos["count"]
    ]
    return {
        "event_id": event.id,
        "name": event.name,
        "date": event.date,
        "saved": saved,
        "positions": positions,
        "assignments": assignments,
        "missing": missing,
    }


@router.get("/band-schedule")
def get_band_schedule(month: str):
    month = _check_month_or_422(month)
    with SessionLocal() as db:
        return schedule_for_month(db, month)


def suggest_schedule(db, month: str, replace_saved: bool) -> dict:
    """Reparte los puestos de cada culto entre los músicos disponibles, de forma pareja.

    Para cada puesto se elige, entre quienes tocan ese instrumento, están activos, no marcaron el día
    como no disponible y no tienen ya otro puesto en ese culto, a quien menos veces toca en el mes;
    si empatan, a quien hace más tiempo que no toca, y luego por nombre. Los puestos con menos
    candidatos se llenan primero, para que alguien versátil no se gaste en uno fácil de cubrir.

    Los cultos que ya pasaron no se tocan: quedan como estén.
    """
    today = date_type.today().isoformat()
    current = schedule_for_month(db, month)
    musicians = [m for m in band_members(db).values() if m.active]
    names = person_names(db, (m.person_id for m in musicians))
    start, end = month_range(month)
    off = unavailable_days(db, start, end)
    load = {m.person_id: 0 for m in musicians}
    last_day: dict[int, str] = {}

    # Los cultos ya guardados que se conservan cuentan para repartir la carga.
    keep = {
        entry["event_id"]
        for entry in current["events"]
        if (entry["saved"] and not replace_saved) or entry["date"][:10] < today
    }
    for entry in current["events"]:
        if entry["event_id"] in keep:
            for item in entry["assignments"]:
                if item["person_id"] is None:  # invitado
                    continue
                load[item["person_id"]] = load.get(item["person_id"], 0) + 1
                last_day[item["person_id"]] = max(last_day.get(item["person_id"], ""), entry["date"][:10])

    events = {event.id: event for event in worship_events(db, month)}
    result = []
    for entry in current["events"]:
        event = events[entry["event_id"]]
        if entry["event_id"] in keep:
            result.append(entry)
            continue
        day = event_day(event)
        available = [m for m in musicians if day not in off.get(m.person_id, set())]
        used: set[int] = set()
        assignments: list[dict] = []
        # Cada culto con sus propios puestos (o los de siempre).
        slots = sorted(
            ((pos["instrument"], pos["count"]) for pos in entry["positions"] if pos["count"] > 0),
            key=lambda pair: sum(1 for m in available if pair[0] in instruments_of(m)),
        )
        for instrument, count in slots:
            for _ in range(count):
                candidates = [
                    m for m in available if instrument in instruments_of(m) and m.person_id not in used
                ]
                if not candidates:
                    break
                chosen = min(
                    candidates,
                    key=lambda m: (
                        load[m.person_id],
                        last_day.get(m.person_id, ""),
                        names.get(m.person_id, "").lower(),
                    ),
                )
                used.add(chosen.person_id)
                load[chosen.person_id] += 1
                last_day[chosen.person_id] = day
                assignments.append(
                    {
                        "person_id": chosen.person_id,
                        "guest_name": None,
                        "guest": False,
                        "name": names.get(chosen.person_id, ""),
                        "instrument": instrument,
                        "unavailable": False,
                        "agreed": False,
                    }
                )
        result.append(event_entry(event, assignments, entry["positions"], saved=False))

    totals = sorted(
        ({"person_id": pid, "name": names.get(pid, ""), "count": count} for pid, count in load.items()),
        key=lambda item: (-item["count"], item["name"].lower()),
    )
    return {"month": month, "positions": current["positions"], "events": result, "load": totals}


@router.post("/band-schedule/suggest")
def suggest_band_schedule(payload: SuggestPayload):
    with SessionLocal() as db:
        return suggest_schedule(db, payload.month, payload.replace_saved)


@router.put("/band-schedule/{event_id}")
def save_band(event_id: int, payload: BandPayload):
    with SessionLocal() as db:
        event = db.get(EventModel, event_id)
        if not event or not event.is_worship:
            raise HTTPException(status_code=404, detail="No existe ese culto.")
        day = event_day(event)
        # Puestos del culto: los que vienen, o los que ya tenía (o los de siempre).
        if payload.positions is not None:
            counts = dict.fromkeys(INSTRUMENTS, 0)
            counts.update({pos.instrument: pos.count for pos in payload.positions})
        else:
            counts = positions_by_event(db, [event_id]).get(event_id, dict(BAND_POSITIONS))
        musicians = band_members(db)
        names = person_names(db, (item.person_id for item in payload.assignments))
        seen: set[int] = set()
        guests: set[str] = set()
        for item in payload.assignments:
            if item.guest_name is not None:
                key = item.guest_name.lower()
                if key in guests:
                    raise HTTPException(
                        status_code=409, detail=f"{item.guest_name} ya tiene un puesto en este culto."
                    )
                guests.add(key)
                continue
            name = names.get(item.person_id, f"La persona {item.person_id}")
            musician = musicians.get(item.person_id)
            if musician is None:
                raise HTTPException(status_code=409, detail=f"{name} no está en el equipo de alabanza.")
            if item.instrument not in instruments_of(musician):
                raise HTTPException(status_code=409, detail=f"{name} no toca {item.instrument}.")
            if item.person_id in seen:
                raise HTTPException(status_code=409, detail=f"{name} ya tiene un puesto en este culto.")
            seen.add(item.person_id)
            unavailable = (
                db.query(MusicianUnavailabilityModel).filter_by(person_id=item.person_id, date=day).first()
            )
            if unavailable and not item.agreed:
                raise HTTPException(
                    status_code=409,
                    detail=(
                        f"{name} marcó el {day} como no disponible. "
                        "Si lo hablaron y sí va a tocar, confírmalo como acordado."
                    ),
                )
        filled: dict[str, int] = {}
        for item in payload.assignments:
            filled[item.instrument] = filled.get(item.instrument, 0) + 1
        for instrument, used in filled.items():
            allowed = counts.get(instrument, 0)
            if used > allowed:
                raise HTTPException(
                    status_code=422,
                    detail=f"Hay {used} personas en {instrument}, pero el culto lleva {allowed}.",
                )
        db.query(BandAssignmentModel).filter_by(event_id=event_id).delete()
        db.add_all(
            BandAssignmentModel(
                event_id=event_id,
                person_id=item.person_id,
                guest_name=item.guest_name,
                instrument=item.instrument,
                agreed=item.agreed,
            )
            for item in payload.assignments
        )
        if payload.positions is not None:
            db.query(BandEventPositionModel).filter_by(event_id=event_id).delete()
            if counts != {name: BAND_POSITIONS.get(name, 0) for name in INSTRUMENTS}:
                db.add_all(
                    BandEventPositionModel(event_id=event_id, instrument=name, count=count)
                    for name, count in counts.items()
                )
        db.commit()
        month = day[:7]
        entry = next(e for e in schedule_for_month(db, month)["events"] if e["event_id"] == event_id)
    return entry


@router.get("/band-schedule/me")
def my_band_schedule(month: str, current_user: UserModel = Depends(get_current_user)):
    """Cultos del mes en los que toca la persona de la cuenta."""
    month = _check_month_or_422(month)
    person_id = current_user.person_id
    if not person_id:
        return []
    with SessionLocal() as db:
        schedule = schedule_for_month(db, month)
    return [
        {**entry, "my_instrument": mine["instrument"]}
        for entry in schedule["events"]
        for mine in entry["assignments"]
        if mine["person_id"] == person_id
    ]
