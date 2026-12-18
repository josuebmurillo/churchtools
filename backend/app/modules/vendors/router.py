from typing import Optional

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, ConfigDict
from sqlalchemy import Column, Integer, String
from sqlalchemy.orm import declarative_base

from app.core.db import SessionLocal, engine

router = APIRouter()


Base = declarative_base()


class VendorModel(Base):
    __tablename__ = "vendors"
    id = Column(Integer, primary_key=True, index=True)
    name = Column(String, nullable=False)
    contact_name = Column(String, nullable=True)
    phone = Column(String, nullable=True)
    email = Column(String, nullable=True)
    category = Column(String, nullable=True)
    description = Column(String, nullable=True)


def init_db():
    Base.metadata.create_all(bind=engine)


class VendorCreate(BaseModel):
    name: str
    contact_name: Optional[str] = None
    phone: Optional[str] = None
    email: Optional[str] = None
    category: Optional[str] = None
    description: Optional[str] = None


class Vendor(VendorCreate):
    id: int
    model_config = ConfigDict(from_attributes=True)


@router.get("/health")
def health():
    return {"status": "ok", "service": "vendors"}


@router.get("/vendors", response_model=list[Vendor])
def list_vendors():
    with SessionLocal() as db:
        return db.query(VendorModel).order_by(VendorModel.name).all()


@router.post("/vendors", response_model=Vendor, status_code=201)
def create_vendor(payload: VendorCreate):
    with SessionLocal() as db:
        vendor = VendorModel(**payload.dict())
        db.add(vendor)
        db.commit()
        db.refresh(vendor)
        return vendor


@router.get("/vendors/{vendor_id}", response_model=Vendor)
def get_vendor(vendor_id: int):
    with SessionLocal() as db:
        vendor = db.get(VendorModel, vendor_id)
        if not vendor:
            raise HTTPException(status_code=404, detail="Ese proveedor no existe.")
        return vendor


@router.put("/vendors/{vendor_id}", response_model=Vendor)
def update_vendor(vendor_id: int, payload: VendorCreate):
    with SessionLocal() as db:
        vendor = db.get(VendorModel, vendor_id)
        if not vendor:
            raise HTTPException(status_code=404, detail="Ese proveedor no existe.")
        for key, value in payload.dict().items():
            setattr(vendor, key, value)
        db.commit()
        db.refresh(vendor)
        return vendor


@router.delete("/vendors/{vendor_id}")
def delete_vendor(vendor_id: int):
    with SessionLocal() as db:
        vendor = db.get(VendorModel, vendor_id)
        if not vendor:
            raise HTTPException(status_code=404, detail="Ese proveedor no existe.")
        db.delete(vendor)
        db.commit()
        return {"deleted": True, "id": vendor_id}
