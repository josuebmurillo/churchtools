"""Disponibilidad de los músicos y rol mensual de bandas.

- Integrantes (``/musicians``): quién toca en el equipo de alabanza y qué instrumentos.
- Disponibilidad (``/availability``): días que cada músico marca como no disponibles.
- Rol (``/band-schedule``): quién toca qué en cada culto del mes. La sugerencia reparte los
  puestos entre quienes están disponibles, de forma pareja; quien tiene ``music:rol`` la ajusta
  y la guarda culto por culto.

Permisos (ver app/core/permissions.py): marcar la propia disponibilidad pide
``music:disponibilidad``; ver integrantes y el rol basta con cualquier permiso de música; crear el
rol, editar integrantes y ver la disponibilidad de todos pide ``music:rol``.
"""

from datetime import date as date_type
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, field_validator
from sqlalchemy import Boolean, Column, Integer, String, UniqueConstraint, false

from app.core.db import SessionLocal
from app.modules.events.router import EventModel
from app.modules.music.router import Base
from app.modules.people.router import PersonModel
from app.modules.security.router import UserModel, get_current_user

router = APIRouter()

# Puestos de una banda y cuántas personas lleva cada uno en un culto.
BAND_POSITIONS: dict[str, int] = {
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
    person_id = Column(Integer, nullable=False)
    instrument = Column(String, nullable=False)
    # Toca aunque marcó el día como no disponible: quien arma el rol lo acordó con la persona.
    agreed = Column(Boolean, nullable=False, default=False, server_default=false())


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
    person_id: int
    instruments: list[str]
    active: bool = True

    _instruments = field_validator("instruments")(_check_instruments)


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
    person_id: int
    instrument: str
    # Quien arma el rol confirma que lo habló con la persona: va a tocar aunque marcó el día
    # como no disponible.
    agreed: bool = False

    @field_validator("instrument")
    @classmethod
    def _instrument(cls, value: str) -> str:
        return _check_instruments([value])[0]


class BandPayload(BaseModel):
    assignments: list[AssignmentPayload]


# ---------------------------------------------------------------------------
# Ayudas
# ---------------------------------------------------------------------------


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
        "id": musician.id,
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
        musicians = db.query(MusicianModel).all()
        names = person_names(db, (m.person_id for m in musicians))
        items = [serialize_musician(m, names) for m in musicians]
    return sorted(items, key=lambda item: item["name"].lower())


@router.post("/musicians")
def create_musician(payload: MusicianPayload):
    with SessionLocal() as db:
        if not db.get(PersonModel, payload.person_id):
            raise HTTPException(status_code=404, detail="No existe esa persona.")
        if db.query(MusicianModel).filter_by(person_id=payload.person_id).first():
            raise HTTPException(status_code=409, detail="Esa persona ya está en el equipo de alabanza.")
        musician = MusicianModel(
            person_id=payload.person_id, instruments_csv=",".join(payload.instruments), active=payload.active
        )
        db.add(musician)
        db.commit()
        db.refresh(musician)
        return serialize_musician(musician, person_names(db, [musician.person_id]))


@router.put("/musicians/{musician_id}")
def update_musician(musician_id: int, payload: MusicianPayload):
    with SessionLocal() as db:
        musician = db.get(MusicianModel, musician_id)
        if not musician:
            raise HTTPException(status_code=404, detail="No existe ese integrante.")
        musician.instruments_csv = ",".join(payload.instruments)
        musician.active = payload.active
        db.commit()
        db.refresh(musician)
        return serialize_musician(musician, person_names(db, [musician.person_id]))


@router.delete("/musicians/{musician_id}")
def delete_musician(musician_id: int):
    with SessionLocal() as db:
        musician = db.get(MusicianModel, musician_id)
        if not musician:
            raise HTTPException(status_code=404, detail="No existe ese integrante.")
        db.delete(musician)
        db.commit()
    return {"deleted": True, "id": musician_id}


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
        musician = db.query(MusicianModel).filter_by(person_id=person_id).first()
        days = [{"date": row.date, "note": row.note} for row in rows]
    return {"person_id": person_id, "is_musician": musician is not None, "unavailable": days}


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


def schedule_for_month(db, month: str) -> dict:
    events = worship_events(db, month)
    event_ids = [event.id for event in events]
    start, end = month_range(month)
    saved = (
        db.query(BandAssignmentModel).filter(BandAssignmentModel.event_id.in_(event_ids)).all()
        if event_ids
        else []
    )
    off = unavailable_days(db, start, end)
    names = person_names(db, (item.person_id for item in saved))
    by_event: dict[int, list[dict]] = {}
    for item in saved:
        by_event.setdefault(item.event_id, []).append(item)
    result = []
    for event in events:
        day = event_day(event)
        assignments = [
            {
                "person_id": item.person_id,
                "name": names.get(item.person_id, ""),
                "instrument": item.instrument,
                # Marcó el día como no disponible (después de armarse el rol, o antes si se acordó).
                "unavailable": day in off.get(item.person_id, set()),
                "agreed": bool(item.agreed),
            }
            for item in by_event.get(event.id, [])
        ]
        result.append(event_entry(event, assignments, saved=bool(assignments)))
    return {"month": month, "positions": list_band_positions(), "events": result}


def event_entry(event: EventModel, assignments: list[dict], saved: bool) -> dict:
    order = {name: index for index, name in enumerate(INSTRUMENTS)}
    assignments = sorted(assignments, key=lambda item: (order.get(item["instrument"], 99), item["name"]))
    filled: dict[str, int] = {}
    for item in assignments:
        filled[item["instrument"]] = filled.get(item["instrument"], 0) + 1
    missing = [
        {"instrument": name, "count": count - filled.get(name, 0)}
        for name, count in BAND_POSITIONS.items()
        if filled.get(name, 0) < count
    ]
    return {
        "event_id": event.id,
        "name": event.name,
        "date": event.date,
        "saved": saved,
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
    musicians = [m for m in db.query(MusicianModel).all() if m.active]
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
        slots = sorted(
            BAND_POSITIONS.items(),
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
                        "name": names.get(chosen.person_id, ""),
                        "instrument": instrument,
                        "unavailable": False,
                        "agreed": False,
                    }
                )
        result.append(event_entry(event, assignments, saved=False))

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
        musicians = {m.person_id: m for m in db.query(MusicianModel).all()}
        names = person_names(db, (item.person_id for item in payload.assignments))
        seen: set[int] = set()
        for item in payload.assignments:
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
        db.query(BandAssignmentModel).filter_by(event_id=event_id).delete()
        db.add_all(
            BandAssignmentModel(
                event_id=event_id, person_id=item.person_id, instrument=item.instrument, agreed=item.agreed
            )
            for item in payload.assignments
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
