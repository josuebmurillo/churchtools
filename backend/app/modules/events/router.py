from datetime import datetime, timedelta, timezone
from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import Boolean, Column, Integer, String, UniqueConstraint, inspect, text
from sqlalchemy.orm import declarative_base

from app.core.db import SessionLocal, engine
from app.core.fields import Name, OptionalIsoDate
from app.modules.security.router import UserModel, get_current_user

router = APIRouter()


Base = declarative_base()


class EventModel(Base):
    __tablename__ = "events"
    id = Column(Integer, primary_key=True, index=True)
    name = Column(String, nullable=False)
    date = Column(String, nullable=True, index=True)
    ministry_id = Column(Integer, nullable=True)
    schedule = Column(String, nullable=True)
    is_worship = Column(Boolean, nullable=False, default=False)
    # A quién va dirigido: "general" (toda la iglesia), "ministry" (ministry_id y sus
    # sub-ministerios) o "team" (team_id). ministry_id sigue siendo el ministerio que organiza.
    audience = Column(String, nullable=False, default="general")
    team_id = Column(Integer, nullable=True)


class EventScheduleModel(Base):
    __tablename__ = "event_schedules"
    id = Column(Integer, primary_key=True, index=True)
    event_id = Column(Integer, nullable=False, index=True)
    inicio = Column(String, nullable=True)
    fin = Column(String, nullable=True)
    tipo = Column(String, nullable=True)
    observacion = Column(String, nullable=True)
    encargado_person_id = Column(Integer, nullable=True)


class EventAssignmentModel(Base):
    __tablename__ = "event_assignments"
    id = Column(Integer, primary_key=True, index=True)
    event_id = Column(Integer, nullable=False, index=True)
    team_id = Column(Integer, nullable=False)
    responsable_person_id = Column(Integer, nullable=True)


class EventGuestModel(Base):
    """Persona invitada a un evento aunque no sea del ministerio o equipo al que va dirigido."""

    __tablename__ = "event_guests"
    __table_args__ = (UniqueConstraint("event_id", "person_id", name="uq_event_guest"),)
    id = Column(Integer, primary_key=True, index=True)
    event_id = Column(Integer, nullable=False, index=True)
    person_id = Column(Integer, nullable=False, index=True)
    added_by_user_id = Column(Integer, nullable=True)
    created_at = Column(String, nullable=True)


class EventRsvpModel(Base):
    """Respuesta de una persona a un evento: confirmado, tal_vez o no_asiste."""

    __tablename__ = "event_rsvps"
    __table_args__ = (UniqueConstraint("event_id", "person_id", name="uq_event_rsvp"),)
    id = Column(Integer, primary_key=True, index=True)
    event_id = Column(Integer, nullable=False, index=True)
    person_id = Column(Integer, nullable=False, index=True)
    status = Column(String, nullable=False)
    note = Column(String, nullable=True)
    updated_at = Column(String, nullable=True)


def init_db():
    Base.metadata.create_all(bind=engine)
    ensure_events_is_worship_column()
    ensure_events_audience_columns()
    ensure_event_schedules_extra_columns()


def ensure_events_is_worship_column():
    inspector = inspect(engine)
    table_names = inspector.get_table_names()
    if "events" not in table_names:
        return

    columns = {column["name"] for column in inspector.get_columns("events")}
    if "is_worship" in columns:
        return

    with engine.begin() as connection:
        if engine.dialect.name == "sqlite":
            connection.execute(text("ALTER TABLE events ADD COLUMN is_worship BOOLEAN DEFAULT 0"))
            connection.execute(text("UPDATE events SET is_worship = 0 WHERE is_worship IS NULL"))
        else:
            connection.execute(
                text("ALTER TABLE events ADD COLUMN IF NOT EXISTS is_worship BOOLEAN DEFAULT FALSE")
            )
            connection.execute(text("UPDATE events SET is_worship = FALSE WHERE is_worship IS NULL"))


def ensure_events_audience_columns():
    inspector = inspect(engine)
    if "events" not in inspector.get_table_names():
        return
    columns = {column["name"] for column in inspector.get_columns("events")}
    if_not_exists = "" if engine.dialect.name == "sqlite" else "IF NOT EXISTS "
    with engine.begin() as connection:
        if "audience" not in columns:
            connection.execute(
                text(f"ALTER TABLE events ADD COLUMN {if_not_exists}audience VARCHAR DEFAULT 'general'")
            )
            connection.execute(text("UPDATE events SET audience = 'general' WHERE audience IS NULL"))
        if "team_id" not in columns:
            connection.execute(text(f"ALTER TABLE events ADD COLUMN {if_not_exists}team_id INTEGER"))


