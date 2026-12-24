from typing import Literal, Optional, get_args

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, ConfigDict, Field, field_serializer, field_validator
from sqlalchemy import Column, Integer, String, Text, func, inspect, text
from sqlalchemy.orm import declarative_base

from app.core.db import SessionLocal, engine
from app.core.signed_urls import signed_pdf_url, strip_pdf_signature

router = APIRouter()


Base = declarative_base()


class SongModel(Base):
    __tablename__ = "songs"
    id = Column(Integer, primary_key=True, index=True)
    name = Column(String, nullable=False)
    author = Column(String, nullable=True)
    bpm = Column(Integer, nullable=True)
    key = Column(String, nullable=True)
    chord_chart_pdf_url = Column(String, nullable=True)
    youtube_url = Column(String, nullable=True)
    lyrics_markdown = Column(Text, nullable=True)
    # Estado en el repertorio (uno solo, ver SONG_STATUSES).
    status = Column(String, nullable=True, index=True)
    # Etiquetas adicionales (varias, ver SONG_TAGS), guardadas separadas por coma.
    tags_csv = Column("tags", String, nullable=True)
    version_artist = Column(String, nullable=True)
    category = Column(String, nullable=True)
    genre = Column(String, nullable=True)
    service_section = Column(String, nullable=True)
    original_year = Column(String, nullable=True)
    version_year = Column(String, nullable=True)
    notes = Column(Text, nullable=True)

    @property
    def tags(self) -> list[str]:
        return [tag for tag in (self.tags_csv or "").split(",") if tag]

    @tags.setter
    def tags(self, values: list[str] | None) -> None:
        # Sin duplicados y en el orden canónico de SONG_TAGS.
        chosen = set(values or [])
        self.tags_csv = ",".join(tag for tag in SONG_TAGS if tag in chosen) or None


class RepertoireModel(Base):
    __tablename__ = "repertoires"
    id = Column(Integer, primary_key=True, index=True)
    event_id = Column(Integer, nullable=False, index=True)
    # Notas del ensayo: las ve y las edita todo el equipo.
    notes = Column(Text, nullable=True)


class RepertoireSongModel(Base):
    __tablename__ = "repertoire_songs"
    id = Column(Integer, primary_key=True, index=True)
    repertoire_id = Column(Integer, nullable=False, index=True)
    song_id = Column(Integer, nullable=False, index=True)
    orden = Column(Integer, nullable=True)
    tonalidad_override = Column(String, nullable=True)
    bpm_override = Column(Integer, nullable=True)


def init_db():
    Base.metadata.create_all(bind=engine)
    ensure_song_columns()


def tidy_setlists():
    """Un setlist por culto y sin huecos en el orden. Corre al arrancar, con el esquema ya al día."""
    with SessionLocal() as db:
        reconcile_repertoires_with_events(db)
        deduplicate_all_repertoires(db)
        normalize_all_repertoire_songs(db)
        db.commit()


# Estado de una canción en el repertorio (ciclo de vida): uno por canción.
SongStatus = Literal["activa", "en_implementacion", "legado", "archivada", "en_pausa"]
SONG_STATUSES: tuple[str, ...] = get_args(SongStatus)

# Etiquetas que se suman al estado: temporadas y el repertorio "Follow Me". Varias por canción.
SongTag = Literal["navidad", "resurreccion", "follow_me"]
SONG_TAGS: tuple[str, ...] = get_args(SongTag)


class SongCreate(BaseModel):
    name: str
    author: Optional[str] = None
    bpm: Optional[int] = None
    key: Optional[str] = None
    chord_chart_pdf_url: Optional[str] = None
    youtube_url: Optional[str] = None
    lyrics_markdown: Optional[str] = None
    status: Optional[SongStatus] = None
    tags: list[SongTag] = []
    version_artist: Optional[str] = None
    category: Optional[str] = None
    genre: Optional[str] = None
    service_section: Optional[str] = None
    original_year: Optional[str] = None
    version_year: Optional[str] = None
    notes: Optional[str] = None

    @field_validator("chord_chart_pdf_url")
    @classmethod
    def _store_pdf_without_signature(cls, value: Optional[str]) -> Optional[str]:
        # La firma vence: se guarda solo la ruta del PDF propio.
        return strip_pdf_signature(value)


