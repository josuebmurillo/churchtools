from typing import Optional

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, ConfigDict
from sqlalchemy import Column, Integer, String
from sqlalchemy.orm import declarative_base

from app.core.db import SessionLocal, engine

router = APIRouter()


Base = declarative_base()


class AnnouncementModel(Base):
    __tablename__ = "announcements"
    id = Column(Integer, primary_key=True, index=True)
    title = Column(String, nullable=False)
    content = Column(String, nullable=False)
    audience = Column(String, nullable=False)
    ministry_id = Column(Integer, nullable=True)
    team_id = Column(Integer, nullable=True)
    published_at = Column(String, nullable=True)


class NotificationModel(Base):
    __tablename__ = "notifications"
    id = Column(Integer, primary_key=True, index=True)
    title = Column(String, nullable=False)
    content = Column(String, nullable=False)
    audience = Column(String, nullable=False)
    ministry_id = Column(Integer, nullable=True)
    team_id = Column(Integer, nullable=True)
    sent_at = Column(String, nullable=True)


def init_db():
    Base.metadata.create_all(bind=engine)


class AnnouncementCreate(BaseModel):
    title: str
    content: str
    audience: str
    ministry_id: Optional[int] = None
    team_id: Optional[int] = None
    published_at: Optional[str] = None


class Announcement(AnnouncementCreate):
    id: int
    model_config = ConfigDict(from_attributes=True)


class NotificationCreate(BaseModel):
    title: str
    content: str
    audience: str
    ministry_id: Optional[int] = None
    team_id: Optional[int] = None
    sent_at: Optional[str] = None


class Notification(NotificationCreate):
    id: int
    model_config = ConfigDict(from_attributes=True)


AUDIENCES = ("all", "members", "volunteers", "leaders", "ministry", "team")


def validate_audience(payload) -> None:
    """A quién va el comunicado. Con ministerio o equipo hace falta indicar cuál y que exista."""
    from app.modules.ministries import router as ministries

    if payload.audience not in AUDIENCES:
        raise HTTPException(
            status_code=400,
            detail="Elige a quién va: todos, miembros, voluntarios, líderes, un ministerio o un equipo.",
        )
    with SessionLocal() as db:
        if payload.audience == "ministry" and not (
            payload.ministry_id and db.get(ministries.MinistryModel, payload.ministry_id)
        ):
            raise HTTPException(status_code=400, detail="Elige el ministerio al que va el comunicado.")
        team = db.get(ministries.TeamModel, payload.team_id) if payload.team_id else None
        if payload.audience == "team" and not team:
            raise HTTPException(status_code=400, detail="Elige el equipo al que va el comunicado.")


@router.get("/health")
def health():
    return {"status": "ok", "service": "comms"}


@router.get("/announcements")
def list_announcements():
    with SessionLocal() as db:
        return db.query(AnnouncementModel).all()


@router.post("/announcements", response_model=Announcement)
def create_announcement(payload: AnnouncementCreate):
    with SessionLocal() as db:
        if not payload.title.strip() or not payload.content.strip():
            raise HTTPException(status_code=400, detail="El título y el contenido son obligatorios.")
        validate_audience(payload)
        announcement = AnnouncementModel(**payload.dict())
        db.add(announcement)
        db.commit()
        db.refresh(announcement)
        return announcement


@router.get("/announcements/{announcement_id}", response_model=Announcement)
def get_announcement(announcement_id: int):
    with SessionLocal() as db:
        announcement = db.get(AnnouncementModel, announcement_id)
        if not announcement:
            raise HTTPException(status_code=404, detail="Ese anuncio no existe.")
        return announcement


@router.put("/announcements/{announcement_id}", response_model=Announcement)
def update_announcement(announcement_id: int, payload: AnnouncementCreate):
    with SessionLocal() as db:
        announcement = db.get(AnnouncementModel, announcement_id)
        if not announcement:
            raise HTTPException(status_code=404, detail="Ese anuncio no existe.")
        if not payload.title.strip() or not payload.content.strip():
            raise HTTPException(status_code=400, detail="El título y el contenido son obligatorios.")
        validate_audience(payload)
        for key, value in payload.dict().items():
            setattr(announcement, key, value)
        db.commit()
        db.refresh(announcement)
        return announcement


@router.delete("/announcements/{announcement_id}")
def delete_announcement(announcement_id: int):
    with SessionLocal() as db:
        announcement = db.get(AnnouncementModel, announcement_id)
        if not announcement:
            raise HTTPException(status_code=404, detail="Ese anuncio no existe.")
        db.delete(announcement)
        db.commit()
        return {"deleted": True, "id": announcement_id}


@router.get("/notifications")
def list_notifications():
    with SessionLocal() as db:
        return db.query(NotificationModel).all()


@router.post("/notifications", response_model=Notification)
def create_notification(payload: NotificationCreate):
    with SessionLocal() as db:
        if not payload.sent_at:
            raise HTTPException(status_code=400, detail="Indica la fecha de envío.")
        if not payload.title.strip() or not payload.content.strip():
            raise HTTPException(status_code=400, detail="El título y el contenido son obligatorios.")
        validate_audience(payload)
        notification = NotificationModel(**payload.dict())
        db.add(notification)
        db.commit()
        db.refresh(notification)
        return notification


@router.get("/notifications/{notification_id}", response_model=Notification)
def get_notification(notification_id: int):
    with SessionLocal() as db:
        notification = db.get(NotificationModel, notification_id)
        if not notification:
            raise HTTPException(status_code=404, detail="Esa notificación no existe.")
        return notification


@router.put("/notifications/{notification_id}", response_model=Notification)
def update_notification(notification_id: int, payload: NotificationCreate):
    with SessionLocal() as db:
        notification = db.get(NotificationModel, notification_id)
        if not notification:
            raise HTTPException(status_code=404, detail="Esa notificación no existe.")
        if not payload.sent_at:
            raise HTTPException(status_code=400, detail="Indica la fecha de envío.")
        if not payload.title.strip() or not payload.content.strip():
            raise HTTPException(status_code=400, detail="El título y el contenido son obligatorios.")
        validate_audience(payload)
        for key, value in payload.dict().items():
            setattr(notification, key, value)
        db.commit()
        db.refresh(notification)
        return notification


@router.delete("/notifications/{notification_id}")
def delete_notification(notification_id: int):
    with SessionLocal() as db:
        notification = db.get(NotificationModel, notification_id)
        if not notification:
            raise HTTPException(status_code=404, detail="Esa notificación no existe.")
        db.delete(notification)
        db.commit()
        return {"deleted": True, "id": notification_id}