def ensure_event_schedules_extra_columns():
    inspector = inspect(engine)
    table_names = inspector.get_table_names()
    if "event_schedules" not in table_names:
        return

    columns = {column["name"] for column in inspector.get_columns("event_schedules")}
    with engine.begin() as connection:
        if "observacion" not in columns:
            if engine.dialect.name == "sqlite":
                connection.execute(text("ALTER TABLE event_schedules ADD COLUMN observacion VARCHAR"))
            else:
                connection.execute(
                    text("ALTER TABLE event_schedules ADD COLUMN IF NOT EXISTS observacion VARCHAR")
                )

        if "encargado_person_id" not in columns:
            if engine.dialect.name == "sqlite":
                connection.execute(text("ALTER TABLE event_schedules ADD COLUMN encargado_person_id INTEGER"))
            else:
                connection.execute(
                    text("ALTER TABLE event_schedules ADD COLUMN IF NOT EXISTS encargado_person_id INTEGER")
                )


class EventCreate(BaseModel):
    name: Name
    date: OptionalIsoDate = None
    ministry_id: Optional[int] = None
    schedule: Optional[str] = None
    is_worship: bool = False
    audience: Literal["general", "ministry", "team"] = "general"
    team_id: Optional[int] = None


class Event(EventCreate):
    id: int
    model_config = ConfigDict(from_attributes=True)


class EventScheduleCreate(BaseModel):
    event_id: int
    inicio: OptionalIsoDate = None
    fin: OptionalIsoDate = None
    tipo: Optional[str] = None
    observacion: Optional[str] = None
    encargado_person_id: Optional[int] = None


class EventSchedule(EventScheduleCreate):
    id: int
    model_config = ConfigDict(from_attributes=True)


class EventAssignmentCreate(BaseModel):
    event_id: int
    team_id: int
    responsable_person_id: Optional[int] = None


class EventAssignment(EventAssignmentCreate):
    id: int
    model_config = ConfigDict(from_attributes=True)


def is_worship_timeline_type(value: Optional[str]) -> bool:
    if not value:
        return False
    normalized = value.strip().lower()
    return (
        normalized == "worship"
        or "alabanza" in normalized
        or "adoracion" in normalized
        or "adoración" in normalized
    )


def event_has_worship_schedule(db, event_id: int) -> bool:
    schedules = db.query(EventScheduleModel).filter_by(event_id=event_id).all()
    return any(is_worship_timeline_type(schedule.tipo) for schedule in schedules)


def sync_repertoire_for_event(db, event_id: int) -> None:
    """Crea el setlist del evento si tiene un cronograma de alabanza; si no, lo elimina.

    Llamada directa al módulo de música (antes era HTTP a otro microservicio).
    Import diferido para evitar un ciclo: music también consulta events.
    """
    from app.modules.music import router as music

    has_worship_schedule = event_has_worship_schedule(db, event_id)
    with SessionLocal() as music_db:
        if has_worship_schedule:
            music.ensure_repertoire_for_event(music_db, event_id)
        else:
            music.delete_repertoires_for_event(music_db, event_id)
        music_db.commit()


@router.get("/health")
def health():
    return {"status": "ok", "service": "events"}


@router.get("/events")
def list_events():
    with SessionLocal() as db:
        return db.query(EventModel).all()


def validate_audience(payload: EventCreate) -> dict:
    """Revisa que el ministerio o equipo indicado exista y devuelve los datos a guardar."""
    from app.modules.ministries import router as ministries

    data = payload.dict()
    if payload.audience == "general":
        data["team_id"] = None
        return data
    with SessionLocal() as db:
        if payload.audience == "team":
            team = db.get(ministries.TeamModel, payload.team_id) if payload.team_id else None
            if not team:
                raise HTTPException(status_code=400, detail="Elige el equipo al que va dirigido el evento.")
            if data.get("ministry_id") is None:
                data["ministry_id"] = team.ministry_id
            return data
        ministry = db.get(ministries.MinistryModel, payload.ministry_id) if payload.ministry_id else None
        if not ministry:
            raise HTTPException(status_code=400, detail="Elige el ministerio al que va dirigido el evento.")
        data["team_id"] = None
        return data


@router.post("/events", response_model=Event)
def create_event(payload: EventCreate):
    data = validate_audience(payload)
    with SessionLocal() as db:
        event = EventModel(**data)
        db.add(event)
        db.commit()
        db.refresh(event)
        return event


@router.get("/events/{event_id}", response_model=Event)
def get_event(event_id: int):
    with SessionLocal() as db:
        event = db.get(EventModel, event_id)
        if not event:
            raise HTTPException(status_code=404, detail="Ese evento ya no existe.")
        return event


@router.put("/events/{event_id}", response_model=Event)
def update_event(event_id: int, payload: EventCreate):
    data = validate_audience(payload)
    with SessionLocal() as db:
        event = db.get(EventModel, event_id)
        if not event:
            raise HTTPException(status_code=404, detail="Ese evento ya no existe.")
        for key, value in data.items():
            setattr(event, key, value)
        db.commit()
        db.refresh(event)
        return event


