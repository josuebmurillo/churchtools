from datetime import datetime, timedelta, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import Column, Integer, String
from sqlalchemy.orm import declarative_base

from app.core.db import SessionLocal, engine
from app.core.fields import OptionalIsoDate
from app.modules.security.router import get_current_user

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
    published_at: OptionalIsoDate = None


class Announcement(AnnouncementCreate):
    id: int
    model_config = ConfigDict(from_attributes=True)


class NotificationCreate(BaseModel):
    title: str
    content: str
    audience: str
    ministry_id: Optional[int] = None
    team_id: Optional[int] = None
    sent_at: OptionalIsoDate = None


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


# ---------------------------------------------------------------------------
# Desde la app de Voluntarios
# ---------------------------------------------------------------------------
# Cada persona ve los comunicados que le tocan, y quien lidera un equipo publica para su equipo sin
# entrar a Administración (ver ministries/leadership.py). Son rutas personales: piden sesión, no
# admin:comunicados (app/core/permissions.py, SESSION_ONLY_PATHS).


class TeamAnnouncementPayload(BaseModel):
    team_id: int
    title: str = Field(min_length=1, max_length=120)
    content: str = Field(min_length=1, max_length=2000)


def _person_id(user) -> Optional[int]:
    from app.modules.events.router import person_for_user

    return person_for_user(user)


def _announcement_item(item: AnnouncementModel, team_names: dict[int, str], led: set[int]) -> dict:
    return {
        "id": item.id,
        "title": item.title,
        "content": item.content,
        "audience": item.audience,
        "team_id": item.team_id,
        "team_name": team_names.get(item.team_id) if item.team_id else None,
        "published_at": item.published_at,
        "can_delete": item.audience == "team" and item.team_id in led,
    }


@router.get("/my-announcements")
def my_announcements(current_user=Depends(get_current_user)):
    """Comunicados para la persona: los generales y los de sus equipos y ministerios."""
    from app.modules.ministries.leadership import person_teams

    person_id = _person_id(current_user)
    with SessionLocal() as db:
        teams = person_teams(db, person_id) if person_id else []
        team_ids = {team["team_id"] for team in teams}
        ministry_ids = {team["ministry_id"] for team in teams if team["ministry_id"]}
        led = {team["team_id"] for team in teams if team["leads"]}
        names = {team["team_id"]: team["team_name"] for team in teams}

        def mine(item: AnnouncementModel) -> bool:
            if item.audience in ("all", "members"):
                return True
            if item.audience == "volunteers":
                return bool(team_ids)
            if item.audience == "leaders":
                return bool(led)
            if item.audience == "ministry":
                return item.ministry_id in ministry_ids
            if item.audience == "team":
                return item.team_id in team_ids
            return False

        items = [a for a in db.query(AnnouncementModel).all() if mine(a)]
    items.sort(key=lambda a: (a.published_at or "", a.id), reverse=True)
    return [_announcement_item(item, names, led) for item in items[:50]]


@router.post("/my-teams/announcements")
def create_team_announcement(payload: TeamAnnouncementPayload, current_user=Depends(get_current_user)):
    from app.modules.ministries.leadership import person_teams

    person_id = _person_id(current_user)
    with SessionLocal() as db:
        teams = person_teams(db, person_id) if person_id else []
        led = {team["team_id"]: team["team_name"] for team in teams if team["leads"]}
        if payload.team_id not in led:
            raise HTTPException(status_code=403, detail="Solo puedes publicar para los equipos que lideras.")
        announcement = AnnouncementModel(
            title=payload.title.strip(),
            content=payload.content.strip(),
            audience="team",
            team_id=payload.team_id,
            published_at=datetime.now(timezone(timedelta(hours=-6))).isoformat(timespec="seconds"),
        )
        db.add(announcement)
        db.commit()
        db.refresh(announcement)
        return _announcement_item(announcement, led, set(led))


@router.delete("/my-teams/announcements/{announcement_id}")
def delete_team_announcement(announcement_id: int, current_user=Depends(get_current_user)):
    from app.modules.ministries.leadership import led_team_ids

    person_id = _person_id(current_user)
    with SessionLocal() as db:
        announcement = db.get(AnnouncementModel, announcement_id)
        if not announcement:
            raise HTTPException(status_code=404, detail="Ese comunicado ya no existe.")
        if announcement.audience != "team" or announcement.team_id not in led_team_ids(db, person_id):
            raise HTTPException(
                status_code=403, detail="Solo puedes borrar comunicados de los equipos que lideras."
            )
        db.delete(announcement)
        db.commit()
    return {"deleted": True, "id": announcement_id}
