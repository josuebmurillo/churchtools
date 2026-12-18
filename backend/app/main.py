"""Aplicación principal: monolito modular de la plataforma de iglesia.

Cada módulo de negocio se monta bajo ``/api/<modulo>``, la misma convención que
usaban los frontends con el gateway anterior, de modo que las URLs no cambian.
"""

from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI

from app.core.db import engine
from app.core.migrations import has_tables, run_migrations
from app.core.permissions import module_guard
from app.modules.calendar import router as calendar
from app.modules.comms import router as comms
from app.modules.consejeria import router as consejeria
from app.modules.events import router as events
from app.modules.groups import router as groups
from app.modules.ministries import router as ministries
from app.modules.multitracks import router as multitracks
from app.modules.music import router as music
from app.modules.pdfs import router as pdfs
from app.modules.people import router as people
from app.modules.reports import router as reports
from app.modules.security import router as security
from app.modules.vendors import router as vendors
from app.modules.volunteers import router as volunteers

# La seguridad va primero: otros módulos dependen de sus tablas y roles por defecto.
MODULES = {
    "security": security,
    "people": people,
    "ministries": ministries,
    "events": events,
    "music": music,
    "comms": comms,
    "groups": groups,
    "volunteers": volunteers,
    "calendar": calendar,
    "reports": reports,
    "pdfs": pdfs,
    "consejeria": consejeria,
    "multitracks": multitracks,
    "vendors": vendors,
}


@asynccontextmanager
async def lifespan(_app: FastAPI):
    # Base nueva: los módulos crean las tablas y Alembic la marca en la última versión.
    # Base existente: se aplican las migraciones pendientes (ver app/core/migrations.py).
    fresh = not has_tables(engine)
    for module in MODULES.values():
        module.init_db()
    run_migrations(engine, fresh=fresh)
    yield


app = FastAPI(title="Plataforma de Iglesia", version="0.2.0", lifespan=lifespan)


@app.get("/api/health", tags=["sistema"])
def health() -> dict[str, str]:
    return {"status": "ok", "service": "church-api"}


for _name, _module in MODULES.items():
    app.include_router(
        _module.router,
        prefix=f"/api/{_name}",
        dependencies=[Depends(module_guard(_name))],
    )