# Columnas añadidas después de la creación original de la tabla `songs`.
# create_all no altera tablas existentes, así que se agregan aquí si faltan.
SONG_EXTRA_COLUMNS = {
    "youtube_url": "VARCHAR",
    "lyrics_markdown": "TEXT",
    "status": "VARCHAR",
    "tags": "VARCHAR",
    "version_artist": "VARCHAR",
    "category": "VARCHAR",
    "genre": "VARCHAR",
    "service_section": "VARCHAR",
    "original_year": "VARCHAR",
    "version_year": "VARCHAR",
    "notes": "TEXT",
}


def ensure_song_columns() -> None:
    inspector = inspect(engine)
    existing_columns = {column["name"] for column in inspector.get_columns("songs")}

    statements = [
        f"ALTER TABLE songs ADD COLUMN {name} {sql_type}"
        for name, sql_type in SONG_EXTRA_COLUMNS.items()
        if name not in existing_columns
    ]

    if not statements:
        return

    with engine.begin() as connection:
        for statement in statements:
            connection.execute(text(statement))


class Song(SongCreate):
    id: int
    model_config = ConfigDict(from_attributes=True)

    @field_serializer("chord_chart_pdf_url")
    def _sign_pdf(self, value: Optional[str]) -> Optional[str]:
        # Al mostrarla, el PDF propio sale firmado para abrirlo sin token (iframe, pestaña nueva).
        return signed_pdf_url(value)


class RepertoireCreate(BaseModel):
    event_id: int


class Repertoire(RepertoireCreate):
    id: int
    notes: Optional[str] = None
    model_config = ConfigDict(from_attributes=True)


class RepertoireNotes(BaseModel):
    notes: str = Field(max_length=5000)
    # Lo que se veía al empezar a escribir: si otra persona guardó mientras tanto, no se pisa.
    previous: str = ""


class RepertoireSongCreate(BaseModel):
    repertoire_id: int
    song_id: int
    orden: Optional[int] = None
    tonalidad_override: Optional[str] = None
    bpm_override: Optional[int] = None


class RepertoireSong(RepertoireSongCreate):
    id: int
    model_config = ConfigDict(from_attributes=True)


class RepertoireSongsReorder(BaseModel):
    repertoire_id: int
    ordered_item_ids: list[int]


class RepertoireSongsNormalize(BaseModel):
    repertoire_id: Optional[int] = None


def renumber_repertoire_songs(db, repertoire_id: int):
    items = (
        db.query(RepertoireSongModel)
        .filter_by(repertoire_id=repertoire_id)
        .order_by(RepertoireSongModel.orden.asc(), RepertoireSongModel.id.asc())
        .all()
    )
    for index, current in enumerate(items, start=1):
        current.orden = index


def normalize_all_repertoire_songs(db):
    repertoire_ids = [
        repertoire_id for (repertoire_id,) in db.query(RepertoireSongModel.repertoire_id).distinct().all()
    ]
    for repertoire_id in repertoire_ids:
        renumber_repertoire_songs(db, repertoire_id)
    return len(repertoire_ids)


def deduplicate_repertoires_for_event(db, event_id: int):
    repertoires = (
        db.query(RepertoireModel).filter_by(event_id=event_id).order_by(RepertoireModel.id.asc()).all()
    )
    if not repertoires:
        return None

    def repertoire_sort_key(repertoire: RepertoireModel):
        song_count = (
            db.query(func.count(RepertoireSongModel.id)).filter_by(repertoire_id=repertoire.id).scalar() or 0
        )
        return (-song_count, repertoire.id)

    primary = min(repertoires, key=repertoire_sort_key)
    existing_song_ids = {
        song_id
        for (song_id,) in db.query(RepertoireSongModel.song_id).filter_by(repertoire_id=primary.id).all()
    }

    for duplicate in repertoires:
        if duplicate.id == primary.id:
            continue

        duplicate_items = (
            db.query(RepertoireSongModel)
            .filter_by(repertoire_id=duplicate.id)
            .order_by(RepertoireSongModel.orden.asc(), RepertoireSongModel.id.asc())
            .all()
        )
        for item in duplicate_items:
            if item.song_id in existing_song_ids:
                db.delete(item)
                continue
            item.repertoire_id = primary.id
            existing_song_ids.add(item.song_id)
        db.delete(duplicate)

    renumber_repertoire_songs(db, primary.id)
    return primary


def deduplicate_all_repertoires(db):
    event_ids = [event_id for (event_id,) in db.query(RepertoireModel.event_id).distinct().all()]
    for event_id in event_ids:
        deduplicate_repertoires_for_event(db, event_id)


