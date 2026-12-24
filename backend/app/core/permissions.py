"""Control de acceso por módulo.

Las reglas reproducen el comportamiento del antiguo gateway: cada prefijo de ruta
de un módulo puede exigir un permiso concreto. La ruta se evalúa relativa al módulo
(por ejemplo ``/songs/3`` para ``/api/music/songs/3``).
"""

from fastapi import Header, HTTPException, Request

from app.core.signed_urls import accepts_signature, has_valid_signature

PROTECTED_MODULE_PERMISSIONS: dict[str, dict[str, str]] = {
    "ministries": {"*": "admin:ministerios"},
    "calendar": {"*": "admin:calendario"},
    "consejeria": {"*": "admin:consejerias"},
    "reports": {"*": "admin:metricas"},
    "vendors": {"*": "admin:proveedores"},
    "events": {"*": "volunteers:eventos"},
    "volunteers": {
        "/volunteer-roles": "volunteers:eventos",
        "/shifts": "volunteers:turnos",
        "/shift-assignments": "volunteers:asignaciones",
    },
    "music": {
        "/songs": "music:canciones",
        "/repertoires": "music:setlist",
        "/repertoire-songs": "music:setlist",
        # Cada músico marca sus días; el rol lo arma quien tiene music:rol. El orden importa:
        # "/availability/me" va antes que "/availability".
        "/availability/me": "music:disponibilidad",
        "/availability": "music:rol",
        "/band-schedule/me": "music:disponibilidad",
        "/band-schedule": "music:rol",
        "/musicians": "music:rol",
        "/band-positions": "music:rol",
    },
}


# Solo lectura (GET) con otro permiso: los músicos ven los cultos y su cronograma para armar el
# setlist y ensayar, pero no pueden crearlos ni cambiarlos (eso sigue pidiendo volunteers:eventos).
MUSIC_READ_PERMISSIONS: frozenset[str] = frozenset({"music:general", "music:ensayo", "music:setlist"})
READ_ALTERNATIVE_PERMISSIONS: dict[str, dict[str, frozenset[str]]] = {
    "events": {
        "/events": MUSIC_READ_PERMISSIONS,
        "/event-schedules": MUSIC_READ_PERMISSIONS,
    },
    # Todo músico ve el rol del mes y quién toca qué; armarlo y editarlo pide music:rol.
    "music": {
        "/band-schedule": MUSIC_READ_PERMISSIONS | {"music:disponibilidad"},
        "/musicians": MUSIC_READ_PERMISSIONS | {"music:disponibilidad"},
        "/band-positions": MUSIC_READ_PERMISSIONS | {"music:disponibilidad"},
    },
}


def read_alternatives(module: str, relative_path: str, method: str) -> frozenset[str]:
    if method != "GET":
        return frozenset()
    for prefix, permissions in READ_ALTERNATIVE_PERMISSIONS.get(module, {}).items():
        if relative_path == prefix or relative_path.startswith(f"{prefix}/"):
            return permissions
    return frozenset()


# Módulos que exigen una sesión válida en todas sus rutas: datos personales (people, groups, comms;
# para leerlos hace falta además un permiso, ver READ_PERMISSIONS) y archivos de música (pdfs, multitracks).
# Los archivos en sí (audio, PDF) también se pueden abrir con una URL firmada que entrega la API:
# ver app/core/signed_urls.py.
SESSION_REQUIRED_MODULES: frozenset[str] = frozenset({"people", "groups", "comms", "pdfs", "multitracks"})

# Escribir (POST, PUT, PATCH, DELETE) en estos módulos pide un permiso.
# PDF y multipistas: quien edita canciones. Personas y grupos: admin:personas. Comunicados:
# admin:comunicados. Así un voluntario con sesión no puede cambiar ni borrar fichas.
WRITE_PERMISSIONS: dict[str, str] = {
    "people": "admin:personas",
    "groups": "admin:personas",
    "comms": "admin:comunicados",
    "pdfs": "music:canciones",
    "multitracks": "music:canciones",
}