def release_event_links(db, event_id: int) -> None:
    """Al borrar un evento se libera su espacio y se van sus turnos y su banda.

    La asistencia es historia: si ya se registró por persona, el evento no se borra; los totales se
    conservan con su fecha, sin el evento.
    """
    from app.modules.calendar.router import ReservationModel
    from app.modules.music.bands import BandAssignmentModel, BandEventPositionModel
    from app.modules.people.router import AttendanceModel
    from app.modules.reports.router import AttendanceSnapshotModel, ParticipationSnapshotModel
    from app.modules.volunteers.router import ShiftAssignmentModel, ShiftModel

    if db.query(AttendanceModel.id).filter_by(event_id=event_id).first():
        raise HTTPException(
            status_code=409, detail="Ese evento tiene asistencia registrada y no se puede eliminar."
        )
    shift_ids = [shift_id for (shift_id,) in db.query(ShiftModel.id).filter_by(event_id=event_id)]
    if shift_ids:
        db.query(ShiftAssignmentModel).filter(ShiftAssignmentModel.shift_id.in_(shift_ids)).delete()
        db.query(ShiftModel).filter(ShiftModel.id.in_(shift_ids)).delete()
    for model in (ReservationModel, BandAssignmentModel, BandEventPositionModel):
        db.query(model).filter_by(event_id=event_id).delete()
    for model in (AttendanceSnapshotModel, ParticipationSnapshotModel):
        db.query(model).filter_by(event_id=event_id).update({"event_id": None})


@router.delete("/events/{event_id}")
def delete_event(event_id: int):
    with SessionLocal() as db:
        event = db.get(EventModel, event_id)
        if not event:
            raise HTTPException(status_code=404, detail="Ese evento ya no existe.")
        release_event_links(db, event_id)
        schedules = db.query(EventScheduleModel).filter_by(event_id=event_id).all()
        assignments = db.query(EventAssignmentModel).filter_by(event_id=event_id).all()
        for schedule in schedules:
            db.delete(schedule)
        for assignment in assignments:
            db.delete(assignment)
        db.query(EventGuestModel).filter_by(event_id=event_id).delete()
        db.query(EventRsvpModel).filter_by(event_id=event_id).delete()
        db.delete(event)
        db.commit()
        sync_repertoire_for_event(db, event_id)
        return {"deleted": True, "id": event_id}


@router.get("/event-schedules")
def list_schedules():
    with SessionLocal() as db:
        return db.query(EventScheduleModel).all()


@router.post("/event-schedules", response_model=EventSchedule)
def create_schedule(payload: EventScheduleCreate):
    with SessionLocal() as db:
        event = db.get(EventModel, payload.event_id)
        if not event:
            raise HTTPException(status_code=404, detail="Ese evento ya no existe.")
        if payload.inicio and payload.fin and payload.inicio >= payload.fin:
            raise HTTPException(status_code=400, detail="El bloque debe empezar antes de terminar.")
        schedule = EventScheduleModel(**payload.dict())
        db.add(schedule)
        db.commit()
        db.refresh(schedule)
        sync_repertoire_for_event(db, payload.event_id)
        return schedule


@router.get("/event-schedules/{schedule_id}", response_model=EventSchedule)
def get_schedule(schedule_id: int):
    with SessionLocal() as db:
        schedule = db.get(EventScheduleModel, schedule_id)
        if not schedule:
            raise HTTPException(status_code=404, detail="Ese bloque del cronograma no existe.")
        return schedule


@router.put("/event-schedules/{schedule_id}", response_model=EventSchedule)
def update_schedule(schedule_id: int, payload: EventScheduleCreate):
    with SessionLocal() as db:
        schedule = db.get(EventScheduleModel, schedule_id)
        if not schedule:
            raise HTTPException(status_code=404, detail="Ese bloque del cronograma no existe.")
        previous_event_id = schedule.event_id
        event = db.get(EventModel, payload.event_id)
        if not event:
            raise HTTPException(status_code=404, detail="Ese evento ya no existe.")
        if payload.inicio and payload.fin and payload.inicio >= payload.fin:
            raise HTTPException(status_code=400, detail="El bloque debe empezar antes de terminar.")
        for key, value in payload.dict().items():
            setattr(schedule, key, value)
        db.commit()
        db.refresh(schedule)
        sync_repertoire_for_event(db, previous_event_id)
        if payload.event_id != previous_event_id:
            sync_repertoire_for_event(db, payload.event_id)
        return schedule


@router.delete("/event-schedules/{schedule_id}")
def delete_schedule(schedule_id: int):
    with SessionLocal() as db:
        schedule = db.get(EventScheduleModel, schedule_id)
        if not schedule:
            raise HTTPException(status_code=404, detail="Ese bloque del cronograma no existe.")
        event_id = schedule.event_id
        db.delete(schedule)
        db.commit()
        sync_repertoire_for_event(db, event_id)
        return {"deleted": True, "id": schedule_id}


@router.get("/event-assignments")
def list_assignments():
    with SessionLocal() as db:
        return db.query(EventAssignmentModel).all()


@router.post("/event-assignments", response_model=EventAssignment)
def create_assignment(payload: EventAssignmentCreate):
    with SessionLocal() as db:
        event = db.get(EventModel, payload.event_id)
        if not event:
            raise HTTPException(status_code=404, detail="Ese evento ya no existe.")
        assignment = EventAssignmentModel(**payload.dict())
        db.add(assignment)
        db.commit()
        db.refresh(assignment)
        return assignment


