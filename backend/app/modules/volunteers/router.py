from typing import Optional

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, ConfigDict
from sqlalchemy import Column, Integer, String
from sqlalchemy.orm import declarative_base

from app.core.db import SessionLocal, engine
from app.core.fields import Name, OptionalIsoDate

router = APIRouter()


Base = declarative_base()


class VolunteerRoleModel(Base):
    __tablename__ = "volunteer_roles"
    id = Column(Integer, primary_key=True, index=True)
    name = Column(String, nullable=False)
    description = Column(String, nullable=True)


class ShiftModel(Base):
    __tablename__ = "shifts"
    id = Column(Integer, primary_key=True, index=True)
    event_id = Column(Integer, nullable=False, index=True)
    role_id = Column(Integer, nullable=False)
    inicio = Column(String, nullable=True)
    fin = Column(String, nullable=True)


class ShiftAssignmentModel(Base):
    __tablename__ = "shift_assignments"
    id = Column(Integer, primary_key=True, index=True)
    shift_id = Column(Integer, nullable=False, index=True)
    person_id = Column(Integer, nullable=False, index=True)
    estado = Column(String, nullable=True)


def init_db():
    Base.metadata.create_all(bind=engine)


class VolunteerRoleCreate(BaseModel):
    name: Name
    description: Optional[str] = None


class VolunteerRole(VolunteerRoleCreate):
    id: int
    model_config = ConfigDict(from_attributes=True)


class ShiftCreate(BaseModel):
    event_id: int
    role_id: int
    inicio: OptionalIsoDate = None
    fin: OptionalIsoDate = None


class Shift(ShiftCreate):
    id: int
    model_config = ConfigDict(from_attributes=True)


class ShiftAssignmentCreate(BaseModel):
    shift_id: int
    person_id: int
    estado: Optional[str] = None


class ShiftAssignment(ShiftAssignmentCreate):
    id: int
    model_config = ConfigDict(from_attributes=True)


SHIFT_ASSIGNMENT_STATES = {"pendiente", "confirmado", "cancelado"}


def ensure_event_exists(db, event_id: int) -> None:
    from app.modules.events.router import EventModel

    if not db.get(EventModel, event_id):
        raise HTTPException(status_code=404, detail="Ese evento ya no existe.")


def shifts_overlap(first: ShiftModel, second: ShiftModel) -> bool:
    """Dos turnos se cruzan si comparten algún momento. Sin horario completo no se puede saber."""
    if not (first.inicio and first.fin and second.inicio and second.fin):
        return False
    return first.inicio < second.fin and second.inicio < first.fin


def ensure_no_overlap(db, shift: ShiftModel, person_id: int, ignore_assignment_id: int | None = None) -> None:
    """Una persona no puede servir en dos turnos a la misma hora (los cancelados no cuentan)."""
    others = (
        db.query(ShiftAssignmentModel, ShiftModel)
        .join(ShiftModel, ShiftModel.id == ShiftAssignmentModel.shift_id)
        .filter(ShiftAssignmentModel.person_id == person_id, ShiftModel.id != shift.id)
        .all()
    )
    for assignment, other in others:
        if assignment.id == ignore_assignment_id or assignment.estado == "cancelado":
            continue
        if shifts_overlap(shift, other):
            role = db.get(VolunteerRoleModel, other.role_id)
            role_name = role.name if role else "otro rol"
            raise HTTPException(
                status_code=409,
                detail=f"Esa persona ya tiene un turno a esa hora ({role_name}).",
            )


@router.get("/health")
def health():
    return {"status": "ok", "service": "volunteers"}


@router.get("/volunteer-roles")
def list_roles():
    with SessionLocal() as db:
        return db.query(VolunteerRoleModel).all()


@router.post("/volunteer-roles", response_model=VolunteerRole)
def create_role(payload: VolunteerRoleCreate):
    with SessionLocal() as db:
        role = VolunteerRoleModel(**payload.dict())
        db.add(role)
        db.commit()
        db.refresh(role)
        return role


@router.get("/volunteer-roles/{role_id}", response_model=VolunteerRole)
def get_role(role_id: int):
    with SessionLocal() as db:
        role = db.get(VolunteerRoleModel, role_id)
        if not role:
            raise HTTPException(status_code=404, detail="Ese rol no existe.")
        return role


@router.put("/volunteer-roles/{role_id}", response_model=VolunteerRole)
def update_role(role_id: int, payload: VolunteerRoleCreate):
    with SessionLocal() as db:
        role = db.get(VolunteerRoleModel, role_id)
        if not role:
            raise HTTPException(status_code=404, detail="Ese rol no existe.")
        for key, value in payload.dict().items():
            setattr(role, key, value)
        db.commit()
        db.refresh(role)
        return role


@router.delete("/volunteer-roles/{role_id}")
def delete_role(role_id: int):
    with SessionLocal() as db:
        role = db.get(VolunteerRoleModel, role_id)
        if not role:
            raise HTTPException(status_code=404, detail="Ese rol no existe.")
        shift = db.query(ShiftModel).filter_by(role_id=role_id).first()
        if shift:
            raise HTTPException(status_code=400, detail="Ese rol tiene turnos; elimínalos primero.")
        db.delete(role)
        db.commit()
        return {"deleted": True, "id": role_id}


@router.get("/shifts")
def list_shifts():
    with SessionLocal() as db:
        return db.query(ShiftModel).all()


