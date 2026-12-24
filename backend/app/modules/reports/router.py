from fastapi import APIRouter, HTTPException
from pydantic import BaseModel
from sqlalchemy import Column, Integer, String, inspect, text
from sqlalchemy.orm import declarative_base

from app.core.db import SessionLocal, engine
from app.core.fields import IsoDate

router = APIRouter()

Base = declarative_base()


class AttendanceSnapshotModel(Base):
    __tablename__ = "attendance_snapshots"
    id = Column(Integer, primary_key=True, index=True)
    fecha = Column(String, nullable=False)
    event_id = Column(Integer, nullable=True)
    total_asistencia = Column(Integer, nullable=False, default=0)
    total_visitantes = Column(Integer, nullable=False, default=0)
    total_servidores = Column(Integer, nullable=False, default=0)


class ParticipationSnapshotModel(Base):
    __tablename__ = "participation_snapshots"
    id = Column(Integer, primary_key=True, index=True)
    fecha = Column(String, nullable=False)
    event_id = Column(Integer, nullable=True)
    total_activos = Column(Integer, nullable=False, default=0)
    total_voluntarios = Column(Integer, nullable=False, default=0)


class AttendanceSnapshotCreate(BaseModel):
    fecha: IsoDate
    event_id: int | None = None
    total_visitantes: int = 0
    total_servidores: int = 0


class ParticipationSnapshotCreate(BaseModel):
    fecha: IsoDate
    event_id: int | None = None
    total_activos: int
    total_voluntarios: int


def ensure_column_exists(table_name: str, column_name: str, column_sql: str) -> None:
    inspector = inspect(engine)
    existing_columns = {column["name"] for column in inspector.get_columns(table_name)}
    if column_name in existing_columns:
        return
    with engine.begin() as connection:
        connection.execute(text(f"ALTER TABLE {table_name} ADD COLUMN {column_name} {column_sql}"))


def get_event_for_attendance(event_id: int) -> dict:
    """Lee el evento directo del módulo de eventos (antes era HTTP a otro microservicio)."""
    from app.modules.events import router as events

    with SessionLocal() as db:
        event = db.get(events.EventModel, event_id)
        if not event:
            raise HTTPException(status_code=404, detail="Ese evento ya no existe.")
        return {"id": event.id, "is_worship": bool(event.is_worship), "date": event.date}


def ensure_single_report_per_event(db, event_id: int | None, exclude_id: int | None = None) -> None:
    """Un culto tiene un solo reporte de asistencia: el segundo se rechaza (409) en vez de duplicar."""
    if event_id is None:
        return
    query = db.query(AttendanceSnapshotModel).filter(AttendanceSnapshotModel.event_id == event_id)
    if exclude_id is not None:
        query = query.filter(AttendanceSnapshotModel.id != exclude_id)
    existing = query.first()
    if existing:
        raise HTTPException(
            status_code=409,
            detail=(
                f"Este culto ya tiene un reporte de asistencia (id {existing.id}); "
                "edítalo en lugar de crear otro."
            ),
        )


def resolve_attendance_fecha_and_event(fecha: str, event_id: int | None) -> tuple[str, int | None]:
    if event_id is None:
        return fecha, None

    event = get_event_for_attendance(event_id)
    if not event.get("is_worship", False):
        raise HTTPException(
            status_code=400, detail="Los reportes de asistencia son solo para eventos marcados como culto."
        )

    event_date = (event.get("date") or "").strip()
    if not event_date:
        raise HTTPException(status_code=400, detail="El culto elegido no tiene fecha.")

    return event_date.split("T")[0], event_id


def init_db():
    Base.metadata.create_all(bind=engine)
    ensure_column_exists("attendance_snapshots", "event_id", "INTEGER")
    ensure_column_exists("attendance_snapshots", "total_servidores", "INTEGER DEFAULT 0")
    ensure_column_exists("participation_snapshots", "event_id", "INTEGER")
    with engine.begin() as connection:
        connection.execute(
            text("UPDATE attendance_snapshots SET total_servidores = 0 WHERE total_servidores IS NULL")
        )


@router.get("/health")
def health():
    return {"status": "ok", "service": "reports"}


@router.get("/reports/attendance")
def attendance_report():
    with SessionLocal() as db:
        latest = db.query(AttendanceSnapshotModel).order_by(AttendanceSnapshotModel.id.desc()).first()
        if not latest:
            return {"total_asistencia": 0, "total_visitantes": 0, "total_servidores": 0, "event_id": None}
        return {
            "total_asistencia": latest.total_asistencia,
            "total_visitantes": latest.total_visitantes,
            "total_servidores": latest.total_servidores,
            "event_id": latest.event_id,
        }


@router.get("/reports/attendance/history")
def attendance_history():
    with SessionLocal() as db:
        rows = db.query(AttendanceSnapshotModel).order_by(AttendanceSnapshotModel.fecha.asc()).all()
        return [
            {
                "id": row.id,
                "fecha": row.fecha,
                "event_id": row.event_id,
                "total_asistencia": row.total_asistencia,
                "total_visitantes": row.total_visitantes,
                "total_servidores": row.total_servidores,
            }
            for row in rows
        ]