@router.get("/event-assignments/{assignment_id}", response_model=EventAssignment)
def get_assignment(assignment_id: int):
    with SessionLocal() as db:
        assignment = db.get(EventAssignmentModel, assignment_id)
        if not assignment:
            raise HTTPException(status_code=404, detail="Esa asignación no existe.")
        return assignment


@router.put("/event-assignments/{assignment_id}", response_model=EventAssignment)
def update_assignment(assignment_id: int, payload: EventAssignmentCreate):
    with SessionLocal() as db:
        assignment = db.get(EventAssignmentModel, assignment_id)
        if not assignment:
            raise HTTPException(status_code=404, detail="Esa asignación no existe.")
        event = db.get(EventModel, payload.event_id)
        if not event:
            raise HTTPException(status_code=404, detail="Ese evento ya no existe.")
        for key, value in payload.dict().items():
            setattr(assignment, key, value)
        db.commit()
        db.refresh(assignment)
        return assignment


@router.delete("/event-assignments/{assignment_id}")
def delete_assignment(assignment_id: int):
    with SessionLocal() as db:
        assignment = db.get(EventAssignmentModel, assignment_id)
        if not assignment:
            raise HTTPException(status_code=404, detail="Esa asignación no existe.")
        db.delete(assignment)
        db.commit()
        return {"deleted": True, "id": assignment_id}


# ---------------------------------------------------------------------------
# Invitados y confirmaciones de asistencia
#
# Un evento va dirigido a toda la iglesia, a un ministerio (con sus sub-ministerios) o a un
# equipo. Quien pertenece a ese grupo está invitado; el admin puede sumar personas sueltas
# (event_guests). Cada invitado confirma desde "Mi agenda" (event_rsvps).
# ---------------------------------------------------------------------------

RSVP_STATUSES = ("confirmado", "tal_vez", "no_asiste")
INACTIVE_MEMBER_STATES = {"inactivo", "inactiva", "baja", "retirado", "retirada"}
GUEST_REASON = "Invitación individual"
# Costa Rica no cambia de hora: UTC-6 todo el año. Sirve para separar "próximos" de "pasados".
LOCAL_TZ = timezone(timedelta(hours=-6))


def local_today() -> str:
    return datetime.now(LOCAL_TZ).date().isoformat()


def now_iso() -> str:
    return datetime.now(LOCAL_TZ).replace(microsecond=0).isoformat()


def labelled(kind: str, name: str) -> str:
    """ "Equipo Alabanza"; si el nombre ya empieza con el tipo ("Equipo Jóvenes"), no se repite."""
    name = (name or "").strip()
    if not name:
        return kind
    return name if name.lower().startswith(kind.lower()) else f"{kind} {name}"


def is_active_member(member) -> bool:
    return (member.estado or "").strip().lower() not in INACTIVE_MEMBER_STATES


def ministry_tree(db, ministry_id: int) -> set[int]:
    """El ministerio y todos sus sub-ministerios."""
    from app.modules.ministries import router as ministries

    children: dict[int, list[int]] = {}
    for ministry in db.query(ministries.MinistryModel).all():
        if ministry.parent_id is not None:
            children.setdefault(ministry.parent_id, []).append(ministry.id)
    found, pending = set(), [ministry_id]
    while pending:
        current = pending.pop()
        if current in found:
            continue
        found.add(current)
        pending.extend(children.get(current, []))
    return found


def ministry_ancestors(db, ministry_ids: set[int]) -> set[int]:
    """Los ministerios indicados y todos sus ministerios padre."""
    from app.modules.ministries import router as ministries

    parents = {m.id: m.parent_id for m in db.query(ministries.MinistryModel).all()}
    found: set[int] = set()
    for ministry_id in ministry_ids:
        current = ministry_id
        while current is not None and current not in found:
            found.add(current)
            current = parents.get(current)
    return found


def audience_label(db, event: EventModel) -> str:
    from app.modules.ministries import router as ministries

    if event.audience == "team" and event.team_id:
        team = db.get(ministries.TeamModel, event.team_id)
        return labelled("Equipo", team.name) if team else "Equipo"
    if event.audience == "ministry" and event.ministry_id:
        ministry = db.get(ministries.MinistryModel, event.ministry_id)
        return labelled("Ministerio", ministry.name) if ministry else "Ministerio"
    return "Toda la iglesia"


def group_invitees(db, event: EventModel) -> dict[int, list[str]]:
    """Personas invitadas por pertenecer al grupo del evento, con el motivo (equipo/ministerio)."""
    from app.modules.ministries import router as ministries
    from app.modules.people import router as people

    reasons: dict[int, list[str]] = {}
    if (event.audience or "general") == "general":
        for (person_id,) in db.query(people.PersonModel.id).all():
            reasons[person_id] = ["Toda la iglesia"]
        return reasons
    Team, Member = ministries.TeamModel, ministries.TeamMemberModel
    if event.audience == "team":
        team_ids = {event.team_id} if event.team_id else set()
    else:
        tree = ministry_tree(db, event.ministry_id) if event.ministry_id else set()
        team_ids = {t.id for t in db.query(Team).filter(Team.ministry_id.in_(tree))} if tree else set()
    if not team_ids:
        return reasons
    teams = {t.id: t.name for t in db.query(Team).filter(Team.id.in_(team_ids))}
    members = db.query(Member).filter(Member.team_id.in_(team_ids)).all()
    for member in members:
        if not is_active_member(member):
            continue
        label = labelled("Equipo", str(teams.get(member.team_id, member.team_id)))
        current = reasons.setdefault(member.person_id, [])
        if label not in current:
            current.append(label)
    return reasons