def ensure_repertoire_for_event(db, event_id: int):
    repertoire = deduplicate_repertoires_for_event(db, event_id)
    if repertoire:
        return repertoire

    repertoire = RepertoireModel(event_id=event_id)
    db.add(repertoire)
    db.commit()
    db.refresh(repertoire)
    return repertoire


def delete_repertoire_and_songs(db, repertoire: RepertoireModel):
    linked_items = db.query(RepertoireSongModel).filter_by(repertoire_id=repertoire.id).all()
    for item in linked_items:
        db.delete(item)
    db.delete(repertoire)


def delete_repertoires_for_event(db, event_id: int):
    repertoires = db.query(RepertoireModel).filter_by(event_id=event_id).all()
    deleted_ids: list[int] = []
    for repertoire in repertoires:
        deleted_ids.append(repertoire.id)
        delete_repertoire_and_songs(db, repertoire)
    return deleted_ids


def reconcile_repertoires_with_events(db):
    """Elimina los setlists de eventos que ya no existen o que no tienen cronograma de alabanza.

    Consulta directa al módulo de eventos (antes era HTTP a otro microservicio, que en el
    monolito fallaba en silencio y nunca limpiaba nada). Import diferido para evitar un ciclo.
    """
    from app.modules.events import router as events

    with SessionLocal() as events_db:
        existing_event_ids = {event_id for (event_id,) in events_db.query(events.EventModel.id).all()}
        visible_event_ids = {
            schedule.event_id
            for schedule in events_db.query(events.EventScheduleModel).all()
            if schedule.event_id in existing_event_ids and events.is_worship_timeline_type(schedule.tipo)
        }

    repertoire_event_ids = [event_id for (event_id,) in db.query(RepertoireModel.event_id).distinct().all()]
    for event_id in repertoire_event_ids:
        if event_id not in visible_event_ids:
            delete_repertoires_for_event(db, event_id)


@router.get("/health")
def health():
    return {"status": "ok", "service": "music"}


@router.get("/songs", response_model=list[Song])
def list_songs(status: Optional[SongStatus] = None, tag: Optional[SongTag] = None):
    with SessionLocal() as db:
        query = db.query(SongModel)
        if status is not None:
            query = query.filter(SongModel.status == status)
        songs = query.all()
        if tag is not None:
            songs = [song for song in songs if tag in song.tags]
        return songs


@router.post("/songs", response_model=Song)
def create_song(payload: SongCreate):
    with SessionLocal() as db:
        existing = db.query(SongModel).filter(func.lower(SongModel.name) == payload.name.lower()).first()
        if existing:
            raise HTTPException(status_code=400, detail="Ya existe una canción con ese nombre.")
        song = SongModel(**payload.dict())
        db.add(song)
        db.commit()
        db.refresh(song)
        return song


@router.get("/songs/{song_id}", response_model=Song)
def get_song(song_id: int):
    with SessionLocal() as db:
        song = db.get(SongModel, song_id)
        if not song:
            raise HTTPException(status_code=404, detail="Esa canción no existe.")
        return song


@router.put("/songs/{song_id}", response_model=Song)
def update_song(song_id: int, payload: SongCreate):
    with SessionLocal() as db:
        song = db.get(SongModel, song_id)
        if not song:
            raise HTTPException(status_code=404, detail="Esa canción no existe.")
        existing = db.query(SongModel).filter(func.lower(SongModel.name) == payload.name.lower()).first()
        if existing and existing.id != song_id:
            raise HTTPException(status_code=400, detail="Ya existe una canción con ese nombre.")
        for key, value in payload.dict().items():
            setattr(song, key, value)
        db.commit()
        db.refresh(song)
        return song


@router.delete("/songs/{song_id}")
def delete_song(song_id: int):
    with SessionLocal() as db:
        song = db.get(SongModel, song_id)
        if not song:
            raise HTTPException(status_code=404, detail="Esa canción no existe.")

        linked_items = db.query(RepertoireSongModel).filter_by(song_id=song_id).all()
        removed_from_repertoires = 0
        affected_repertoires = set()
        for item in linked_items:
            affected_repertoires.add(item.repertoire_id)
            db.delete(item)
            removed_from_repertoires += 1

        for repertoire_id in affected_repertoires:
            renumber_repertoire_songs(db, repertoire_id)

        db.delete(song)
        db.commit()
        # Sus multipistas se van con ella: ocupan decenas de MB y ya nadie podría abrirlas.
        from app.modules.multitracks.router import remove_song_stems

        remove_song_stems(song_id)
        return {
            "deleted": True,
            "id": song_id,
            "removed_from_repertoires": removed_from_repertoires,
        }


