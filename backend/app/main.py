"""Aplicación principal: monolito modular de la plataforma de iglesia.

Cada módulo de negocio se monta bajo ``/api/<modulo>``, la misma convención que
usaban los frontends con el gateway anterior, de modo que las URLs no cambian.
"""

from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from app.core.db import engine
from app.core.migrations import current_revision, has_tables, run_migrations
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
    # Base con versión: las migraciones van antes, porque los módulos ya consultan las columnas nuevas.
    # Base anterior a Alembic: los módulos completan sus tablas y después se migra.
    fresh = not has_tables(engine)
    if not fresh and current_revision(engine) is not None:
        run_migrations(engine, fresh=False)
    for module in MODULES.values():
        module.init_db()
    run_migrations(engine, fresh=fresh)
    music.tidy_setlists()
    yield


app = FastAPI(title="Plataforma de Iglesia", version="0.2.0", lifespan=lifespan)


@app.exception_handler(RequestValidationError)
def explain_validation(_request: Request, exc: RequestValidationError) -> JSONResponse:
    """Datos que no pasan la validación: una frase para la persona y el detalle técnico aparte."""
    errors = [{"campo": ".".join(map(str, e["loc"][1:])), "tipo": e["type"]} for e in exc.errors()]
    own = [str(e["ctx"]["error"]) for e in exc.errors() if e["type"] == "value_error" and e.get("ctx")]
    detail = own[0] if own else "Revisa los datos: falta alguno o no tiene el formato correcto."
    return JSONResponse(status_code=422, content={"detail": detail, "errors": errors})


@app.get("/api/health", tags=["sistema"])
def health() -> dict[str, str]:
    return {"status": "ok", "service": "church-api"}


for _name, _module in MODULES.items():
    app.include_router(
        _module.router,
        prefix=f"/api/{_name}",
        dependencies=[Depends(module_guard(_name))],
    )