def person_is_invited(db, event: EventModel, person_id: int) -> list[str]:
    """Motivos por los que la persona está invitada (vacío si no lo está)."""
    return person_scope_reasons(db, person_id, [event]).get(event.id, [])


def person_scope_reasons(db, person_id: int, events: list[EventModel]) -> dict[int, list[str]]:
    """Para cada evento, por qué la persona está invitada. Calcula sus equipos una sola vez."""
    from app.modules.ministries import router as ministries

    rows = db.query(ministries.TeamMemberModel).filter_by(person_id=person_id).all()
    memberships = [m for m in rows if is_active_member(m)]
    team_ids = {m.team_id for m in memberships}
    teams = (
        {t.id: t for t in db.query(ministries.TeamModel).filter(ministries.TeamModel.id.in_(team_ids))}
        if team_ids
        else {}
    )
    # Ministerios de sus equipos y todos sus padres: quien sirve en un sub-ministerio también
    # está en los eventos del ministerio de arriba.
    team_ministries = {t.ministry_id for t in teams.values() if t.ministry_id is not None}
    ministry_ids = ministry_ancestors(db, team_ministries) if team_ministries else set()
    ministry_names = (
        {
            m.id: m.name
            for m in db.query(ministries.MinistryModel).filter(ministries.MinistryModel.id.in_(ministry_ids))
        }
        if ministry_ids
        else {}
    )
    guest_events = {g.event_id for g in db.query(EventGuestModel).filter_by(person_id=person_id).all()}
    shifts = person_shifts(db, person_id)

    result: dict[int, list[str]] = {}
    for event in events:
        reasons: list[str] = []
        audience = event.audience or "general"
        if audience == "general":
            reasons.append("Toda la iglesia")
        elif audience == "team" and event.team_id in team_ids:
            reasons.append(labelled("Equipo", teams[event.team_id].name))
        elif audience == "ministry" and event.ministry_id in ministry_ids:
            reasons.append(labelled("Ministerio", ministry_names.get(event.ministry_id, "")))
        if event.id in guest_events:
            reasons.append(GUEST_REASON)
        for shift in shifts.get(event.id, []):
            label = f"Turno: {shift['role']}"
            if label not in reasons:
                reasons.append(label)
        if reasons:
            result[event.id] = reasons
    return result


def person_shifts(db, person_id: int) -> dict[int, list[dict]]:
    """Turnos de servicio de la persona por evento (rol, horario y estado), sin los cancelados."""
    from app.modules.volunteers import router as volunteers

    Assignment, Shift, Role = (
        volunteers.ShiftAssignmentModel,
        volunteers.ShiftModel,
        volunteers.VolunteerRoleModel,
    )
    rows = (
        db.query(Assignment, Shift, Role)
        .join(Shift, Shift.id == Assignment.shift_id)
        .join(Role, Role.id == Shift.role_id)
        .filter(Assignment.person_id == person_id)
        .all()
    )
    found: dict[int, list[dict]] = {}
    for assignment, shift, role in sorted(rows, key=lambda row: (row[1].inicio or "", row[1].id)):
        if assignment.estado == "cancelado":
            continue
        found.setdefault(shift.event_id, []).append(
            {"role": role.name, "inicio": shift.inicio, "fin": shift.fin, "estado": assignment.estado}
        )
    return found


def person_for_user(user: UserModel) -> Optional[int]:
    """La persona vinculada a la cuenta. El vínculo lo decide un administrador.

    No se busca por correo: quien se registra puede escribir el de otra persona y vería su agenda y
    sus consejerías.
    """
    return user.person_id


def schedules_by_event(db, event_ids: list[int]) -> dict[int, list[dict]]:
    found: dict[int, list[dict]] = {}
    if not event_ids:
        return found
    rows = db.query(EventScheduleModel).filter(EventScheduleModel.event_id.in_(event_ids)).all()
    for row in sorted(rows, key=lambda r: (r.inicio or "", r.id)):
        found.setdefault(row.event_id, []).append(
            {"inicio": row.inicio, "fin": row.fin, "tipo": row.tipo, "observacion": row.observacion}
        )
    return found


class RsvpPayload(BaseModel):
    status: Literal["confirmado", "tal_vez", "no_asiste"]
    note: Optional[str] = Field(default=None, max_length=300)


class GuestPayload(BaseModel):
    person_id: int


