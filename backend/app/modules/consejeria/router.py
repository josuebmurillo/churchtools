from datetime import datetime, timedelta, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import Column, Integer, String
from sqlalchemy.orm import declarative_base

from app.core.db import SessionLocal, engine
from app.core.fields import IsoDate
from app.modules.security.router import get_current_user

router = APIRouter()


Base = declarative_base()


class ConsejeriaModel(Base):
    __tablename__ = "consejerias"
    id = Column(Integer, primary_key=True, index=True)
    solicitante_person_id = Column(Integer, nullable=False, index=True)
    # Vacío mientras una solicitud hecha desde Voluntarios espera que le asignen consejero.
    consejero_person_id = Column(Integer, nullable=True)
    fecha = Column(String, nullable=False)
    motivo = Column(String, nullable=False)
    observaciones = Column(String, nullable=True)
    estado = Column(String, nullable=True)


def init_db():
    Base.metadata.create_all(bind=engine)


class ConsejeriaCreate(BaseModel):
    solicitante_person_id: int
    consejero_person_id: Optional[int] = None
    fecha: IsoDate
    motivo: str
    observaciones: Optional[str] = None
    estado: Optional[str] = None


class Consejeria(ConsejeriaCreate):
    id: int
    model_config = ConfigDict(from_attributes=True)


# "solicitada": la pidió la persona desde Voluntarios y espera que le asignen consejero.
CONSEJERIA_STATES = {"solicitada", "abierta", "en_proceso", "cerrada"}


def _check_counselor(payload: ConsejeriaCreate) -> None:
    # Una solicitud que espera, o una que se cerró sin llegar a asignarse, puede no tener consejero.
    if payload.consejero_person_id is None and payload.estado not in ("solicitada", "cerrada"):
        raise HTTPException(status_code=400, detail="Elige quién va a dar la consejería.")


@router.get("/health")
def health():
    return {"status": "ok", "service": "consejeria"}


@router.get("/consejerias")
def list_consejerias(
    solicitante_person_id: Optional[int] = None,
    consejero_person_id: Optional[int] = None,
):
    with SessionLocal() as db:
        query = db.query(ConsejeriaModel)
        if solicitante_person_id:
            query = query.filter(ConsejeriaModel.solicitante_person_id == solicitante_person_id)
        if consejero_person_id:
            query = query.filter(ConsejeriaModel.consejero_person_id == consejero_person_id)
        return query.all()


@router.post("/consejerias", response_model=Consejeria)
def create_consejeria(payload: ConsejeriaCreate):
    with SessionLocal() as db:
        if payload.solicitante_person_id == payload.consejero_person_id:
            raise HTTPException(
                status_code=400,
                detail="Quien aconseja y quien pide la consejería deben ser personas distintas.",
            )
        if payload.estado and payload.estado not in CONSEJERIA_STATES:
            raise HTTPException(status_code=400, detail="Estado de consejería no válido.")
        _check_counselor(payload)
        consejeria = ConsejeriaModel(**payload.dict())
        db.add(consejeria)
        db.commit()
        db.refresh(consejeria)
        return consejeria


@router.get("/consejerias/{consejeria_id}", response_model=Consejeria)
def get_consejeria(consejeria_id: int):
    with SessionLocal() as db:
        consejeria = db.get(ConsejeriaModel, consejeria_id)
        if not consejeria:
            raise HTTPException(status_code=404, detail="Esa consejería no existe.")
        return consejeria


@router.put("/consejerias/{consejeria_id}", response_model=Consejeria)
def update_consejeria(consejeria_id: int, payload: ConsejeriaCreate):
    with SessionLocal() as db:
        consejeria = db.get(ConsejeriaModel, consejeria_id)
        if not consejeria:
            raise HTTPException(status_code=404, detail="Esa consejería no existe.")
        if payload.solicitante_person_id == payload.consejero_person_id:
            raise HTTPException(
                status_code=400,
                detail="Quien aconseja y quien pide la consejería deben ser personas distintas.",
            )
        if payload.estado and payload.estado not in CONSEJERIA_STATES:
            raise HTTPException(status_code=400, detail="Estado de consejería no válido.")
        _check_counselor(payload)
        for key, value in payload.dict().items():
            setattr(consejeria, key, value)
        db.commit()
        db.refresh(consejeria)
        return consejeria