@router.get("/repertoires")
def list_repertoires():
    # Leer no escribe: los setlists se crean y se borran al cambiar el cronograma del evento, y se
    # revisan todos al arrancar (init_db).
    with SessionLocal() as db:
        return db.query(RepertoireModel).order_by(RepertoireModel.id.asc()).all()


@router.post("/repertoires", response_model=Repertoire)
def create_repertoire(payload: RepertoireCreate):
    from app.modules.events.router import EventModel

    with SessionLocal() as db:
        if not db.get(EventModel, payload.event_id):
            raise HTTPException(status_code=404, detail="Ese evento ya no existe.")
        repertoire = ensure_repertoire_for_event(db, payload.event_id)
        return repertoire


@router.get("/repertoires/{repertoire_id}", response_model=Repertoire)
def get_repertoire(repertoire_id: int):
    with SessionLocal() as db:
        repertoire = db.get(RepertoireModel, repertoire_id)
        if not repertoire:
            raise HTTPException(status_code=404, detail="Ese setlist no existe.")
        return repertoire


@router.put("/repertoires/{repertoire_id}", response_model=Repertoire)
def update_repertoire(repertoire_id: int, payload: RepertoireCreate):
    with SessionLocal() as db:
        repertoire = db.get(RepertoireModel, repertoire_id)
        if not repertoire:
            raise HTTPException(status_code=404, detail="Ese setlist no existe.")
        for key, value in payload.dict().items():
            setattr(repertoire, key, value)
        db.commit()
        db.refresh(repertoire)
        return repertoire


@router.put("/repertoires/{repertoire_id}/notes", response_model=Repertoire)
def update_repertoire_notes(repertoire_id: int, payload: RepertoireNotes):
    with SessionLocal() as db:
        repertoire = db.query(RepertoireModel).filter_by(id=repertoire_id).with_for_update().first()
        if not repertoire:
            raise HTTPException(status_code=404, detail="Ese setlist no existe.")
        current = repertoire.notes or ""
        if current not in (payload.previous.strip(), payload.notes.strip()):
            raise HTTPException(status_code=409, detail="Alguien más cambió estas notas mientras escribías.")
        repertoire.notes = payload.notes.strip() or None
        db.commit()
        db.refresh(repertoire)
        return repertoire


@router.delete("/repertoires/{repertoire_id}")
def delete_repertoire(repertoire_id: int):
    with SessionLocal() as db:
        repertoire = db.get(RepertoireModel, repertoire_id)
        if not repertoire:
            raise HTTPException(status_code=404, detail="Ese setlist no existe.")
        delete_repertoire_and_songs(db, repertoire)
        db.commit()
        return {"deleted": True, "id": repertoire_id}


@router.delete("/repertoires/by-event/{event_id}")
def delete_repertoire_by_event(event_id: int):
    with SessionLocal() as db:
        deleted_ids = delete_repertoires_for_event(db, event_id)
        db.commit()
        return {"deleted": True, "event_id": event_id, "repertoire_ids": deleted_ids}


@router.get("/repertoire-songs")
def list_repertoire_songs():
    with SessionLocal() as db:
        return db.query(RepertoireSongModel).all()


@router.post("/repertoire-songs", response_model=RepertoireSong)
def create_repertoire_song(payload: RepertoireSongCreate):
    with SessionLocal() as db:
        repertoire = db.get(RepertoireModel, payload.repertoire_id)
        if not repertoire:
            raise HTTPException(status_code=404, detail="Ese setlist no existe.")
        song = db.get(SongModel, payload.song_id)
        if not song:
            raise HTTPException(status_code=404, detail="Esa canción no existe.")
        existing = (
            db.query(RepertoireSongModel)
            .filter_by(repertoire_id=payload.repertoire_id, song_id=payload.song_id)
            .first()
        )
        if existing:
            raise HTTPException(status_code=400, detail="Esa canción ya está en el setlist.")

        next_order = payload.orden
        if next_order is None:
            max_order = (
                db.query(func.max(RepertoireSongModel.orden))
                .filter_by(repertoire_id=payload.repertoire_id)
                .scalar()
            )
            next_order = (max_order or 0) + 1

        item = RepertoireSongModel(
            repertoire_id=payload.repertoire_id,
            song_id=payload.song_id,
            orden=next_order,
            tonalidad_override=payload.tonalidad_override,
            bpm_override=payload.bpm_override,
        )
        db.add(item)
        db.commit()
        db.refresh(item)
        return item