@router.get("/my-agenda")
def my_agenda(current_user: UserModel = Depends(get_current_user)):
    """Eventos a los que está invitada la persona de la cuenta: los próximos y los últimos 30 días."""
    person_id = person_for_user(current_user)
    if person_id is None:
        return {"linked": False, "person": None, "upcoming": [], "past": []}
    from app.modules.people import router as people

    today = local_today()
    since = (datetime.now(LOCAL_TZ).date() - timedelta(days=30)).isoformat()
    with SessionLocal() as db:
        person = db.get(people.PersonModel, person_id)
        events = db.query(EventModel).filter(EventModel.date >= since).all()
        reasons = person_scope_reasons(db, person_id, events)
        invited = [e for e in events if e.id in reasons]
        rsvps = {r.event_id: r for r in db.query(EventRsvpModel).filter_by(person_id=person_id).all()}
        schedules = schedules_by_event(db, [e.id for e in invited])
        shifts = person_shifts(db, person_id)
        labels = {e.id: audience_label(db, e) for e in invited}

        def item(event: EventModel) -> dict:
            rsvp = rsvps.get(event.id)
            return {
                "id": event.id,
                "name": event.name,
                "date": event.date,
                "audience": event.audience or "general",
                "audience_label": labels[event.id],
                "reasons": reasons[event.id],
                "is_worship": bool(event.is_worship),
                "schedules": schedules.get(event.id, []),
                "shifts": shifts.get(event.id, []),
                "rsvp": rsvp.status if rsvp else None,
                "rsvp_note": rsvp.note if rsvp else None,
            }

        upcoming = sorted((e for e in invited if e.date[:10] >= today), key=lambda e: e.date)
        past = sorted((e for e in invited if e.date[:10] < today), key=lambda e: e.date, reverse=True)
        return {
            "linked": True,
            "person": {"id": person_id, "name": person.name if person else None},
            "upcoming": [item(e) for e in upcoming],
            "past": [item(e) for e in past],
        }


@router.put("/my-agenda/{event_id}/rsvp")
def set_my_rsvp(event_id: int, payload: RsvpPayload, current_user: UserModel = Depends(get_current_user)):
    person_id = person_for_user(current_user)
    if person_id is None:
        raise HTTPException(
            status_code=400,
            detail="Tu cuenta no está vinculada a una persona. Pide a un administrador que la vincule.",
        )
    with SessionLocal() as db:
        event = db.get(EventModel, event_id)
        if not event:
            raise HTTPException(status_code=404, detail="Ese evento ya no existe.")
        if not person_is_invited(db, event, person_id):
            raise HTTPException(status_code=403, detail="No estás invitado a este evento.")
        if event.date and event.date[:10] < local_today():
            raise HTTPException(
                status_code=400, detail="Ese evento ya pasó; no se puede cambiar la respuesta."
            )
        rsvp = db.query(EventRsvpModel).filter_by(event_id=event_id, person_id=person_id).first()
        if rsvp is None:
            rsvp = EventRsvpModel(event_id=event_id, person_id=person_id, status=payload.status)
            db.add(rsvp)
        rsvp.status = payload.status
        rsvp.note = (payload.note or "").strip() or None
        rsvp.updated_at = now_iso()
        db.commit()
        return {"event_id": event_id, "status": rsvp.status, "note": rsvp.note, "updated_at": rsvp.updated_at}


def build_invitee_list(db, event: EventModel) -> dict:
    from app.modules.people import router as people

    reasons = group_invitees(db, event)
    guests = {g.person_id: g for g in db.query(EventGuestModel).filter_by(event_id=event.id).all()}
    for person_id in guests:
        reasons.setdefault(person_id, []).append(GUEST_REASON)
    names = (
        {p.id: p.name for p in db.query(people.PersonModel).filter(people.PersonModel.id.in_(list(reasons)))}
        if reasons
        else {}
    )
    rsvps = {r.person_id: r for r in db.query(EventRsvpModel).filter_by(event_id=event.id).all()}
    invitees = []
    for person_id, person_reasons in reasons.items():
        rsvp = rsvps.get(person_id)
        invitees.append(
            {
                "person_id": person_id,
                "name": names.get(person_id, f"Persona {person_id}"),
                "reasons": person_reasons,
                "individual": person_id in guests,
                "only_individual": person_reasons == [GUEST_REASON],
                "rsvp": rsvp.status if rsvp else None,
                "rsvp_note": rsvp.note if rsvp else None,
                "responded_at": rsvp.updated_at if rsvp else None,
            }
        )
    invitees.sort(key=lambda i: i["name"].lower())
    counts = {status: 0 for status in RSVP_STATUSES}
    counts["sin_respuesta"] = 0
    for invitee in invitees:
        counts[invitee["rsvp"] or "sin_respuesta"] += 1
    return {
        "event_id": event.id,
        "audience": event.audience or "general",
        "audience_label": audience_label(db, event),
        "total": len(invitees),
        "counts": counts,
        "invitees": invitees,
    }


@router.get("/event-invitees/{event_id}")
def list_event_invitees(event_id: int):
    with SessionLocal() as db:
        event = db.get(EventModel, event_id)
        if not event:
            raise HTTPException(status_code=404, detail="Ese evento ya no existe.")
        return build_invitee_list(db, event)


