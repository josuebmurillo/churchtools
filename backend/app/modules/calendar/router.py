from typing import Optional

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, ConfigDict
from sqlalchemy import Column, Integer, String
from sqlalchemy.orm import declarative_base

from app.core.db import SessionLocal, engine
from app.core.fields import Name, OptionalIsoDate

router = APIRouter()


Base = declarative_base()


class FacilityModel(Base):
    __tablename__ = "facilities"
    id = Column(Integer, primary_key=True, index=True)
    name = Column(String, nullable=False)
    location = Column(String, nullable=True)
    capacity = Column(Integer, nullable=True)


class ReservationModel(Base):
    __tablename__ = "reservations"
    id = Column(Integer, primary_key=True, index=True)
    facility_id = Column(Integer, nullable=False, index=True)
    event_id = Column(Integer, nullable=True, index=True)
    inicio = Column(String, nullable=True)
    fin = Column(String, nullable=True)
    responsable_person_id = Column(Integer, nullable=True)
    estado = Column(String, nullable=True)


def init_db():
    Base.metadata.create_all(bind=engine)


class FacilityCreate(BaseModel):
    name: Name
    location: Optional[str] = None
    capacity: Optional[int] = None


class Facility(FacilityCreate):
    id: int
    model_config = ConfigDict(from_attributes=True)


class ReservationCreate(BaseModel):
    facility_id: int
    event_id: Optional[int] = None
    inicio: OptionalIsoDate = None
    fin: OptionalIsoDate = None
    responsable_person_id: Optional[int] = None
    estado: Optional[str] = None


class Reservation(ReservationCreate):
    id: int
    model_config = ConfigDict(from_attributes=True)


START_AFTER_END = "La hora de inicio de la reserva debe ser antes de la hora de fin"


def overlap_message(db, overlap: ReservationModel) -> str:
    """Mensaje para el usuario: qué espacio, en qué horario y para qué evento ya está tomado."""
    facility = db.get(FacilityModel, overlap.facility_id)
    facility_name = facility.name if facility else "El espacio"
    start = (overlap.inicio or "").split("T")[-1][:5]
    end = (overlap.fin or "").split("T")[-1][:5]
    event_name = None
    if overlap.event_id:
        from app.modules.events.router import EventModel  # import diferido: evita ciclos entre módulos

        event = db.get(EventModel, overlap.event_id)
        event_name = event.name if event else None
    suffix = f" para «{event_name}»" if event_name else ""
    return f"{facility_name} ya está reservado de {start} a {end}{suffix}. Elige otro espacio u horario."


@router.get("/health")
def health():
    return {"status": "ok", "service": "calendar"}


@router.get("/facilities")
def list_facilities():
    with SessionLocal() as db:
        return db.query(FacilityModel).all()


@router.post("/facilities", response_model=Facility)
def create_facility(payload: FacilityCreate):
    with SessionLocal() as db:
        facility = FacilityModel(**payload.dict())
        db.add(facility)
        db.commit()
        db.refresh(facility)
        return facility


@router.get("/facilities/{facility_id}", response_model=Facility)
def get_facility(facility_id: int):
    with SessionLocal() as db:
        facility = db.get(FacilityModel, facility_id)
        if not facility:
            raise HTTPException(status_code=404, detail="Ese espacio no existe.")
        return facility


@router.put("/facilities/{facility_id}", response_model=Facility)
def update_facility(facility_id: int, payload: FacilityCreate):
    with SessionLocal() as db:
        facility = db.get(FacilityModel, facility_id)
        if not facility:
            raise HTTPException(status_code=404, detail="Ese espacio no existe.")
        for key, value in payload.dict().items():
            setattr(facility, key, value)
        db.commit()
        db.refresh(facility)
        return facility


@router.delete("/facilities/{facility_id}")
def delete_facility(facility_id: int):
    with SessionLocal() as db:
        facility = db.get(FacilityModel, facility_id)
        if not facility:
            raise HTTPException(status_code=404, detail="Ese espacio no existe.")
        reservation = db.query(ReservationModel).filter_by(facility_id=facility_id).first()
        if reservation:
            raise HTTPException(status_code=400, detail="Ese espacio tiene reservas; elimínalas primero.")
        db.delete(facility)
        db.commit()
        return {"deleted": True, "id": facility_id}


@router.get("/reservations")
def list_reservations():
    with SessionLocal() as db:
        return db.query(ReservationModel).all()


@router.post("/reservations", response_model=Reservation)
def create_reservation(payload: ReservationCreate):
    with SessionLocal() as db:
        facility = db.get(FacilityModel, payload.facility_id)
        if not facility:
            raise HTTPException(status_code=404, detail="Ese espacio no existe.")
        if payload.inicio and payload.fin and payload.inicio >= payload.fin:
            raise HTTPException(status_code=400, detail=START_AFTER_END)
        if payload.inicio and payload.fin:
            overlap = (
                db.query(ReservationModel)
                .filter(ReservationModel.facility_id == payload.facility_id)
                .filter(ReservationModel.inicio < payload.fin)
                .filter(ReservationModel.fin > payload.inicio)
                .first()
            )
            if overlap:
                raise HTTPException(status_code=409, detail=overlap_message(db, overlap))
        reservation = ReservationModel(**payload.dict())
        db.add(reservation)
        db.commit()
        db.refresh(reservation)
        return reservation


@router.get("/reservations/{reservation_id}", response_model=Reservation)
def get_reservation(reservation_id: int):
    with SessionLocal() as db:
        reservation = db.get(ReservationModel, reservation_id)
        if not reservation:
            raise HTTPException(status_code=404, detail="Esa reserva no existe.")
        return reservation


@router.put("/reservations/{reservation_id}", response_model=Reservation)
def update_reservation(reservation_id: int, payload: ReservationCreate):
    with SessionLocal() as db:
        reservation = db.get(ReservationModel, reservation_id)
        if not reservation:
            raise HTTPException(status_code=404, detail="Esa reserva no existe.")
        facility = db.get(FacilityModel, payload.facility_id)
        if not facility:
            raise HTTPException(status_code=404, detail="Ese espacio no existe.")
        if payload.inicio and payload.fin and payload.inicio >= payload.fin:
            raise HTTPException(status_code=400, detail=START_AFTER_END)
        if payload.inicio and payload.fin:
            overlap = (
                db.query(ReservationModel)
                .filter(ReservationModel.facility_id == payload.facility_id)
                .filter(ReservationModel.inicio < payload.fin)
                .filter(ReservationModel.fin > payload.inicio)
                .filter(ReservationModel.id != reservation_id)
                .first()
            )
            if overlap:
                raise HTTPException(status_code=409, detail=overlap_message(db, overlap))
        for key, value in payload.dict().items():
            setattr(reservation, key, value)
        db.commit()
        db.refresh(reservation)
        return reservation


@router.delete("/reservations/{reservation_id}")
def delete_reservation(reservation_id: int):
    with SessionLocal() as db:
        reservation = db.get(ReservationModel, reservation_id)
        if not reservation:
            raise HTTPException(status_code=404, detail="Esa reserva no existe.")
        db.delete(reservation)
        db.commit()
        return {"deleted": True, "id": reservation_id}