@router.delete("/consejerias/{consejeria_id}")
def delete_consejeria(consejeria_id: int):
    with SessionLocal() as db:
        consejeria = db.get(ConsejeriaModel, consejeria_id)
        if not consejeria:
            raise HTTPException(status_code=404, detail="Esa consejería no existe.")
        db.delete(consejeria)
        db.commit()
        return {"deleted": True, "id": consejeria_id}


@router.get("/consejerias/solicitante/{person_id}")
def list_by_solicitante(person_id: int):
    with SessionLocal() as db:
        return db.query(ConsejeriaModel).filter_by(solicitante_person_id=person_id).all()


@router.get("/consejerias/consejero/{person_id}")
def list_by_consejero(person_id: int):
    with SessionLocal() as db:
        return db.query(ConsejeriaModel).filter_by(consejero_person_id=person_id).all()


# ---------------------------------------------------------------------------
# Solicitudes desde la app de Voluntarios
# ---------------------------------------------------------------------------
# Cualquier persona con sesión pide una consejería para sí misma y ve en qué va. No ve las
# observaciones del consejero: son confidenciales. Asignar consejero y dar seguimiento sigue
# siendo de Administración (admin:consejerias).


class ConsejeriaRequestPayload(BaseModel):
    motivo: str = Field(min_length=3, max_length=500)
    preferencia: Optional[str] = Field(default=None, max_length=200)


def _requester(user) -> int:
    from app.modules.events.router import person_for_user

    person_id = person_for_user(user)
    if person_id is None:
        raise HTTPException(
            status_code=400,
            detail="Tu cuenta no está vinculada a una persona. Pide a un administrador que la vincule.",
        )
    return person_id


def _request_item(db, item: ConsejeriaModel) -> dict:
    from app.modules.people.router import PersonModel

    counselor = db.get(PersonModel, item.consejero_person_id) if item.consejero_person_id else None
    return {
        "id": item.id,
        "fecha": item.fecha,
        "motivo": item.motivo,
        "estado": item.estado or "abierta",
        "consejero": counselor.name if counselor else None,
    }


@router.get("/my-requests")
def my_requests(current_user=Depends(get_current_user)):
    person_id = _requester(current_user)
    with SessionLocal() as db:
        rows = db.query(ConsejeriaModel).filter_by(solicitante_person_id=person_id).all()
        rows.sort(key=lambda row: (row.fecha or "", row.id), reverse=True)
        return [_request_item(db, row) for row in rows]


@router.post("/my-requests")
def request_consejeria(payload: ConsejeriaRequestPayload, current_user=Depends(get_current_user)):
    person_id = _requester(current_user)
    with SessionLocal() as db:
        pending = (
            db.query(ConsejeriaModel).filter_by(solicitante_person_id=person_id, estado="solicitada").count()
        )
        if pending:
            raise HTTPException(
                status_code=409,
                detail="Ya tienes una solicitud esperando respuesta. Te van a contactar pronto.",
            )
        preference = (payload.preferencia or "").strip()
        item = ConsejeriaModel(
            solicitante_person_id=person_id,
            consejero_person_id=None,
            fecha=datetime.now(timezone(timedelta(hours=-6))).date().isoformat(),
            motivo=payload.motivo.strip(),
            observaciones=f"Disponibilidad indicada: {preference}" if preference else None,
            estado="solicitada",
        )
        db.add(item)
        db.commit()
        db.refresh(item)
        return _request_item(db, item)