@router.post("/reports/attendance/history")
def create_attendance_snapshot(payload: AttendanceSnapshotCreate):
    fecha, event_id = resolve_attendance_fecha_and_event(payload.fecha, payload.event_id)
    total_visitantes = max(payload.total_visitantes, 0)
    total_servidores = max(payload.total_servidores, 0)
    total_asistencia = total_visitantes + total_servidores

    with SessionLocal() as db:
        ensure_single_report_per_event(db, event_id)
        snapshot = AttendanceSnapshotModel(
            fecha=fecha,
            event_id=event_id,
            total_asistencia=total_asistencia,
            total_visitantes=total_visitantes,
            total_servidores=total_servidores,
        )
        db.add(snapshot)
        db.commit()
        db.refresh(snapshot)
        return {
            "id": snapshot.id,
            "fecha": snapshot.fecha,
            "event_id": snapshot.event_id,
            "total_asistencia": snapshot.total_asistencia,
            "total_visitantes": snapshot.total_visitantes,
            "total_servidores": snapshot.total_servidores,
        }


@router.put("/reports/attendance/history/{snapshot_id}")
def update_attendance_snapshot(snapshot_id: int, payload: AttendanceSnapshotCreate):
    fecha, event_id = resolve_attendance_fecha_and_event(payload.fecha, payload.event_id)
    total_visitantes = max(payload.total_visitantes, 0)
    total_servidores = max(payload.total_servidores, 0)
    total_asistencia = total_visitantes + total_servidores

    with SessionLocal() as db:
        snapshot = db.get(AttendanceSnapshotModel, snapshot_id)
        if not snapshot:
            raise HTTPException(status_code=404, detail="Ese reporte de asistencia no existe.")
        ensure_single_report_per_event(db, event_id, exclude_id=snapshot_id)
        snapshot.fecha = fecha
        snapshot.event_id = event_id
        snapshot.total_asistencia = total_asistencia
        snapshot.total_visitantes = total_visitantes
        snapshot.total_servidores = total_servidores
        db.commit()
        db.refresh(snapshot)
        return {
            "id": snapshot.id,
            "fecha": snapshot.fecha,
            "event_id": snapshot.event_id,
            "total_asistencia": snapshot.total_asistencia,
            "total_visitantes": snapshot.total_visitantes,
            "total_servidores": snapshot.total_servidores,
        }


@router.delete("/reports/attendance/history/{snapshot_id}")
def delete_attendance_snapshot(snapshot_id: int):
    with SessionLocal() as db:
        snapshot = db.get(AttendanceSnapshotModel, snapshot_id)
        if not snapshot:
            raise HTTPException(status_code=404, detail="Ese reporte de asistencia no existe.")
        db.delete(snapshot)
        db.commit()
        return {"deleted": True, "id": snapshot_id}


@router.get("/reports/participation")
def participation_report():
    with SessionLocal() as db:
        latest = db.query(ParticipationSnapshotModel).order_by(ParticipationSnapshotModel.id.desc()).first()
        if not latest:
            return {"total_activos": 0, "total_voluntarios": 0, "event_id": None}
        return {
            "total_activos": latest.total_activos,
            "total_voluntarios": latest.total_voluntarios,
            "event_id": latest.event_id,
        }


@router.get("/reports/participation/history")
def participation_history():
    with SessionLocal() as db:
        rows = db.query(ParticipationSnapshotModel).order_by(ParticipationSnapshotModel.fecha.asc()).all()
        return [
            {
                "id": row.id,
                "fecha": row.fecha,
                "event_id": row.event_id,
                "total_activos": row.total_activos,
                "total_voluntarios": row.total_voluntarios,
            }
            for row in rows
        ]


@router.post("/reports/participation/history")
def create_participation_snapshot(payload: ParticipationSnapshotCreate):
    with SessionLocal() as db:
        snapshot = ParticipationSnapshotModel(
            fecha=payload.fecha,
            event_id=payload.event_id,
            total_activos=payload.total_activos,
            total_voluntarios=payload.total_voluntarios,
        )
        db.add(snapshot)
        db.commit()
        db.refresh(snapshot)
        return {
            "id": snapshot.id,
            "fecha": snapshot.fecha,
            "event_id": snapshot.event_id,
            "total_activos": snapshot.total_activos,
            "total_voluntarios": snapshot.total_voluntarios,
        }


@router.put("/reports/participation/history/{snapshot_id}")
def update_participation_snapshot(snapshot_id: int, payload: ParticipationSnapshotCreate):
    with SessionLocal() as db:
        snapshot = db.get(ParticipationSnapshotModel, snapshot_id)
        if not snapshot:
            raise HTTPException(status_code=404, detail="Ese registro de participación no existe.")
        snapshot.fecha = payload.fecha
        snapshot.event_id = payload.event_id
        snapshot.total_activos = payload.total_activos
        snapshot.total_voluntarios = payload.total_voluntarios
        db.commit()
        db.refresh(snapshot)
        return {
            "id": snapshot.id,
            "fecha": snapshot.fecha,
            "event_id": snapshot.event_id,
            "total_activos": snapshot.total_activos,
            "total_voluntarios": snapshot.total_voluntarios,
        }


@router.delete("/reports/participation/history/{snapshot_id}")
def delete_participation_snapshot(snapshot_id: int):
    with SessionLocal() as db:
        snapshot = db.get(ParticipationSnapshotModel, snapshot_id)
        if not snapshot:
            raise HTTPException(status_code=404, detail="Ese registro de participación no existe.")
        db.delete(snapshot)
        db.commit()
        return {"deleted": True, "id": snapshot_id}