@router.post("/event-invitees/{event_id}/guests")
def add_event_guest(
    event_id: int, payload: GuestPayload, current_user: UserModel = Depends(get_current_user)
):
    from app.modules.people import router as people

    with SessionLocal() as db:
        event = db.get(EventModel, event_id)
        if not event:
            raise HTTPException(status_code=404, detail="Ese evento ya no existe.")
        person = db.get(people.PersonModel, payload.person_id)
        if not person:
            raise HTTPException(status_code=404, detail="Esa persona no existe.")
        if db.query(EventGuestModel).filter_by(event_id=event_id, person_id=payload.person_id).first():
            raise HTTPException(status_code=409, detail=f"{person.name} ya está invitado a este evento.")
        group = group_invitees(db, event).get(payload.person_id)
        if group:
            raise HTTPException(
                status_code=409,
                detail=f"{person.name} ya está invitado por {', '.join(group).lower()}.",
            )
        db.add(
            EventGuestModel(
                event_id=event_id,
                person_id=payload.person_id,
                added_by_user_id=current_user.id,
                created_at=now_iso(),
            )
        )
        db.commit()
        return build_invitee_list(db, event)


@router.delete("/event-invitees/{event_id}/guests/{person_id}")
def remove_event_guest(event_id: int, person_id: int):
    with SessionLocal() as db:
        guest = db.query(EventGuestModel).filter_by(event_id=event_id, person_id=person_id).first()
        if not guest:
            raise HTTPException(
                status_code=404, detail="Esa persona no tiene invitación individual a este evento."
            )
        db.delete(guest)
        event = db.get(EventModel, event_id)
        # Su respuesta deja de contar si ya no está invitada por su grupo.
        if event and not group_invitees(db, event).get(person_id):
            db.query(EventRsvpModel).filter_by(event_id=event_id, person_id=person_id).delete()
        db.commit()
        return build_invitee_list(db, event) if event else {"deleted": True}


# ---------------------------------------------------------------------------
# Líderes de equipo, desde la app de Voluntarios
# ---------------------------------------------------------------------------
# Quien lidera un equipo (rol "Líder" o "Coordinador" en ese equipo, ver ministries/leadership.py)
# crea y borra eventos para su equipo sin entrar a Administración. Solo para sus equipos: si lidera
# uno y es voluntario en otro, solo el primero.


class TeamEventPayload(BaseModel):
    team_id: int
    name: str = Field(min_length=1, max_length=120)
    date: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")
    time: Optional[str] = Field(default=None, pattern=r"^\d{2}:\d{2}$")
    note: Optional[str] = Field(default=None, max_length=300)


def _linked_person_or_400(user: UserModel) -> int:
    person_id = person_for_user(user)
    if person_id is None:
        raise HTTPException(
            status_code=400,
            detail="Tu cuenta no está vinculada a una persona. Pide a un administrador que la vincule.",
        )
    return person_id


@router.get("/my-agenda/teams")
def my_teams(current_user: UserModel = Depends(get_current_user)):
    """Los equipos de la persona, con su rol en cada uno y cuáles lidera."""
    from app.modules.ministries.leadership import person_teams

    person_id = person_for_user(current_user)
    if person_id is None:
        return {"linked": False, "person_id": None, "teams": [], "leads_any": False}
    with SessionLocal() as db:
        teams = person_teams(db, person_id)
    return {
        "linked": True,
        "person_id": person_id,
        "teams": teams,
        "leads_any": any(team["leads"] for team in teams),
    }


def _team_event_item(db, event: EventModel, team_names: dict[int, str]) -> dict:
    invitees = build_invitee_list(db, event)["invitees"]
    counts = {"invitados": len(invitees), "confirmado": 0, "tal_vez": 0, "no_asiste": 0}
    for invitee in invitees:
        if invitee["rsvp"] in counts:
            counts[invitee["rsvp"]] += 1
    return {
        "id": event.id,
        "name": event.name,
        "date": event.date,
        "note": event.schedule,
        "team_id": event.team_id,
        "team_name": team_names.get(event.team_id, ""),
        "counts": counts,
    }


@router.get("/my-agenda/team-events")
def my_team_events(current_user: UserModel = Depends(get_current_user)):
    """Próximos eventos de los equipos que lidera la persona, con cuántos confirmaron."""
    from app.modules.ministries.leadership import person_teams

    person_id = person_for_user(current_user)
    if person_id is None:
        return []
    today = local_today()
    with SessionLocal() as db:
        led = {team["team_id"]: team["team_name"] for team in person_teams(db, person_id) if team["leads"]}
        if not led:
            return []
        events = (
            db.query(EventModel)
            .filter(EventModel.audience == "team", EventModel.team_id.in_(list(led)))
            .all()
        )
        upcoming = sorted((e for e in events if e.date and e.date[:10] >= today), key=lambda e: e.date)
        return [_team_event_item(db, event, led) for event in upcoming]