@router.get("/repertoire-songs/{item_id}", response_model=RepertoireSong)
def get_repertoire_song(item_id: int):
    with SessionLocal() as db:
        item = db.get(RepertoireSongModel, item_id)
        if not item:
            raise HTTPException(status_code=404, detail="Esa canción no está en el setlist.")
        return item


@router.put("/repertoire-songs/{item_id}", response_model=RepertoireSong)
def update_repertoire_song(item_id: int, payload: RepertoireSongCreate):
    with SessionLocal() as db:
        item = db.get(RepertoireSongModel, item_id)
        if not item:
            raise HTTPException(status_code=404, detail="Esa canción no está en el setlist.")
        repertoire = db.get(RepertoireModel, payload.repertoire_id)
        if not repertoire:
            raise HTTPException(status_code=404, detail="Ese setlist no existe.")
        song = db.get(SongModel, payload.song_id)
        if not song:
            raise HTTPException(status_code=404, detail="Esa canción no existe.")
        existing = (
            db.query(RepertoireSongModel)
            .filter_by(repertoire_id=payload.repertoire_id, song_id=payload.song_id)
            .first()
        )
        if existing and existing.id != item_id:
            raise HTTPException(status_code=400, detail="Esa canción ya está en el setlist.")
        for key, value in payload.dict().items():
            setattr(item, key, value)
        db.commit()
        db.refresh(item)
        return item


@router.put("/repertoires/{repertoire_id}/repertoire-songs/reorder")
def reorder_repertoire_songs(repertoire_id: int, payload: RepertoireSongsReorder):
    with SessionLocal() as db:
        if payload.repertoire_id != repertoire_id:
            raise HTTPException(status_code=400, detail="El setlist indicado no coincide.")

        repertoire = db.get(RepertoireModel, repertoire_id)
        if not repertoire:
            raise HTTPException(status_code=404, detail="Ese setlist no existe.")

        items = (
            db.query(RepertoireSongModel)
            .filter_by(repertoire_id=repertoire_id)
            .order_by(RepertoireSongModel.orden.asc(), RepertoireSongModel.id.asc())
            .all()
        )

        existing_ids = {item.id for item in items}
        incoming_ids = payload.ordered_item_ids

        if len(incoming_ids) != len(existing_ids):
            raise HTTPException(
                status_code=400,
                detail="El nuevo orden debe incluir cada canción del setlist una sola vez.",
            )

        if len(set(incoming_ids)) != len(incoming_ids):
            raise HTTPException(status_code=400, detail="El nuevo orden repite canciones.")

        if set(incoming_ids) != existing_ids:
            raise HTTPException(
                status_code=400,
                detail="El nuevo orden no coincide con las canciones del setlist.",
            )

        item_by_id = {item.id: item for item in items}
        for index, item_id in enumerate(incoming_ids, start=1):
            item_by_id[item_id].orden = index

        db.commit()
        return {
            "updated": True,
            "repertoire_id": repertoire_id,
            "total": len(incoming_ids),
        }


@router.post("/repertoire-songs/normalize")
def normalize_repertoire_songs(payload: RepertoireSongsNormalize):
    with SessionLocal() as db:
        if payload.repertoire_id is not None:
            repertoire = db.get(RepertoireModel, payload.repertoire_id)
            if not repertoire:
                raise HTTPException(status_code=404, detail="Ese setlist no existe.")
            renumber_repertoire_songs(db, payload.repertoire_id)
            db.commit()
            return {
                "normalized": True,
                "scope": "single",
                "repertoire_id": payload.repertoire_id,
            }

        total = normalize_all_repertoire_songs(db)
        db.commit()
        return {
            "normalized": True,
            "scope": "all",
            "repertoires": total,
        }


@router.delete("/repertoire-songs/{item_id}")
def delete_repertoire_song(item_id: int):
    with SessionLocal() as db:
        item = db.get(RepertoireSongModel, item_id)
        if not item:
            raise HTTPException(status_code=404, detail="Esa canción no está en el setlist.")
        repertoire_id = item.repertoire_id
        db.delete(item)
        renumber_repertoire_songs(db, repertoire_id)
        db.commit()
        return {"deleted": True, "id": item_id}


# Disponibilidad de los músicos y rol mensual de bandas (usa el Base de este módulo).
from app.modules.music import bands  # noqa: E402

router.include_router(bands.router)