# Leer datos personales pide trabajar con ellos: basta uno de estos permisos. Quien solo entra a
# Voluntarios o Músicos no ve teléfonos, correos ni fichas de los demás. El orden importa: gana el
# primer prefijo que coincida.
_PEOPLE_FILES = frozenset({"admin:personas", "admin:seguimiento", "admin:metricas"})
_PEOPLE_DIRECTORY = _PEOPLE_FILES | {
    "admin:resumen",
    "admin:usuarios",
    "admin:ministerios",
    "admin:consejerias",
    "admin:calendario",
    "admin:voluntarios",
    "admin:mapa",
    "volunteers:turnos",
    "volunteers:asignaciones",
}
READ_PERMISSIONS: dict[str, tuple[tuple[str, frozenset[str]], ...]] = {
    "people": (("/people", _PEOPLE_DIRECTORY), ("*", _PEOPLE_FILES)),
    "groups": (("*", _PEOPLE_FILES | {"admin:ministerios"}),),
    # Lo que le toca a cada persona sale de /my-announcements.
    "comms": (("*", frozenset({"admin:comunicados"})),),
}


def read_permissions(module: str, relative_path: str) -> frozenset[str]:
    if relative_path == "/health" or is_session_only(module, relative_path):
        return frozenset()
    for prefix, permissions in READ_PERMISSIONS.get(module, ()):
        if prefix == "*" or relative_path == prefix or relative_path.startswith(f"{prefix}/"):
            return permissions
    return frozenset()


# Rutas personales: cualquiera con sesión ve y responde sus propias invitaciones ("Mi agenda").
SESSION_ONLY_PATHS: dict[str, tuple[str, ...]] = {
    "events": ("/my-agenda",),
    # Comunicados para la persona y, si lidera un equipo, los que publica para él.
    "comms": ("/my-announcements", "/my-teams"),
    # Pedir una consejería para sí misma y ver en qué va.
    "consejeria": ("/my-requests",),
}


def is_session_only(module: str, relative_path: str) -> bool:
    return any(
        relative_path == prefix or relative_path.startswith(f"{prefix}/")
        for prefix in SESSION_ONLY_PATHS.get(module, ())
    )


def requires_session(module: str, relative_path: str) -> bool:
    if is_session_only(module, relative_path):
        return True
    return module in SESSION_REQUIRED_MODULES and relative_path != "/health"


def required_permission(module: str, relative_path: str) -> str | None:
    if relative_path == "/health" or is_session_only(module, relative_path):
        return None
    rules = PROTECTED_MODULE_PERMISSIONS.get(module)
    if not rules:
        return None
    for prefix, permission in rules.items():
        if prefix == "*":
            return permission
        if relative_path == prefix or relative_path.startswith(f"{prefix}/"):
            return permission
    return None


def module_guard(module: str):
    """Dependencia FastAPI que aplica los permisos del módulo a todas sus rutas."""

    def guard(request: Request, authorization: str | None = Header(default=None)) -> None:
        relative_path = request.url.path[len(f"/api/{module}") :] or "/"
        # Archivos de audio/PDF: una URL firmada vigente basta (el navegador no envía el token).
        if (
            request.method in ("GET", "HEAD")
            and accepts_signature(module, relative_path)
            and has_valid_signature(request.url.path, request.url.query)
        ):
            return
        permission = required_permission(module, relative_path)
        personal = is_session_only(module, relative_path)
        if (
            permission is None
            and not personal
            and request.method not in ("GET", "HEAD")
            and relative_path != "/health"
        ):
            permission = WRITE_PERMISSIONS.get(module)
        if permission is None and not requires_session(module, relative_path):
            return
        if not authorization:
            raise HTTPException(status_code=401, detail="Inicia sesión para continuar.")
        # Import diferido: el módulo de seguridad depende de core.db, no de este archivo.
        from app.modules.security.router import permission_names_from_authorization

        # Valida el token siempre (401 si no es válido), aunque no se pida un permiso concreto.
        granted = permission_names_from_authorization(authorization)
        if permission is not None and permission not in granted:
            if granted & read_alternatives(module, relative_path, request.method):
                return
            raise HTTPException(status_code=403, detail=f"No tienes permiso para esto ({permission}).")
        if permission is None:
            readers = read_permissions(module, relative_path)
            if readers and not granted & readers:
                raise HTTPException(status_code=403, detail="No tienes permiso para ver estos datos.")

    return guard