@router.post("/my-agenda/team-events")
def create_team_event(payload: TeamEventPayload, current_user: UserModel = Depends(get_current_user)):
    from app.modules.ministries.leadership import led_team_ids
    from app.modules.ministries.router import TeamModel

    person_id = _linked_person_or_400(current_user)
    if payload.date < local_today():
        raise HTTPException(status_code=400, detail="Elige una fecha de hoy en adelante.")
    with SessionLocal() as db:
        if payload.team_id not in led_team_ids(db, person_id):
            raise HTTPException(
                status_code=403, detail="Solo puedes crear eventos para los equipos que lideras."
            )
        team = db.get(TeamModel, payload.team_id)
        event = EventModel(
            name=payload.name.strip(),
            date=f"{payload.date}T{payload.time or '00:00'}:00",
            ministry_id=team.ministry_id if team else None,
            schedule=(payload.note or "").strip() or None,
            is_worship=False,
            audience="team",
            team_id=payload.team_id,
        )
        db.add(event)
        db.commit()
        db.refresh(event)
        return _team_event_item(db, event, {payload.team_id: team.name if team else ""})


@router.delete("/my-agenda/team-events/{event_id}")
def delete_team_event(event_id: int, current_user: UserModel = Depends(get_current_user)):
    from app.modules.ministries.leadership import led_team_ids

    person_id = _linked_person_or_400(current_user)
    with SessionLocal() as db:
        event = db.get(EventModel, event_id)
        if not event:
            raise HTTPException(status_code=404, detail="Ese evento ya no existe.")
        if event.audience != "team" or event.team_id not in led_team_ids(db, person_id):
            raise HTTPException(
                status_code=403, detail="Solo puedes borrar eventos de los equipos que lideras."
            )
    return delete_event(event_id)


class MemberRolePayload(BaseModel):
    role_id: Optional[int] = None


def _led_team_or_403(db, person_id: int, team_id: int):
    from app.modules.ministries.leadership import led_team_ids
    from app.modules.ministries.router import TeamModel

    if team_id not in led_team_ids(db, person_id):
        raise HTTPException(status_code=403, detail="Solo puedes ver y ajustar los equipos que lideras.")
    team = db.get(TeamModel, team_id)
    if not team:
        raise HTTPException(status_code=404, detail="Ese equipo ya no existe.")
    return team


def _team_roster(db, team) -> dict:
    from app.modules.ministries.router import TeamMemberModel, TeamRoleModel
    from app.modules.people.router import PersonModel

    members = db.query(TeamMemberModel).filter_by(team_id=team.id).all()
    roles = (
        db.query(TeamRoleModel)
        .filter(TeamRoleModel.ministry_id == team.ministry_id)
        .order_by(TeamRoleModel.level.is_(None), TeamRoleModel.level, TeamRoleModel.name)
        .all()
    )
    role_names = {role.id: role.name for role in roles}
    people = {
        p.id: p.name
        for p in db.query(PersonModel).filter(PersonModel.id.in_([m.person_id for m in members] or [0]))
    }
    roster = [
        {
            "member_id": m.id,
            "person_id": m.person_id,
            "name": people.get(m.person_id, f"Persona {m.person_id}"),
            "role_id": m.role_id,
            "role": role_names.get(m.role_id),
            "estado": m.estado,
        }
        for m in members
    ]
    roster.sort(key=lambda item: item["name"].lower())
    return {
        "team_id": team.id,
        "team_name": team.name,
        "roles": [{"id": role.id, "name": role.name} for role in roles],
        "members": roster,
    }


@router.get("/my-agenda/teams/{team_id}/members")
def my_team_members(team_id: int, current_user: UserModel = Depends(get_current_user)):
    """Integrantes de un equipo que lidera la persona, con su rol, y los roles que puede asignar."""
    person_id = _linked_person_or_400(current_user)
    with SessionLocal() as db:
        return _team_roster(db, _led_team_or_403(db, person_id, team_id))


@router.put("/my-agenda/teams/{team_id}/members/{member_id}")
def set_member_role(
    team_id: int,
    member_id: int,
    payload: MemberRolePayload,
    current_user: UserModel = Depends(get_current_user),
):
    """El líder cambia el rol de alguien de su equipo. No el suyo: así el equipo no se queda sin líder
    por un error; eso lo hace otro líder o Administración."""
    from app.modules.ministries.router import TeamMemberModel, TeamRoleModel

    person_id = _linked_person_or_400(current_user)
    with SessionLocal() as db:
        team = _led_team_or_403(db, person_id, team_id)
        member = db.get(TeamMemberModel, member_id)
        if not member or member.team_id != team_id:
            raise HTTPException(status_code=404, detail="Esa persona no está en el equipo.")
        if member.person_id == person_id:
            raise HTTPException(
                status_code=400,
                detail="No puedes cambiar tu propio rol. Pídelo a otro líder del equipo o a Administración.",
            )
        if payload.role_id is not None:
            role = db.get(TeamRoleModel, payload.role_id)
            if not role or (role.ministry_id and role.ministry_id != team.ministry_id):
                raise HTTPException(status_code=400, detail="Ese rol no es de este ministerio.")
        member.role_id = payload.role_id
        db.commit()
        return _team_roster(db, team)
