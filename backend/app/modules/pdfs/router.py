import os
import shutil
import uuid
from datetime import datetime

from fastapi import APIRouter, File, HTTPException, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel, ConfigDict
from sqlalchemy import Column, DateTime, Integer, String
from sqlalchemy.orm import declarative_base

from app.core.db import SessionLocal, engine
from app.core.signed_urls import sign_path

router = APIRouter()

STORAGE_DIR = os.getenv("PDFS_STORAGE_DIR", "/data/pdfs")


Base = declarative_base()


class PdfModel(Base):
    __tablename__ = "pdfs"
    id = Column(Integer, primary_key=True, index=True)
    filename = Column(String, nullable=False)
    content_type = Column(String, nullable=True)
    storage_path = Column(String, nullable=False)
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow)


def init_db():
    os.makedirs(STORAGE_DIR, exist_ok=True)
    Base.metadata.create_all(bind=engine)


class PdfCreateResponse(BaseModel):
    id: int
    filename: str
    content_type: str | None = None
    url: str
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class PdfPublic(BaseModel):
    id: int
    filename: str
    content_type: str | None = None
    url: str
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


def build_file_url(pdf_id: int) -> str:
    # Firmada: el navegador abre el PDF en un iframe o pestaña nueva, sin encabezado Authorization.
    return sign_path(f"/api/pdfs/pdfs/{pdf_id}/file")


@router.get("/health")
def health():
    return {"status": "ok", "service": "pdfs"}


@router.get("/pdfs", response_model=list[PdfPublic])
def list_pdfs():
    with SessionLocal() as db:
        items = db.query(PdfModel).order_by(PdfModel.id.desc()).all()
        return [
            PdfPublic(
                id=item.id,
                filename=item.filename,
                content_type=item.content_type,
                url=build_file_url(item.id),
                created_at=item.created_at,
            )
            for item in items
        ]


@router.post("/pdfs", response_model=PdfCreateResponse)
def upload_pdf(file: UploadFile = File(...)):
    if not file.filename.lower().endswith(".pdf"):
        raise HTTPException(status_code=400, detail="Solo se aceptan archivos PDF.")

    file_id = uuid.uuid4().hex
    safe_name = f"{file_id}.pdf"
    storage_path = os.path.join(STORAGE_DIR, safe_name)

    with open(storage_path, "wb") as buffer:
        shutil.copyfileobj(file.file, buffer)

    with SessionLocal() as db:
        pdf = PdfModel(
            filename=file.filename,
            content_type=file.content_type,
            storage_path=storage_path,
        )
        db.add(pdf)
        db.commit()
        db.refresh(pdf)
        return PdfCreateResponse(
            id=pdf.id,
            filename=pdf.filename,
            content_type=pdf.content_type,
            url=build_file_url(pdf.id),
            created_at=pdf.created_at,
        )


@router.get("/pdfs/{pdf_id}", response_model=PdfPublic)
def get_pdf(pdf_id: int):
    with SessionLocal() as db:
        pdf = db.get(PdfModel, pdf_id)
        if not pdf:
            raise HTTPException(status_code=404, detail="Ese PDF no existe.")
        return PdfPublic(
            id=pdf.id,
            filename=pdf.filename,
            content_type=pdf.content_type,
            url=build_file_url(pdf.id),
            created_at=pdf.created_at,
        )


@router.get("/pdfs/{pdf_id}/file")
def download_pdf(pdf_id: int):
    with SessionLocal() as db:
        pdf = db.get(PdfModel, pdf_id)
        if not pdf:
            raise HTTPException(status_code=404, detail="Ese PDF no existe.")
        if not os.path.exists(pdf.storage_path):
            raise HTTPException(status_code=404, detail="No se encontró el archivo.")
        return FileResponse(
            pdf.storage_path,
            media_type=pdf.content_type or "application/pdf",
            headers={"Content-Disposition": f'inline; filename="{pdf.filename}"'},
        )


@router.delete("/pdfs/{pdf_id}")
def delete_pdf(pdf_id: int):
    with SessionLocal() as db:
        pdf = db.get(PdfModel, pdf_id)
        if not pdf:
            raise HTTPException(status_code=404, detail="Ese PDF no existe.")
        if os.path.exists(pdf.storage_path):
            os.remove(pdf.storage_path)
        db.delete(pdf)
        db.commit()
        return {"deleted": True, "id": pdf_id}