@router.post("/shifts", response_model=Shift)
def create_shift(payload: ShiftCreate):
    with SessionLocal() as db:
        role = db.get(VolunteerRoleModel, payload.role_id)
        if not role:
            raise HTTPException(status_code=404, detail="Ese rol no existe.")
        if payload.inicio and payload.fin and payload.inicio >= payload.fin:
            raise HTTPException(status_code=400, detail="El turno debe empezar antes de terminar.")
        ensure_event_exists(db, payload.event_id)
        shift = ShiftModel(**payload.dict())
        db.add(shift)
        db.commit()
        db.refresh(shift)
        return shift


@router.get("/shifts/{shift_id}", response_model=Shift)
def get_shift(shift_id: int):
    with SessionLocal() as db:
        shift = db.get(ShiftModel, shift_id)
        if not shift:
            raise HTTPException(status_code=404, detail="Ese turno no existe.")
        return shift


@router.put("/shifts/{shift_id}", response_model=Shift)
def update_shift(shift_id: int, payload: ShiftCreate):
    with SessionLocal() as db:
        shift = db.get(ShiftModel, shift_id)
        if not shift:
            raise HTTPException(status_code=404, detail="Ese turno no existe.")
        role = db.get(VolunteerRoleModel, payload.role_id)
        if not role:
            raise HTTPException(status_code=404, detail="Ese rol no existe.")
        if payload.inicio and payload.fin and payload.inicio >= payload.fin:
            raise HTTPException(status_code=400, detail="El turno debe empezar antes de terminar.")
        ensure_event_exists(db, payload.event_id)
        for key, value in payload.dict().items():
            setattr(shift, key, value)
        # Con el horario nuevo, quien ya está asignado no puede quedar en dos turnos a la vez.
        for assignment in db.query(ShiftAssignmentModel).filter_by(shift_id=shift_id).all():
            if assignment.estado != "cancelado":
                ensure_no_overlap(db, shift, assignment.person_id, ignore_assignment_id=assignment.id)
        db.commit()
        db.refresh(shift)
        return shift


@router.delete("/shifts/{shift_id}")
def delete_shift(shift_id: int):
    with SessionLocal() as db:
        shift = db.get(ShiftModel, shift_id)
        if not shift:
            raise HTTPException(status_code=404, detail="Ese turno no existe.")
        # Sus asignaciones se van con él: no quedan personas asignadas a un turno que no existe.
        db.query(ShiftAssignmentModel).filter_by(shift_id=shift_id).delete()
        db.delete(shift)
        db.commit()
        return {"deleted": True, "id": shift_id}


@router.get("/shift-assignments")
def list_assignments():
    with SessionLocal() as db:
        return db.query(ShiftAssignmentModel).all()


@router.post("/shift-assignments", response_model=ShiftAssignment)
def create_assignment(payload: ShiftAssignmentCreate):
    with SessionLocal() as db:
        shift = db.get(ShiftModel, payload.shift_id)
        if not shift:
            raise HTTPException(status_code=404, detail="Ese turno no existe.")
        existing = (
            db.query(ShiftAssignmentModel)
            .filter_by(shift_id=payload.shift_id, person_id=payload.person_id)
            .first()
        )
        if existing:
            raise HTTPException(status_code=400, detail="Esa asignación ya existe.")
        if payload.estado and payload.estado not in SHIFT_ASSIGNMENT_STATES:
            raise HTTPException(status_code=400, detail="Estado de asignación no válido.")
        if payload.estado != "cancelado":
            ensure_no_overlap(db, shift, payload.person_id)
        assignment = ShiftAssignmentModel(**payload.dict())
        db.add(assignment)
        db.commit()
        db.refresh(assignment)
        return assignment


@router.get("/shift-assignments/{assignment_id}", response_model=ShiftAssignment)
def get_assignment(assignment_id: int):
    with SessionLocal() as db:
        assignment = db.get(ShiftAssignmentModel, assignment_id)
        if not assignment:
            raise HTTPException(status_code=404, detail="Esa asignación no existe.")
        return assignment


@router.put("/shift-assignments/{assignment_id}", response_model=ShiftAssignment)
def update_assignment(assignment_id: int, payload: ShiftAssignmentCreate):
    with SessionLocal() as db:
        assignment = db.get(ShiftAssignmentModel, assignment_id)
        if not assignment:
            raise HTTPException(status_code=404, detail="Esa asignación no existe.")
        shift = db.get(ShiftModel, payload.shift_id)
        if not shift:
            raise HTTPException(status_code=404, detail="Ese turno no existe.")
        existing = (
            db.query(ShiftAssignmentModel)
            .filter_by(shift_id=payload.shift_id, person_id=payload.person_id)
            .first()
        )
        if existing and existing.id != assignment_id:
            raise HTTPException(status_code=400, detail="Esa asignación ya existe.")
        if payload.estado and payload.estado not in SHIFT_ASSIGNMENT_STATES:
            raise HTTPException(status_code=400, detail="Estado de asignación no válido.")
        if payload.estado != "cancelado":
            ensure_no_overlap(db, shift, payload.person_id, ignore_assignment_id=assignment_id)
        for key, value in payload.dict().items():
            setattr(assignment, key, value)
        db.commit()
        db.refresh(assignment)
        return assignment


@router.delete("/shift-assignments/{assignment_id}")
def delete_assignment(assignment_id: int):
    with SessionLocal() as db:
        assignment = db.get(ShiftAssignmentModel, assignment_id)
        if not assignment:
            raise HTTPException(status_code=404, detail="Esa asignación no existe.")
        db.delete(assignment)
        db.commit()
        return {"deleted": True, "id": assignment_id}
